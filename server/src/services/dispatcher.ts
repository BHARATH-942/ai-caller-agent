import { q, q1 } from '../db/index.js';
import { logger } from '../logger.js';
import { dispatchBudget, isWithinCallWindow } from '../lib/rules.js';
import { getProvider } from '../providers/telephony/index.js';
import { applyToLog, refreshCampaign, safeSettings } from './callEvents.js';
import { config } from '../config.js';

/**
 * DB-backed queue + rate-limited dispatcher. State lives in Postgres (campaign_recipients), so a restart
 * loses nothing: pending rows are simply picked up again. One tick per second:
 *   promote due scheduled campaigns → per running campaign: kill-switch, calling window, budget
 *   (concurrency / calls-per-minute / delay) → claim rows atomically → place calls → watchdog stale calls.
 * Calls are only ever initiated here, server-side.
 */
const recent = new Map<string, number[]>(); // campaignId -> dispatch timestamps (ms)
let timer: NodeJS.Timeout | null = null;
let busy = false;

export function startDispatcher() {
  if (timer || config.DISABLE_DISPATCHER) return;
  timer = setInterval(() => { if (!busy) { busy = true; tick().catch((e) => logger.error({ err: e.message }, 'dispatcher tick failed')).finally(() => { busy = false; }); } }, config.DISPATCH_TICK_MS);
  logger.info({ tickMs: config.DISPATCH_TICK_MS }, 'dispatcher started');
}
export const stopDispatcher = () => { if (timer) clearInterval(timer); timer = null; };

export async function tick() {
  await q(`update campaigns set status = 'running', started_at = coalesce(started_at, now()), updated_at = now()
           where status = 'scheduled' and scheduled_at <= now()
             and not exists (select 1 from profiles p where p.user_id = campaigns.user_id and p.kill_switch)`);
  const running = await q(`select c.*, p.kill_switch from campaigns c join profiles p on p.user_id = c.user_id where c.status = 'running'`);
  for (const c of running) {
    try { await processCampaign(c); } catch (e: any) { logger.error({ campaign: c.id, err: e.message }, 'campaign processing failed'); }
  }
  await watchdog();
}

async function processCampaign(c: any) {
  if (c.kill_switch) { await q(`update campaigns set status = 'paused' where id = $1`, [c.id]); await refreshCampaign(c.id); return; }
  const s = safeSettings(c.settings);
  const counts = await q1(
    `select count(*) filter (where status in ('queued','initiated','ringing','answered'))::int as active,
            count(*) filter (where status = 'pending')::int as pending
     from campaign_recipients where campaign_id = $1`, [c.id]);
  if (counts!.active === 0 && counts!.pending === 0) { await refreshCampaign(c.id); return; }
  if (!isWithinCallWindow(new Date(), s)) return; // waits; resumes automatically when the window opens

  const now = Date.now();
  const list = (recent.get(c.id) ?? []).filter((t) => now - t < 60_000);
  recent.set(c.id, list);
  const n = dispatchBudget({ maxConcurrent: s.maxConcurrent, active: counts!.active, callsPerMinute: s.callsPerMinute, delaySeconds: s.delaySeconds, recentDispatches: list, now });
  if (n <= 0) return;
  const rows = await q(
    `select * from campaign_recipients where campaign_id = $1 and status = 'pending' and (next_retry_at is null or next_retry_at <= now())
     order by next_retry_at nulls first, created_at limit $2`, [c.id, n]);
  for (const r of rows) {
    if (await placeOne(c, r, s)) list.push(Date.now());
  }
}

async function placeOne(c: any, r: any, s: ReturnType<typeof safeSettings>): Promise<boolean> {
  const claimed = await q1(`update campaign_recipients set status = 'queued', last_attempt_at = now(), updated_at = now() where id = $1 and status = 'pending' returning *`, [r.id]);
  if (!claimed) return false; // someone else (pause/cancel) changed it
  const provider = getProvider();
  const log = await q1(
    `insert into call_logs (user_id, campaign_id, campaign_recipient_id, phone, provider, is_demo, retry_count, status, started_at)
     values ($1,$2,$3,$4,$5,$6,$7,'queued', now()) returning *`,
    [c.user_id, c.id, r.id, r.phone, provider.name, provider.isDemo, r.retry_count]);
  try {
    const res = await provider.placeCall({ callId: log.id, to: r.phone, timeoutSeconds: s.timeoutSeconds });
    await q(`update call_logs set provider_call_id = $2, status = 'initiated', provider_metadata = $3 where id = $1`, [log.id, res.providerCallId, JSON.stringify(res.metadata ?? {})]);
    await q(`update campaign_recipients set status = 'initiated', updated_at = now() where id = $1 and status = 'queued'`, [r.id]);
    await refreshCampaign(c.id);
    return true;
  } catch (e: any) {
    logger.warn({ campaign: c.id, err: e.message }, 'placeCall failed');
    await applyToLog(log, { status: 'failed', failureReason: String(e.message).slice(0, 200) });
    return true; // still counts against the rate budget
  }
}

/** Calls whose provider never reported a final status are closed so campaigns can't hang forever. */
async function watchdog() {
  const stale = await q(`select * from call_logs where status in ('queued','initiated','ringing','answered') and created_at < now() - interval '5 minutes' limit 50`);
  for (const log of stale) {
    if (log.provider_call_id) await getProvider().cancelCall(log.provider_call_id).catch(() => {});
    await applyToLog(log, { status: 'failed', failureReason: 'Timed out waiting for provider status' });
  }
}
