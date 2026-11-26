import { q, q1 } from '../db/index.js';
import { emitToUser } from '../realtime.js';
import { logger } from '../logger.js';
import { campaignSettingsSchema, defaultCampaignSettings, isForwardTransition, retryDecision, TERMINAL, type CampaignSettings } from '../lib/rules.js';
import { getProvider, setStatusSink } from '../providers/telephony/index.js';
import type { StatusEvent } from '../providers/telephony/types.js';

export const safeSettings = (raw: unknown): CampaignSettings => {
  const r = campaignSettingsSchema.safeParse(raw ?? {});
  return r.success ? r.data : defaultCampaignSettings();
};

interface Update { status: string; durationSeconds?: number; failureReason?: string; metadata?: Record<string, unknown> }

/** Entry point for every provider status callback (real webhook or demo simulator). */
export async function applyStatusEvent(ev: StatusEvent) {
  const log = await q1('select * from call_logs where provider = $1 and provider_call_id = $2', [getProvider().name, ev.providerCallId]);
  if (!log) return { applied: false, reason: 'unknown call' };
  return applyToLog(log, { status: ev.status, durationSeconds: ev.durationSeconds, failureReason: ev.failureReason, metadata: ev.metadata });
}
setStatusSink(async (e) => { await applyStatusEvent(e); });

/** Applies a status change to a call log + its recipient, handling retries and campaign counters. */
export async function applyToLog(log: any, u: Update) {
  if (!isForwardTransition(log.status, u.status)) return { applied: false, reason: 'stale or duplicate status' };
  const now = new Date();
  const terminal = TERMINAL.has(u.status);
  let answeredAt: Date | null = log.answered_at;
  if (u.status === 'answered' && !answeredAt) answeredAt = now;
  let duration = u.durationSeconds ?? log.duration ?? 0;
  if (u.status === 'completed') {
    if (!answeredAt && duration > 0) answeredAt = new Date(now.getTime() - duration * 1000); // provider reported talk time
    if (!u.durationSeconds && answeredAt) duration = Math.max(0, Math.round((now.getTime() - new Date(answeredAt).getTime()) / 1000));
  }
  const updated = await q1(
    `update call_logs set status = $2, answered_at = $3, ended_at = case when $4::boolean then $5::timestamptz else ended_at end,
       duration = $6, failure_reason = coalesce($7, failure_reason), provider_metadata = provider_metadata || $8::jsonb
     where id = $1 returning *`,
    [log.id, u.status, answeredAt, terminal, now, duration, u.failureReason ?? null, JSON.stringify(u.metadata ?? {})],
  );

  if (log.campaign_recipient_id) {
    const rec = await q1(
      `select r.id, r.retry_count, c.id as campaign_id, c.status as campaign_status, c.settings
       from campaign_recipients r join campaigns c on c.id = r.campaign_id where r.id = $1`, [log.campaign_recipient_id]);
    if (rec) {
      if (terminal) {
        const s = safeSettings(rec.settings);
        const d = retryDecision({ status: u.status, retryCount: rec.retry_count, maxRetries: s.maxRetries, retryDelayMinutes: s.retryDelayMinutes, campaignStatus: rec.campaign_status });
        if (d.retry) {
          await q(`update campaign_recipients set status = 'pending', retry_count = retry_count + 1, next_retry_at = $2, updated_at = now() where id = $1`, [rec.id, d.nextRetryAt]);
        } else {
          await q(`update campaign_recipients set status = $2, next_retry_at = null, updated_at = now() where id = $1`, [rec.id, u.status]);
        }
      } else {
        await q(`update campaign_recipients set status = $2, updated_at = now() where id = $1 and status not in ('completed','no_answer','busy','failed','cancelled')`, [rec.id, u.status]);
      }
      await refreshCampaign(rec.campaign_id);
    }
  }
  emitToUser(log.user_id, 'call:update', { callId: log.id, campaignId: log.campaign_id, recipientId: log.campaign_recipient_id, status: u.status, isDemo: log.is_demo });
  logger.debug({ callId: log.id, status: u.status }, 'call status applied');
  return { applied: true, log: updated };
}

/** Recompute denormalised counters; complete the campaign when nothing is left to do. */
export async function refreshCampaign(campaignId: string) {
  let c = await q1(
    `update campaigns c set
       total_recipients = (select count(*) from campaign_recipients where campaign_id = c.id),
       completed_calls  = (select count(*) from campaign_recipients where campaign_id = c.id and status in ('completed','no_answer','busy','failed','cancelled')),
       answered_calls   = (select count(distinct campaign_recipient_id) from call_logs where campaign_id = c.id and answered_at is not null),
       failed_calls     = (select count(*) from campaign_recipients where campaign_id = c.id and status = 'failed'),
       updated_at = now()
     where c.id = $1 returning *`, [campaignId]);
  if (!c) return null;
  if (c.status === 'running') {
    const open = await q1(`select count(*)::int as n from campaign_recipients where campaign_id = $1 and status in ('pending','queued','initiated','ringing','answered')`, [campaignId]);
    if (open!.n === 0) {
      c = await q1(`update campaigns set status = 'completed', completed_at = now(), updated_at = now() where id = $1 and status = 'running' returning *`, [campaignId]) ?? c;
    }
  }
  emitToUser(c.user_id, 'campaign:update', { campaignId, status: c.status });
  return c;
}
