import { useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { toast } from 'sonner';
import { CheckCircle2, ShieldCheck, Zap } from 'lucide-react';
import { Button, Field, Input } from '@/components/ui';
import { Logo } from '@/components/layout/AppShell';
import { useAuth } from '@/lib/auth';

const schema = z.object({ name: z.string().optional(), email: z.email('Enter a valid email'), password: z.string().optional() });
type F = z.infer<typeof schema>;

export function AuthPage({ mode }: { mode: 'login' | 'signup' | 'forgot' }) {
  const { signIn, signUp, resetPassword, user, supabaseMode } = useAuth();
  const nav = useNavigate();
  const loc = useLocation() as any;
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const { register, handleSubmit, setError, formState: { errors } } = useForm<F>({ resolver: zodResolver(schema) });
  if (user) return <Navigate to={loc.state?.from ?? '/'} replace />;
  const needsPw = supabaseMode && mode !== 'forgot';

  const submit = handleSubmit(async (v) => {
    if (needsPw && (!v.password || v.password.length < 8)) { setError('password', { message: 'At least 8 characters' }); return; }
    setBusy(true);
    try {
      if (mode === 'login') { await signIn(v.email, v.password ?? ''); nav(loc.state?.from ?? '/', { replace: true }); }
      else if (mode === 'signup') { const r = await signUp(v.email, v.password ?? '', v.name ?? ''); if (r.needsVerification) setNotice('Check your inbox and click the verification link, then sign in.'); else nav('/', { replace: true }); }
      else { await resetPassword(v.email); setNotice('If that email exists, a reset link is on its way.'); }
    } catch (e: any) { toast.error(e.message ?? 'Something went wrong'); } finally { setBusy(false); }
  });

  const title = { login: 'Welcome back', signup: 'Create your account', forgot: 'Reset your password' }[mode];
  return (
    <div className="grid min-h-screen lg:grid-cols-2">
      <div className="relative hidden flex-col justify-between overflow-hidden bg-navy-900 p-12 text-white lg:flex">
        <div className="absolute -right-24 -top-24 h-96 w-96 rounded-full bg-indigo-600/30 blur-3xl" /><div className="absolute -bottom-32 -left-16 h-96 w-96 rounded-full bg-violet-600/25 blur-3xl" />
        <Logo dark />
        <div className="relative max-w-md">
          <h2 className="text-4xl font-bold leading-tight tracking-tight">Announce to everyone.<br />Without picking up a phone.</h2>
          <p className="mt-4 text-slate-300">Send consent-based voice announcements for events, reminders and invitations — with queues, retries, and live status.</p>
          <ul className="mt-8 space-y-3 text-sm text-slate-200">
            {[[Zap, 'Rate-limited queue with retries and live call tracking'], [ShieldCheck, 'Consent gate, opt-outs, calling windows, kill switch'], [CheckCircle2, 'Full demo mode — try everything free, no calls placed']].map(([I, t]: any) => (
              <li key={t} className="flex items-center gap-3"><I className="h-4 w-4 text-indigo-300" />{t}</li>))}
          </ul>
        </div>
        <p className="relative text-xs text-slate-400">For authorized, opted-in recipients only.</p>
      </div>
      <div className="flex items-center justify-center bg-aurora p-6">
        <form onSubmit={submit} className="w-full max-w-sm animate-fade-up space-y-4" noValidate>
          <div className="lg:hidden"><Logo /></div>
          <div><h1 className="text-2xl font-bold tracking-tight">{title}</h1>
            {!supabaseMode && <p className="mt-1 rounded-lg bg-amber-50 p-2.5 text-xs text-amber-800">Local mode: passwordless sign-in for trying the app offline. Configure Supabase for real accounts.</p>}</div>
          {notice ? <p className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p> : <>
            {mode === 'signup' && <Field label="Name"><Input {...register('name')} autoComplete="name" placeholder="Asha Rao" /></Field>}
            <Field label="Email" error={errors.email?.message}><Input type="email" {...register('email')} autoComplete="email" placeholder="you@example.com" /></Field>
            {needsPw && <Field label="Password" error={errors.password?.message}><Input type="password" {...register('password')} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} /></Field>}
            <Button type="submit" className="w-full" loading={busy}>{{ login: 'Sign in', signup: 'Create account', forgot: 'Send reset link' }[mode]}</Button>
          </>}
          <div className="flex justify-between text-sm text-muted-foreground">
            {mode === 'login' ? <><Link className="text-primary hover:underline" to="/signup">Create account</Link>{supabaseMode && <Link className="hover:underline" to="/forgot-password">Forgot password?</Link>}</> : <Link className="text-primary hover:underline" to="/login">← Back to sign in</Link>}
          </div>
        </form>
      </div>
    </div>
  );
}

export function ResetPasswordPage() {
  const { updatePassword, recovery } = useAuth();
  const nav = useNavigate();
  const { register, handleSubmit, formState: { errors } } = useForm<{ password: string }>({ resolver: zodResolver(z.object({ password: z.string().min(8, 'At least 8 characters') })) });
  return (
    <div className="grid min-h-screen place-items-center bg-aurora p-6">
      <form className="w-full max-w-sm space-y-4" onSubmit={handleSubmit(async (v) => { try { await updatePassword(v.password); toast.success('Password updated'); nav('/'); } catch (e: any) { toast.error(e.message); } })}>
        <Logo /><h1 className="text-2xl font-bold">Choose a new password</h1>
        {!recovery && <p className="text-sm text-muted-foreground">Open this page from the link in your reset email.</p>}
        <Field label="New password" error={errors.password?.message}><Input type="password" {...register('password')} autoComplete="new-password" /></Field>
        <Button className="w-full" type="submit" disabled={!recovery}>Update password</Button>
      </form>
    </div>
  );
}
