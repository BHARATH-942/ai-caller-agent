import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { toast } from 'sonner';
import { AlertTriangle, ArrowLeft, ArrowRight, Check, FileAudio, FileText, Phone, Play, Rocket, Save, Trash2, Upload, UserPlus, Volume2, X } from 'lucide-react';
import { api, qs } from '@/lib/api';
import type { Campaign, Contact, Paged, SettingsPayload } from '@/lib/types';
import { cn } from '@/lib/utils';
import { Button, Card, CardHeader, Checkbox, Field, Input, Modal, PageHeader, Select, Skeleton, Textarea } from '@/components/ui';
import { TimezoneSelect } from '@/components/TimezoneSelect';

const STEPS = ['Campaign', 'Recipients', 'Announcement', 'Voice', 'Call settings', 'Review'];
const CATEGORIES = ['Event', 'Party', 'College', 'Reminder', 'Other'] as const;
interface Recip { phone: string; name?: string }
interface Parsed { valid: Recip[]; invalid: { raw: string; reason: string }[]; duplicates: number }
interface TtsInfo { available: boolean; note: string; engine: string; languages: { code: string; label: string }[]; voices: { id: string; label: string; language: string; gender: string }[] }

const buildSchema = (hl: { maxCallsPerMinute: number; maxConcurrent: number }) => z.object({
  name: z.string().trim().min(2, 'Give your campaign a name').max(120), description: z.string().max(500).optional(), category: z.enum(CATEGORIES),
  audioSource: z.enum(['tts', 'upload']), messageText: z.string().max(1000, 'Max 1000 characters').optional(), language: z.string(), voice: z.string().optional(),
  voiceRate: z.number().min(0.5).max(1.5), voicePitch: z.number().min(0).max(100), senderName: z.string().trim().min(2, 'Say who the call is from').max(80),
  callsPerMinute: z.number().int().min(1).max(hl.maxCallsPerMinute, `Max ${hl.maxCallsPerMinute}`), maxConcurrent: z.number().int().min(1).max(hl.maxConcurrent, `Max ${hl.maxConcurrent}`),
  delaySeconds: z.number().int().min(0).max(300), maxRetries: z.number().int().min(0).max(3), retryDelayMinutes: z.number().int().min(1).max(1440),
  timeoutSeconds: z.number().int().min(15).max(60), windowStart: z.string(), windowEnd: z.string(), timezone: z.string(), scheduledAt: z.string().optional(),
}).refine((v) => v.windowStart < v.windowEnd, { path: ['windowEnd'], message: 'Must be after the start time' });
type F = z.infer<ReturnType<typeof buildSchema>>;
const STEP_FIELDS: (keyof F)[][] = [['name', 'description', 'category'], [], ['messageText'], ['language', 'voiceRate', 'voicePitch'], ['senderName', 'callsPerMinute', 'maxConcurrent', 'delaySeconds', 'maxRetries', 'retryDelayMinutes', 'timeoutSeconds', 'windowStart', 'windowEnd', 'timezone'], []];
const toLocalInput = (iso?: string | null) => (iso ? new Date(new Date(iso).getTime() - new Date(iso).getTimezoneOffset() * 60000).toISOString().slice(0, 16) : '');

