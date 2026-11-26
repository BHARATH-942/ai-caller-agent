import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { api, setTokenGetter } from './api';

const URL = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const KEY = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
export const useSupabase = !!(URL && KEY);
const supabase: SupabaseClient | null = useSupabase ? createClient(URL!, KEY!) : null;

interface AuthCtx {
  user: { email: string } | null; loading: boolean; supabaseMode: boolean; recovery: boolean;
  signIn(email: string, password: string): Promise<void>;
  signUp(email: string, password: string, name: string): Promise<{ needsVerification: boolean }>;
  resetPassword(email: string): Promise<void>;
  updatePassword(password: string): Promise<void>;
  signOut(): Promise<void>;
}
const Ctx = createContext<AuthCtx>(null as any);
export const useAuth = () => useContext(Ctx);
const LOCAL_KEY = 'voiceblast.localToken';
const safe = { get: () => { try { return localStorage.getItem(LOCAL_KEY); } catch { return null; } }, set: (v: string | null) => { try { v ? localStorage.setItem(LOCAL_KEY, v) : localStorage.removeItem(LOCAL_KEY); } catch { /* ignore */ } } };

export const getAccessToken = async () => (supabase ? (await supabase.auth.getSession()).data.session?.access_token ?? null : safe.get());

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<{ email: string } | null>(null);
  const [loading, setLoading] = useState(true);
  const [recovery, setRecovery] = useState(false);
  setTokenGetter(getAccessToken);

  useEffect(() => {
    if (supabase) {
      supabase.auth.getSession().then(({ data }) => { setUser(data.session?.user ? { email: data.session.user.email! } : null); setLoading(false); });
      const { data: sub } = supabase.auth.onAuthStateChange((ev, s) => { setUser(s?.user ? { email: s.user.email! } : null); if (ev === 'PASSWORD_RECOVERY') setRecovery(true); });
      return () => sub.subscription.unsubscribe();
    }
    // Local mode: restore the dev session by asking the API who we are.
    (async () => {
      if (safe.get()) { try { const s = await api.get<{ profile: { email: string } }>('/settings'); setUser({ email: s.profile.email }); } catch { safe.set(null); } }
      setLoading(false);
    })();
  }, []);

  const value = useMemo<AuthCtx>(() => ({
    user, loading, recovery, supabaseMode: useSupabase,
    async signIn(email, password) {
      if (supabase) { const { error } = await supabase.auth.signInWithPassword({ email, password }); if (error) throw error; return; }
      const r = await api.post<{ token: string }>('/dev/login', { email }); safe.set(r.token); setUser({ email });
    },
    async signUp(email, password, name) {
      if (supabase) {
        const { data, error } = await supabase.auth.signUp({ email, password, options: { data: { name }, emailRedirectTo: window.location.origin } });
        if (error) throw error;
        return { needsVerification: !data.session };
      }
      const r = await api.post<{ token: string }>('/dev/login', { email, name }); safe.set(r.token); setUser({ email });
      return { needsVerification: false };
    },
    async resetPassword(email) {
      if (!supabase) throw new Error('Password reset needs Supabase. In local mode just sign in with your email.');
      const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: `${window.location.origin}/reset-password` });
      if (error) throw error;
    },
    async updatePassword(password) { const { error } = await supabase!.auth.updateUser({ password }); if (error) throw error; setRecovery(false); },
    async signOut() { if (supabase) await supabase.auth.signOut(); else { safe.set(null); setUser(null); } },
  }), [user, loading, recovery]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
