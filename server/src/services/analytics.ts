import { q, q1 } from '../db/index.js';

export interface Range { from: Date; to: Date }
export function rangeFrom(preset: string | undefined, from?: string, to?: string): Range {
  const end = new Date();
  if (preset === 'custom' && from && to) return { from: new Date(from), to: new Date(new Date(to).getTime() + 86_400_000) };
  const start = new Date(end);
  if (preset === 'today') start.setUTCHours(0, 0, 0, 0);
  else start.setUTCDate(start.getUTCDate() - (preset === '30d' ? 30 : 7));
  return { from: start, to: end };
}

/** Real (non-test) call attempts in the range. "answered" = the recipient picked up. */
const base = `user_id = $1 and is_test = false and created_at >= $2 and created_at < $3`;

export async function overview(userId: string, r: Range) {
  const t = await q1(
    `select count(*)::int total,
            count(*) filter (where answered_at is not null)::int answered,
            count(*) filter (where status in ('no_answer','busy'))::int unanswered,
            count(*) filter (where status = 'failed')::int failed,
            count(*) filter (where status = 'completed')::int completed,
            coalesce(sum(duration),0)::int total_duration,
            coalesce(avg(duration) filter (where answered_at is not null),0)::float avg_duration,
            count(*) filter (where is_demo)::int demo
     from call_logs where ${base}`, [userId, r.from, r.to]);
  const campaigns = (await q1('select count(*)::int n from campaigns where user_id = $1', [userId]))!.n;
  const pct = (a: number, b: number) => (b ? Math.round((a / b) * 1000) / 10 : 0);
  return {
    totals: { campaigns, calls: t!.total, answered: t!.answered, unanswered: t!.unanswered, failed: t!.failed,
      answerRate: pct(t!.answered, t!.total), completionRate: pct(t!.completed, t!.total),
      avgDuration: Math.round(t!.avg_duration), totalDuration: t!.total_duration, demoCalls: t!.demo },
  };
}

export async function callsBreakdown(userId: string, r: Range) {
  const p = [userId, r.from, r.to];
  const byDay = await q(
    `select to_char(created_at at time zone 'UTC', 'YYYY-MM-DD') as date, count(*)::int total,
            count(*) filter (where answered_at is not null)::int answered,
            count(*) filter (where status in ('no_answer','busy'))::int unanswered,
            count(*) filter (where status = 'failed')::int failed
     from call_logs where ${base} group by 1 order by 1`, p);
  const statuses = await q(`select status, count(*)::int n from call_logs where ${base} group by 1 order by 2 desc`, p);
  const failures = await q(`select coalesce(failure_reason, status::text) as reason, count(*)::int n from call_logs where ${base} and status in ('failed','busy','no_answer') group by 1 order by 2 desc limit 10`, p);
  return { byDay, statuses, failures };
}

export async function campaignsBreakdown(userId: string, r: Range) {
  return q(
    `select c.id, c.name, c.status, c.is_demo, count(l.id)::int total,
            count(l.id) filter (where l.answered_at is not null)::int answered,
            count(l.id) filter (where l.status in ('no_answer','busy'))::int unanswered,
            count(l.id) filter (where l.status = 'failed')::int failed,
            coalesce(sum(l.duration),0)::int duration
     from campaigns c left join call_logs l on l.campaign_id = c.id and l.is_test = false and l.created_at >= $2 and l.created_at < $3
     where c.user_id = $1 group by c.id order by total desc, c.created_at desc limit 20`, [userId, r.from, r.to]);
}
