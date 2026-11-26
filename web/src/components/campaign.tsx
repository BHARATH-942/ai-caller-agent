import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Copy, Eye, Megaphone, Pause, Pencil, Play, Rocket, Search, Square, Trash2 } from 'lucide-react';
import { api, qs } from '@/lib/api';
import type { Campaign, Paged } from '@/lib/types';
import { fmtDay, pct } from '@/lib/utils';
import { Button, Card, Checkbox, DemoBadge, EmptyState, ErrorState, Input, Modal, Pagination, Select, StatusBadge, Table, TableSkeleton, Td, Th } from './ui';

const STATUSES = ['draft', 'scheduled', 'queued', 'running', 'paused', 'completed', 'cancelled'];

export function useCampaignActions() {
  const qc = useQueryClient();
  const refresh = () => ['campaigns', 'campaign', 'analytics', 'settings'].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
  const run = (fn: (id: string) => Promise<unknown>, ok: string) => useMutation({ mutationFn: fn, onSuccess: () => { toast.success(ok); refresh(); }, onError: (e: Error) => toast.error(e.message) });
  return {
    pause: run((id) => api.post(`/campaigns/${id}/pause`), 'Campaign paused'),
    resume: run((id) => api.post(`/campaigns/${id}/resume`), 'Campaign resumed'),
    cancel: run((id) => api.post(`/campaigns/${id}/cancel`), 'Campaign stopped — pending calls cancelled'),
    remove: run((id) => api.del(`/campaigns/${id}`), 'Campaign deleted'),
    duplicate: run((id) => api.post(`/campaigns/${id}/duplicate`), 'Campaign duplicated as a draft'),
    refresh,
  };
}

/** Launch needs an explicit consent confirmation every time. */
export function StartDialog({ campaign, onClose, onStarted }: { campaign: Campaign | null; onClose: () => void; onStarted?: () => void }) {
  const [ok, setOk] = useState(false);
  const { refresh } = useCampaignActions();
  const m = useMutation({
    mutationFn: () => api.post<{ skippedCooldown: number }>(`/campaigns/${campaign!.id}/start`, { consentConfirmed: ok }),
    onSuccess: (r) => { toast.success(r.skippedCooldown ? `Campaign started (${r.skippedCooldown} recently-called numbers skipped)` : 'Campaign started'); refresh(); setOk(false); onClose(); onStarted?.(); },
    onError: (e: Error) => toast.error(e.message),
  });
  return <Modal open={!!campaign} onOpenChange={(o) => !o && onClose()} title="Launch campaign?" description={campaign ? `“${campaign.name}” will start calling ${campaign.total_recipients} recipients.` : ''}
    footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button disabled={!ok} loading={m.isPending} onClick={() => m.mutate()}><Rocket className="h-4 w-4" />Launch now</Button></>}>
    <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">Only call people who agreed to receive these calls. Opted-out numbers are removed automatically.</div>
    <Checkbox checked={ok} onChange={setOk} className="mt-4">I confirm every recipient has consented to receive this automated voice announcement.</Checkbox>
  </Modal>;
}

