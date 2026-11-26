import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Legend, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

// One consistent palette: answered = indigo, unanswered = amber, failed = red.
export const C = { answered: '#6366f1', unanswered: '#f59e0b', failed: '#ef4444', total: '#8b5cf6', grid: '#e8eaf3' };
const tip = { contentStyle: { borderRadius: 12, border: '1px solid #e5e7f0', boxShadow: '0 8px 30px rgb(15 22 48 / .12)', fontSize: 12 } };
const short = (d: string) => new Date(d + 'T00:00:00Z').toLocaleDateString(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' });

export function CallsOverTime({ data }: { data: { date: string; answered: number; unanswered: number; failed: number }[] }) {
  return <ResponsiveContainer width="100%" height={260}>
    <AreaChart data={data} margin={{ left: -20, right: 8, top: 8 }}>
      <defs>{(['answered', 'unanswered', 'failed'] as const).map((k) => <linearGradient key={k} id={`g-${k}`} x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor={C[k]} stopOpacity={0.35} /><stop offset="100%" stopColor={C[k]} stopOpacity={0} /></linearGradient>)}</defs>
      <CartesianGrid vertical={false} stroke={C.grid} /><XAxis dataKey="date" tickFormatter={short} fontSize={11} tickLine={false} axisLine={false} /><YAxis fontSize={11} tickLine={false} axisLine={false} allowDecimals={false} />
      <Tooltip {...tip} labelFormatter={(d) => short(String(d))} /><Legend iconType="circle" wrapperStyle={{ fontSize: 12 }} />
      {(['answered', 'unanswered', 'failed'] as const).map((k) => <Area key={k} type="monotone" stackId="1" dataKey={k} stroke={C[k]} strokeWidth={2} fill={`url(#g-${k})`} />)}
    </AreaChart>
  </ResponsiveContainer>;
}

export function Donut({ data, colors }: { data: { name: string; value: number }[]; colors: string[] }) {
  const total = data.reduce((a, b) => a + b.value, 0);
  return <div className="relative">
    <ResponsiveContainer width="100%" height={220}>
      <PieChart><Pie data={data} dataKey="value" nameKey="name" innerRadius={62} outerRadius={88} paddingAngle={3} cornerRadius={4} stroke="none">{data.map((_, i) => <Cell key={i} fill={colors[i % colors.length]} />)}</Pie><Tooltip {...tip} /><Legend iconType="circle" wrapperStyle={{ fontSize: 12 }} /></PieChart>
    </ResponsiveContainer>
    <div className="pointer-events-none absolute inset-x-0 top-[78px] text-center"><p className="tabular text-2xl font-bold">{total}</p><p className="text-xs text-muted-foreground">calls</p></div>
  </div>;
}

export function CampaignBars({ data }: { data: { name: string; answered: number; unanswered: number; failed: number }[] }) {
  const rows = data.map((d) => ({ ...d, name: d.name.length > 16 ? d.name.slice(0, 15) + '…' : d.name }));
  return <ResponsiveContainer width="100%" height={Math.max(220, rows.length * 44)}>
    <BarChart data={rows} layout="vertical" margin={{ left: 8, right: 12 }}>
      <CartesianGrid horizontal={false} stroke={C.grid} /><XAxis type="number" fontSize={11} tickLine={false} axisLine={false} allowDecimals={false} /><YAxis type="category" dataKey="name" width={110} fontSize={11} tickLine={false} axisLine={false} />
      <Tooltip {...tip} cursor={{ fill: 'rgb(99 102 241 / .06)' }} /><Legend iconType="circle" wrapperStyle={{ fontSize: 12 }} />
      {(['answered', 'unanswered', 'failed'] as const).map((k, i, a) => <Bar key={k} dataKey={k} stackId="a" fill={C[k]} radius={i === a.length - 1 ? [0, 6, 6, 0] : 0} />)}
    </BarChart>
  </ResponsiveContainer>;
}

export function HBars({ data, color = C.failed }: { data: { name: string; value: number }[]; color?: string }) {
  return <ResponsiveContainer width="100%" height={Math.max(180, data.length * 38)}>
    <BarChart data={data} layout="vertical" margin={{ left: 8, right: 12 }}>
      <CartesianGrid horizontal={false} stroke={C.grid} /><XAxis type="number" fontSize={11} tickLine={false} axisLine={false} allowDecimals={false} />
      <YAxis type="category" dataKey="name" width={150} fontSize={11} tickLine={false} axisLine={false} tickFormatter={(s: string) => (s.length > 22 ? s.slice(0, 21) + '…' : s)} />
      <Tooltip {...tip} cursor={{ fill: 'rgb(0 0 0 / .03)' }} /><Bar dataKey="value" fill={color} radius={[0, 6, 6, 0]} />
    </BarChart>
  </ResponsiveContainer>;
}
