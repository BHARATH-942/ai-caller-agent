export type CampaignStatus = 'draft' | 'scheduled' | 'queued' | 'running' | 'paused' | 'completed' | 'cancelled';
export type CallStatus = 'pending' | 'queued' | 'initiated' | 'ringing' | 'answered' | 'completed' | 'no_answer' | 'busy' | 'failed' | 'cancelled';
export interface Paged<T> { data: T[]; page: number; pageSize: number; total: number }
export interface CallSettings {
  senderName: string; callsPerMinute: number; maxConcurrent: number; delaySeconds: number; maxRetries: number; retryDelayMinutes: number;
  timeoutSeconds: number; windowStart: string; windowEnd: string; timezone: string; cooldownMinutes: number; voiceRate: number; voicePitch: number;
}
export interface Campaign {
  id: string; name: string; description: string | null; category: string; message_text: string | null; audio_url: string | null; audio_source: 'tts' | 'upload';
  voice: string | null; language: string; status: CampaignStatus; total_recipients: number; completed_calls: number; answered_calls: number; failed_calls: number;
  settings: CallSettings; scheduled_at: string | null; started_at: string | null; completed_at: string | null; created_at: string; is_demo: boolean;
}
export interface Contact {
  id: string; name: string; phone: string; email: string | null; group_name: string | null; tags: string[]; consent_status: 'granted' | 'pending' | 'opted_out';
  consent_timestamp: string | null; consent_source: string | null; notes: string | null; created_at: string;
}
export interface CallRow { id: string; phone: string; status: CallStatus; duration: number; started_at: string | null; ended_at: string | null; retry_count: number; is_demo: boolean; is_test: boolean; failure_reason: string | null; campaign_id: string | null; campaign_name: string | null; created_at: string }
export interface SettingsPayload {
  profile: { name: string; email: string; phoneVerified: string | null };
  preferences: { defaults: CallSettings; defaultVoice: string; defaultLanguage: string; maxRecipients: number };
  hardLimits: { maxRecipients: number; maxCallsPerMinute: number; maxConcurrent: number };
  killSwitch: boolean; localMode: boolean;
  provider: { demoMode: boolean; activeProvider: string; requestedProvider: string; configured: boolean; missing: string[]; balance: { balance: string; currency: string } | null; webhookUrl: string | null };
  tts: { engine: string; available: boolean; note: string };
}
