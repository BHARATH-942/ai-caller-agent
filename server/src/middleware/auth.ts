import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { config, isLocalMode } from '../config.js';
import { AppError } from '../lib/errors.js';
import { q1 } from '../db/index.js';

export interface AuthUser { id: string; email?: string }
declare global { namespace Express { interface Request { user?: AuthUser } } }

const sign = (id: string) => crypto.createHmac('sha256', config.DEV_AUTH_SECRET).update(id).digest('hex');
/** LOCAL MODE ONLY: signed opaque token so the app is usable without Supabase. */
export const makeDevToken = (userId: string) => `dev.${userId}.${sign(userId)}`;

let supa: any = null;
async function supabase() {
  if (!supa) {
    const { createClient } = await import('@supabase/supabase-js');
    supa = createClient(config.SUPABASE_URL, config.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
  }
  return supa;
}

export async function verifyToken(token: string): Promise<AuthUser> {
  if (!token) throw new AppError(401, 'unauthorized', 'Missing token');
  if (isLocalMode) {
    const [tag, id, sig] = token.split('.');
    if (tag !== 'dev' || !id || !sig || sig.length !== 64 || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(sign(id)))) throw new AppError(401, 'unauthorized', 'Invalid token');
    const u = await q1<{ id: string; email: string }>('select id, email from auth.users where id = $1', [id]);
    if (!u) throw new AppError(401, 'unauthorized', 'Unknown user');
    return u;
  }
  const { data, error } = await (await supabase()).auth.getUser(token);
  if (error || !data?.user) throw new AppError(401, 'unauthorized', 'Invalid or expired session');
  return { id: data.user.id, email: data.user.email };
}

export async function requireAuth(req: Request, _res: Response, next: NextFunction) {
  const h = req.headers.authorization ?? '';
  req.user = await verifyToken(h.startsWith('Bearer ') ? h.slice(7) : '');
  // Make sure a profile row exists (the Supabase trigger normally creates it).
  await q1('insert into public.profiles (user_id, email) values ($1, $2) on conflict (user_id) do nothing', [req.user.id, req.user.email ?? null]);
  next();
}
