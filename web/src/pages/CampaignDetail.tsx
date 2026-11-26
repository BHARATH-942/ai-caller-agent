import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, Copy, Octagon, Pause, Pencil, Phone, Play, Rocket } from 'lucide-react';
import { toast } from 'sonner';
import { api, qs } from '@/lib/api';
import type { Campaign, Paged } from '@/lib/types';
import { fmtDate, fmtDuration, pct } from '@/lib/utils';
import { Button, Card, CardHeader, DemoBadge, EmptyState, ErrorState, Modal, PageHeader, Pagination, Progress, Select, Skeleton, StatusBadge, Table, TableSkeleton, Td, Th, label } from '@/components/ui';
import { StartDialog, useCampaignActions } from '@/components/campaign';

interface Recipient { id: string; phone: string; name: string | null; status: string; retry_count: number; next_retry_at: string | null; duration: number | null; failure_reason: string | null; is_demo: boolean | null; updated_at: string }
const TILES = [['answered', 'Answered', 'text-emerald-600'], ['no_answer', 'No answer', 'text-amber-600'], ['busy', 'Busy', 'text-orange-600'], ['failed', 'Failed', 'text-red-600'], ['pending', 'Pending', 'text-slate-600']] as const;

export default function CampaignDetail() {
  const { id } = useParams(); const nav = useNavigate(); const act = useCampaignActions();
  const [status, setStatus] = useState('all'); const [page, setPage] = useState(1);
  const [starting, setStarting] = useState<Campaign | null>(null); const [stopOpen, setStopOpen] = useState(false); const [testing, setTesting] = useState(false);
  const live = (s?: string) => (s === 'running' || s === 'paused' || s === 'scheduled' ? 4000 : false); // fallback poll; sockets do the fast path
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['campaign', id], queryFn: () => api.get<{ campaign: Campaign; counts: Record<string, number> }>(`/campaigns/${id}`),
    refetchInterval: (q) => live(q.state.data?.campaign.status),
  });
  const rec = useQuery({ queryKey: ['recipients', id, status, page], queryFn: () => api.get<Paged<Recipient>>(`/campaigns/${id}/recipients${qs({ status, page, pageSize: 10 })}`), placeholderData: (p) => p, refetchInterval: live(data?.campaign.status) });

  if (error) return <Card><ErrorState error={error} retry={() => refetch()} /></Card>;
  if (isLoading || !data) return <div className="space-y-4"><Skeleton className="h-10 w-72" /><Skeleton className="h-40" /><Skeleton className="h-64" /></div>;
  const { campaign: c, counts } = data;
  const done = c.completed_calls; const progress = pct(done, c.total_recipients);
  const remaining = Math.max(0, c.total_recipients - done);
  const s = c.settings; const estMin = remaining ? Math.ceil(Math.max(remaining / s.callsPerMinute, (remaining * 25) / 60 / s.maxConcurrent)) : 0;
  const active = ['running', 'paused', 'scheduled', 'queued'].includes(c.status);
  const inFlight = (counts.initiated ?? 0) + (counts.ringing ?? 0) + (counts.queued ?? 0);

  async function testCall() {
    setTesting(true);
    try { const r = await api.post<{ message: string }>(`/campaigns/${c.id}/test-call`); toast.success(r.message); } catch (e: any) { toast.error(e.message); } finally { setTesting(false); }
  }

  return <>
    <Link to="/campaigns" className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="h-4 w-4" />Campaigns</Link>
    <PageHeader title={c.name} description={c.description ?? `${c.category} announcement · created ${fmtDate(c.created_at)}`}
      actions={<>
        {c.status === 'draft' && <><Button variant="outline" onClick={() => nav(`/campaigns/${c.id}/edit`)}><Pencil className="h-4 w-4" />Edit</Button><Button onClick={() => setStarting(c)}><Rocket className="h-4 w-4" />Start</Button></>}
        {c.status === 'running' && <Button variant="outline" onClick={() => act.pause.mutate(c.id)}><Pause className="h-4 w-4" />Pause</Button>}
        {c.status === 'paused' && <Button onClick={() => act.resume.mutate(c.id)}><Play className="h-4 w-4" />Resume</Button>}
        <Button variant="outline" onClick={testCall} loading={testing}><Phone className="h-4 w-4" />Test call</Button>
        <Button variant="outline" onClick={async () => { const r: any = await act.duplicate.mutateAsync(c.id); nav(`/campaigns/${r.campaign.id}/edit`); }}><Copy className="h-4 w-4" />Duplicate</Button>
        {active && <Button variant="destructive" size="lg" onClick={() => setStopOpen(true)}><Octagon className="h-5 w-5" />Stop campaign</Button>}
      </>} />

    <Card className="p-5">
      <div className="flex flex-wrap items-center gap-3"><StatusBadge status={c.status} live /> {c.is_demo && <DemoBadge />}
        <span className="text-sm text-muted-foreground">{c.status === 'scheduled' ? `Starts ${fmtDate(c.scheduled_at)}` : c.started_at ? `Started ${fmtDate(c.started_at)}` : 'Not started'}</span>
        {inFlight > 0 && <span className="ml-auto flex items-center gap-1.5 text-sm font-medium text-indigo-600"><span className="h-2 w-2 animate-pulse2 rounded-full bg-indigo-500" />{inFlight} call{inFlight > 1 ? 's' : ''} in progress</span>}</div>
      <div className="mt-4 flex items-end justify-between"><p className="tabular text-3xl font-bold">{progress}%</p><p className="tabular text-sm text-muted-foreground">{done} of {c.total_recipients} recipients finished{active && remaining > 0 ? ` · ~${estMin} min remaining` : ''}</p></div>
      <Progress value={progress} className="mt-2" />
      <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <div className="rounded-lg bg-muted/60 p-3"><p className="text-xs text-muted-foreground">Recipients</p><p className="tabular text-xl font-bold">{c.total_recipients}</p></div>
        {TILES.map(([k, l, tone]) => <div key={k} className="rounded-lg bg-muted/60 p-3"><p className="text-xs text-muted-foreground">{l}</p><p className={`tabular text-xl font-bold ${tone}`}>{k === 'answered' ? c.answered_calls : counts[k] ?? 0}</p></div>)}
      </div>
    </Card>

    <Card className="mt-6">
      <CardHeader title="Recipients" description="Live status per recipient" action={<Select className="w-40" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} aria-label="Filter by status"><option value="all">All statuses</option>
        {['pending', 'queued', 'initiated', 'ringing', 'answered', 'completed', 'no_answer', 'busy', 'failed', 'cancelled'].map((x) => <option key={x} value={x}>{label(x)}</option>)}</Select>} />
      {rec.isLoading ? <TableSkeleton cols={5} /> : !rec.data?.data.length ? <EmptyState icon={<Phone className="h-6 w-6" />} title="No recipients" description="Nothing matches this filter." /> : <>
        <Table><thead><tr><Th>Recipient</Th><Th>Status</Th><Th>Attempts</Th><Th>Duration</Th><Th>Note</Th><Th>Updated</Th></tr></thead>
          <tbody>{rec.data.data.map((r) => <tr key={r.id} className="hover:bg-muted/40">
            <Td><span className="font-mono text-xs">{r.phone}</span>{r.name && <span className="ml-2 text-muted-foreground">{r.name}</span>}</Td>
            <Td><StatusBadge status={r.status} live /> {r.is_demo && <DemoBadge />}</Td><Td className="tabular">{r.retry_count + (r.status === 'pending' ? 0 : 1)}</Td><Td className="tabular">{fmtDuration(r.duration)}</Td>
            <Td className="max-w-[260px] truncate text-muted-foreground">{r.next_retry_at && r.status === 'pending' ? `Retry at ${fmtDate(r.next_retry_at)}` : r.failure_reason ?? ''}</Td><Td className="text-muted-foreground">{fmtDate(r.updated_at)}</Td></tr>)}</tbody></Table>
        <Pagination page={rec.data.page} pageSize={rec.data.pageSize} total={rec.data.total} onPage={setPage} /></>}
    </Card>

    <Card className="mt-6"><CardHeader title="Announcement" /><div className="space-y-3 p-5 text-sm">
      {c.message_text && <p className="rounded-lg bg-muted/60 p-3 leading-relaxed">“Hello! This is an automated announcement from {s.senderName}. {c.message_text}”</p>}
      {c.audio_url && <audio controls src={c.audio_url} className="w-full" />}
      <p className="text-muted-foreground">{s.callsPerMinute} calls/min · {s.maxConcurrent} concurrent · {s.maxRetries} retr{s.maxRetries === 1 ? 'y' : 'ies'} · window {s.windowStart}–{s.windowEnd} ({s.timezone})</p></div></Card>

    <StartDialog campaign={starting} onClose={() => setStarting(null)} />
    <Modal open={stopOpen} onOpenChange={setStopOpen} title="Stop this campaign?" description="No new calls will be placed. Pending recipients are cancelled and in-progress calls are hung up where the provider supports it. This cannot be undone."
      footer={<><Button variant="outline" onClick={() => setStopOpen(false)}>Keep running</Button><Button variant="destructive" onClick={() => { act.cancel.mutate(c.id); setStopOpen(false); }}><Octagon className="h-4 w-4" />Stop now</Button></>} />
  </>;
}