export function CampaignsTable({ pageSize = 10, compact }: { pageSize?: number; compact?: boolean }) {
  const [search, setSearch] = useState(''); const [status, setStatus] = useState('all'); const [page, setPage] = useState(1);
  const [sort, setSort] = useState('created_at'); const [dir, setDir] = useState<'asc' | 'desc'>('desc');
  const [starting, setStarting] = useState<Campaign | null>(null); const [deleting, setDeleting] = useState<Campaign | null>(null);
  const nav = useNavigate(); const act = useCampaignActions();
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['campaigns', { search, status, page, sort, dir, pageSize }],
    queryFn: () => api.get<Paged<Campaign>>(`/campaigns${qs({ search, status, page, pageSize, sort, dir })}`), placeholderData: (p) => p,
  });
  const sortBy = (k: string) => { if (sort === k) setDir(dir === 'asc' ? 'desc' : 'asc'); else { setSort(k); setDir('desc'); } setPage(1); };
  const th = (k: string, t: string) => <Th onClick={() => sortBy(k)} active={sort === k} dir={dir}>{t}</Th>;

  return <Card>
    <div className="flex flex-wrap items-center gap-3 border-b p-4">
      <div className="relative min-w-[200px] flex-1"><Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" /><Input className="pl-9" placeholder="Search campaigns…" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} aria-label="Search campaigns" /></div>
      <Select className="w-40" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} aria-label="Filter by status"><option value="all">All statuses</option>{STATUSES.map((s) => <option key={s} value={s}>{s[0].toUpperCase() + s.slice(1)}</option>)}</Select>
    </div>
    {error ? <ErrorState error={error} retry={() => refetch()} /> : isLoading ? <TableSkeleton cols={6} /> : !data?.data.length ? (
      <EmptyState icon={<Megaphone className="h-6 w-6" />} title={search || status !== 'all' ? 'No matching campaigns' : 'No campaigns yet'} description={search || status !== 'all' ? 'Try clearing the filters.' : 'Create your first announcement campaign — it takes about two minutes.'} action={<Link to="/campaigns/new"><Button>Create campaign</Button></Link>} />
    ) : <>
      <Table>
        <thead><tr>{th('name', 'Campaign')}{th('created_at', 'Created')}{th('total_recipients', 'Recipients')}{th('completed_calls', 'Completed')}<Th>Answered</Th><Th>Failed</Th>{!compact && <Th>Answer rate</Th>}{th('status', 'Status')}<Th className="text-right">Actions</Th></tr></thead>
        <tbody>{data.data.map((c) => (
          <tr key={c.id} className="transition-colors hover:bg-muted/40">
            <Td><Link to={`/campaigns/${c.id}`} className="font-medium hover:text-primary">{c.name}</Link> {c.is_demo && <DemoBadge />}</Td>
            <Td className="text-muted-foreground">{fmtDay(c.created_at)}</Td><Td className="tabular">{c.total_recipients}</Td><Td className="tabular">{c.completed_calls}</Td>
            <Td className="tabular">{c.answered_calls}</Td><Td className="tabular">{c.failed_calls}</Td>{!compact && <Td className="tabular">{pct(c.answered_calls, c.completed_calls)}%</Td>}
            <Td><StatusBadge status={c.status} live /></Td>
            <Td><div className="flex justify-end gap-1">
              <Button variant="ghost" size="icon" title="View" aria-label="View" onClick={() => nav(`/campaigns/${c.id}`)}><Eye className="h-4 w-4" /></Button>
              {c.status === 'draft' && <><Button variant="ghost" size="icon" title="Edit draft" aria-label="Edit draft" onClick={() => nav(`/campaigns/${c.id}/edit`)}><Pencil className="h-4 w-4" /></Button>
                <Button variant="ghost" size="icon" title="Start" aria-label="Start" onClick={() => setStarting(c)}><Play className="h-4 w-4 text-emerald-600" /></Button></>}
              {c.status === 'running' && <Button variant="ghost" size="icon" title="Pause" aria-label="Pause" onClick={() => act.pause.mutate(c.id)}><Pause className="h-4 w-4" /></Button>}
              {c.status === 'paused' && <Button variant="ghost" size="icon" title="Resume" aria-label="Resume" onClick={() => act.resume.mutate(c.id)}><Play className="h-4 w-4 text-emerald-600" /></Button>}
              {['running', 'paused', 'scheduled', 'queued'].includes(c.status) && <Button variant="ghost" size="icon" title="Cancel" aria-label="Cancel" onClick={() => confirm('Stop this campaign and cancel all pending calls?') && act.cancel.mutate(c.id)}><Square className="h-4 w-4 text-destructive" /></Button>}
              <Button variant="ghost" size="icon" title="Duplicate" aria-label="Duplicate" onClick={() => act.duplicate.mutate(c.id)}><Copy className="h-4 w-4" /></Button>
              {['draft', 'completed', 'cancelled'].includes(c.status) && <Button variant="ghost" size="icon" title="Delete" aria-label="Delete" onClick={() => setDeleting(c)}><Trash2 className="h-4 w-4 text-destructive" /></Button>}
            </div></Td>
          </tr>))}</tbody>
      </Table>
      <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage} />
    </>}
    <StartDialog campaign={starting} onClose={() => setStarting(null)} />
    <Modal open={!!deleting} onOpenChange={(o) => !o && setDeleting(null)} title="Delete campaign?" description={`“${deleting?.name}” and its call history will be permanently removed.`}
      footer={<><Button variant="outline" onClick={() => setDeleting(null)}>Keep</Button><Button variant="destructive" onClick={() => { act.remove.mutate(deleting!.id); setDeleting(null); }}>Delete</Button></>} />
  </Card>;
}