export default function CampaignWizard() {
  const { id } = useParams(); const nav = useNavigate(); const qc = useQueryClient();
  const [step, setStep] = useState(0); const [draftId, setDraftId] = useState<string | null>(id ?? null);
  const [recips, setRecips] = useState<Recip[]>([]); const [invalid, setInvalid] = useState<Parsed['invalid']>([]); const [dups, setDups] = useState(0);
  const [audioUrl, setAudioUrl] = useState<string | null>(null); const [consent, setConsent] = useState(false); const [confirmOpen, setConfirmOpen] = useState(false);

  const settings = useQuery({ queryKey: ['settings'], queryFn: () => api.get<SettingsPayload>('/settings') });
  const tts = useQuery({ queryKey: ['tts'], queryFn: () => api.get<TtsInfo>('/tts') });
  const existing = useQuery({ queryKey: ['campaign', id, 'edit'], enabled: !!id, queryFn: () => api.get<{ campaign: Campaign; recipients?: Recip[] }>(`/campaigns/${id}`) });
  const hl = settings.data?.hardLimits ?? { maxCallsPerMinute: 30, maxConcurrent: 5, maxRecipients: 1000 };
  const schema = useMemo(() => buildSchema(hl), [hl.maxCallsPerMinute, hl.maxConcurrent]); // eslint-disable-line
  const form = useForm<F>({ resolver: zodResolver(schema), mode: 'onTouched', defaultValues: { category: 'Event', audioSource: 'tts', language: 'en', voiceRate: 1, voicePitch: 50, senderName: '', callsPerMinute: 10, maxConcurrent: 2, delaySeconds: 3, maxRetries: 1, retryDelayMinutes: 15, timeoutSeconds: 30, windowStart: '09:00', windowEnd: '20:00', timezone: 'Asia/Kolkata', name: '', description: '', messageText: '', voice: '' } });
  const { register, watch, setValue, trigger, getValues, reset, formState: { errors } } = form;
  const v = watch();

  // Defaults from the user's saved preferences (new campaigns only)
  useEffect(() => {
    if (id || !settings.data) return;
    const { defaults: d, defaultLanguage, defaultVoice } = settings.data.preferences;
    reset({ ...getValues(), ...d, language: defaultLanguage, voice: defaultVoice, senderName: d.senderName === 'the organizers' ? (settings.data.profile.name || d.senderName) : d.senderName }, { keepDirtyValues: true });
  }, [settings.data]); // eslint-disable-line
  // Load an existing draft
  useEffect(() => {
    const c = existing.data?.campaign; if (!c) return;
    if (c.status !== 'draft') { toast.error('Only drafts can be edited.'); nav(`/campaigns/${c.id}`, { replace: true }); return; }
    reset({ ...c.settings, name: c.name, description: c.description ?? '', category: c.category as any, audioSource: c.audio_source, messageText: c.message_text ?? '', language: c.language, voice: c.voice ?? '', scheduledAt: toLocalInput(c.scheduled_at) });
    setAudioUrl(c.audio_url); setRecips((existing.data!.recipients ?? []).map((r) => ({ phone: r.phone, name: r.name ?? undefined })));
  }, [existing.data]); // eslint-disable-line

  const payload = () => {
    const x = getValues();
    return {
      name: x.name, description: x.description || null, category: x.category, audioSource: x.audioSource, messageText: x.audioSource === 'tts' ? x.messageText || null : x.messageText || null,
      audioUrl: x.audioSource === 'upload' ? audioUrl : null, voice: x.voice || null, language: x.language, scheduledAt: x.scheduledAt ? new Date(x.scheduledAt).toISOString() : null,
      settings: { senderName: x.senderName, callsPerMinute: x.callsPerMinute, maxConcurrent: x.maxConcurrent, delaySeconds: x.delaySeconds, maxRetries: x.maxRetries, retryDelayMinutes: x.retryDelayMinutes, timeoutSeconds: x.timeoutSeconds, windowStart: x.windowStart, windowEnd: x.windowEnd, timezone: x.timezone, voiceRate: x.voiceRate, voicePitch: x.voicePitch },
      recipients: recips,
    };
  };
  const save = useMutation({
    mutationFn: async () => { const r = draftId ? await api.put<{ campaign: Campaign }>(`/campaigns/${draftId}`, payload()) : await api.post<{ campaign: Campaign }>('/campaigns', payload()); return r.campaign.id; },
    onSuccess: (cid) => { setDraftId(cid); qc.invalidateQueries({ queryKey: ['campaigns'] }); }, onError: (e: Error) => toast.error(e.message),
  });
  const launch = useMutation({
    mutationFn: async () => { const cid = await save.mutateAsync(); await api.post(`/campaigns/${cid}/start`, { consentConfirmed: consent }); return cid; },
    onSuccess: (cid) => { toast.success('Campaign launched'); qc.invalidateQueries(); nav(`/campaigns/${cid}`); }, onError: (e: Error) => { toast.error(e.message); setConfirmOpen(false); },
  });
  const testCall = useMutation({
    mutationFn: async () => { const cid = await save.mutateAsync(); return api.post<{ message: string }>(`/campaigns/${cid}/test-call`); },
    onSuccess: (r) => toast.success(r.message), onError: (e: Error) => toast.error(e.message),
  });

  const hasAudio = v.audioSource === 'upload' ? !!audioUrl : !!v.messageText?.trim();
  async function next() {
    if (!(await trigger(STEP_FIELDS[step] as any))) return;
    if (step === 1 && recips.length === 0) return toast.error('Add at least one valid recipient.');
    if (step === 1 && settings.data && recips.length > settings.data.preferences.maxRecipients) return toast.error(`Your limit is ${settings.data.preferences.maxRecipients} recipients per campaign (change it in Settings).`);
    if (step === 2 && !hasAudio) return toast.error(v.audioSource === 'upload' ? 'Upload an MP3 or WAV file.' : 'Write your announcement.');
    if (step === 2 && v.audioSource === 'tts' && (v.messageText?.trim().length ?? 0) < 10) return toast.error('The announcement is too short.');
    setStep(step + 1);
  }

  if (id && existing.isLoading) return <Skeleton className="h-96" />;
  const canLaunch = consent && recips.length > 0 && hasAudio && !settings.data?.killSwitch;

  return <>
    <PageHeader title={id ? 'Edit draft' : 'Create campaign'} description="A few quick steps — nothing is dialled until you launch." />
    {/* stepper */}
    <ol className="mb-6 flex items-center gap-1 overflow-x-auto pb-1">{STEPS.map((s, i) => <li key={s} className="flex flex-1 items-center gap-1 last:flex-none">
      <button onClick={() => i < step && setStep(i)} disabled={i > step} className={cn('flex items-center gap-2 whitespace-nowrap rounded-full py-1 pl-1 pr-3 text-sm font-medium transition-colors', i === step ? 'bg-primary text-white shadow-pop' : i < step ? 'text-primary hover:bg-primary-soft' : 'text-muted-foreground')}>
        <span className={cn('grid h-6 w-6 place-items-center rounded-full text-xs', i === step ? 'bg-white/25' : i < step ? 'bg-primary text-white' : 'bg-muted')}>{i < step ? <Check className="h-3.5 w-3.5" /> : i + 1}</span><span className="hidden sm:inline">{s}</span></button>
      {i < STEPS.length - 1 && <div className={cn('h-px min-w-3 flex-1', i < step ? 'bg-primary' : 'bg-border')} />}</li>)}</ol>

    <Card className="animate-fade-up" key={step}>
      <CardHeader title={`${step + 1}. ${STEPS[step]}`} />
      <div className="p-5">
        {step === 0 && <div className="grid max-w-2xl gap-4">
          <Field label="Campaign name" error={errors.name?.message}><Input {...register('name')} placeholder="Saturday party invite" autoFocus /></Field>
          <Field label="Description (optional)" error={errors.description?.message}><Textarea className="min-h-[80px]" {...register('description')} /></Field>
          <Field label="Announcement category"><div className="flex flex-wrap gap-2">{CATEGORIES.map((c) => <button type="button" key={c} onClick={() => setValue('category', c)} className={cn('rounded-full border px-4 py-1.5 text-sm transition-colors', v.category === c ? 'border-primary bg-primary-soft font-medium text-primary' : 'hover:bg-muted')}>{c}</button>)}</div></Field>
        </div>}

        {step === 1 && <Recipients recips={recips} setRecips={setRecips} invalid={invalid} setInvalid={setInvalid} dups={dups} setDups={setDups} limit={settings.data?.preferences.maxRecipients ?? 100} />}

        {step === 2 && <div className="grid max-w-3xl gap-4">
          <div className="grid gap-3 sm:grid-cols-2">{([['tts', FileText, 'Text announcement', 'Type it; we turn it into speech.'], ['upload', FileAudio, 'Recorded audio', 'Upload your own MP3 or WAV.']] as const).map(([k, I, t, d]) =>
            <button type="button" key={k} onClick={() => setValue('audioSource', k)} className={cn('flex items-start gap-3 rounded-xl border p-4 text-left transition-all', v.audioSource === k ? 'border-primary bg-primary-soft ring-1 ring-primary' : 'hover:bg-muted/60')}>
              <I className="mt-0.5 h-5 w-5 text-primary" /><span><span className="block font-medium">{t}</span><span className="text-sm text-muted-foreground">{d}</span></span></button>)}</div>
          {v.audioSource === 'tts' ? <>
            <Field label="Announcement" error={errors.messageText?.message} hint="Keep it short and clear — 20 to 30 seconds is ideal."><Textarea className="min-h-[150px]" {...register('messageText')} placeholder="We are having a party this Saturday at 6 PM. You are invited. We hope to see you there. Thank you!" /></Field>
            <p className={cn('-mt-2 text-right text-xs tabular', (v.messageText?.length ?? 0) > 900 ? 'text-destructive' : 'text-muted-foreground')}>{v.messageText?.length ?? 0} / 1000 · ≈ {Math.max(1, Math.round((v.messageText?.split(/\s+/).filter(Boolean).length ?? 0) / 2.5))}s spoken</p>
            <div className="rounded-xl border bg-muted/50 p-4"><p className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Live preview — exactly what recipients hear</p>
              <p className="leading-relaxed">“Hello! This is an automated announcement from <b>{v.senderName || 'the organizers'}</b>. {v.messageText || '…'}”</p></div>
          </> : <AudioUpload audioUrl={audioUrl} setAudioUrl={setAudioUrl} />}
        </div>}

        {step === 3 && <VoiceStep tts={tts.data} v={v} register={register} setValue={setValue} errors={errors} />}

        {step === 4 && <div className="grid max-w-3xl gap-4 sm:grid-cols-2">
          <Field label="Sender identity" className="sm:col-span-2" error={errors.senderName?.message} hint="Spoken at the start of every call so recipients know who is calling."><Input {...register('senderName')} placeholder="Yuga Design Studio" /></Field>
          <Field label="Calls per minute" error={errors.callsPerMinute?.message} hint={`Safe max ${hl.maxCallsPerMinute}`}><Input type="number" {...register('callsPerMinute', { valueAsNumber: true })} /></Field>
          <Field label="Max concurrent calls" error={errors.maxConcurrent?.message} hint={`Safe max ${hl.maxConcurrent}`}><Input type="number" {...register('maxConcurrent', { valueAsNumber: true })} /></Field>
          <Field label="Delay between calls (seconds)" error={errors.delaySeconds?.message}><Input type="number" {...register('delaySeconds', { valueAsNumber: true })} /></Field>
          <Field label="Call timeout (seconds)" error={errors.timeoutSeconds?.message} hint="How long to ring. 15–60."><Input type="number" {...register('timeoutSeconds', { valueAsNumber: true })} /></Field>
          <Field label="Max retry attempts" error={errors.maxRetries?.message} hint="0–3, for no answer / busy / failed"><Input type="number" {...register('maxRetries', { valueAsNumber: true })} /></Field>
          <Field label="Retry delay (minutes)" error={errors.retryDelayMinutes?.message}><Input type="number" {...register('retryDelayMinutes', { valueAsNumber: true })} /></Field>
          <Field label="Calling window starts"><Input type="time" {...register('windowStart')} /></Field><Field label="Calling window ends" error={errors.windowEnd?.message}><Input type="time" {...register('windowEnd')} /></Field>
          <Field label="Timezone" className="sm:col-span-2"><TimezoneSelect value={v.timezone} onChange={(z) => setValue('timezone', z)} /></Field>
          <Field label="Scheduled start (optional)" className="sm:col-span-2" hint="Leave empty to start as soon as you launch."><Input type="datetime-local" {...register('scheduledAt')} /></Field>
        </div>}

        {step === 5 && <Review v={v} recips={recips} hasAudio={hasAudio} audioUrl={audioUrl} demo={!!settings.data?.provider.demoMode} phone={settings.data?.profile.phoneVerified ?? null}
          consent={consent} setConsent={setConsent} onTest={() => testCall.mutate()} testing={testCall.isPending} killSwitch={!!settings.data?.killSwitch} />}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t bg-muted/30 px-5 py-4">
        <Button variant="ghost" onClick={() => (step === 0 ? nav('/campaigns') : setStep(step - 1))}><ArrowLeft className="h-4 w-4" />{step === 0 ? 'Cancel' : 'Back'}</Button>
        <div className="flex gap-2">
          <Button variant="outline" loading={save.isPending && !launch.isPending} disabled={!v.name || v.name.length < 2} onClick={async () => { const ok = await trigger(['name']); if (ok) { const cid = await save.mutateAsync().catch(() => null); if (cid) { toast.success('Draft saved'); } } }}><Save className="h-4 w-4" />Save draft</Button>
          {step < 5 ? <Button onClick={next}>Continue<ArrowRight className="h-4 w-4" /></Button> : <Button disabled={!canLaunch} onClick={() => setConfirmOpen(true)}><Rocket className="h-4 w-4" />Launch campaign</Button>}
        </div>
      </div>
    </Card>

    <Modal open={confirmOpen} onOpenChange={setConfirmOpen} title="Launch now?" description={`${recips.length} recipients will start receiving calls ${v.scheduledAt ? `at ${new Date(v.scheduledAt).toLocaleString()}` : 'immediately'} (within your calling window).`}
      footer={<><Button variant="outline" onClick={() => setConfirmOpen(false)}>Not yet</Button><Button loading={launch.isPending} onClick={() => launch.mutate()}><Rocket className="h-4 w-4" />Yes, launch</Button></>}>
      <p className="text-sm text-muted-foreground">You confirmed every recipient has consented. You can pause or stop the campaign at any time from its page.</p></Modal>
  </>;
}

