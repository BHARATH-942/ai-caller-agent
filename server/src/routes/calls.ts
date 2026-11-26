import { Router } from 'express';
import { z } from 'zod';
import { q, q1 } from '../db/index.js';
import { notFound, parse } from '../lib/errors.js';
import { like, pageParams, str } from '../lib/http.js';

export const callsRouter = Router();

callsRouter.get('/', async (req, res) => {
  const p = pageParams(req, ['created_at', 'started_at', 'status', 'duration', 'phone'], 'created_at');
  const where = ['l.user_id = $1']; const params: unknown[] = [req.user!.id];
  const search = str(req.query.search), status = str(req.query.status), campaign = str(req.query.campaignId), from = str(req.query.from), to = str(req.query.to);
  if (search) { params.push(like(search.replace(/[\s-]/g, ''))); where.push(`l.phone ilike $${params.length}`); }
  if (status) { params.push(status); where.push(`l.status = $${params.length}`); }
  if (campaign) { params.push(parse(z.uuid(), campaign)); where.push(`l.campaign_id = $${params.length}`); }
  if (from) { params.push(from); where.push(`l.created_at >= $${params.length}::timestamptz`); }
  if (to) { params.push(to); where.push(`l.created_at < ($${params.length}::timestamptz + interval '1 day')`); }
  const w = where.join(' and ');
  const total = (await q1(`select count(*)::int n from call_logs l where ${w}`, params))!.n;
  const data = await q(
    `select l.id, l.phone, l.status, l.duration, l.started_at, l.ended_at, l.retry_count, l.is_demo, l.is_test, l.failure_reason, l.created_at, l.campaign_id, c.name as campaign_name
     from call_logs l left join campaigns c on c.id = l.campaign_id where ${w} order by l.${p.sort} ${p.dir}, l.id limit ${p.pageSize} offset ${p.offset}`, params);
  res.json({ data, page: p.page, pageSize: p.pageSize, total });
});

callsRouter.get('/:id', async (req, res) => {
  const row = await q1(
    `select l.*, c.name as campaign_name from call_logs l left join campaigns c on c.id = l.campaign_id where l.id = $1 and l.user_id = $2`,
    [parse(z.uuid(), req.params.id), req.user!.id]);
  if (!row) throw notFound('Call not found');
  res.json(row);
});
