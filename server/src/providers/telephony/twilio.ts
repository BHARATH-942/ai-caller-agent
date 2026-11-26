import crypto from 'node:crypto';
import { config } from '../../config.js';
import type { CallStatus } from '../../lib/rules.js';
import type { PlaceCallInput, PlaceCallResult, StatusEvent, TelephonyProvider } from './types.js';

/**
 * Twilio Programmable Voice via its documented REST API:
 *   POST /2010-04-01/Accounts/{Sid}/Calls.json  (To, From, Url, StatusCallback, StatusCallbackEvent, Timeout)
 *   POST /2010-04-01/Accounts/{Sid}/Calls/{CallSid}.json  (Status=canceled|completed)
 *   GET  /2010-04-01/Accounts/{Sid}/Balance.json
 * Webhooks are verified with X-Twilio-Signature (HMAC-SHA1 over URL + sorted POST params, keyed by the Auth Token).
 * NOTE: Twilio is a paid service with a trial that restricts calls to verified numbers —
 * check https://www.twilio.com/docs/usage/tutorials/how-to-use-your-free-trial-account for current terms.
 */
const BASE = 'https://api.twilio.com/2010-04-01';

export const TWILIO_STATUS_MAP: Record<string, CallStatus> = {
  queued: 'initiated', initiated: 'initiated', ringing: 'ringing', 'in-progress': 'answered',
  completed: 'completed', busy: 'busy', 'no-answer': 'no_answer', failed: 'failed', canceled: 'cancelled',
};

export function twilioSignature(url: string, params: Record<string, any>, authToken: string): string {
  const data = Object.keys(params).sort().reduce((acc, k) => acc + k + params[k], url);
  return crypto.createHmac('sha1', authToken).update(Buffer.from(data, 'utf-8')).digest('base64');
}

export class TwilioProvider implements TelephonyProvider {
  readonly name = 'twilio';
  readonly isDemo = false;
  private sid = config.TELEPHONY_ACCOUNT_ID;
  private token = config.TELEPHONY_API_SECRET;
  private from = config.TELEPHONY_FROM_NUMBER;

  isConfigured() { return !!(this.sid && this.token && this.from && config.PUBLIC_BASE_URL); }
  private auth() { return 'Basic ' + Buffer.from(`${this.sid}:${this.token}`).toString('base64'); }

  private async call(path: string, init: RequestInit = {}) {
    const res = await fetch(`${BASE}/Accounts/${this.sid}${path}`, { ...init, headers: { Authorization: this.auth(), ...(init.headers as any) }, signal: AbortSignal.timeout(15_000) });
    const text = await res.text();
    let json: any = {};
    try { json = JSON.parse(text); } catch { /* non-JSON */ }
    if (!res.ok) throw new Error(`Twilio ${res.status}: ${json.message ?? text.slice(0, 200)}`);
    return json;
  }

  async placeCall(i: PlaceCallInput): Promise<PlaceCallResult> {
    if (!this.isConfigured()) throw new Error('Twilio is not fully configured (account SID, auth token, from number, PUBLIC_BASE_URL).');
    const body = new URLSearchParams({
      To: i.to,
      From: this.from, // always the account's own number — no caller-ID manipulation
      Url: `${config.PUBLIC_BASE_URL}/api/webhooks/twiml/${i.callId}`,
      Method: 'POST',
      StatusCallback: `${config.PUBLIC_BASE_URL}/api/webhooks/telephony`,
      StatusCallbackMethod: 'POST',
      Timeout: String(i.timeoutSeconds),
    });
    for (const ev of ['initiated', 'ringing', 'answered', 'completed']) body.append('StatusCallbackEvent', ev);
    const j = await this.call('/Calls.json', { method: 'POST', body, headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
    return { providerCallId: j.sid, metadata: { status: j.status, price: j.price ?? null } };
  }

  async cancelCall(sid: string) {
    // "canceled" works for queued/ringing; "completed" hangs up an in-progress call.
    for (const status of ['canceled', 'completed']) {
      try { await this.call(`/Calls/${sid}.json`, { method: 'POST', body: new URLSearchParams({ Status: status }), headers: { 'Content-Type': 'application/x-www-form-urlencoded' } }); return; } catch { /* try next */ }
    }
  }

  async getBalance() {
    if (!this.sid || !this.token) return null;
    try { const j = await this.call('/Balance.json'); return { balance: String(j.balance), currency: String(j.currency) }; } catch { return null; }
  }

  async testConnection() {
    if (!this.sid || !this.token) return { ok: false, message: 'Account SID / Auth token are not set.' };
    try {
      const j = await this.call('.json');
      const missing = [!this.from && 'TELEPHONY_FROM_NUMBER', !config.PUBLIC_BASE_URL && 'PUBLIC_BASE_URL'].filter(Boolean);
      return { ok: missing.length === 0, message: missing.length ? `Connected (${j.status}), but missing: ${missing.join(', ')}` : `Connected to Twilio account (${j.status}${j.type ? ', ' + j.type : ''}).` };
    } catch (e: any) { return { ok: false, message: e.message }; }
  }

  verifyWebhook(req: { url: string; headers: Record<string, any>; body: Record<string, any> }) {
    const sig = String(req.headers['x-twilio-signature'] ?? '');
    if (!sig || !this.token) return false;
    const expected = twilioSignature(req.url, req.body, this.token);
    const a = Buffer.from(sig), b = Buffer.from(expected);
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  }

  parseStatusWebhook(b: Record<string, any>): StatusEvent | null {
    const status = TWILIO_STATUS_MAP[String(b.CallStatus ?? '')];
    if (!b.CallSid || !status) return null;
    const failed = status === 'failed' || status === 'busy' || status === 'no_answer';
    return {
      providerCallId: String(b.CallSid),
      status,
      durationSeconds: b.CallDuration !== undefined ? Number(b.CallDuration) : undefined,
      failureReason: failed ? (b.ErrorMessage || b.SipResponseCode ? `SIP ${b.SipResponseCode ?? ''} ${b.ErrorMessage ?? ''}`.trim() : status.replace('_', ' ')) : undefined,
      eventId: `${b.CallSid}:${b.CallStatus}:${b.SequenceNumber ?? ''}`,
      metadata: { sequence: b.SequenceNumber ?? null, answeredBy: b.AnsweredBy ?? null },
    };
  }
}