// ---------------------------------------------------------------- step 2
function Recipients({ recips, setRecips, invalid, setInvalid, dups, setDups, limit }: { recips: Recip[]; setRecips: (r: Recip[]) => void; invalid: Parsed['invalid']; setInvalid: (i: Parsed['invalid']) => void; dups: number; setDups: (n: number) => void; limit: number }) {
  const [text, setText] = useState(''); const [busy, setBusy] = useState(false); const [picker, setPicker] = useState(false); const file = useRef<HTMLInputElement>(null);
  function merge(p: Parsed) {
    const map = new Map(recips.map((r) => [r.phone, r])); let d = p.duplicates;
    for (const r of p.valid) { if (map.has(r.phone)) d++; else map.set(r.phone, { phone: r.phone, name: r.name }); }
    setRecips([...map.values()]); setInvalid([...invalid, ...p.invalid]); setDups(dups + d);
    toast.success(`${p.valid.length - (d - p.duplicates)} added${d ? `, ${d} duplicate(s) removed` : ''}${p.invalid.length ? `, ${p.invalid.length} invalid` : ''}`);
  }
  async function parse(body: { text?: string; csv?: string }) { setBusy(true); try { merge(await api.post<Parsed>('/campaigns/parse-recipients', body)); } catch (e: any) { toast.error(e.message); } finally { setBusy(false); } }
  return <div className="grid gap-6 lg:grid-cols-2">
    <div className="space-y-3">
      <Field label="Paste phone numbers" hint="One per line. India (+91) is assumed unless you add a +country code."><Textarea className="min-h-[150px] font-mono text-xs" value={text} onChange={(e) => setText(e.target.value)} placeholder={'9876543210\n+919876543211\n+14155552671'} /></Field>
      <div className="flex flex-wrap gap-2">
        <Button loading={busy} disabled={!text.trim()} onClick={async () => { await parse({ text }); setText(''); }}><UserPlus className="h-4 w-4" />Add numbers</Button>
        <input ref={file} type="file" accept=".csv,text/csv,text/plain" hidden onChange={async (e) => { const f = e.target.files?.[0]; e.target.value = ''; if (!f) return; if (f.size > 1_500_000) return toast.error('CSV too large (max 1.5 MB)'); await parse({ csv: await f.text() }); }} />
        <Button variant="outline" onClick={() => file.current?.click()}><Upload className="h-4 w-4" />Upload CSV</Button>
        <Button variant="outline" onClick={() => setPicker(true)}><Phone className="h-4 w-4" />Saved contacts</Button>
      </div>
      <p className="text-xs text-muted-foreground">CSV: a <code className="font-mono">phone</code> column, optionally with <code className="font-mono">name</code>. Only add people who agreed to be called.</p>
      {invalid.length > 0 && <div className="rounded-lg border border-red-200 bg-red-50 p-3"><div className="flex items-center justify-between"><p className="flex items-center gap-1.5 text-sm font-medium text-red-800"><AlertTriangle className="h-4 w-4" />{invalid.length} invalid number{invalid.length > 1 ? 's' : ''}</p><Button size="sm" variant="outline" onClick={() => setInvalid([])}>Remove invalid</Button></div>
        <ul className="mt-2 max-h-28 overflow-auto text-xs text-red-700">{invalid.slice(0, 50).map((i, k) => <li key={k} className="font-mono">{i.raw || '(blank)'} — {i.reason}</li>)}</ul></div>}
      {dups > 0 && <p className="text-xs text-muted-foreground">{dups} duplicate number(s) were automatically removed.</p>}
    </div>
    <div>
      <div className="mb-2 flex items-center justify-between"><p className="text-sm font-medium"><span className={cn('tabular', recips.length > limit && 'text-destructive')}>{recips.length}</span> valid recipient{recips.length === 1 ? '' : 's'} <span className="text-muted-foreground">(limit {limit})</span></p>{recips.length > 0 && <Button size="sm" variant="ghost" onClick={() => { setRecips([]); setDups(0); }}>Clear all</Button>}</div>
      <div className="max-h-[360px] overflow-auto rounded-xl border">{recips.length === 0 ? <p className="p-8 text-center text-sm text-muted-foreground">Recipients you add appear here for review.</p> :
        <ul className="divide-y">{recips.map((r) => <li key={r.phone} className="flex items-center justify-between px-3 py-2 text-sm hover:bg-muted/40"><span><span className="font-mono text-xs">{r.phone}</span>{r.name && <span className="ml-2 text-muted-foreground">{r.name}</span>}</span>
          <button className="rounded p-1 text-muted-foreground hover:bg-red-50 hover:text-destructive" aria-label={`Remove ${r.phone}`} onClick={() => setRecips(recips.filter((x) => x.phone !== r.phone))}><X className="h-3.5 w-3.5" /></button></li>)}</ul>}</div>
    </div>
    {picker && <ContactPicker onClose={() => setPicker(false)} onAdd={(c) => { merge({ valid: c.map((x) => ({ phone: x.phone, name: x.name || undefined })), invalid: [], duplicates: 0 }); setPicker(false); }} />}
  </div>;
}

