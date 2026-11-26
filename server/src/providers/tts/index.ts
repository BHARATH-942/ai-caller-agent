import { spawn, spawnSync } from 'node:child_process';
import { config } from '../../config.js';

export interface TtsVoice { id: string; label: string; language: string; gender: 'male' | 'female' }
export interface TtsOptions { text: string; voice?: string; rate?: number; pitch?: number }
export interface TtsEngine {
  readonly name: string;
  available(): boolean;
  voices(): TtsVoice[];
  /** Returns WAV bytes. */
  synthesize(o: TtsOptions): Promise<Buffer>;
}

export const LANGUAGES = [
  { code: 'en', label: 'English (US)', espeak: 'en-us' }, { code: 'en-IN', label: 'English (India)', espeak: 'en' },
  { code: 'en-GB', label: 'English (UK)', espeak: 'en-gb' }, { code: 'hi', label: 'Hindi', espeak: 'hi' },
  { code: 'ta', label: 'Tamil', espeak: 'ta' }, { code: 'te', label: 'Telugu', espeak: 'te' },
  { code: 'kn', label: 'Kannada', espeak: 'kn' }, { code: 'ml', label: 'Malayalam', espeak: 'ml' },
  { code: 'mr', label: 'Marathi', espeak: 'mr' }, { code: 'bn', label: 'Bengali', espeak: 'bn' },
  { code: 'gu', label: 'Gujarati', espeak: 'gu' }, { code: 'pa', label: 'Punjabi', espeak: 'pa' },
  { code: 'es', label: 'Spanish', espeak: 'es' }, { code: 'fr', label: 'French', espeak: 'fr' }, { code: 'de', label: 'German', espeak: 'de' },
];

/** eSpeak-NG: free, open-source, offline. Install: `apt install espeak-ng` / `brew install espeak-ng`. */
export class EspeakEngine implements TtsEngine {
  readonly name = 'espeak-ng';
  private ok: boolean | null = null;
  available() {
    if (this.ok === null) this.ok = spawnSync(config.TTS_ESPEAK_BIN, ['--version'], { stdio: 'ignore' }).status === 0;
    return this.ok;
  }
  voices(): TtsVoice[] {
    // eSpeak voice variants: +m1..m7 male, +f1..f5 female
    return LANGUAGES.flatMap((l) => [
      { id: `${l.espeak}+f3`, label: `${l.label} — Female`, language: l.code, gender: 'female' as const },
      { id: `${l.espeak}+m3`, label: `${l.label} — Male`, language: l.code, gender: 'male' as const },
    ]);
  }
  synthesize({ text, voice = 'en-us+f3', rate = 1, pitch = 50 }: TtsOptions): Promise<Buffer> {
    if (!/^[a-z]{2,3}(-[a-z]{2,4})?(\+[mf]\d)?$/i.test(voice)) throw new Error('Invalid voice id');
    const wpm = Math.round(Math.min(1.5, Math.max(0.5, rate)) * 160);
    const p = Math.round(Math.min(100, Math.max(0, pitch)));
    return new Promise((resolve, reject) => {
      // No shell, text goes via stdin: nothing user-controlled reaches an argv or a shell.
      const ps = spawn(config.TTS_ESPEAK_BIN, ['-v', voice, '-s', String(wpm), '-p', String(p), '--stdin', '--stdout']);
      const out: Buffer[] = [];
      ps.stdout.on('data', (d) => out.push(d));
      ps.on('error', reject);
      ps.on('close', (code) => (code === 0 ? resolve(Buffer.concat(out)) : reject(new Error(`espeak exited with ${code}`))));
      ps.stdin.end(text.slice(0, 2000));
    });
  }
}

export class NoTtsEngine implements TtsEngine {
  readonly name = 'none';
  available() { return false; }
  voices(): TtsVoice[] { return []; }
  async synthesize(): Promise<Buffer> { throw new Error('No server-side TTS engine installed'); }
}

let engine: TtsEngine | null = null;
export function getTts(): TtsEngine {
  if (engine) return engine;
  const e = config.TTS_ENGINE === 'none' ? new NoTtsEngine() : new EspeakEngine();
  engine = e.available() ? e : new NoTtsEngine();
  return engine;
}
export const ttsStatus = () => {
  const e = getTts();
  return {
    engine: e.name, available: e.available(),
    note: e.available() ? 'Free offline TTS is active.' : 'No server TTS engine found. Install espeak-ng for offline voices (apt install espeak-ng). The UI falls back to your browser\'s speech synthesis for previews; real calls then use the telephony provider\'s built-in <Say>.',
  };
};

/** What is actually spoken: always starts with a clear sender identity. */
export function buildSpokenText(message: string, senderName: string) {
  return `Hello! This is an automated announcement from ${senderName}. ${message.trim()}`;
}
