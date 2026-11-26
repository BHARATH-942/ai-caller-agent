import { Router } from 'express';
import { z } from 'zod';
import { q1 } from '../db/index.js';
import { parse } from '../lib/errors.js';
import { makeDevToken } from '../middleware/auth.js';

/** LOCAL MODE ONLY (mounted only when SUPABASE_URL is empty). Passwordless sign-in for trying the app offline. */
export const devRouter = Router();
devRouter.post('/login', async (req, res) => {
  const b = parse(z.object({ email: z.email().max(200).transform((s) => s.toLowerCase()), name: z.string().max(80).default('') }), req.body);
  let u = await q1('select id, email from auth.users where email = $1', [b.email]);
  if (!u) u = await q1(`insert into auth.users (email, raw_user_meta_data) values ($1, $2) returning id, email`, [b.email, JSON.stringify({ name: b.name })]);
  res.json({ token: makeDevToken(u!.id), user: u });
});