function ContactPicker({ onClose, onAdd }: { onClose: () => void; onAdd: (c: Contact[]) => void }) {
  const [search, setSearch] = useState(''); const [group, setGroup] = useState('all'); const [sel, setSel] = useState<Map<string, Contact>>(new Map());
  const groups = useQuery({ queryKey: ['contacts', 'groups'], queryFn: () => api.get<{ data: { name: string; count: number }[] }>('/contacts/groups') });
  const { data, isLoading } = useQuery({ queryKey: ['contacts', 'picker', search, group], queryFn: () => api.get<Paged<Contact>>(`/contacts${qs({ search, group, pageSize: 100 })}`) });
  const eligible = (data?.data ?? []).filter((c) => c.consent_status !== 'opted_out');
  return <Modal open onOpenChange={(o) => !o && onClose()} title="Select saved contacts" description="Opted-out contacts can't be selected."
    footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button disabled={!sel.size} onClick={() => onAdd([...sel.values()])}>Add {sel.size || ''} selected</Button></>}>
    <div className="mb-3 flex gap-2"><Input placeholder="Search…" value={search} onChange={(e) => setSearch(e.target.value)} /><Select className="w-44" value={group} onChange={(e) => setGroup(e.target.value)}><option value="all">All groups</option>{groups.data?.data.filter((g) => g.name).map((g) => <option key={g.name} value={g.name}>{g.name}</option>)}</Select></div>
    {eligible.length > 0 && <button className="mb-2 text-xs text-primary hover:underline" onClick={() => setSel(new Map(eligible.map((c) => [c.id, c])))}>Select all {eligible.length}</button>}
    <div className="max-h-72 overflow-auto rounded-lg border">{isLoading ? <p className="p-6 text-center text-sm text-muted-foreground">Loading…</p> : !data?.data.length ? <p className="p-6 text-center text-sm text-muted-foreground">No contacts found.</p> :
      data.data.map((c) => { const out = c.consent_status === 'opted_out'; return <label key={c.id} className={cn('flex items-center gap-3 border-b px-3 py-2 text-sm last:border-0', out ? 'opacity-50' : 'cursor-pointer hover:bg-muted/40')}>
        <input type="checkbox" disabled={out} checked={sel.has(c.id)} className="accent-[hsl(var(--primary))]" onChange={(e) => { const m = new Map(sel); e.target.checked ? m.set(c.id, c) : m.delete(c.id); setSel(m); }} />
        <span className="flex-1">{c.name || 'Unnamed'}<span className="ml-2 font-mono text-xs text-muted-foreground">{c.phone}</span></span>{out && <span className="text-xs text-red-600">Opted out</span>}</label>; })}</div></Modal>;
}

