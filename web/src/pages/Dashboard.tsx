import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { BarChart3, CheckCircle2, Coins, Megaphone, Percent, PhoneCall, PhoneOff, Plus, Sparkles } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '@/lib/api';
import type { SettingsPayload } from '@/lib/types';
import { Button, Card, CardHeader, EmptyState, ErrorState, PageHeader, Skeleton, StatCard } from '@/components/ui';
import { CampaignBars, CallsOverTime, Donut, C } from '@/components/charts';
import { CampaignsTable } from '@/components/campaign';
import { useQueryClient } from '@tanstack/react-query';

export interface Overview {
  totals: { campaigns: number; calls: number; answered: number; unanswered: number; failed: number; answerRate: number; completionRate: number; avgDuration: number; totalDuration: number; demoCalls: number };
  byDay: { date: string; total: number; answered: number; unanswered: number; failed: number }[];
  campaigns: { id: string; name: string; answered: number; unanswered: number; failed: number }[];
  credits: { balance: string; currency: string } | null; demoMode: boolean;
}

export default function Dashboard() {
  const qc = useQueryClient();
  const { data, isLoading, error, refetch } = useQuery({ queryKey: ['analytics', 'overview', '30d'], queryFn: () => api.get<Overview>('/analytics/overview?range=30d') });
  const { data: settings } = useQuery({ queryKey: ['settings'], queryFn: () => api.get<SettingsPayload>('/settings') });
  const t = data?.totals;
  const empty = !isLoading && t && t.calls === 0 && t.campaigns === 0;

  async function loadDemo() {
    try { await api.post('/settings/demo-data'); toast.success('Demo data loaded'); qc.invalidateQueries(); } catch (e: any) { toast.error(e.message); }
  }

  return <>
    <PageHeader title="Dashboard" description="Last 30 days at a glance."
      actions={<>{settings?.provider.demoMode && <Button variant="outline" onClick={loadDemo}><Sparkles className="h-4 w-4" />Load demo data</Button>}<Link to="/campaigns/new"><Button><Plus className="h-4 w-4" />New campaign</Button></Link></>} />
    {error ? <Card><ErrorState error={error} retry={() => refetch()} /></Card> : <>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <StatCard loading={isLoading} title="Total campaigns" value={t?.campaigns ?? 0} icon={<Megaphone className="h-4 w-4" />} />
        <StatCard loading={isLoading} title="Calls made" value={t?.calls ?? 0} sub={t?.demoCalls ? `${t.demoCalls} simulated (DEMO)` : undefined} icon={<PhoneCall className="h-4 w-4" />} tone="violet" />
        <StatCard loading={isLoading} title="Calls answered" value={t?.answered ?? 0} icon={<CheckCircle2 className="h-4 w-4" />} tone="emerald" />
        <StatCard loading={isLoading} title="Failed calls" value={t?.failed ?? 0} icon={<PhoneOff className="h-4 w-4" />} tone="red" />
        <StatCard loading={isLoading} title="Answer rate" value={`${t?.answerRate ?? 0}%`} icon={<Percent className="h-4 w-4" />} tone="sky" />
        <StatCard loading={isLoading} title="Provider credit" value={data?.credits ? `${data.credits.balance} ${data.credits.currency}` : '—'}
          sub={data?.demoMode ? 'Demo mode — no provider connected' : data?.credits ? 'Reported by your provider' : 'Not exposed by provider'} icon={<Coins className="h-4 w-4" />} tone="amber" />
      </div>
      {empty ? <Card className="mt-6"><EmptyState icon={<BarChart3 className="h-6 w-6" />} title="Nothing to chart yet" description="Create a campaign, or load sample demo data to explore the dashboard." action={settings?.provider.demoMode ? <Button onClick={loadDemo}>Load demo data</Button> : <Link to="/campaigns/new"><Button>Create campaign</Button></Link>} /></Card> : (
        <div className="mt-6 grid gap-4 lg:grid-cols-3">
          <Card className="lg:col-span-2"><CardHeader title="Calls made over time" description="Stacked by outcome" /><div className="p-4">{isLoading ? <Skeleton className="h-[260px]" /> : <CallsOverTime data={data!.byDay} />}</div></Card>
          <Card><CardHeader title="Answered vs unanswered" /><div className="p-4">{isLoading ? <Skeleton className="h-[220px]" /> :
            <Donut data={[{ name: 'Answered', value: t!.answered }, { name: 'Unanswered', value: t!.unanswered }, { name: 'Failed', value: t!.failed }]} colors={[C.answered, C.unanswered, C.failed]} />}</div></Card>
          <Card className="lg:col-span-3"><CardHeader title="Campaign performance" description="Top campaigns by call volume" /><div className="p-4">{isLoading ? <Skeleton className="h-[220px]" /> : data!.campaigns.length ? <CampaignBars data={data!.campaigns} /> : <p className="py-10 text-center text-sm text-muted-foreground">No calls in this period.</p>}</div></Card>
        </div>)}
    </>}
    <h2 className="mb-3 mt-8 text-lg font-semibold">Recent campaigns</h2>
    <CampaignsTable pageSize={5} compact />
  </>;
}
