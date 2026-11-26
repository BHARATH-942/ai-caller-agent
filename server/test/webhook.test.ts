import { describe, expect, it } from 'vitest';
import { TwilioProvider, twilioSignature, TWILIO_STATUS_MAP } from '../src/providers/telephony/twilio.js';
import { buildTwiml } from '../src/lib/twiml.js';
import { splitSql } from '../src/db/index.js';

describe('webhook processing', () => {
  it('computes the documented Twilio signature (reference vector)', () => {
    // Reference vector from Twilio's security docs (also reproduced independently with openssl).
    const sig = twilioSignature('https://mycompany.com/myapp.php?foo=1&bar=2',
      { CallSid: 'CA1234567890ABCDE', Caller: '+14158675309', Digits: '1234', From: '+14158675309', To: '+18005551212' }, '12345');
    expect(sig).toBe('RSOYDt4T1cUTdK1PDd93/VVr8B8=');
  });
  it('maps provider statuses to ours', () => {
    expect(TWILIO_STATUS_MAP['in-progress']).toBe('answered');
    expect(TWILIO_STATUS_MAP['no-answer']).toBe('no_answer');
    expect(TWILIO_STATUS_MAP['canceled']).toBe('cancelled');
  });
  it('parses status callbacks and ignores unknown statuses', () => {
    const p = new TwilioProvider();
    const ev = p.parseStatusWebhook({ CallSid: 'CA1', CallStatus: 'completed', CallDuration: '12', SequenceNumber: '3' })!;
    expect(ev).toMatchObject({ providerCallId: 'CA1', status: 'completed', durationSeconds: 12, eventId: 'CA1:completed:3' });
    expect(p.parseStatusWebhook({ CallSid: 'CA1', CallStatus: 'weird' })).toBeNull();
    expect(p.parseStatusWebhook({ CallStatus: 'ringing' })).toBeNull();
  });
  it('rejects webhooks with a missing or wrong signature', () => {
    const p = new TwilioProvider();
    expect(p.verifyWebhook({ url: 'https://x/y', headers: {}, body: {} })).toBe(false);
    expect(p.verifyWebhook({ url: 'https://x/y', headers: { 'x-twilio-signature': 'bogus' }, body: {} })).toBe(false);
  });
  it('TwiML plays once, escapes content, never records or gathers', () => {
    const x = buildTwiml({ spokenText: 'Fish & <Chips>', language: 'en-IN' });
    expect(x).toContain('Fish &amp; &lt;Chips&gt;');
    expect(x).toContain('<Hangup/>');
    expect(x).not.toMatch(/Gather|Record|loop/);
    expect(buildTwiml({ audioUrl: 'https://h/a.mp3' })).toContain('<Play>https://h/a.mp3</Play>');
  });
  it('splits SQL identically with Windows CRLF line endings (regression)', () => {
    const sql = 'alter table a enable row level security;  -- comment\r\n\r\ncreate policy p on a for all using (true);\r\n';
    expect(splitSql(sql)).toHaveLength(2);
  });
  it('splits SQL with dollar-quoted function bodies', () => {
    expect(splitSql('create table a(x int);\ncreate function f() returns int as $$ begin return 1; end $$ language plpgsql;\nselect 1;')).toHaveLength(3);
  });
});