// ---------------------------------------------------------------- step 3 (audio)
function AudioUpload({ audioUrl, setAudioUrl }: { audioUrl: string | null; setAudioUrl: (u: string | null) => void }) {
  const ref = useRef<HTMLInputElement>(null); const [busy, setBusy] = useState(false); const [info, setInfo] = useState('');
  async function pick(f: File) {
    if (!/\.(mp3|wav)$/i.test(f.name) && !/audio\/(mpeg|wav|x-wav|wave)/.test(f.type)) return toast.error('Only MP3 or WAV files are accepted.');
    if (f.size > 8 * 1024 * 1024) return toast.error('File is larger than 8 MB.');
    const dur = await new Promise<number>((res) => { const a = new Audio(URL.createObjectURL(f)); a.onloadedmetadata = () => res(a.duration); a.onerror = () => res(NaN); });
    if (Number.isNaN(dur)) return toast.error("That file couldn't be read as audio.");
    if (dur > 120) return toast.error(`Audio is ${Math.round(dur)}s — the maximum is 120s.`);
    setBusy(true);
    try { const fd = new FormData(); fd.append('file', f); const r = await api.upload<{ audioUrl: string }>('/media/upload', fd); setAudioUrl(r.audioUrl); setInfo(`${f.name} · ${(f.size / 1024).toFixed(0)} KB · ${Math.round(dur)}s`); toast.success('Audio uploaded'); }
    catch (e: any) { toast.error(e.message); } finally { setBusy(false); }
  }
  return <div className="space-y-3">
    <input ref={ref} type="file" accept=".mp3,.wav,audio/mpeg,audio/wav" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) pick(f); }} />
    <button type="button" onClick={() => ref.current?.click()} className="flex w-full flex-col items-center rounded-xl border-2 border-dashed p-8 text-center transition-colors hover:border-primary hover:bg-primary-soft/50">
      <Upload className="mb-2 h-6 w-6 text-primary" /><span className="font-medium">{busy ? 'Uploading…' : audioUrl ? 'Replace audio file' : 'Choose an MP3 or WAV file'}</span><span className="text-xs text-muted-foreground">Max 8 MB · max 120 seconds</span></button>
    {audioUrl && <div className="rounded-xl border p-4"><p className="mb-2 text-sm font-medium">{info || 'Uploaded audio'}</p><audio controls src={audioUrl} className="w-full" /><Button variant="ghost" size="sm" className="mt-2 text-destructive" onClick={() => { setAudioUrl(null); setInfo(''); }}><Trash2 className="h-4 w-4" />Remove</Button></div>}
    <p className="text-xs text-muted-foreground">Recorded audio is played as-is. Say who you are at the start so recipients know who is calling.</p>
  </div>;
}

