import http from 'node:http';
import { config, isLocalMode } from './config.js';
import { logger } from './logger.js';
import { getDb } from './db/index.js';
import { createApp } from './app.js';
import { initRealtime } from './realtime.js';
import { startDispatcher } from './services/dispatcher.js';
import { providerStatus } from './providers/telephony/index.js';
import { ttsStatus } from './providers/tts/index.js';
import './services/callEvents.js'; // registers the status sink

await getDb();
const server = http.createServer(createApp());
initRealtime(server);
startDispatcher();
server.listen(config.PORT, () => {
  const p = providerStatus();
  logger.info({ port: config.PORT, mode: isLocalMode ? 'local (embedded Postgres)' : 'supabase', provider: p.activeProvider, demo: p.demoMode, tts: ttsStatus().engine }, 'VoiceBlast API ready');
  if (p.demoMode) logger.warn('DEMO MODE: no real calls will be placed. See README to connect a provider.');
});
