import { Router } from 'express';
import multer from 'multer';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { badRequest } from '../lib/errors.js';
import { detectAudio, saveMedia } from '../lib/media.js';

export const mediaRouter = Router();
const MAX_BYTES = 8 * 1024 * 1024;
const MAX_SECONDS = 120;
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_BYTES, files: 1 } });

/** Duration via ffprobe when available; otherwise null (the browser also checks duration before upload). */
function probeDuration(buf: Buffer, ext: string): Promise<number | null> {
  return new Promise((resolve) => {
    const f = path.join(os.tmpdir(), `vb-${process.pid}-${Date.now()}.${ext}`);
    fs.writeFileSync(f, buf);
    execFile('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f], { timeout: 8000 }, (err, out) => {
      fs.rm(f, { force: true }, () => {});
      const d = parseFloat(String(out));
      resolve(err || Number.isNaN(d) ? null : d);
    });
  });
}

mediaRouter.post('/upload', upload.single('file'), async (req, res) => {
  const f = req.file;
  if (!f) throw badRequest('No file uploaded');
  const ext = detectAudio(f.buffer);
  if (!ext) throw badRequest('Only MP3 or WAV audio files are accepted.');
  const dur = await probeDuration(f.buffer, ext);
  if (dur !== null && dur > MAX_SECONDS) throw badRequest(`Audio is ${Math.round(dur)}s; the maximum is ${MAX_SECONDS}s.`);
  res.status(201).json({ audioUrl: saveMedia(req.user!.id, f.buffer, ext), bytes: f.size, durationSeconds: dur });
});
