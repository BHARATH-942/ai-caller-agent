import { config, providerConfigured } from '../../config.js';
import { DemoProvider } from './demo.js';
import { TwilioProvider } from './twilio.js';
import type { StatusEvent, TelephonyProvider } from './types.js';

let provider: TelephonyProvider | null = null;
let sink: ((e: StatusEvent) => Promise<void>) | null = null;

/** Wire in the status pipeline (avoids a circular import with services/callEvents). */
export const setStatusSink = (fn: (e: StatusEvent) => Promise<void>) => { sink = fn; };

/**
 * Active provider. Real provider is used only when TELEPHONY_PROVIDER=twilio AND fully configured;
 * otherwise the server safely falls back to DEMO (no real calls).
 */
export function getProvider(): TelephonyProvider {
  if (provider) return provider;
  provider = config.TELEPHONY_PROVIDER === 'twilio' && providerConfigured() && config.PUBLIC_BASE_URL
    ? new TwilioProvider()
    : new DemoProvider(async (e) => { await sink?.(e); });
  return provider;
}

export function providerStatus() {
  const p = getProvider();
  const wanted = config.TELEPHONY_PROVIDER;
  return {
    demoMode: p.isDemo,
    activeProvider: p.name,
    requestedProvider: wanted,
    configured: p.isConfigured(),
    missing: wanted === 'twilio' ? [
      !config.TELEPHONY_ACCOUNT_ID && 'TELEPHONY_ACCOUNT_ID', !config.TELEPHONY_API_SECRET && 'TELEPHONY_API_SECRET',
      !config.TELEPHONY_FROM_NUMBER && 'TELEPHONY_FROM_NUMBER', !config.PUBLIC_BASE_URL && 'PUBLIC_BASE_URL',
    ].filter(Boolean) as string[] : [],
  };
}
export { type TelephonyProvider, type StatusEvent };
