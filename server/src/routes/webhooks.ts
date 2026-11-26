import express, { Router } from 'express';
import { q, q1 } from '../db/index.js';
import { config } from '../config.js';
import { logger } from '../logger.js';
import { AppError } from '../lib/errors.js';
import { absoluteMediaUrl } from '../lib/media.js';
import { buildTwiml } from '../lib/twiml.js';
import { getProvider } from '../providers/telephony/index.js';
import { buildSpokenText } from '../providers/tts/index.js';
import { applyStatusEvent, safeSettings } from '../services/callEvents.js';

export const webhooksRouter = Router();
webhooksRouter.use(express.urlencoded({ extended: false, limit: '100kb' }));

const fullUrl = (req: express.Request) => `${config.PUBLIC_BASE_URL}${req.originalUrl}`;

/** Status callbacks from the telephony provider. Signature-verified, idempotent. */
webhooksRouter.post('/telephony', async (req, res) => {
  const provider = getProvider();
  if (provider.isDemo) throw new AppError(404, 'not_found', 'Webhooks are disabled in demo mode');
  if (!provider.verifyWebhook({ url: fullUrl(req), headers: req.headers, body: req.body })) throw new AppError(403, 'invalid_signature', 'Invalid webhook signature');
  const ev = provider.parseStatusWebhook(req.body);
  if (!ev) { res.status(200).end(); return; }
  // Idempotency: providers retry. A repeated (provider, event_id) is acknowledged but not re-processed.
  const stored = await q1(`insert into webhook_events (provider, event_id, payload) values ($1,$2,$3) on conflict (provider, event_id) do nothing returning id`,
    [provider.name, ev.eventId, JSON.stringify({ status: ev.status, callSid: ev.providerCallId })]);
  if (stored) {
    const r = await applyStatusEvent(ev);
    await q('update webhook_events set processed = $2 where id = $1', [stored.id, r.applied]);
    logger.info({ status: ev.status, applied: r.applied }, 'webhook processed');
  }
  res.status(200).end();
});

/** Provider fetches this when the callee answers: returns the announcement (play once, hang up). */
webhooksRouter.all('/twiml/:callId', async (req, res) => {
  const provider = getProvider();
  if (provider.isDemo) throw new AppError(404, 'not_found', 'Not available in demo mode');
  if (!provider.verifyWebhook({ url: fullUrl(req), headers: req.headers, body: req.body ?? {} })) throw new AppError(403, 'invalid_signature', 'Invalid webhook signature');
  const row = await q1(
    `select c.message_text, c.audio_url, c.language, c.settings from call_logs l join campaigns c on c.id = l.campaign_id where l.id = $1`, [req.params.callId]);
  if (!row) throw new AppError(404, 'not_found', 'Unknown call');
  const s = safeSettings(row.settings);
  res.type('text/xml').send(buildTwiml({
    audioUrl: row.audio_url ? absoluteMediaUrl(row.audio_url) : null,
    spokenText: row.message_text ? buildSpokenText(row.message_text, s.senderName) : '',
    language: row.language,
  }));
});
