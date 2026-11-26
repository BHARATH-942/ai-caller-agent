import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { config, isLocalMode } from './config.js';
import { logger } from './logger.js';
import { AppError } from './lib/errors.js';
import { MEDIA_DIR } from './lib/media.js';
import { requireAuth } from './middleware/auth.js';
import { campaignsRouter } from './routes/campaigns.js';
import { contactsRouter } from './routes/contacts.js';
import { callsRouter } from './routes/calls.js';
import { analyticsRouter } from './routes/analytics.js';
import { webhooksRouter } from './routes/webhooks.js';
import { settingsRouter } from './routes/settings.js';
import { ttsRouter } from './routes/tts.js';
import { mediaRouter } from './routes/media.js';
import { devRouter } from './routes/dev.js';

export function createApp() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
  app.use(cors({ origin: config.WEB_ORIGIN.split(','), credentials: true }));

  app.get('/api/health', (_req, res) => res.json({ ok: true, localMode: isLocalMode }));
  // Webhooks first: they use their own body parser + signature checks, not user auth.
  app.use('/api/webhooks', webhooksRouter);
  // Uploaded/generated audio. Filenames are unguessable UUIDs; the provider needs to fetch them.
  app.use('/media', express.static(MEDIA_DIR, { fallthrough: false, index: false, dotfiles: 'deny', maxAge: '1h' }));

  app.use(express.json({ limit: '3mb' }));
  app.use('/api', rateLimit({ windowMs: 60_000, limit: 300, standardHeaders: true, legacyHeaders: false, message: { error: { code: 'rate_limited', message: 'Too many requests' } } }));
  if (isLocalMode) app.use('/api/dev', devRouter);

  app.use('/api', requireAuth);
  app.use('/api/campaigns', campaignsRouter);
  app.use('/api/contacts', contactsRouter);
  app.use('/api/calls', callsRouter);
  app.use('/api/analytics', analyticsRouter);
  app.use('/api/settings', settingsRouter);
  app.use('/api/tts', ttsRouter);
  app.use('/api/media', mediaRouter);

  app.use('/api', (_req, _res, next) => next(new AppError(404, 'not_found', 'Route not found')));
  // Consistent error shape: { error: { code, message, details? } }
  app.use((err: any, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    if (err instanceof AppError) { res.status(err.status).json({ error: { code: err.code, message: err.message, details: err.details } }); return; }
    if (err?.code === 'LIMIT_FILE_SIZE') { res.status(413).json({ error: { code: 'file_too_large', message: 'File is too large (max 8 MB).' } }); return; }
    if (err?.type === 'entity.parse.failed') { res.status(400).json({ error: { code: 'bad_json', message: 'Malformed JSON body' } }); return; }
    if (err?.status === 404) { res.status(404).json({ error: { code: 'not_found', message: 'Not found' } }); return; }
    logger.error({ err: err?.message, stack: config.NODE_ENV === 'production' ? undefined : err?.stack }, 'unhandled error');
    res.status(500).json({ error: { code: 'internal', message: 'Something went wrong' } });
  });
  return app;
}
