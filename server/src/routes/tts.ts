import { Router } from 'express';
import { z } from 'zod';
import { AppError, parse } from '../lib/errors.js';
import { getTts, LANGUAGES, ttsStatus } from '../providers/tts/index.js';

export const ttsRouter = Router();
ttsRouter.get('/', (_req, res) => res.json({ ...ttsStatus(), languages: LANGUAGES.map(({ code, label }) => ({ code, label })), voices: getTts().voices() }));
ttsRouter.post('/preview', async (req, res) => {
  const b = parse(z.object({ text: z.string().min(1).max(1200), voice: z.string().regex(/^[a-z]{2,3}(-[a-z]{2,4})?(\+[mf]\d)?$/i, 'Invalid voice id').optional(), rate: z.number().min(0.5).max(1.5).optional(), pitch: z.number().min(0).max(100).optional() }), req.body);
  const tts = getTts();
  if (!tts.available()) throw new AppError(503, 'tts_unavailable', 'No server TTS engine installed. Install espeak-ng, or use the browser preview.');
  res.type('audio/wav').send(await tts.synthesize(b));
});
