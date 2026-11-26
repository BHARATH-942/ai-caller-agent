import { z } from 'zod';
import { config } from '../config.js';

export const CALL_STATUSES = ['pending', 'queued', 'initiated', 'ringing', 'answered', 'completed', 'no_answer', 'busy', 'failed', 'cancelled'] as const;
export type CallStatus = (typeof CALL_STATUSES)[number];
export const TERMINAL: ReadonlySet<string> = new Set(['completed', 'no_answer', 'busy', 'failed', 'cancelled']);
export const RETRYABLE: ReadonlySet<string> = new Set(['no_answer', 'busy', 'failed']);
export const IN_FLIGHT: ReadonlySet<string> = new Set(['queued', 'initiated', 'ringing', 'answered']);
const RANK: Record<string, number> = { pending: 0, queued: 1, initiated: 2, ringing: 3, answered: 4 };

/** True if moving from `from` to `to` is a forward step (stale/out-of-order webhooks are ignored). */
export function isForwardTransition(from: string, to: string): boolean {
  if (TERMINAL.has(from)) return false;
  if (TERMINAL.has(to)) return true;
  return (RANK[to] ?? -1) > (RANK[from] ?? -1);
}

// ---- Safety limits ---------------------------------------------------------
export const hardLimits = () => ({
  maxRecipients: config.HARD_MAX_RECIPIENTS,
  maxCallsPerMinute: config.HARD_MAX_CALLS_PER_MINUTE,
  maxConcurrent: config.HARD_MAX_CONCURRENT,
});

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:MM (24h)');

/** Campaign call settings. Every field is clamped to server-side hard ceilings; "unlimited" is impossible. */
export const campaignSettingsSchema = z.object({
  senderName: z.string().trim().min(2, 'Sender identity is required').max(80).default('the organizers'),
  callsPerMinute: z.coerce.number().int().min(1).max(hardLimits().maxCallsPerMinute).default(10),
  maxConcurrent: z.coerce.number().int().min(1).max(hardLimits().maxConcurrent).default(2),
  delaySeconds: z.coerce.number().int().min(0).max(300).default(3),
  maxRetries: z.coerce.number().int().min(0).max(3).default(1),
  retryDelayMinutes: z.coerce.number().int().min(1).max(1440).default(15),
  timeoutSeconds: z.coerce.number().int().min(15).max(60).default(30),
  windowStart: hhmm.default('09:00'),
  windowEnd: hhmm.default('20:00'),
  timezone: z.string().default('Asia/Kolkata'),
  cooldownMinutes: z.coerce.number().int().min(5).max(10080).default(60),
  voiceRate: z.coerce.number().min(0.5).max(1.5).default(1),
  voicePitch: z.coerce.number().min(0).max(100).default(50),
}).refine((s) => s.windowStart < s.windowEnd, { message: 'Calling window end must be after start', path: ['windowEnd'] })
  .refine((s) => { try { new Intl.DateTimeFormat('en', { timeZone: s.timezone }); return true; } catch { return false; } }, { message: 'Unknown timezone', path: ['timezone'] });
export type CampaignSettings = z.infer<typeof campaignSettingsSchema>;
export const defaultCampaignSettings = (): CampaignSettings => campaignSettingsSchema.parse({});

/** Local HH:MM in a timezone. */
export function localHHMM(now: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(now);
  const g = (t: string) => parts.find((p) => p.type === t)!.value;
  return `${g('hour')}:${g('minute')}`;
}
export function isWithinCallWindow(now: Date, s: Pick<CampaignSettings, 'windowStart' | 'windowEnd' | 'timezone'>): boolean {
  const t = localHHMM(now, s.timezone);
  return t >= s.windowStart && t < s.windowEnd;
}

// ---- Campaign state machine ------------------------------------------------
export type CampaignStatus = 'draft' | 'scheduled' | 'queued' | 'running' | 'paused' | 'completed' | 'cancelled';
export type CampaignAction = 'start' | 'pause' | 'resume' | 'cancel' | 'edit' | 'delete';
const ALLOWED: Record<CampaignAction, CampaignStatus[]> = {
  start: ['draft'],
  pause: ['running', 'queued', 'scheduled'],
  resume: ['paused'],
  cancel: ['running', 'queued', 'scheduled', 'paused'],
  edit: ['draft'], // a running queue can never be edited
  delete: ['draft', 'completed', 'cancelled'],
};
export const canDo = (status: CampaignStatus, action: CampaignAction) => ALLOWED[action].includes(status);

export interface LaunchCheck { messageText?: string | null; audioUrl?: string | null; recipients: number; consentConfirmed: boolean; killSwitch: boolean }
/** Returns a list of human-readable blockers; empty = OK to launch. */
export function launchProblems(c: LaunchCheck): string[] {
  const p: string[] = [];
  if (!c.consentConfirmed) p.push('You must confirm that every recipient has consented to receive these calls.');
  if (c.killSwitch) p.push('The kill switch is active. Disable it in Settings before launching.');
  if (!c.messageText?.trim() && !c.audioUrl) p.push('Add an announcement (text or an audio file).');
  if (c.recipients < 1) p.push('No eligible recipients (opted-out and duplicate numbers are removed).');
  if (c.recipients > hardLimits().maxRecipients) p.push(`A campaign can have at most ${hardLimits().maxRecipients} recipients.`);
  return p;
}

// ---- Retry + dispatch budget ----------------------------------------------
export function retryDecision(o: { status: string; retryCount: number; maxRetries: number; retryDelayMinutes: number; campaignStatus: string; now?: Date }):
  { retry: false } | { retry: true; nextRetryAt: Date } {
  if (!RETRYABLE.has(o.status) || o.retryCount >= o.maxRetries) return { retry: false };
  if (o.campaignStatus === 'cancelled' || o.campaignStatus === 'completed') return { retry: false };
  return { retry: true, nextRetryAt: new Date((o.now ?? new Date()).getTime() + o.retryDelayMinutes * 60_000) };
}

/**
 * How many NEW calls may be placed right now. Pure function: enforces concurrency,
 * calls-per-minute (sliding 60 s window) and the minimum delay between calls.
 */
export function dispatchBudget(o: { maxConcurrent: number; active: number; callsPerMinute: number; delaySeconds: number; recentDispatches: number[]; now: number }): number {
  const inLastMinute = o.recentDispatches.filter((t) => o.now - t < 60_000);
  const byConcurrency = o.maxConcurrent - o.active;
  const byRate = o.callsPerMinute - inLastMinute.length;
  let n = Math.min(byConcurrency, byRate);
  if (o.delaySeconds > 0) {
    const last = Math.max(0, ...inLastMinute, ...o.recentDispatches);
    if (o.now - last < o.delaySeconds * 1000) return 0;
    n = Math.min(n, 1); // with a delay configured, at most one call per tick
  }
  return Math.max(0, n);
}

export function estimateMinutes(remaining: number, callsPerMinute: number, maxConcurrent: number, avgCallSeconds = 25): number {
  const byRate = remaining / callsPerMinute;
  const byConc = (remaining * avgCallSeconds) / 60 / maxConcurrent;
  return Math.ceil(Math.max(byRate, byConc));
}
