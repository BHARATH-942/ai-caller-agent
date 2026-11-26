const BASE = import.meta.env.VITE_API_URL ?? '';
let tokenGetter: () => Promise<string | null> = async () => null;
export const setTokenGetter = (fn: () => Promise<string | null>) => { tokenGetter = fn; };
export const apiBase = BASE;

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public details?: any) { super(message); }
}

async function request<T>(path: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
  const token = await tokenGetter();
  const headers: Record<string, string> = { ...(init.headers as any) };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (init.json !== undefined) { headers['Content-Type'] = 'application/json'; init.body = JSON.stringify(init.json); }
  const res = await fetch(`${BASE}/api${path}`, { ...init, headers });
  if (res.status === 204) return undefined as T;
  const ct = res.headers.get('content-type') ?? '';
  if (!res.ok) {
    const e = ct.includes('json') ? await res.json().catch(() => ({})) : {};
    throw new ApiError(res.status, e?.error?.code ?? 'error', e?.error?.message ?? `Request failed (${res.status})`, e?.error?.details);
  }
  return (ct.includes('json') ? res.json() : res.blob()) as Promise<T>;
}

export const api = {
  get: <T>(p: string) => request<T>(p),
  post: <T>(p: string, json?: unknown) => request<T>(p, { method: 'POST', json: json ?? {} }),
  put: <T>(p: string, json: unknown) => request<T>(p, { method: 'PUT', json }),
  del: <T>(p: string) => request<T>(p, { method: 'DELETE' }),
  upload: <T>(p: string, form: FormData) => request<T>(p, { method: 'POST', body: form }),
};
export const qs = (o: Record<string, unknown>) => {
  const p = new URLSearchParams();
  Object.entries(o).forEach(([k, v]) => { if (v !== undefined && v !== null && v !== '' && v !== 'all') p.set(k, String(v)); });
  const s = p.toString();
  return s ? `?${s}` : '';
};
