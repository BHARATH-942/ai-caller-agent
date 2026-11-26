import { q, q1 } from '../db/index.js';
import { defaultCampaignSettings } from '../lib/rules.js';
import { refreshCampaign } from './callEvents.js';

const MARK = 'DEMO SAMPLE DATA';
// +1 212 555 01xx is the reserved *fictional* range — safe even if someone later switches to a real provider.
const phone = (i: number) => `+12125550${100 + (i % 100)}`;
const NAMES = ['Aarav', 'Diya', 'Kabir', 'Meera', 'Rohan', 'Ananya', 'Vihaan', 'Isha', 'Arjun', 'Saanvi', 'Reyansh', 'Kiara'];
const rnd = (a: number, b: number) => a + Math.floor(Math.random() * (b - a + 1));

/** Sample contacts, campaigns and call history, all clearly flagged DEMO. Never dials anything. */
export async function seedDemoData(userId: string) {
  if (await q1('select 1 from campaigns where user_id = $1 and description = $2', [userId, MARK])) return { seeded: false };
  const groups = ['College friends', 'Event attendees', 'Club members'];
  for (let i = 0; i < NAMES.length; i++) {
    await q(`insert into contacts (user_id, name, phone, group_name, tags, consent_status, consent_timestamp, consent_source, notes)
             values ($1,$2,$3,$4,$5::text[],'granted', now(), 'DEMO sample', 'Fictional demo contact') on conflict (user_id, phone) do nothing`,
      [userId, NAMES[i], phone(i), groups[i % 3], i % 2 ? ['vip'] : []]);
  }
  const defs = [
    { name: 'Saturday Party Invite', category: 'Party', msg: 'We are having a party this Saturday at 6 PM. You are invited. We hope to see you there. Thank you!', days: 2, n: 24 },
    { name: 'College Fest Reminder', category: 'College', msg: 'Reminder: the annual college fest begins tomorrow at 9 AM in the main auditorium.', days: 6, n: 30 },
    { name: 'Club Meeting Notice', category: 'Reminder', msg: 'The club meeting has moved to Friday at 5 PM in Room 204.', days: 11, n: 18 },
  ];
  for (const d of defs) {
    const started = new Date(Date.now() - d.days * 86_400_000);
    const c = await q1(
      `insert into campaigns (user_id, name, description, category, message_text, voice, language, status, settings, is_demo, consent_confirmed_at, started_at, completed_at, created_at)
       values ($1,$2,$3,$4,$5,'en-us+f3','en','completed',$6,true,$7,$7,$8,$7) returning id`,
      [userId, d.name, MARK, d.category, d.msg, JSON.stringify(defaultCampaignSettings()), started, new Date(started.getTime() + 3_600_000)]);
    for (let i = 0; i < d.n; i++) {
      const r = Math.random();
      const status = r < 0.64 ? 'completed' : r < 0.78 ? 'no_answer' : r < 0.9 ? 'busy' : 'failed';
      const dur = status === 'completed' ? rnd(6, 22) : 0;
      const at = new Date(started.getTime() + i * 60_000 * rnd(1, 3));
      const rec = await q1(`insert into campaign_recipients (campaign_id, name, phone, status, last_attempt_at) values ($1,$2,$3,$4,$5) returning id`, [c.id, NAMES[i % NAMES.length], phone(i + d.days * 7), status, at]);
      await q(
        `insert into call_logs (user_id, campaign_id, campaign_recipient_id, phone, provider, provider_call_id, status, is_demo, duration, started_at, answered_at, ended_at, failure_reason, created_at)
         values ($1,$2,$3,$4,'demo',$5,$6,true,$7,$8,$9,$10,$11,$8)`,
        [userId, c.id, rec.id, phone(i + d.days * 7), `demo_seed_${c.id.slice(0, 8)}_${i}`, status, dur, at, status === 'completed' ? new Date(at.getTime() + 4000) : null,
          new Date(at.getTime() + 5000 + dur * 1000), status === 'failed' ? 'Simulated carrier failure' : status === 'busy' ? 'Line busy (simulated)' : status === 'no_answer' ? 'No answer (simulated)' : null]);
    }
    await refreshCampaign(c.id);
  }
  return { seeded: true };
}
