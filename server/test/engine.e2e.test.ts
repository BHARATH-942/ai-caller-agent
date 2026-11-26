import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// End-to-end through the real dispatcher + status pipeline, on embedded Postgres, DEMO provider (nothing is dialled).
process.env.LOCAL_DB_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'vb-test-'));
process.env.DEMO_SPEED = '40';
process.env.DISABLE_DISPATCHER = 'true';
process.env.LOG_LEVEL = 'silent';

let svc: typeof import('../src/services/campaigns.js');
let disp: typeof import('../src/services/dispatcher.js');
let db: typeof import('../src/db/index.js');
let userId: string;

beforeAll(async () => {
  db = await import('../src/db/index.js');
  await db.getDb();
  await import('../src/services/callEvents.js');
  svc = await import('../src/services/campaigns.js');
  disp = await import('../src/services/dispatcher.js');
  userId = (await db.q1('insert into auth.users (email) values ($1) returning id', ['t@example.com']))!.id;
  await db.q('insert into profiles (user_id) values ($1) on conflict do nothing', [userId]);
}, 60_000);
afterAll(async () => { await db.getDb().then((d) => d.close()); });

const input = (phones: string[], settings: Record<string, unknown> = {}) => svc.campaignInput.parse({
  name: 'E2E', messageText: 'Hello there', settings: { timezone: 'UTC', windowStart: '00:00', windowEnd: '23:59', delaySeconds: 0, maxRetries: 0, callsPerMinute: 30, maxConcurrent: 5, ...settings },
  recipients: phones.map((phone) => ({ phone })),
});
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function drain(id: string, ms = 20_000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    await disp.tick();
    const c = await db.q1('select status from campaigns where id = $1', [id]);
    if (c!.status === 'completed') return;
    await sleep(100);
  }
  throw new Error('campaign did not complete');
}

describe('calling engine (demo provider)', () => {
  it('rejects launch without consent, and drops opted-out + duplicate + invalid numbers', async () => {
    await db.q(`insert into opt_outs (user_id, phone) values ($1, '+14155552671')`, [userId]);
    const { campaign, recipientSummary } = await svc.createCampaign(userId, input(['+14155552671', '+14155552672', '+14155552672', 'junk']));
    expect(recipientSummary).toMatchObject({ valid: 1, duplicates: 1, optedOut: 1 });
    expect(recipientSummary.invalid).toHaveLength(1);
    await expect(svc.startCampaign(userId, campaign.id, false)).rejects.toMatchObject({ code: 'launch_blocked' });
  });
  it('runs a campaign to completion, with consistent counters and DEMO-labelled logs', async () => {
    const phones = ['+14155552681', '+14155552682', '+14155552683', '+14155552684', '+14155552685', '+14155552686'];
    const { campaign } = await svc.createCampaign(userId, input(phones));
    const { campaign: started } = await svc.startCampaign(userId, campaign.id, true);
    expect(started.status).toBe('running');
    expect(started.is_demo).toBe(true);
    await drain(campaign.id);
    const c = await db.q1('select * from campaigns where id = $1', [campaign.id]);
    expect(c!.total_recipients).toBe(6);
    expect(c!.completed_calls).toBe(6);
    const logs = await db.q('select * from call_logs where campaign_id = $1', [campaign.id]);
    expect(logs).toHaveLength(6);
    expect(logs.every((l: any) => l.is_demo && l.provider === 'demo')).toBe(true);
    await expect(svc.updateCampaign(userId, campaign.id, input(phones))).rejects.toMatchObject({ status: 409 }); // finished → locked
  }, 30_000);
  it('retries failed calls up to the limit', async () => {
    const { campaign } = await svc.createCampaign(userId, input(['+14155552691'], { maxRetries: 2, retryDelayMinutes: 1 }));
    await svc.startCampaign(userId, campaign.id, true);
    const log = async () => db.q('select * from call_logs where campaign_id = $1', [campaign.id]);
    const { applyToLog } = await import('../src/services/callEvents.js');
    await disp.tick();
    let [l] = await log();
    await applyToLog(l, { status: 'busy' });
    const r = await db.q1('select * from campaign_recipients where campaign_id = $1', [campaign.id]);
    expect(r).toMatchObject({ status: 'pending', retry_count: 1 });
    expect(new Date(r!.next_retry_at).getTime()).toBeGreaterThan(Date.now() + 30_000);
    await svc.cancelCampaign(userId, campaign.id);
  });
  it('cancel stops pending calls immediately', async () => {
    const { campaign } = await svc.createCampaign(userId, input(Array.from({ length: 8 }, (_, i) => `+1415555270${i}`), { maxConcurrent: 1, callsPerMinute: 1 }));
    await svc.startCampaign(userId, campaign.id, true);
    await disp.tick();
    const c = await svc.cancelCampaign(userId, campaign.id);
    expect(c.status).toBe('cancelled');
    await disp.tick();
    const rows = await db.q(`select status, count(*)::int n from campaign_recipients where campaign_id = $1 group by 1`, [campaign.id]);
    expect(rows.every((r: any) => r.status === 'cancelled')).toBe(true);
    expect(await db.q('select 1 from call_logs where campaign_id = $1 and status in (\'initiated\',\'ringing\',\'answered\')', [campaign.id])).toHaveLength(0);
  });
  it('kill switch pauses everything and blocks launches', async () => {
    const { campaign } = await svc.createCampaign(userId, input(['+14155552711', '+14155552712'], { callsPerMinute: 1 }));
    await svc.startCampaign(userId, campaign.id, true);
    const r = await svc.setKillSwitch(userId, true);
    expect(r.paused).toBeGreaterThanOrEqual(1);
    expect((await db.q1('select status from campaigns where id = $1', [campaign.id]))!.status).toBe('paused');
    await expect(svc.resumeCampaign(userId, campaign.id)).rejects.toMatchObject({ status: 403 });
    await svc.setKillSwitch(userId, false);
    await svc.cancelCampaign(userId, campaign.id);
  });
  it('queues are scoped per user', async () => {
    const other = (await db.q1('insert into auth.users (email) values ($1) returning id', ['o@example.com']))!.id;
    const { campaign } = await svc.createCampaign(userId, input(['+14155552721']));
    await expect(svc.loadCampaign(other, campaign.id)).rejects.toMatchObject({ status: 404 });
  });
});
