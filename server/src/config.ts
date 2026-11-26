import 'dotenv/config';
import { z } from 'zod';

const bool = z.enum(['true', 'false', '1', '0']).transform((v) => v === 'true' || v === '1');

const schema = z.object({
  NODE_ENV: z.string().default('development'),
  PORT: z.coerce.number().default(4000),
  WEB_ORIGIN: z.string().default('http://localhost:5173'),
  PUBLIC_BASE_URL: z.string().default(''), // public https URL of THIS server (needed for real provider webhooks)

  // Supabase (production). When SUPABASE_URL is empty the server runs in LOCAL MODE.
  SUPABASE_URL: z.string().default(''),
  SUPABASE_ANON_KEY: z.string().default(''),
  SUPABASE_SERVICE_ROLE_KEY: z.string().default(''),
  DATABASE_URL: z.string().default(''), // Supabase Postgres connection string
  LOCAL_DB_DIR: z.string().default('.data/pgdata'),
  DEV_AUTH_SECRET: z.string().default('local-dev-secret-change-me'),

  // Telephony
  TELEPHONY_PROVIDER: z.enum(['demo', 'twilio']).default('demo'),
  TELEPHONY_ACCOUNT_ID: z.string().default(''), // Twilio Account SID
  TELEPHONY_API_SECRET: z.string().default(''), // Twilio Auth Token
  TELEPHONY_FROM_NUMBER: z.string().default(''), // a number you own / verified caller ID
  WEBHOOK_SECRET: z.string().default(''),

  // TTS
  TTS_ENGINE: z.enum(['auto', 'espeak', 'none']).default('auto'),
  TTS_ESPEAK_BIN: z.string().default('espeak-ng'),

  // Hard server-side ceilings that user settings can never exceed
  HARD_MAX_RECIPIENTS: z.coerce.number().default(1000),
  HARD_MAX_CALLS_PER_MINUTE: z.coerce.number().default(30),
  HARD_MAX_CONCURRENT: z.coerce.number().default(5),
  DISPATCH_TICK_MS: z.coerce.number().default(1000),
  DEMO_SPEED: z.coerce.number().default(1), // >1 makes simulated calls finish faster
  LOG_LEVEL: z.string().default('info'),
  DISABLE_DISPATCHER: bool.default(false),
});

export const config = schema.parse(process.env);
export const isLocalMode = !config.SUPABASE_URL;
export const providerConfigured = () =>
  config.TELEPHONY_PROVIDER === 'twilio' &&
  !!config.TELEPHONY_ACCOUNT_ID &&
  !!config.TELEPHONY_API_SECRET &&
  !!config.TELEPHONY_FROM_NUMBER;
