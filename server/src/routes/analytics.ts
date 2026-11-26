import { Router } from 'express';
import { getProvider } from '../providers/telephony/index.js';
import { callsBreakdown, campaignsBreakdown, overview, rangeFrom } from '../services/analytics.js';
import { str } from '../lib/http.js';

export const analyticsRouter = Router();
const range = (req: any) => rangeFrom(str(req.query.range), str(req.query.from), str(req.query.to));

analyticsRouter.get('/overview', async (req, res) => {
  const r = range(req);
  const p = getProvider();
  const [o, b, perCampaign] = await Promise.all([overview(req.user!.id, r), callsBreakdown(req.user!.id, r), campaignsBreakdown(req.user!.id, r)]);
  const credits = p.isDemo ? null : await p.getBalance();
  res.json({ ...o, byDay: b.byDay, campaigns: perCampaign.slice(0, 8), credits, demoMode: p.isDemo });
});
analyticsRouter.get('/campaigns', async (req, res) => res.json({ data: await campaignsBreakdown(req.user!.id, range(req)) }));
analyticsRouter.get('/calls', async (req, res) => {
  const r = range(req);
  res.json({ ...(await callsBreakdown(req.user!.id, r)), ...(await overview(req.user!.id, r)) });
});
