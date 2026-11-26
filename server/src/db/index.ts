import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config, isLocalMode } from '../config.js';
import { logger } from '../logger.js';

/**
 * Tiny SQL abstraction. Production = node-postgres against Supabase Postgres.
 * Local mode (no SUPABASE_URL) = embedded PGlite running the SAME migrations, so
 * the app works with zero external services. Every query is parameterised ($1..$n).
 */
export interface Db {
  kind: 'pg' | 'pglite';
  query<T = any>(sql: string, params?: unknown[]): Promise<T[]>;
  close(): Promise<void>;
}

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '../../..');

let instance: Db | null = null;

export async function getDb(): Promise<Db> {
  if (instance) return instance;
  if (isLocalMode) {
    const { PGlite } = await import('@electric-sql/pglite');
    const dir = path.resolve(config.LOCAL_DB_DIR);
    fs.mkdirSync(dir, { recursive: true });
    const pg = new PGlite(dir);
    await pg.waitReady;
    instance = {
      kind: 'pglite',
      query: async (sql, params) => (await pg.query(sql, params as any[])).rows as any[],
      close: () => pg.close(),
    };
    // PGlite is single-connection; bootstrap auth stand-in first.
    await runSqlFile(path.join(here, 'devbootstrap.sql'), 'devbootstrap');
  } else {
    if (!config.DATABASE_URL) throw new Error('DATABASE_URL is required when SUPABASE_URL is set');
    const { default: pg } = await import('pg');
    const pool = new pg.Pool({ connectionString: config.DATABASE_URL, max: 10, ssl: config.DATABASE_URL.includes('localhost') ? undefined : { rejectUnauthorized: false } });
    instance = {
      kind: 'pg',
      query: async (sql, params) => (await pool.query(sql, params as any[])).rows,
      close: () => pool.end(),
    };
  }
  await migrate();
  return instance!;
}

async function runSqlFile(file: string, name: string) {
  const db = instance!;
  await db.query('create table if not exists public._migrations (name text primary key, applied_at timestamptz default now())').catch(async () => {
    await db.query('create schema if not exists public');
    await db.query('create table if not exists public._migrations (name text primary key, applied_at timestamptz default now())');
  });
  const done = await db.query('select 1 from public._migrations where name = $1', [name]);
  if (done.length) return;
  logger.info({ migration: name }, 'applying migration');
  const sql = fs.readFileSync(file, 'utf8');
  // PGlite's query() runs one statement; split on blank-line-safe semicolons using exec-style fallback.
  for (const stmt of splitSql(sql)) await db.query(stmt);
  await db.query('insert into public._migrations(name) values ($1)', [name]);
}

async function migrate() {
  const dir = path.join(repoRoot, 'supabase/migrations');
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.sql')).sort()) {
    await runSqlFile(path.join(dir, f), f);
  }
}

/** Splits SQL into statements, respecting $$ dollar-quoted bodies and -- comments. */
export function splitSql(sql: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inDollar = false;
  // Normalise Windows (CRLF) line endings: a stray \r would stop the comment-stripping regex from matching.
  for (const line of sql.replace(/\r\n?/g, '\n').split('\n')) {
    const stripped = line.replace(/--.*$/, '');
    cur += stripped + '\n';
    const marks = (stripped.match(/\$\$/g) || []).length;
    if (marks % 2 === 1) inDollar = !inDollar;
    if (!inDollar && stripped.trimEnd().endsWith(';')) {
      if (cur.trim()) out.push(cur.trim());
      cur = '';
    }
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

export const q = async <T = any>(sql: string, params?: unknown[]) => (await getDb()).query<T>(sql, params);
export const q1 = async <T = any>(sql: string, params?: unknown[]) => (await q<T>(sql, params))[0] as T | undefined;
