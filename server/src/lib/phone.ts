import { parsePhoneNumberFromString, type CountryCode } from 'libphonenumber-js';
import { parse as parseCsv } from 'csv-parse/sync';

export type PhoneResult = { ok: true; e164: string } | { ok: false; reason: string };

/** Normalise any user-typed number to E.164. Default country India (+91). */
export function normalizePhone(raw: string, defaultCountry: CountryCode = 'IN'): PhoneResult {
  const cleaned = String(raw ?? '').trim().replace(/[\s\-().]/g, '');
  if (!cleaned) return { ok: false, reason: 'Empty' };
  if (!/^\+?\d{6,16}$/.test(cleaned)) return { ok: false, reason: 'Contains invalid characters' };
  const p = parsePhoneNumberFromString(cleaned, cleaned.startsWith('+') ? undefined : defaultCountry);
  if (!p) return { ok: false, reason: 'Not a recognisable phone number' };
  if (!p.isValid()) return { ok: false, reason: 'Invalid number for its country' };
  return { ok: true, e164: p.number };
}

export interface RecipientInput { phone: string; name?: string }
export interface ParsedList {
  valid: { phone: string; name?: string; raw: string }[];
  invalid: { raw: string; reason: string }[];
  duplicates: number;
}

/** Validate + de-duplicate a list of recipients. */
export function validateRecipients(items: RecipientInput[], defaultCountry: CountryCode = 'IN'): ParsedList {
  const seen = new Set<string>();
  const out: ParsedList = { valid: [], invalid: [], duplicates: 0 };
  for (const it of items) {
    const r = normalizePhone(it.phone, defaultCountry);
    if (!r.ok) { out.invalid.push({ raw: it.phone, reason: r.reason }); continue; }
    if (seen.has(r.e164)) { out.duplicates++; continue; }
    seen.add(r.e164);
    out.valid.push({ phone: r.e164, name: it.name?.trim() || undefined, raw: it.phone });
  }
  return out;
}

/** One number per line (or comma/semicolon separated). */
export function parsePhoneText(text: string, defaultCountry: CountryCode = 'IN'): ParsedList {
  const items = text.split(/[\n,;]+/).map((s) => s.trim()).filter(Boolean).map((phone) => ({ phone }));
  return validateRecipients(items, defaultCountry);
}

/**
 * CSV with or without a header. Recognised headers: phone/mobile/number/contact (+ name).
 * Without a header, a 1-column file is phones; a 2-column file is "name,phone" or "phone,name"
 * (auto-detected by which column looks like a number).
 */
export function parseRecipientsCsv(content: string, defaultCountry: CountryCode = 'IN'): ParsedList {
  const rows: string[][] = parseCsv(content.replace(/^﻿/, ''), { skip_empty_lines: true, relax_column_count: true, trim: true });
  if (!rows.length) return { valid: [], invalid: [], duplicates: 0 };
  const looksPhone = (s = '') => /^\+?[\d\s\-().]{6,}$/.test(s);
  const head = rows[0].map((h) => h.toLowerCase());
  const pi = head.findIndex((h) => /^(phone|mobile|number|contact|phone.?number|mobile.?number|tel)$/.test(h));
  const ni = head.findIndex((h) => /^(name|full.?name|contact.?name)$/.test(h));
  let items: RecipientInput[];
  if (pi >= 0) {
    items = rows.slice(1).map((r) => ({ phone: r[pi] ?? '', name: ni >= 0 ? r[ni] : undefined }));
  } else {
    const hasHeader = !rows[0].some(looksPhone);
    const body = hasHeader ? rows.slice(1) : rows;
    items = body.map((r) => {
      const idx = r.findIndex(looksPhone);
      const i = idx >= 0 ? idx : 0;
      const name = r.find((_, j) => j !== i);
      return { phone: r[i] ?? '', name };
    });
  }
  return validateRecipients(items, defaultCountry);
}
