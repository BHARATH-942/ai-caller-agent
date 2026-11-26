import { Router } from 'express';
import { z } from 'zod';
import { q, q1 } from '../db/index.js';
import { config } from '../config.js';
import { AppError, notFound, parse } from '../lib/errors.js';
import { normalizePhone } from '../lib/phone.js';
import { campaignSettingsSchema, defaultCampaignSettings, hardLimits } from '../lib/rules.js';
import { getProvider, providerStatus } from '../providers/telephony/index.js';
import { ttsStatus } from '../providers/tts/index.js';
import { setKillSwitch } from '../services/campaigns.js';
import { seedDemoData } from '../services/demoData.js';

export const settingsRouter = Router();
const prefsSchema = z.object({
  defaults: campaignSettingsSchema,
  defaultVoice: z.string().max(40).default('en-us+f3'),
  defaultLanguage: z.string().max(10).default('en'),
  maxRecipients: z.coerce.number().int().min(1).max(hardLimits().maxRecipients).default(100),
});

async function load(userId: string) {
  const p = (await q1('select * from profiles where user_id = $1', [userId]))!;
  const prefs = prefsSchema.safeParse(p.settings ?? {});
  return { profile: p, prefs: prefs.success ? prefs.data : prefsSchema.parse({ defaults: defaultCampaignSettings() }) };
}

settingsRouter.get('/', async (req, res) => {
  const { profile, prefs } = await load(req.user!.id);
  const prov = getProvider();
  res.json({
    profile: { name: profile.name, email: profile.email ?? req.user!.email, phoneVerified: profile.phone_verified },
    preferences: prefs, hardLimits: hardLimits(), killSwitch: profile.kill_switch,
    provider: { ...providerStatus(), balance: prov.isDemo ? null : await prov.getBalance(),
      webhookUrl: config.PUBLIC_BASE_URL ? `${config.PUBLIC_BASE_URL}/api/webhooks/telephony` : null },
    tts: ttsStatus(), localMode: !config.SUPABASE_URL,
  });
});

settingsRouter.put('/profile', async (req, res) => {
  const b = parse(z.object({ name: z.string().max(80).transform((s) => s.replace(/[\u0000-\u001F<>]/g, '').trim()), phoneVerified: z.string().max(40).nullish() }), req.body);
  let ph: string | null = null;
  if (b.phoneVerified) {
    const r = normalizePhone(b.phoneVerified);
    if (!r.ok) throw new AppError(400, 'validation_error', `Phone: ${r.reason}`);
    ph = r.e164;
  }
  await q('update profiles set name = $2, phone_verified = $3 where user_id = $1', [req.user!.id, b.name, ph]);
  res.json({ ok: true });
});

settingsRouter.put('/preferences', async (req, res) => {
  const prefs = parse(prefsSchema, req.body);
  await q('update profiles set settings = $2 where user_id = $1', [req.user!.id, JSON.stringify(prefs)]);
  res.json(prefs);
});

settingsRouter.post('/provider/test', async (_req, res) => res.json(await getProvider().testConnection()));
settingsRouter.post('/kill-switch', async (req, res) => res.json(await setKillSwitch(req.user!.id, parse(z.object({ enabled: z.boolean() }), req.body).enabled)));

settingsRouter.get('/opt-outs', async (req, res) => res.json({ data: await q('select * from opt_outs where user_id = $1 order by opted_out_at desc', [req.user!.id]) }));
settingsRouter.post('/opt-outs', async (req, res) => {
  const b = parse(z.object({ phone: z.string().max(40), source: z.string().max(100).default('manual') }), req.body);
  const ph = normalizePhone(b.phone);
  if (!ph.ok) throw new AppError(400, 'validation_error', `Phone: ${ph.reason}`);
  await q(`insert into opt_outs (user_id, phone, source) values ($1,$2,$3) on conflict (user_id, phone) do nothing`, [req.user!.id, ph.e164, b.source]);
  await q(`update contacts set consent_status = 'opted_out', updated_at = now() where user_id = $1 and phone = $2`, [req.user!.id, ph.e164]);
  // Pending (not yet started) recipients are removed immediately.
  await q(`delete from campaign_recipients where phone = $2 and status = 'pending' and campaign_id in (select id from campaigns where user_id = $1 and status = 'draft')`, [req.user!.id, ph.e164]);
  res.status(201).json({ phone: ph.e164 });
});
settingsRouter.delete('/opt-outs/:id', async (req, res) => {
  const rows = await q('delete from opt_outs where id = $1 and user_id = $2 returning phone', [parse(z.uuid(), req.params.id), req.user!.id]);
  if (!rows.length) throw notFound();
  res.status(204).end();
});

settingsRouter.get('/export', async (req, res) => {
  const u = req.user!.id;
  res.setHeader('Content-Disposition', 'attachment; filename="voiceblast-export.json"');
  res.json({
    exportedAt: new Date().toISOString(),
    contacts: await q('select * from contacts where user_id = $1', [u]), campaigns: await q('select * from campaigns where user_id = $1', [u]),
    callLogs: await q('select * from call_logs where user_id = $1', [u]), optOuts: await q('select * from opt_outs where user_id = $1', [u]),
  });
});
settingsRouter.delete('/contacts', async (req, res) => {
  const rows = await q('delete from contacts where user_id = $1 returning id', [req.user!.id]);
  res.json({ deleted: rows.length });
});

settingsRouter.post('/demo-data', async (req, res) => {
  if (!getProvider().isDemo) throw new AppError(400, 'bad_request', 'Sample data is only available in demo mode.');
  res.json(await seedDemoData(req.user!.id));
});
