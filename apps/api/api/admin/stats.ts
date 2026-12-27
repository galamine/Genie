import { type SQL, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../lib/db.js';
import { handle, json, preflight, readQuery, requireAdmin } from '../../lib/http.js';

export const OPTIONS = preflight;

const Query = z.object({ days: z.enum(['7', '30', '90']).default('30').transform(Number), org: z.uuid().optional() }).strict();

/** When the dashboard asks for attention. */
const LIMIT_SHARE = 0.8, FAIL_SHARE = 0.2, MIN_SAMPLES = 5, QUIET_DAYS = 7;
const DAY = 86_400_000;

const rows = async <T>(q: SQL) => (await db().execute(q)).rows as T[];
const at = (d: Date) => sql`${d.toISOString()}::timestamptz`;
/** The log keeps "[REF] CODE: detail". */
const code = sql`coalesce(substring(e.error from '^\\[[^]]+\\] ([A-Z_]+)'), 'UNEXPECTED')`;

interface Totals { reads: number; failed: number; medianMs: number | null; companies: number; people: number }

/** Usage for the last 7, 30 or 90 days, for everyone or for one company. Days are UTC, like the monthly limits. */
export const GET = handle(async (req) => {
  await requireAdmin(req);
  const { days, org } = readQuery(req, Query);
  const now = new Date();
  const from = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()) - (days - 1) * DAY);
  // Same length, one period earlier, so a day that has only just started is compared fairly.
  const before = [new Date(from.getTime() - days * DAY), new Date(now.getTime() - days * DAY)] as const;
  const mine = org ? sql`and e.org_id = ${org}::uuid` : sql``;
  const totals = (a: Date, b: Date) => rows<Totals>(sql`
    select count(*) filter (where e.ok)::int as reads, count(*) filter (where not e.ok)::int as failed,
      (percentile_cont(0.5) within group (order by e.duration_ms) filter (where e.ok))::int as "medianMs",
      count(distinct e.org_id)::int as companies, count(distinct e.user_id)::int as people
    from extractions e where e.created_at >= ${at(a)} and e.created_at <= ${at(b)} ${mine}`).then((r) => r[0]);

  const [current, previous, perDay, reasons, top, attention] = await Promise.all([
    totals(from, now),
    totals(...before),
    rows<{ day: string; ok: number; failed: number }>(sql`
      select to_char(e.created_at at time zone 'utc', 'YYYY-MM-DD') as day, count(*) filter (where e.ok)::int as ok, count(*) filter (where not e.ok)::int as failed
      from extractions e where e.created_at >= ${at(from)} ${mine} group by 1`),
    rows<{ code: string; n: number }>(sql`
      select ${code} as code, count(*)::int as n from extractions e
      where not e.ok and e.created_at >= ${at(from)} ${mine} group by 1 order by n desc, code limit 6`),
    org ? [] : rows<{ id: string; name: string; reads: number; failed: number }>(sql`
      select o.id, o.name, count(*) filter (where e.ok)::int as reads, count(*) filter (where not e.ok)::int as failed
      from extractions e join orgs o on o.id = e.org_id where e.created_at >= ${at(from)} group by o.id, o.name order by reads desc, o.name limit 6`),
    org ? [] : needsAttention(now),
  ]);

  const byDay = new Map(perDay.map((d) => [d.day, d]));
  const series = Array.from({ length: days }, (_, i) => {
    const day = new Date(from.getTime() + i * DAY).toISOString().slice(0, 10);
    return byDay.get(day) ?? { day, ok: 0, failed: 0 };
  });
  return json(req, { days, current, previous, series, reasons, top, attention });
});

export type Attention =
  | { kind: 'limit'; id: string; name: string; used: number; cap: number }
  | { kind: 'failures'; failed: number; total: number; reason: string }
  | { kind: 'quiet'; id: string; name: string; lastRead: string }
  | { kind: 'autofill'; portal: string; field: string; failed: number; total: number };

async function needsAttention(now: Date): Promise<Attention[]> {
  const ago = (d: number) => at(new Date(now.getTime() - d * DAY));
  const month = at(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)));
  const [failures, limits, autofill, quiet] = await Promise.all([
    rows<{ failed: number; total: number; reason: string | null }>(sql`
      select count(*) filter (where not e.ok)::int as failed, count(*)::int as total, mode() within group (order by ${code}) filter (where not e.ok) as reason
      from extractions e where e.created_at >= ${ago(1)}`),
    rows<{ id: string; name: string; used: number; cap: number }>(sql`
      select * from (
        select o.id, o.name, o.monthly_cap as cap, (select count(*)::int from extractions e where e.org_id = o.id and e.ok and e.created_at >= ${month}) as used
        from orgs o where o.active and o.monthly_cap is not null
      ) c where used >= cap * ${LIMIT_SHARE}::float8 order by used::float8 / greatest(cap, 1) desc, name`),
    rows<{ portal: string; field: string; failed: number; total: number }>(sql`
      select * from (
        select f.portal, r.item->>'field' as field, count(*) filter (where r.item->>'outcome' <> 'filled')::int as failed, count(*)::int as total
        from fill_events f cross join lateral jsonb_array_elements(f.results) r(item)
        where f.created_at >= ${ago(7)} and r.item->>'outcome' <> 'skipped' group by 1, 2
      ) f where total >= ${MIN_SAMPLES}::int and failed > total * ${FAIL_SHARE}::float8 order by failed::float8 / total desc, field limit 10`),
    rows<{ id: string; name: string; lastRead: string }>(sql`
      select o.id, o.name, to_char(max(e.created_at) at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as "lastRead"
      from orgs o join extractions e on e.org_id = o.id where o.active
      group by o.id, o.name having max(e.created_at) < ${ago(QUIET_DAYS)} order by max(e.created_at) desc`),
  ]);
  const f = failures[0];
  return [
    ...(f.total >= MIN_SAMPLES && f.failed > f.total * FAIL_SHARE ? [{ kind: 'failures' as const, failed: f.failed, total: f.total, reason: f.reason ?? 'UNEXPECTED' }] : []),
    ...limits.map((l) => ({ kind: 'limit' as const, ...l })),
    ...autofill.map((a) => ({ kind: 'autofill' as const, ...a })),
    ...quiet.map((q) => ({ kind: 'quiet' as const, ...q })),
  ];
}
