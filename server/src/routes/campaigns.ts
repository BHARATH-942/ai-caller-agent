import { Router } from 'express';
import { z } from 'zod';
import rateLimit from 'express-rate-limit';
import { q, q1 } from '../db/index.js';
import { parse } from '../lib/errors.js';
import { like, pageParams, str } from '../lib/http.js';
import * as svc from '../services/campaigns.js';
import { parsePhoneText, parseRecipientsCsv } from '../lib/phone.js';

export const campaignsRouter = Router();
const heavy = rateLimit({ windowMs: 60_000, limit: 10, standardHeaders: true, legacyHeaders: false, message: { error: { code: 'rate_limited', message: 'Too many requests — slow down.' } } });
const idOf = (r: any) => parse(z.uuid(), r.params.id);

campaignsRouter.get('/', async (req, res) => {
  const p = pageParams(req, ['created_at', 'name', 'total_recipients', 'status', 'completed_calls'], 'created_at');
  const where = ['user_id = $1']; const params: unknown[] = [req.user!.id];
  const status = str(req.query.status); const search = str(req.query.search);
  if (status) { params.push(status); where.push(`status = $${params.length}`); }
  if (search) { params.push(like(search)); where.push(`name ilike $${params.length}`); }
  const w = where.join(' and ');
  const total = (await q1(`select count(*)::int n from campaigns where ${w}`, params))!.n;
  const data = await q(`select * from campaigns where ${w} order by ${p.sort} ${p.dir}, id limit ${p.pageSize} offset ${p.offset}`, params);
  res.json({ data, page: p.page, pageSize: p.pageSize, total });
});

/** Single source of truth for recipient parsing, used by the wizard preview. */
campaignsRouter.post('/parse-recipients', async (req, res) => {
  const b = parse(z.object({ text: z.string().max(500_000).optional(), csv: z.string().max(2_000_000).optional() }), req.body);
  res.json(b.csv !== undefined ? parseRecipientsCsv(b.csv) : parsePhoneText(b.text ?? ''));
});

campaignsRouter.post('/', heavy, async (req, res) => {
  res.status(201).json(await svc.createCampaign(req.user!.id, parse(svc.campaignInput, req.body)));
});

campaignsRouter.get('/:id', async (req, res) => {
  const c = await svc.loadCampaign(req.user!.id, idOf(req));
  const rows = await q<{ status: string; n: number }>('select status, count(*)::int n from campaign_recipients where campaign_id = $1 group by status', [c.id]);
  const counts = Object.fromEntries(rows.map((r) => [r.status, r.n]));
  const recips = await q('select phone, name from campaign_recipients where campaign_id = $1 order by created_at', [c.id]);
  res.json({ campaign: c, counts, recipients: c.status === 'draft' ? recips : undefined });
});

campaignsRouter.get('/:id/recipients', async (req, res) => {
  const c = await svc.loadCampaign(req.user!.id, idOf(req));
  const p = pageParams(req, ['created_at', 'status', 'phone', 'updated_at'], 'updated_at');
  const where = ['r.campaign_id = $1']; const params: unknown[] = [c.id];
  const status = str(req.query.status); const search = str(req.query.search);
  if (status) { params.push(status); where.push(`r.status = $${params.length}`); }
  if (search) { params.push(like(search)); where.push(`(r.phone ilike $${params.length} or r.name ilike $${params.length})`); }
  const w = where.join(' and ');
  const total = (await q1(`select count(*)::int n from campaign_recipients r where ${w}`, params))!.n;
  const data = await q(
    `select r.*, l.duration, l.failure_reason, l.is_demo from campaign_recipients r
     left join lateral (select duration, failure_reason, is_demo from call_logs where campaign_recipient_id = r.id order by created_at desc limit 1) l on true
     where ${w} order by r.${p.sort} ${p.dir}, r.id limit ${p.pageSize} offset ${p.offset}`, params);
  res.json({ data, page: p.page, pageSize: p.pageSize, total });
});

campaignsRouter.put('/:id', heavy, async (req, res) => res.json(await svc.updateCampaign(req.user!.id, idOf(req), parse(svc.campaignInput, req.body))));
campaignsRouter.delete('/:id', async (req, res) => { await svc.deleteCampaign(req.user!.id, idOf(req)); res.status(204).end(); });
campaignsRouter.post('/:id/duplicate', heavy, async (req, res) => res.status(201).json({ campaign: await svc.duplicateCampaign(req.user!.id, idOf(req)) }));
campaignsRouter.post('/:id/start', heavy, async (req, res) => {
  const { consentConfirmed } = parse(z.object({ consentConfirmed: z.boolean() }), req.body);
  res.json(await svc.startCampaign(req.user!.id, idOf(req), consentConfirmed));
});
campaignsRouter.post('/:id/pause', async (req, res) => res.json({ campaign: await svc.pauseCampaign(req.user!.id, idOf(req)) }));
campaignsRouter.post('/:id/resume', async (req, res) => res.json({ campaign: await svc.resumeCampaign(req.user!.id, idOf(req)) }));
campaignsRouter.post('/:id/cancel', async (req, res) => res.json({ campaign: await svc.cancelCampaign(req.user!.id, idOf(req)) }));
campaignsRouter.post('/:id/test-call', heavy, async (req, res) => res.json(await svc.testCall(req.user!.id, idOf(req))));
