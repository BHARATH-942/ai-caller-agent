import { useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { BarChart3, Contact, History, LayoutDashboard, LogOut, Megaphone, Menu, PlusCircle, Settings, ShieldAlert, X } from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useRealtime } from '@/lib/realtime';
import type { SettingsPayload } from '@/lib/types';
import { cn } from '@/lib/utils';

const NAV = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard, end: true }, { to: '/campaigns', label: 'Campaigns', icon: Megaphone, end: true },
  { to: '/campaigns/new', label: 'Create Campaign', icon: PlusCircle }, { to: '/contacts', label: 'Contacts', icon: Contact },
  { to: '/calls', label: 'Call History', icon: History }, { to: '/analytics', label: 'Analytics', icon: BarChart3 }, { to: '/settings', label: 'Settings', icon: Settings },
];

export const Logo = ({ dark }: { dark?: boolean }) => (
  <div className="flex items-center gap-2.5">
    <div className="grid h-9 w-9 place-items-center rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 shadow-pop">
      <svg viewBox="0 0 32 32" className="h-5 w-5"><path d="M8 13v6M12 9v14M16 6v20M20 10v12M24 14v4" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" /></svg>
    </div>
    <span className={cn('text-lg font-bold tracking-tight', dark ? 'text-white' : '')}>Voice<span className="text-indigo-400">Blast</span></span>
  </div>
);

export default function AppShell() {
  const { user, signOut } = useAuth();
  const nav = useNavigate();
  const [open, setOpen] = useState(false);
  useRealtime(true);
  const { data: settings } = useQuery({ queryKey: ['settings'], queryFn: () => api.get<SettingsPayload>('/settings') });
  const initials = (settings?.profile.name || user?.email || '?').slice(0, 2).toUpperCase();

  const sidebar = (
    <div className="flex h-full flex-col bg-navy-900 text-slate-300">
      <div className="flex h-16 items-center justify-between px-5"><Logo dark /><button className="lg:hidden" onClick={() => setOpen(false)} aria-label="Close menu"><X className="h-5 w-5" /></button></div>
      <nav className="flex-1 space-y-1 px-3 py-3">
        {NAV.map(({ to, label, icon: Icon, end }) => (
          <NavLink key={to} to={to} end={end} onClick={() => setOpen(false)}
            className={({ isActive }) => cn('group flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors', isActive ? 'bg-indigo-500/15 text-white shadow-[inset_2px_0_0_#818cf8]' : 'hover:bg-white/5 hover:text-white')}>
            <Icon className="h-[18px] w-[18px]" />{label}
          </NavLink>
        ))}
      </nav>
      <div className="m-3 flex items-center gap-3 rounded-xl bg-navy-800 p-3">
        <div className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-gradient-to-br from-indigo-400 to-violet-500 text-xs font-bold text-white">{initials}</div>
        <div className="min-w-0 flex-1"><p className="truncate text-sm font-medium text-white">{settings?.profile.name || 'Account'}</p><p className="truncate text-xs text-slate-400">{user?.email}</p></div>
        <button onClick={async () => { await signOut(); nav('/login'); }} className="rounded-md p-1.5 text-slate-400 hover:bg-white/10 hover:text-white" aria-label="Sign out"><LogOut className="h-4 w-4" /></button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-aurora">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 lg:block">{sidebar}</aside>
      {open && <div className="fixed inset-0 z-40 lg:hidden"><div className="absolute inset-0 bg-navy-950/60" onClick={() => setOpen(false)} /><div className="absolute inset-y-0 left-0 w-72 animate-fade-up">{sidebar}</div></div>}
      <div className="lg:pl-64">
        <header className="sticky top-0 z-20 flex h-14 items-center gap-3 border-b bg-background/80 px-4 backdrop-blur lg:hidden">
          <button onClick={() => setOpen(true)} aria-label="Open menu"><Menu className="h-5 w-5" /></button><Logo />
        </header>
        {settings?.killSwitch && <div className="flex items-center gap-2 bg-red-600 px-4 py-2 text-sm font-medium text-white"><ShieldAlert className="h-4 w-4" />Kill switch is ON — all campaigns are paused and launches are blocked. Disable it in Settings.</div>}
        {settings?.provider.demoMode && <div className="border-b border-amber-200 bg-amber-50 px-4 py-2 text-center text-xs font-medium text-amber-800">DEMO MODE — calls are simulated. No real phone is ever dialled and nothing is billed.</div>}
        <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8"><Outlet /></main>
      </div>
    </div>
  );
}
