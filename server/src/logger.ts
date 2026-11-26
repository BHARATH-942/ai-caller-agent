import pino from 'pino';
import { config } from './config.js';

// Structured JSON logs. Secrets, tokens and raw phone numbers are redacted by path.
export const logger = pino({
  level: config.LOG_LEVEL,
  redact: {
    paths: ['*.authorization', 'req.headers.authorization', '*.token', '*.apiKey', '*.api_secret', '*.password', '*.phone', '*.to'],
    censor: '[redacted]',
  },
});

/** Mask a phone for logs/UI where the full number is unnecessary: +91•••••3210 */
export const maskPhone = (p: string) => (p.length > 6 ? `${p.slice(0, 3)}${'•'.repeat(p.length - 7)}${p.slice(-4)}` : p);
