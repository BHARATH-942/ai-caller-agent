import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { History, Search } from 'lucide-react';
import { api, qs } from '@/lib/api';
import type { CallRow, Paged } from '@/lib/types';
import { fmtDate, fmtDuration } from '@/lib/utils';
import { Card, DemoBadge, EmptyState, ErrorState, Input, Modal, PageHeader, Pagination, Select, StatusBadge, Table, TableSkeleton, Td, Th, label } from '@/components/ui';

const STATUSES = ['queued', 'initiated', 'ringing', 'answered', 'completed', 'no_answer', 'busy', 'failed', 'cancelled'];
export default function CallHistory() {
  const [f, setF] = useState({ search: '', status: 'all', campaignId: 'all', from: '', to: '' }); const [page, setPage] = useState(1); const [open, setOpen] = useState<string | null>(null);
  const set = (k: string, v: string) => { setF({ ...f, [k]: v }); setPage(1); };
  const campaigns = useQuery({ queryKey: ['campaigns', 'all-names'], queryFn: () => api.get<Paged<{ id: string; name: string }>>('/campaigns?pageSize=100') });
  const { data, isLoading, error, refetch } = useQuery({ queryKey: ['calls', f, page], queryFn: () => api.get<Paged<CallRow>>(`/calls${qs({ ...f, page, pageSize: 15 })}`), placeholderData: (p) => p });
  const detail = useQuery({ queryKey: ['calls', 'detail', open], enabled: !!open, queryFn: () => api.get<any>(`/calls/${open}`) });

  return <>
    <PageHeader title="Call history" description="Every call attempt, including retries and test calls." />
    <Card>
      <div className="grid gap-3 border-b p-4 sm:grid-cols-2 lg:grid-cols-5">
        <div className="relative"><Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" /><Input className="pl-9" placeholder="Phone number…" value={f.search} onChange={(e) => set('search', e.target.value)} aria-label="Search by phone" /></div>
        <Select value={f.status} onChange={(e) => set('status', e.target.value)} aria-label="Status"><option value="all">All statuses</option>{STATUSES.map((s) => <option key={s} value={s}>{label(s)}</option>)}</Select>
        <Select value={f.campaignId} onChange={(e) => set('campaignId', e.target.value)} aria-label="Campaign"><option value="all">All campaigns</option>{campaigns.data?.data.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select>
        <Input type="date" value={f.from} onChange={(e) => set('from', e.target.value)} aria-label="From date" /><Input type="date" value={f.to} onChange={(e) => set('to', e.target.value)} aria-label="To date" />
      </div>
      {error ? <ErrorState error={error} retry={() => refetch()} /> : isLoading ? <TableSkeleton cols={7} /> : !data?.data.length ? <EmptyState icon={<History className="h-6 w-6" />} title="No calls found" description="Calls appear here as soon as a campaign starts dialling." /> : <>
        <Table><thead><tr><Th>Recipient</Th><Th>Campaign</Th><Th>Status</Th><Th>Duration</Th><Th>Started</Th><Th>Ended</Th><Th>Retry</Th></tr></thead>
          <tbody>{data.data.map((c) => <tr key={c.id} className="cursor-pointer hover:bg-muted/40" onClick={() => setOpen(c.id)}>
            <Td className="font-mono text-xs">{c.phone}</Td><Td>{c.campaign_name ?? '—'} {c.is_test && <span className="ml-1 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-slate-600">Test</span>}</Td>
            <Td><StatusBadge status={c.status} live /> {c.is_demo && <DemoBadge />}</Td><Td className="tabular">{fmtDuration(c.duration)}</Td><Td className="text-muted-foreground">{fmtDate(c.started_at)}</Td><Td className="text-muted-foreground">{fmtDate(c.ended_at)}</Td><Td className="tabular">{c.retry_count}</Td></tr>)}</tbody></Table>
        <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage} /></>}
    </Card>
    <Modal open={!!open} onOpenChange={(o) => !o && setOpen(null)} title="Call details">
      {detail.data ? <dl className="grid grid-cols-3 gap-x-3 gap-y-2.5 text-sm">
        {[['Recipient', detail.data.phone], ['Campaign', detail.data.campaign_name ?? '—'], ['Status', label(detail.data.status)], ['Mode', detail.data.is_demo ? 'DEMO (simulated)' : detail.data.is_test ? 'Test call' : 'Live call'], ['Provider', detail.data.provider], ['Provider call ID', detail.data.provider_call_id ?? '—'],
          ['Started', fmtDate(detail.data.started_at)], ['Answered', fmtDate(detail.data.answered_at)], ['Ended', fmtDate(detail.data.ended_at)], ['Duration', fmtDuration(detail.data.duration)], ['Retry count', detail.data.retry_count], ['Failure reason', detail.data.failure_reason ?? '—']]
          .map(([k, v]) => <div key={k as string} className="contents"><dt className="text-muted-foreground">{k}</dt><dd className="col-span-2 break-all font-medium">{v}</dd></div>)}</dl> : <TableSkeleton rows={4} cols={2} />}
    </Modal>
  </>;
}