// ---------------------------------------------------------------- step 4
function VoiceStep({ tts, v, register, setValue, errors }: { tts?: TtsInfo; v: F; register: any; setValue: any; errors: any }) {
  const [playing, setPlaying] = useState(false);
  const voices = (tts?.voices ?? []).filter((x) => x.language === v.language);
  const text = `Hello! This is an automated announcement from ${v.senderName || 'the organizers'}. ${v.messageText ?? ''}`;
  async function preview() {
    if (v.audioSource === 'upload') return;
    setPlaying(true);
    try {
      if (tts?.available) {
        const blob = await api.post<Blob>('/tts/preview', { text, voice: v.voice || undefined, rate: v.voiceRate, pitch: v.voicePitch });
        const a = new Audio(URL.createObjectURL(blob)); a.onended = () => setPlaying(false); await a.play();
      } else if ('speechSynthesis' in window) {
        const u = new SpeechSynthesisUtterance(text); u.lang = v.language; u.rate = v.voiceRate; u.pitch = v.voicePitch / 50; u.onend = () => setPlaying(false); speechSynthesis.cancel(); speechSynthesis.speak(u);
      } else { toast.error('No speech engine available for preview.'); setPlaying(false); }
    } catch (e: any) { toast.error(e.message); setPlaying(false); }
  }
  if (v.audioSource === 'upload') return <p className="rounded-xl bg-muted/60 p-6 text-sm text-muted-foreground">You chose recorded audio, so no voice settings are needed. Continue to call settings.</p>;
  return <div className="grid max-w-3xl gap-4 sm:grid-cols-2">
    <div className={cn('rounded-lg p-3 text-sm sm:col-span-2', tts?.available ? 'bg-emerald-50 text-emerald-800' : 'bg-amber-50 text-amber-800')}>{tts ? tts.note : 'Checking speech engine…'}</div>
    <Field label="Language"><Select {...register('language')} onChange={(e: any) => { setValue('language', e.target.value); setValue('voice', ''); }}>{(tts?.languages ?? [{ code: 'en', label: 'English' }]).map((l) => <option key={l.code} value={l.code}>{l.label}</option>)}</Select></Field>
    <Field label="Voice" hint={tts?.available ? undefined : 'Real calls use the provider\'s built-in voice when no local engine is installed.'}>
      <Select {...register('voice')} disabled={!voices.length}>{voices.length ? voices.map((x) => <option key={x.id} value={x.id}>{x.label}</option>) : <option value="">Default voice</option>}</Select></Field>
    <Field label={`Speech speed: ${Number(v.voiceRate).toFixed(1)}×`} error={errors.voiceRate?.message}><input type="range" min={0.5} max={1.5} step={0.1} className="mt-3 w-full accent-[hsl(var(--primary))]" {...register('voiceRate', { valueAsNumber: true })} /></Field>
    <Field label={`Pitch: ${v.voicePitch}`} hint="Supported by the local engine" error={errors.voicePitch?.message}><input type="range" min={0} max={100} step={5} className="mt-3 w-full accent-[hsl(var(--primary))]" {...register('voicePitch', { valueAsNumber: true })} /></Field>
    <div className="sm:col-span-2"><Button variant="outline" onClick={preview} disabled={!v.messageText?.trim()} loading={playing && false}><Volume2 className="h-4 w-4" />{playing ? 'Playing…' : 'Preview voice'}</Button>{!v.messageText?.trim() && <span className="ml-3 text-xs text-muted-foreground">Write an announcement first.</span>}</div>
  </div>;
}

