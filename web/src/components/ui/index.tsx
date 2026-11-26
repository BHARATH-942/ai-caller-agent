import * as Dialog from '@radix-ui/react-dialog';
import { cva, type VariantProps } from 'class-variance-authority';
import { AlertTriangle, ChevronLeft, ChevronRight, Loader2, X } from 'lucide-react';
import { forwardRef, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import { cn } from '@/lib/utils';

// ---------- Button ----------
const buttonVariants = cva(
  'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-lg text-sm font-medium transition-all active:scale-[.98] disabled:pointer-events-none disabled:opacity-50',
  {
    variants: {
      variant: {
        default: 'bg-primary text-primary-foreground shadow-sm hover:brightness-110 hover:shadow-pop',
        outline: 'border border-input bg-card hover:bg-muted',
        ghost: 'hover:bg-muted',
        destructive: 'bg-destructive text-white shadow-sm hover:brightness-110',
        soft: 'bg-primary-soft text-primary hover:brightness-95',
      },
      size: { default: 'h-10 px-4', sm: 'h-8 px-3 text-xs', lg: 'h-12 px-6 text-base', icon: 'h-9 w-9' },
    },
    defaultVariants: { variant: 'default', size: 'default' },
  },
);
export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> { loading?: boolean }
export const Button = forwardRef<HTMLButtonElement, ButtonProps>(({ className, variant, size, loading, children, disabled, ...p }, ref) => (
  <button ref={ref} className={cn(buttonVariants({ variant, size }), className)} disabled={disabled || loading} {...p}>
    {loading && <Loader2 className="h-4 w-4 animate-spin" />}{children}
  </button>
));

// ---------- Form controls ----------
const control = 'w-full rounded-lg border border-input bg-card px-3 text-sm shadow-sm transition-colors placeholder:text-muted-foreground/70 focus-visible:border-primary disabled:opacity-50';
export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(({ className, ...p }, ref) => <input ref={ref} className={cn(control, 'h-10', className)} {...p} />);
export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(({ className, ...p }, ref) => <textarea ref={ref} className={cn(control, 'min-h-[110px] py-2.5', className)} {...p} />);
export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement>>(({ className, children, ...p }, ref) => <select ref={ref} className={cn(control, 'h-10 pr-8', className)} {...p}>{children}</select>);
export const Label = ({ children, className }: { children: ReactNode; className?: string }) => <label className={cn('mb-1.5 block text-sm font-medium', className)}>{children}</label>;
export function Field({ label, hint, error, children, className }: { label: string; hint?: string; error?: string; children: ReactNode; className?: string }) {
  return (
    <div className={className}>
      <Label>{label}</Label>{children}
      {error ? <p className="mt-1 text-xs text-destructive" role="alert">{error}</p> : hint ? <p className="mt-1 text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  );
}
export function Checkbox({ checked, onChange, children, className }: { checked: boolean; onChange: (v: boolean) => void; children: ReactNode; className?: string }) {
  return (
    <label className={cn('flex cursor-pointer items-start gap-3 text-sm', className)}>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="mt-0.5 h-4 w-4 rounded border-input accent-[hsl(var(--primary))]" />
      <span>{children}</span>
    </label>
  );
}

// ---------- Surfaces ----------
export const Card = ({ className, children }: { className?: string; children: ReactNode }) => <div className={cn('rounded-xl border bg-card shadow-card', className)}>{children}</div>;
export const CardHeader = ({ title, description, action }: { title: string; description?: string; action?: ReactNode }) => (
  <div className="flex items-start justify-between gap-3 border-b px-5 py-4">
    <div><h3 className="font-semibold leading-tight">{title}</h3>{description && <p className="mt-0.5 text-sm text-muted-foreground">{description}</p>}</div>{action}
  </div>
);
export const PageHeader = ({ title, description, actions }: { title: string; description?: string; actions?: ReactNode }) => (
  <div className="mb-6 flex flex-wrap items-end justify-between gap-3 animate-fade-up">
    <div><h1 className="text-2xl font-bold tracking-tight">{title}</h1>{description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}</div>
    <div className="flex flex-wrap gap-2">{actions}</div>
  </div>
);

// ---------- Badges ----------
const STATUS: Record<string, string> = {
  draft: 'bg-slate-100 text-slate-700', scheduled: 'bg-sky-100 text-sky-700', queued: 'bg-sky-100 text-sky-700', running: 'bg-indigo-100 text-indigo-700',
  paused: 'bg-amber-100 text-amber-800', completed: 'bg-emerald-100 text-emerald-700', cancelled: 'bg-slate-200 text-slate-600',
  pending: 'bg-slate-100 text-slate-600', initiated: 'bg-sky-100 text-sky-700', ringing: 'bg-violet-100 text-violet-700', answered: 'bg-emerald-100 text-emerald-700',
  no_answer: 'bg-amber-100 text-amber-800', busy: 'bg-orange-100 text-orange-700', failed: 'bg-red-100 text-red-700',
  granted: 'bg-emerald-100 text-emerald-700', opted_out: 'bg-red-100 text-red-700',
};
export const label = (s: string) => s.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());
export function StatusBadge({ status, live }: { status: string; live?: boolean }) {
  const active = live && ['running', 'ringing', 'initiated', 'answered', 'queued'].includes(status);
  return <span className={cn('inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium', STATUS[status] ?? 'bg-slate-100')}>
    {active && <span className="h-1.5 w-1.5 animate-pulse2 rounded-full bg-current" />}{label(status)}</span>;
}
export const DemoBadge = () => <span title="Simulated — no real call was placed" className="rounded-md border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-amber-700">Demo</span>;

// ---------- Feedback ----------
export const Skeleton = ({ className }: { className?: string }) => <div className={cn('animate-pulse2 rounded-md bg-muted', className)} />;
export const Spinner = () => <Loader2 className="h-5 w-5 animate-spin text-primary" />;
export function EmptyState({ icon, title, description, action }: { icon: ReactNode; title: string; description?: string; action?: ReactNode }) {
  return <div className="flex flex-col items-center px-6 py-14 text-center animate-fade-up">
    <div className="mb-4 grid h-14 w-14 place-items-center rounded-2xl bg-primary-soft text-primary">{icon}</div>
    <h3 className="font-semibold">{title}</h3>{description && <p className="mt-1 max-w-sm text-sm text-muted-foreground">{description}</p>}{action && <div className="mt-4">{action}</div>}
  </div>;
}
export function ErrorState({ error, retry }: { error: unknown; retry?: () => void }) {
  return <div className="flex flex-col items-center px-6 py-12 text-center">
    <AlertTriangle className="mb-3 h-8 w-8 text-destructive" /><p className="font-medium">Something went wrong</p>
    <p className="mt-1 text-sm text-muted-foreground">{(error as Error)?.message ?? 'Unknown error'}</p>{retry && <Button variant="outline" size="sm" className="mt-4" onClick={retry}>Try again</Button>}
  </div>;
}
export const Progress = ({ value, className }: { value: number; className?: string }) => (
  <div className={cn('h-2.5 w-full overflow-hidden rounded-full bg-muted', className)} role="progressbar" aria-valuenow={Math.round(value)} aria-valuemin={0} aria-valuemax={100}>
    <div className="h-full rounded-full bg-gradient-to-r from-indigo-500 to-violet-500 transition-all duration-500" style={{ width: `${Math.min(100, Math.max(0, value))}%` }} />
  </div>
);

// ---------- Pagination ----------
export function Pagination({ page, pageSize, total, onPage }: { page: number; pageSize: number; total: number; onPage: (p: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  return <div className="flex items-center justify-between gap-3 border-t px-4 py-3 text-sm text-muted-foreground">
    <span className="tabular">{total === 0 ? 'No results' : `${(page - 1) * pageSize + 1}–${Math.min(page * pageSize, total)} of ${total}`}</span>
    <div className="flex items-center gap-1">
      <Button variant="outline" size="icon" className="h-8 w-8" disabled={page <= 1} onClick={() => onPage(page - 1)} aria-label="Previous page"><ChevronLeft className="h-4 w-4" /></Button>
      <span className="px-2 tabular">{page} / {pages}</span>
      <Button variant="outline" size="icon" className="h-8 w-8" disabled={page >= pages} onClick={() => onPage(page + 1)} aria-label="Next page"><ChevronRight className="h-4 w-4" /></Button>
    </div>
  </div>;
}

// ---------- Stat card ----------
export function StatCard({ title, value, sub, icon, tone = 'indigo', loading }: { title: string; value: ReactNode; sub?: string; icon: ReactNode; tone?: 'indigo' | 'emerald' | 'red' | 'amber' | 'violet' | 'sky'; loading?: boolean }) {
  const tones = { indigo: 'bg-indigo-50 text-indigo-600', emerald: 'bg-emerald-50 text-emerald-600', red: 'bg-red-50 text-red-600', amber: 'bg-amber-50 text-amber-600', violet: 'bg-violet-50 text-violet-600', sky: 'bg-sky-50 text-sky-600' };
  return <Card className="p-5 transition-shadow hover:shadow-lg animate-fade-up">
    <div className="flex items-start justify-between"><p className="text-sm text-muted-foreground">{title}</p><div className={cn('grid h-9 w-9 place-items-center rounded-lg', tones[tone])}>{icon}</div></div>
    {loading ? <Skeleton className="mt-3 h-8 w-20" /> : <p className="tabular mt-2 text-3xl font-bold tracking-tight">{value}</p>}
    {sub && <p className="mt-1 text-xs text-muted-foreground">{sub}</p>}
  </Card>;
}

// ---------- Modal ----------
export function Modal({ open, onOpenChange, title, description, children, footer }: { open: boolean; onOpenChange: (o: boolean) => void; title: string; description?: string; children?: ReactNode; footer?: ReactNode }) {
  return <Dialog.Root open={open} onOpenChange={onOpenChange}>
    <Dialog.Portal>
      <Dialog.Overlay className="fixed inset-0 z-50 bg-navy-950/60 backdrop-blur-sm animate-fade-up" />
      <Dialog.Content className="fixed left-1/2 top-1/2 z-50 max-h-[90vh] w-[calc(100%-2rem)] max-w-lg -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-2xl border bg-card p-6 shadow-2xl animate-fade-up">
        <Dialog.Title className="text-lg font-semibold">{title}</Dialog.Title>
        {description ? <Dialog.Description className="mt-1 text-sm text-muted-foreground">{description}</Dialog.Description> : <Dialog.Description className="sr-only">{title}</Dialog.Description>}
        <div className="mt-4">{children}</div>
        {footer && <div className="mt-6 flex flex-wrap justify-end gap-2">{footer}</div>}
        <Dialog.Close className="absolute right-4 top-4 rounded-md p-1 text-muted-foreground hover:bg-muted" aria-label="Close"><X className="h-4 w-4" /></Dialog.Close>
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>;
}

// ---------- Table shell ----------
export const Table = ({ children }: { children: ReactNode }) => <div className="overflow-x-auto"><table className="w-full text-sm">{children}</table></div>;
export const Th = ({ children, onClick, active, dir, className }: { children?: ReactNode; onClick?: () => void; active?: boolean; dir?: string; className?: string }) => (
  <th className={cn('whitespace-nowrap bg-muted/50 px-4 py-2.5 text-left text-xs font-semibold uppercase tracking-wide text-muted-foreground', onClick && 'cursor-pointer select-none hover:text-foreground', className)} onClick={onClick}>
    {children}{active && <span className="ml-1">{dir === 'asc' ? '↑' : '↓'}</span>}
  </th>
);
export const Td = ({ children, className }: { children?: ReactNode; className?: string }) => <td className={cn('whitespace-nowrap border-t px-4 py-3', className)}>{children}</td>;
export const TableSkeleton = ({ rows = 5, cols = 5 }: { rows?: number; cols?: number }) => (
  <div className="space-y-3 p-5">{Array.from({ length: rows }).map((_, i) => <div key={i} className="flex gap-4">{Array.from({ length: cols }).map((__, j) => <Skeleton key={j} className="h-5 flex-1" />)}</div>)}</div>
);
