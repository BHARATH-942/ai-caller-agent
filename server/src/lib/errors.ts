import type { ZodType } from 'zod';

export class AppError extends Error {
  constructor(public status: number, public code: string, message: string, public details?: unknown) {
    super(message);
  }
}
export const badRequest = (m: string, d?: unknown) => new AppError(400, 'bad_request', m, d);
export const notFound = (m = 'Not found') => new AppError(404, 'not_found', m);
export const conflict = (m: string, d?: unknown) => new AppError(409, 'conflict', m, d);
export const forbidden = (m: string) => new AppError(403, 'forbidden', m);

export function parse<T>(schema: ZodType<T>, data: unknown): T {
  const r = schema.safeParse(data);
  if (!r.success) {
    throw new AppError(400, 'validation_error', 'Invalid request', r.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })));
  }
  return r.data;
}
