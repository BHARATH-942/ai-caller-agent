import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { config } from '../config.js';

export const MEDIA_DIR = path.resolve('.data/media');

/** Stores a file under an unguessable name. Returns the relative URL (/media/<user>/<uuid>.<ext>). */
export function saveMedia(userId: string, data: Buffer, ext: 'wav' | 'mp3'): string {
  const dir = path.join(MEDIA_DIR, userId);
  fs.mkdirSync(dir, { recursive: true });
  const name = `${crypto.randomUUID()}.${ext}`;
  fs.writeFileSync(path.join(dir, name), data);
  return `/media/${userId}/${name}`;
}
export const isOwnMediaUrl = (url: string, userId: string) =>
  new RegExp(`^/media/${userId}/[0-9a-f-]{36}\\.(mp3|wav)$`).test(url);
export const absoluteMediaUrl = (rel: string) => (config.PUBLIC_BASE_URL || '') + rel;

/** Sniff magic bytes so a renamed .exe can't be uploaded as audio. */
export function detectAudio(buf: Buffer): 'wav' | 'mp3' | null {
  if (buf.length > 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WAVE') return 'wav';
  if (buf.length > 3 && (buf.toString('ascii', 0, 3) === 'ID3' || (buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0))) return 'mp3';
  return null;
}
