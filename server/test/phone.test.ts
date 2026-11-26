import { describe, expect, it } from 'vitest';
import { normalizePhone, parsePhoneText, parseRecipientsCsv } from '../src/lib/phone.js';

describe('phone validation', () => {
  it('defaults to India and normalises to E.164', () => {
    expect(normalizePhone('98765 43210')).toEqual({ ok: true, e164: '+919876543210' });
    expect(normalizePhone('+91 98765-43210')).toEqual({ ok: true, e164: '+919876543210' });
  });
  it('supports international numbers', () => {
    expect(normalizePhone('+14155552671')).toEqual({ ok: true, e164: '+14155552671' });
    expect(normalizePhone('+442071838750')).toEqual({ ok: true, e164: '+442071838750' });
  });
  it('rejects junk', () => {
    expect(normalizePhone('').ok).toBe(false);
    expect(normalizePhone('abc123').ok).toBe(false);
    expect(normalizePhone('12345').ok).toBe(false);
    expect(normalizePhone('+91 00000 00000').ok).toBe(false);
  });
  it('parses pasted lists, flags invalid and removes duplicates', () => {
    const r = parsePhoneText('9876543210\n+919876543210\nnope\n8123456789');
    expect(r.valid.map((v) => v.phone)).toEqual(['+919876543210', '+918123456789']);
    expect(r.duplicates).toBe(1);
    expect(r.invalid).toHaveLength(1);
  });
  it('parses CSV: phone-only, with header+names, and header-less name,phone', () => {
    expect(parseRecipientsCsv('phone\n+919876543210\n+919876543211').valid).toHaveLength(2);
    const named = parseRecipientsCsv('Name,Mobile\nAsha,9876543210\nRavi,8123456789');
    expect(named.valid.map((v) => v.name)).toEqual(['Asha', 'Ravi']);
    const bare = parseRecipientsCsv('Asha,9876543210\nRavi,8123456789');
    expect(bare.valid).toHaveLength(2);
    expect(bare.valid[0].name).toBe('Asha');
  });
});
