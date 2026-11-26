import crypto from 'node:crypto';
import { config } from '../../config.js';
import type { PlaceCallInput, PlaceCallResult, StatusEvent, TelephonyProvider } from './types.js';

type Emit = (e: StatusEvent) => Promise<void>;

/**
 * DEMO provider. Never dials anything. Simulates a realistic call lifecycle and feeds it
 * through the exact same status pipeline as real webhooks. Everything it produces is
 * stored with is_demo = true and labelled DEMO in the UI.
 */
export class DemoProvider implements TelephonyProvider {
  readonly name = 'demo';
  readonly isDemo = true;
  private timers = new Map<string, NodeJS.Timeout[]>();
  constructor(private emit: Emit, private random: () => number = Math.random) {}

  isConfigured() { return true; }

  async placeCall(input: PlaceCallInput): Promise<PlaceCallResult> {
    const id = `demo_${crypto.randomUUID().slice(0, 12)}`;
    const speed = Math.max(0.1, config.DEMO_SPEED);
    const wait = (ms: number) => ms / speed;
    const t: NodeJS.Timeout[] = [];
    const at = (ms: number, e: Omit<StatusEvent, 'providerCallId' | 'eventId'>) =>
      t.push(setTimeout(() => void this.emit({ ...e, providerCallId: id, eventId: `${id}:${e.status}`, metadata: { demo: true } }).catch(() => {}), wait(ms)));
    const r = this.random();
    at(400, { status: 'initiated' });
    at(900, { status: 'ringing' });
    if (r < 0.62) {
      const talk = 4 + Math.floor(this.random() * 6);
      at(2800 + this.random() * 1500, { status: 'answered' });
      at(2800 + 1500 + talk * 1000, { status: 'completed', durationSeconds: talk });
    } else if (r < 0.78) at(input.timeoutSeconds > 0 ? 4500 : 4500, { status: 'no_answer', failureReason: 'No answer (simulated)' });
    else if (r < 0.9) at(3200, { status: 'busy', failureReason: 'Line busy (simulated)' });
    else at(2500, { status: 'failed', failureReason: 'Simulated carrier failure' });
    this.timers.set(id, t);
    return { providerCallId: id, metadata: { demo: true } };
  }

  async cancelCall(id: string) {
    (this.timers.get(id) ?? []).forEach(clearTimeout);
    this.timers.delete(id);
  }
  async getBalance() { return null; }
  async testConnection() { return { ok: true, message: 'Demo mode — no real provider connected. No real calls are made.' }; }
  verifyWebhook() { return false; } // demo events are internal only, never accepted over HTTP
  parseStatusWebhook() { return null; }
}
