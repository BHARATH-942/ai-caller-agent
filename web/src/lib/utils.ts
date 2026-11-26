import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';
export const cn = (...i: ClassValue[]) => twMerge(clsx(i));
export const fmtDate = (d?: string | null) => (d ? new Date(d).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '—');
export const fmtDay = (d?: string | null) => (d ? new Date(d).toLocaleDateString(undefined, { dateStyle: 'medium' }) : '—');
export const fmtDuration = (s?: number | null) => { if (!s) return '—'; const m = Math.floor(s / 60); return m ? `${m}m ${s % 60}s` : `${s}s`; };
export const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);
export const maskPhone = (p: string) => (p.length > 6 ? `${p.slice(0, 3)}${'•'.repeat(Math.max(0, p.length - 7))}${p.slice(-4)}` : p);