// ---------------------------------------------------------------- step 6
function Review({ v, recips, hasAudio, audioUrl, demo, phone, consent, setConsent, onTest, testing, killSwitch }: { v: F; recips: Recip[]; hasAudio: boolean; audioUrl: string | null; demo: boolean; phone: string | null; consent: boolean; setConsent: (b: boolean) => void; onTest: () => void; testing: boolean; killSwitch: boolean }) {
  const n = recips.length; const words = (v.messageText?.split(/\s+/).filter(Boolean).length ?? 0) + 8; const secs = v.audioSource === 'upload' ? 30 : Math.max(8, Math.round((words / 2.5) / v.voiceRate));
  const worst = n * (1 + v.maxRetries); const minutes = Math.ceil(Math.max(n / v.callsPerMinute, (n * (secs + 8)) / 60 / v.maxConcurrent));
  const billable = Math.ceil((worst * (secs + 5)) / 60);
  return <div className="grid gap-5 lg:grid-cols-2">
    <div className="space-y-3 text-sm">
      {[['Campaign', `${v.name} · ${v.category}`], ['Recipients', `${n} valid number${n === 1 ? '' : 's'}`], ['Announcement', v.audioSource === 'upload' ? (audioUrl ? 'Recorded audio file' : 'Missing audio') : `Text-to-speech, ${v.language}, ${Number(v.voiceRate).toFixed(1)}×`],
        ['From', v.senderName], ['Pace', `${v.callsPerMinute}/min · ${v.maxConcurrent} at once · ${v.maxRetries} retr${v.maxRetries === 1 ? 'y' : 'ies'}`], ['Window', `${v.windowStart}–${v.windowEnd} (${v.timezone})`], ['Start', v.scheduledAt ? new Date(v.scheduledAt).toLocaleString() : 'Immediately']]
        .map(([k, val]) => <div key={k} className="flex justify-between gap-4 border-b pb-2"><span className="text-muted-foreground">{k}</span><span className="text-right font-medium">{val}</span></div>)}
      {v.audioSource === 'tts' && <p className="rounded-lg bg-muted/60 p-3 leading-relaxed">“Hello! This is an automated announcement from {v.senderName}. {v.messageText}”</p>}
    </div>
    <div className="space-y-4">
      <div className="rounded-xl border bg-primary-soft/50 p-4 text-sm"><p className="font-semibold">Estimated usage</p>
        <ul className="mt-2 space-y-1 text-muted-foreground"><li>Calls: <b className="text-foreground">{n}</b> (up to {worst} with retries)</li><li>Duration of campaign: <b className="text-foreground">~{minutes} min</b></li><li>Talk time: <b className="text-foreground">~{billable} min</b> worst case</li>
          <li>Cost: <b className="text-foreground">{demo ? '$0.00 — simulated, nothing is dialled' : 'billed by your telephony provider'}</b>{!demo && <span> (per-minute rates vary by country; check your provider's pricing)</span>}</li></ul></div>
      <div className="rounded-xl border p-4"><p className="text-sm font-semibold">Send a test call</p><p className="mb-3 mt-0.5 text-xs text-muted-foreground">{demo ? 'Demo: simulated, nothing is dialled.' : 'Calls only your saved number.'} {phone ? `Number: ${phone}` : 'Save your number in Settings → Account first.'}</p>
        <Button variant="outline" size="sm" loading={testing} disabled={!phone || !hasAudio} onClick={onTest}><Play className="h-4 w-4" />Test call me</Button></div>
      <div className="rounded-xl border border-amber-300 bg-amber-50 p-4"><Checkbox checked={consent} onChange={setConsent}><b>I confirm every recipient has consented</b> to receive these automated voice calls, and that I'm authorised to contact them. I understand opted-out numbers are excluded.</Checkbox></div>
      {killSwitch && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">The kill switch is on — switch it off in Settings to launch.</p>}
    </div>
  </div>;
}
