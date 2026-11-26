import { Router } from 'express';
import { z } from 'zod';
import { q, q1 } from '../db/index.js';
import { AppError, conflict, notFound, parse } from '../lib/errors.js';
import { like, pageParams, str } from '../lib/http.js';
import { normalizePhone, parseRecipientsCsv } from '../lib/phone.js';

export const contactsRouter = Router();
const clean = (s: string) => s.replace(/[\u0000-\u001F<>]/g, '').trim();
const contactInput = z.object({
  name: z.string().max(120).transform(clean).default(''),
  phone: z.string().max(40),
  email: z.union([z.email().max(200), z.literal('')]).nullish().transform((v) => v || null),
  groupName: z.string().max(60).transform(clean).nullish().transform((v) => v || null),
  tags: z.array(z.string().max(30).transform(clean)).max(20).default([]),
  consentStatus: z.enum(['granted', 'pending', 'opted_out']).default('granted'),
  consentSource: z.string().max(120).transform(clean).nullish().transform((v) => v || null),
  notes: z.string().max(500).transform(clean).nullish().transform((v) => v || null),
});

async function syncOptOut(userId: string, phone: string, status: string, source: string | null) {
  if (status === 'opted_out') await q(`insert into opt_outs (user_id, phone, source) values ($1,$2,$3) on conflict (user_id, phone) do nothing`, [userId, phone, source ?? 'contact']);
  else await q('delete from opt_outs where user_id = $1 and phone = $2', [userId, phone]);
}

contactsRouter.get('/groups', async (req, res) => {
  res.json({ data: await q(`select coalesce(group_name, '') as name, count(*)::int as count from contacts where user_id = $1 group by 1 order by 1`, [req.user!.id]) });
});

contactsRouter.get('/', async (req, res) => {
  const p = pageParams(req, ['created_at', 'name', 'phone', 'group_name', 'consent_status'], 'created_at');
  const where = ['user_id = $1']; const params: unknown[] = [req.user!.id];
  const search = str(req.query.search), group = str(req.query.group), consent = str(req.query.consent), tag = str(req.query.tag);
  if (search) { params.push(like(search)); where.push(`(name ilike $${params.length} or phone ilike $${params.length} or email ilike $${params.length})`); }
  if (group) { params.push(group); where.push(`group_name = $${params.length}`); }
  if (consent) { params.push(consent); where.push(`consent_status = $${params.length}`); }
  if (tag) { params.push(tag); where.push(`$${params.length} = any(tags)`); }
  const w = where.join(' and ');
  const total = (await q1(`select count(*)::int n from contacts where ${w}`, params))!.n;
  const data = await q(`select * from contacts where ${w} order by ${p.sort} ${p.dir}, id limit ${p.pageSize} offset ${p.offset}`, params);
  res.json({ data, page: p.page, pageSize: p.pageSize, total });
});

contactsRouter.post('/', async (req, res) => {
  const i = parse(contactInput, req.body);
  const ph = normalizePhone(i.phone);
  if (!ph.ok) throw new AppError(400, 'validation_error', `Phone: ${ph.reason}`);
  const exists = await q1('select 1 from contacts where user_id = $1 and phone = $2', [req.user!.id, ph.e164]);
  if (exists) throw conflict('A contact with this number already exists.');
  const c = await q1(
    `insert into contacts (user_id, name, phone, email, group_name, tags, consent_status, consent_timestamp, consent_source, notes)
     values ($1,$2,$3,$4,$5,$6::text[],$7, case when $7 = 'granted' then now() end,$8,$9) returning *`,
    [req.user!.id, i.name, ph.e164, i.email, i.groupName, i.tags, i.consentStatus, i.consentSource, i.notes]);
  await syncOptOut(req.user!.id, ph.e164, i.consentStatus, i.consentSource);
  res.status(201).json(c);
});

contactsRouter.put('/:id', async (req, res) => {
  const id = parse(z.uuid(), req.params.id);
  const i = parse(contactInput, req.body);
  const ph = normalizePhone(i.phone);
  if (!ph.ok) throw new AppError(400, 'validation_error', `Phone: ${ph.reason}`);
  const prev = await q1('select * from contacts where id = $1 and user_id = $2', [id, req.user!.id]);
  if (!prev) throw notFound('Contact not found');
  const dup = await q1('select 1 from contacts where user_id = $1 and phone = $2 and id <> $3', [req.user!.id, ph.e164, id]);
  if (dup) throw conflict('Another contact already uses this number.');
  const c = await q1(
    `update contacts set name=$3, phone=$4, email=$5, group_name=$6, tags=$7::text[], consent_status=$8,
       consent_timestamp = case when $8 = 'granted' and consent_status <> 'granted' then now() else consent_timestamp end,
       consent_source=$9, notes=$10, updated_at=now() where id=$1 and user_id=$2 returning *`,
    [id, req.user!.id, i.name, ph.e164, i.email, i.groupName, i.tags, i.consentStatus, i.consentSource, i.notes]);
  if (prev.phone !== ph.e164) await q('delete from opt_outs where user_id = $1 and phone = $2', [req.user!.id, prev.phone]);
  await syncOptOut(req.user!.id, ph.e164, i.consentStatus, i.consentSource);
  res.json(c);
});

contactsRouter.delete('/:id', async (req, res) => {
  const rows = await q('delete from contacts where id = $1 and user_id = $2 returning id', [parse(z.uuid(), req.params.id), req.user!.id]);
  if (!rows.length) throw notFound('Contact not found');
  res.status(204).end();
});

/** CSV import. The caller must attest consent; imported contacts are recorded with that source + timestamp. */
contactsRouter.post('/import', async (req, res) => {
  const b = parse(z.object({
    csv: z.string().max(2_000_000), groupName: z.string().max(60).transform(clean).nullish(),
    consentConfirmed: z.literal(true, { error: 'You must confirm these contacts consented to be called.' }),
    consentSource: z.string().max(120).transform(clean).default('CSV import'),
  }), req.body);
  const list = parseRecipientsCsv(b.csv);
  let added = 0, skipped = 0;
  const optedOut = new Set((await q<{ phone: string }>('select phone from opt_outs where user_id = $1', [req.user!.id])).map((r) => r.phone));
  for (const v of list.valid) {
    if (optedOut.has(v.phone)) { skipped++; continue; }
    const r = await q(`insert into contacts (user_id, name, phone, group_name, consent_status, consent_timestamp, consent_source)
                       values ($1,$2,$3,$4,'granted',now(),$5) on conflict (user_id, phone) do nothing returning id`,
      [req.user!.id, v.name ?? '', v.phone, b.groupName || null, b.consentSource]);
    r.length ? added++ : skipped++;
  }
  res.json({ added, skipped: skipped + list.duplicates, invalid: list.invalid });
});
