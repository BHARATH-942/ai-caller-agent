import type { CallStatus } from '../../lib/rules.js';

export interface PlaceCallInput {
  callId: string;            // our call_logs.id — embedded in webhook URLs
  to: string;                // E.164
  timeoutSeconds: number;
  isTest?: boolean;
}
export interface PlaceCallResult { providerCallId: string; metadata?: Record<string, unknown> }

export interface StatusEvent {
  providerCallId: string;
  status: CallStatus;
  durationSeconds?: number;
  failureReason?: string;
  eventId: string;
  metadata?: Record<string, unknown>;
}

export interface TelephonyProvider {
  readonly name: string;
  readonly isDemo: boolean;
  isConfigured(): boolean;
  /** Start an outbound call. Must NOT spoof caller ID: the from-number is the account's own. */
  placeCall(input: PlaceCallInput): Promise<PlaceCallResult>;
  /** Best-effort hang up / cancel. */
  cancelCall(providerCallId: string): Promise<void>;
  getBalance(): Promise<{ balance: string; currency: string } | null>;
  testConnection(): Promise<{ ok: boolean; message: string }>;
  /** Verify an inbound webhook really came from the provider. */
  verifyWebhook(req: { url: string; headers: Record<string, any>; body: Record<string, any> }): boolean;
  parseStatusWebhook(body: Record<string, any>): StatusEvent | null;
}
