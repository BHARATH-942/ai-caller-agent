import { describe, expect, it } from 'vitest';
import { campaignSettingsSchema, canDo, defaultCampaignSettings, dispatchBudget, estimateMinutes, isForwardTransition, isWithinCallWindow, launchProblems, retryDecision } from '../src/lib/rules.js';

describe('campaign rules', () => {
  it('has safe defaults and refuses unsafe/unlimited settings', () => {
    const d = defaultCampaignSettings();
    expect(d.callsPerMinute).toBeLessThanOrEqual(30);
    expect(campaignSettingsSchema.safeParse({ callsPerMinute: 100000 }).success).toBe(false);
    expect(campaignSettingsSchema.safeParse({ maxConcurrent: 500 }).success).toBe(false);
    expect(campaignSettingsSchema.safeParse({ maxRetries: 50 }).success).toBe(false);
    expect(campaignSettingsSchema.safeParse({ windowStart: '20:00', windowEnd: '09:00' }).success).toBe(false);
    expect(campaignSettingsSchema.safeParse({ timezone: 'Mars/Base' }).success).toBe(false);
  });
  it('blocks launch without consent, content, recipients or while kill switch is on', () => {
    const ok = { messageText: 'hi', recipients: 3, consentConfirmed: true, killSwitch: false };
    expect(launchProblems(ok)).toEqual([]);
    expect(launchProblems({ ...ok, consentConfirmed: false })).toHaveLength(1);
    expect(launchProblems({ ...ok, messageText: '', audioUrl: null })).toHaveLength(1);
    expect(launchProblems({ ...ok, recipients: 0 })).toHaveLength(1);
    expect(launchProblems({ ...ok, killSwitch: true })).toHaveLength(1);
    expect(launchProblems({ ...ok, recipients: 10_000_000 })).toHaveLength(1);
  });
  it('state machine: running campaigns cannot be edited or deleted', () => {
    expect(canDo('draft', 'edit')).toBe(true);
    expect(canDo('running', 'edit')).toBe(false);
    expect(canDo('running', 'delete')).toBe(false);
    expect(canDo('paused', 'resume')).toBe(true);
    expect(canDo('completed', 'start')).toBe(false);
    expect(canDo('cancelled', 'resume')).toBe(false);
  });
  it('calling window respects timezone', () => {
    const w = { windowStart: '09:00', windowEnd: '20:00', timezone: 'Asia/Kolkata' };
    expect(isWithinCallWindow(new Date('2026-01-01T06:00:00Z'), w)).toBe(true);  // 11:30 IST
    expect(isWithinCallWindow(new Date('2026-01-01T17:00:00Z'), w)).toBe(false); // 22:30 IST
    expect(isWithinCallWindow(new Date('2026-01-01T17:00:00Z'), { ...w, timezone: 'UTC' })).toBe(true);
  });
  it('retries only retryable outcomes within limits', () => {
    const base = { retryCount: 0, maxRetries: 2, retryDelayMinutes: 10, campaignStatus: 'running', now: new Date('2026-01-01T00:00:00Z') };
    expect(retryDecision({ ...base, status: 'busy' })).toEqual({ retry: true, nextRetryAt: new Date('2026-01-01T00:10:00Z') });
    expect(retryDecision({ ...base, status: 'completed' }).retry).toBe(false);
    expect(retryDecision({ ...base, status: 'no_answer', retryCount: 2 }).retry).toBe(false);
    expect(retryDecision({ ...base, status: 'failed', campaignStatus: 'cancelled' }).retry).toBe(false);
  });
  it('ignores stale / out-of-order status updates', () => {
    expect(isForwardTransition('ringing', 'answered')).toBe(true);
    expect(isForwardTransition('answered', 'ringing')).toBe(false);
    expect(isForwardTransition('completed', 'answered')).toBe(false);
    expect(isForwardTransition('initiated', 'failed')).toBe(true);
  });
  it('estimates remaining time', () => { expect(estimateMinutes(60, 10, 5)).toBe(6); });
});

describe('queue: dispatch budget', () => {
  const o = { maxConcurrent: 3, active: 0, callsPerMinute: 10, delaySeconds: 0, recentDispatches: [] as number[], now: 1_000_000 };
  it('never exceeds concurrency', () => {
    expect(dispatchBudget(o)).toBe(3);
    expect(dispatchBudget({ ...o, active: 2 })).toBe(1);
    expect(dispatchBudget({ ...o, active: 3 })).toBe(0);
  });
  it('enforces calls-per-minute over a sliding window', () => {
    const recent = Array.from({ length: 9 }, (_, i) => o.now - 5000 - i);
    expect(dispatchBudget({ ...o, maxConcurrent: 50, recentDispatches: recent })).toBe(1);
    expect(dispatchBudget({ ...o, maxConcurrent: 50, recentDispatches: [...recent, o.now - 1] })).toBe(0);
    expect(dispatchBudget({ ...o, maxConcurrent: 50, recentDispatches: recent.map((t) => t - 70_000) })).toBe(10);
  });
  it('honours delay between calls (one at a time)', () => {
    expect(dispatchBudget({ ...o, delaySeconds: 5, recentDispatches: [o.now - 2000] })).toBe(0);
    expect(dispatchBudget({ ...o, delaySeconds: 5, recentDispatches: [o.now - 6000] })).toBe(1);
  });
});
