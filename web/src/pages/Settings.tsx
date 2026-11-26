import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { AlertOctagon, CheckCircle2, Download, Mic2, PhoneCall, ShieldCheck, Trash2, UserRound, XCircle } from 'lucide-react';
import { api } from '@/lib/api';
import type { SettingsPayload } from '@/lib/types';
import { Button, Card, CardHeader, ErrorState, Field, Input, PageHeader, Select, Skeleton, Table, Td, Th } from '@/components/ui';
import { fmtDate } from '@/lib/utils';
import { useAuth } from '@/lib/auth';
import { TimezoneSelect } from '@/components/TimezoneSelect';

const Row = ({ ok, children }: { ok: boolean; children: React.ReactNode }) => <p className="flex items-center gap-2 text-sm">{ok ? <CheckCircle2 className="h-4 w-4 text-emerald-600" /> : <XCircle className="h-4 w-4 text-amber-600" />}{children}</p>;

export default function SettingsPage() {
  const qc = useQueryClient(); const { supabaseMode } = useAuth();
  const { data, isLoading, error, refetch } = useQuery({ queryKey: ['settings'], queryFn: () => api.get<SettingsPayload>('/settings') });
  const optOuts = useQuery({ queryKey: ['optouts'], queryFn: () => api.get<{ data: { id: string; phone: string; opted_out_at: string; source: string }[] }>('/settings/opt-outs') });
  const [name, setName] = useState(''); const [phone, setPhone] = useState(''); const [prefs, setPrefs] = useState<SettingsPayload['preferences'] | null>(null);
  const [newOpt, setNewOpt] = useState(''); const [testRes, setTestRes] = useState<{ ok: boolean; message: string } | null>(null);
  useEffect(() => { if (data) { setName(data.profile.name); setPhone(data.profile.phoneVerified ?? ''); setPrefs(data.preferences); } }, [data]);
  const done = (msg: string) => () => { toast.success(msg); qc.invalidateQueries({ queryKey: ['settings'] }); qc.invalidateQueries({ queryKey: ['optouts'] }); };
  const fail = (e: Error) => toast.error(e.message);
  const saveProfile = useMutation({ mutationFn: () => api.put('/settings/profile', { name, phoneVerified: phone || null }), onSuccess: done('Profile saved'), onError: fail });
  const savePrefs = useMutation({ mutationFn: () => api.put('/settings/preferences', prefs), onSuccess: done('Defaults saved'), onError: fail });
  const kill = useMutation({ mutationFn: (enabled: boolean) => api.post<{ paused: number }>('/settings/kill-switch', { enabled }), onSuccess: (r, en) => { toast[en ? 'error' : 'success'](en ? `Kill switch ON — ${r.paused} campaign(s) paused` : 'Kill switch off'); qc.invalidateQueries(); }, onError: fail });
  const addOpt = useMutation({ mutationFn: () => api.post('/settings/opt-outs', { phone: newOpt, source: 'manual' }), onSuccess: () => { setNewOpt(''); done('Added to opt-out list')(); }, onError: fail });
  const delOpt = useMutation({ mutationFn: (id: string) => api.del(`/settings/opt-outs/${id}`), onSuccess: done('Removed from opt-out list'), onError: fail });
  const test = useMutation({ mutationFn: () => api.post<{ ok: boolean; message: string }>('/settings/provider/test'), onSuccess: setTestRes, onError: fail });
  async function exportData() {
    const blob = await api.get<Blob>('/settings/export'); const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'voiceblast-export.json'; a.click(); URL.revokeObjectURL(a.href);
  }

  if (error) return <Card><ErrorState error={error} retry={() => refetch()} /></Card>;
  if (isLoading || !data || !prefs) return <div className="space-y-4"><Skeleton className="h-10 w-64" /><Skeleton className="h-48" /><Skeleton className="h-48" /></div>;
  const p = data.provider; const hl = data.hardLimits; const d = prefs.defaults;
  const setD = (k: string, v: unknown) => setPrefs({ ...prefs, defaults: { ...d, [k]: v } as any });
  const num = (k: string, min: number, max: number, l: string, hint?: string) => <Field label={l} hint={hint ?? `${min}–${max}`}><Input type="number" min={min} max={max} value={(d as any)[k]} onChange={(e) => setD(k, Number(e.target.value))} /></Field>;

  return <>
    <PageHeader title="Settings" description="Account, provider, limits and privacy." />
    <div className="grid gap-6 xl:grid-cols-2">
      <Card className={data.killSwitch ? 'border-red-300 xl:col-span-2' : 'xl:col-span-2'}>
        <div className="flex flex-wrap items-center justify-between gap-4 p-5">
          <div className="flex items-center gap-3"><div className="grid h-11 w-11 place-items-center rounded-xl bg-red-50 text-red-600"><AlertOctagon className="h-5 w-5" /></div>
            <div><h3 className="font-semibold">Emergency kill switch</h3><p className="text-sm text-muted-foreground">Instantly pauses every running campaign and blocks launches until switched off.</p></div></div>
          <Button variant={data.killSwitch ? 'outline' : 'destructive'} loading={kill.isPending} onClick={() => kill.mutate(!data.killSwitch)}>{data.killSwitch ? 'Switch off' : 'Stop all campaigns now'}</Button>
        </div>
      </Card>

      <Card><CardHeader title="Account" action={<UserRound className="h-4 w-4 text-muted-foreground" />} /><div className="space-y-3 p-5">
        <Field label="Name"><Input value={name} onChange={(e) => setName(e.target.value)} /></Field><Field label="Email"><Input value={data.profile.email ?? ''} disabled /></Field>
        <Field label="Your phone number" hint="Test calls are only ever placed to this number. With a trial telephony account it usually must be verified with the provider first."><Input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+91 98765 43210" /></Field>
        <Button loading={saveProfile.isPending} onClick={() => saveProfile.mutate()}>Save profile</Button></div></Card>

      <Card><CardHeader title="Calling provider" action={<PhoneCall className="h-4 w-4 text-muted-foreground" />} /><div className="space-y-3 p-5">
        <Row ok={!p.demoMode}>Mode: <b>{p.demoMode ? 'DEMO (simulated calls)' : 'LIVE'}</b></Row>
        <Row ok={p.configured}>Active provider: <b>{p.activeProvider}</b></Row>
        {p.requestedProvider !== 'demo' && p.demoMode && <p className="rounded-lg bg-amber-50 p-3 text-xs text-amber-800">TELEPHONY_PROVIDER is “{p.requestedProvider}” but these are missing, so the server stays in demo mode: <code className="font-mono">{p.missing.join(', ')}</code></p>}
        {p.balance && <Row ok>Provider balance: <b>{p.balance.balance} {p.balance.currency}</b></Row>}
        <div className="flex items-center gap-3"><Button variant="outline" size="sm" loading={test.isPending} onClick={() => test.mutate()}>Test connection</Button>{testRes && <span className={`text-sm ${testRes.ok ? 'text-emerald-700' : 'text-amber-700'}`}>{testRes.message}</span>}</div>
        <details className="rounded-lg border bg-muted/40 p-3 text-sm"><summary className="cursor-pointer font-medium">How to connect a real provider</summary>
          <ol className="mt-2 list-decimal space-y-1.5 pl-5 text-muted-foreground">
            <li>Create a Twilio account and copy the Account SID and Auth Token. Twilio is paid; trial accounts have restrictions — check Twilio's current terms.</li>
            <li>Get a voice-capable number (or verified caller ID) that you own.</li>
            <li>Put a public HTTPS URL for this API in <code className="font-mono text-xs">PUBLIC_BASE_URL</code> (e.g. an ngrok tunnel locally).</li>
            <li>In <code className="font-mono text-xs">server/.env</code> set <code className="font-mono text-xs">TELEPHONY_PROVIDER=twilio</code>, <code className="font-mono text-xs">TELEPHONY_ACCOUNT_ID</code>, <code className="font-mono text-xs">TELEPHONY_API_SECRET</code>, <code className="font-mono text-xs">TELEPHONY_FROM_NUMBER</code>, then restart the API.</li>
            <li>Credentials live only on the server — never in the browser.</li></ol>
          {p.webhookUrl && <p className="mt-2 break-all text-xs">Status webhook (set automatically per call): <code className="font-mono">{p.webhookUrl}</code></p>}</details></div></Card>

      <Card><CardHeader title="Voice (text-to-speech)" action={<Mic2 className="h-4 w-4 text-muted-foreground" />} /><div className="space-y-3 p-5">
        <Row ok={data.tts.available}>TTS engine: <b>{data.tts.engine}</b></Row><p className="text-xs text-muted-foreground">{data.tts.note}</p>
        <div className="grid gap-3 sm:grid-cols-2"><Field label="Default language"><Select value={prefs.defaultLanguage} onChange={(e) => setPrefs({ ...prefs, defaultLanguage: e.target.value })}>
          {[['en', 'English (US)'], ['en-IN', 'English (India)'], ['hi', 'Hindi'], ['ta', 'Tamil'], ['te', 'Telugu'], ['es', 'Spanish'], ['fr', 'French']].map(([c, l]) => <option key={c} value={c}>{l}</option>)}</Select></Field>
          <Field label={`Speech rate: ${d.voiceRate.toFixed(1)}×`}><input type="range" min={0.5} max={1.5} step={0.1} value={d.voiceRate} onChange={(e) => setD('voiceRate', Number(e.target.value))} className="mt-3 w-full accent-[hsl(var(--primary))]" /></Field></div>
        <Field label="Default sender identity" hint="Spoken at the start of every call: “This is an automated announcement from …”"><Input value={d.senderName} onChange={(e) => setD('senderName', e.target.value)} /></Field></div></Card>

      <Card><CardHeader title="Campaign limits" description={`Server ceilings: ${hl.maxRecipients} recipients, ${hl.maxCallsPerMinute} calls/min, ${hl.maxConcurrent} concurrent.`} action={<ShieldCheck className="h-4 w-4 text-muted-foreground" />} />
        <div className="grid gap-3 p-5 sm:grid-cols-2">
          <Field label="Max recipients per campaign" hint={`1–${hl.maxRecipients}`}><Input type="number" min={1} max={hl.maxRecipients} value={prefs.maxRecipients} onChange={(e) => setPrefs({ ...prefs, maxRecipients: Number(e.target.value) })} /></Field>
          {num('callsPerMinute', 1, hl.maxCallsPerMinute, 'Calls per minute')}{num('maxConcurrent', 1, hl.maxConcurrent, 'Max concurrent calls')}{num('maxRetries', 0, 3, 'Retry attempts')}
          {num('retryDelayMinutes', 1, 1440, 'Retry delay (minutes)')}{num('cooldownMinutes', 5, 10080, 'Same-number cooldown (min)', 'Prevents calling someone again too soon')}
          <Field label="Calling hours from"><Input type="time" value={d.windowStart} onChange={(e) => setD('windowStart', e.target.value)} /></Field><Field label="Calling hours until"><Input type="time" value={d.windowEnd} onChange={(e) => setD('windowEnd', e.target.value)} /></Field>
          <Field label="Timezone" className="sm:col-span-2"><TimezoneSelect value={d.timezone} onChange={(v) => setD('timezone', v)} /></Field>
          <div className="sm:col-span-2"><Button loading={savePrefs.isPending} onClick={() => savePrefs.mutate()}>Save defaults</Button></div></div></Card>

      <Card><CardHeader title="Privacy & compliance" /><div className="space-y-4 p-5">
        <p className="rounded-lg bg-primary-soft p-3 text-sm text-foreground/80"><b>Consent policy.</b> Only call people who have agreed to receive these calls. VoiceBlast never spoofs caller ID, never generates or scrapes numbers, and always announces the sender. Opted-out numbers are excluded from every future campaign.</p>
        <div><p className="mb-2 text-sm font-medium">Opt-out list</p>
          <div className="flex gap-2"><Input placeholder="Add a number to never call" value={newOpt} onChange={(e) => setNewOpt(e.target.value)} /><Button variant="outline" disabled={!newOpt} loading={addOpt.isPending} onClick={() => addOpt.mutate()}>Add</Button></div>
          {optOuts.data?.data.length ? <div className="mt-3 max-h-52 overflow-auto rounded-lg border"><Table><thead><tr><Th>Number</Th><Th>Since</Th><Th /></tr></thead><tbody>{optOuts.data.data.map((o) => <tr key={o.id}><Td className="font-mono text-xs">{o.phone}</Td><Td className="text-muted-foreground">{fmtDate(o.opted_out_at)}</Td><Td><Button variant="ghost" size="sm" onClick={() => delOpt.mutate(o.id)}>Remove</Button></Td></tr>)}</tbody></Table></div> : <p className="mt-2 text-sm text-muted-foreground">No opted-out numbers.</p>}</div>
        <div className="flex flex-wrap gap-2"><Button variant="outline" onClick={exportData}><Download className="h-4 w-4" />Export my data</Button>
          <Button variant="outline" className="text-destructive" onClick={async () => { if (confirm('Permanently delete ALL your contacts?')) { const r = await api.del<any>('/settings/contacts').catch((e) => toast.error(e.message)); r && toast.success(`${r.deleted} contacts deleted`); } }}><Trash2 className="h-4 w-4" />Delete all contacts</Button></div></div></Card>
    </div>
    <p className="mt-6 text-xs text-muted-foreground">{data.localMode ? 'Running in local mode (embedded database).' : 'Connected to Supabase.'} {supabaseMode ? '' : 'Sign-in is passwordless in local mode.'}</p>
  </>;
}
