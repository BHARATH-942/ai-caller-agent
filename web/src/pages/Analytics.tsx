import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { BarChart3, CheckCircle2, Clock, Hourglass, PhoneCall, PhoneOff, Target, Timer } from 'lucide-react';
import { api } from '@/lib/api';
import { Card, CardHeader, EmptyState, ErrorState, PageHeader, Skeleton, StatCard, label } from '@/components/ui';
import { CallsOverTime, CampaignBars, Donut, HBars, C } from '@/components/charts';
import { DateRange, defaultRange, rangeQuery } from '@/components/DateRange';
import { fmtDuration } from '@/lib/utils';
import type { Overview } from './Dashboard';

interface Calls extends Pick<Overview, 'totals' | 'byDay'> { statuses: { status: string; n: number }[]; failures: { reason: string; n: number }[] }
const STATUS_COLORS: Record<string, string> = { completed: '#10b981', no_answer: '#f59e0b', busy: '#fb923c', failed: '#ef4444', cancelled: '#94a3b8', answered: '#6366f1', ringing: '#8b5cf6', initiated: '#38bdf8', queued: '#38bdf8', pending: '#cbd5e1' };

export default function Analytics() {
  const [range, setRange] = useState(defaultRange());
  const rq = rangeQuery(range);
  const calls = useQuery({ queryKey: ['analytics', 'calls', rq], queryFn: () => api.get<Calls>(`/analytics/calls?${rq}`) });
  const camps = useQuery({ queryKey: ['analytics', 'campaigns', rq], queryFn: () => api.get<{ data: Overview['campaigns'] }>(`/analytics/campaigns?${rq}`) });
  const t = calls.data?.totals; const L = calls.isLoading;
  const none = !L && t && t.calls === 0;

  return <>
    <PageHeader title="Analytics" description="Delivery performance across your campaigns." actions={<DateRange value={range} onChange={setRange} />} />
    {calls.error ? <Card><ErrorState error={calls.error} retry={() => calls.refetch()} /></Card> : <>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard loading={L} title="Total calls" value={t?.calls ?? 0} icon={<PhoneCall className="h-4 w-4" />} />
        <StatCard loading={L} title="Answer rate" value={`${t?.answerRate ?? 0}%`} icon={<Target className="h-4 w-4" />} tone="emerald" />
        <StatCard loading={L} title="Completion rate" value={`${t?.completionRate ?? 0}%`} icon={<CheckCircle2 className="h-4 w-4" />} tone="sky" />
        <StatCard loading={L} title="Failed calls" value={t?.failed ?? 0} icon={<PhoneOff className="h-4 w-4" />} tone="red" />
        <StatCard loading={L} title="Avg. call duration" value={fmtDuration(t?.avgDuration) } icon={<Timer className="h-4 w-4" />} tone="violet" />
        <StatCard loading={L} title="Total call duration" value={fmtDuration(t?.totalDuration)} icon={<Clock className="h-4 w-4" />} tone="amber" />
        <StatCard loading={L} title="Unanswered" value={t?.unanswered ?? 0} sub="No answer + busy" icon={<Hourglass className="h-4 w-4" />} tone="amber" />
        <StatCard loading={L} title="Simulated (DEMO)" value={t?.demoCalls ?? 0} sub="Not real calls" icon={<BarChart3 className="h-4 w-4" />} />
      </div>
      {none ? <Card className="mt-6"><EmptyState icon={<BarChart3 className="h-6 w-6" />} title="No calls in this range" description="Pick a wider date range or run a campaign." /></Card> :
        <div className="mt-6 grid gap-4 lg:grid-cols-3">
          <Card className="lg:col-span-2"><CardHeader title="Calls by day" /><div className="p-4">{L ? <Skeleton className="h-[260px]" /> : <CallsOverTime data={calls.data!.byDay} />}</div></Card>
          <Card><CardHeader title="Recipient status breakdown" /><div className="p-4">{L ? <Skeleton className="h-[220px]" /> :
            <Donut data={calls.data!.statuses.map((s) => ({ name: label(s.status), value: s.n }))} colors={calls.data!.statuses.map((s) => STATUS_COLORS[s.status] ?? C.total)} />}</div></Card>
          <Card className="lg:col-span-2"><CardHeader title="Calls by campaign" /><div className="p-4">{camps.isLoading ? <Skeleton className="h-[220px]" /> : camps.data!.data.some((c) => c.answered + c.unanswered + c.failed) ? <CampaignBars data={camps.data!.data.filter((c) => c.answered + c.unanswered + c.failed > 0)} /> : <p className="py-10 text-center text-sm text-muted-foreground">No campaign calls.</p>}</div></Card>
          <Card><CardHeader title="Failure breakdown" description="Why calls didn't connect" /><div className="p-4">{L ? <Skeleton className="h-[200px]" /> : calls.data!.failures.length ? <HBars data={calls.data!.failures.map((f) => ({ name: f.reason, value: f.n }))} /> : <p className="py-10 text-center text-sm text-muted-foreground">No failures 🎉</p>}</div></Card>
        </div>}
    </>}
  </>;
}
