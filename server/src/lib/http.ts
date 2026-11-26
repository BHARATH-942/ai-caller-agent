import type { Request } from 'express';

/** Parses ?page&pageSize&sort&dir with a whitelist so ORDER BY can never be injected. */
export function pageParams(req: Request, sortable: string[], defaultSort: string) {
  const page = Math.max(1, parseInt(String(req.query.page ?? '1'), 10) || 1);
  const pageSize = Math.min(100, Math.max(1, parseInt(String(req.query.pageSize ?? '10'), 10) || 10));
  const sort = sortable.includes(String(req.query.sort)) ? String(req.query.sort) : defaultSort;
  const dir = String(req.query.dir).toLowerCase() === 'asc' ? 'asc' : 'desc';
  return { page, pageSize, sort, dir, offset: (page - 1) * pageSize };
}
export const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined);
export const like = (s: string) => `%${s.replace(/[\\%_]/g, (c) => '\\' + c)}%`;
