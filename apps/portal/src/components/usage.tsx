import { cn } from 'cn';
import { ArrowDown, ArrowUp } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { Link } from 'react-router';
import { Bar, BarChart, BarStack, CartesianGrid, XAxis, YAxis } from 'recharts';
import { Button } from '@/components/ui/button';
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { type ChartConfig, ChartContainer, ChartLegend, ChartLegendContent, ChartTooltip, ChartTooltipContent } from '@/components/ui/chart';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import type { DayCount, Stats } from '@/lib/api';
import { chartDay, num, percent, reason, seconds } from '@/lib/format';

/** `delta` is a signed change; `better` says which direction is good news, for its colour. */
function Tile({ label, value, delta, unit = '%', note, better }: { label: string; value: string; delta: number | null; unit?: string; note: string; better: 'up' | 'down' }) {
  const Arrow = (delta ?? 0) > 0 ? ArrowUp : ArrowDown;
  return (
    <div className="rounded-2xl border bg-card p-4">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="mt-1 text-2xl font-semibold tracking-tight">{value}</div>
      <div className="mt-1 flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground">
        {!!delta && <span className={cn('inline-flex items-center gap-0.5 font-semibold', (delta > 0) === (better === 'up') ? 'text-ok' : 'text-bad')}><Arrow className="size-3" role="img" aria-label={delta > 0 ? 'Up' : 'Down'} />{num(Math.abs(delta))}{unit}</span>}
        {note}
      </div>
    </div>
  );
}

const change = (now: number | null, was: number | null) => (now !== null && was ? Math.round(((now - was) / was) * 100) : null);

/** `scope` is the last tile: companies on the dashboard, people on a company page. */
export function Tiles({ stats, scope }: { stats: Stats | undefined; scope: 'companies' | 'people' }) {
  if (!stats) return <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-26 rounded-2xl" />)}</div>;
  const { current: c, previous: p, days } = stats;
  const all = c.reads + c.failed, before = p.reads + p.failed;
  const was = (text: string) => (before ? `${text} in the ${days} days before` : `Nothing in the ${days} days before`);
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <Tile label="Passports read" value={num(c.reads)} delta={change(c.reads, p.reads)} better="up" note={was(num(p.reads))} />
      <Tile label="Failed reads" value={percent(c.failed, all)} delta={all && before ? Math.round((c.failed / all - p.failed / before) * 1000) / 10 : null} unit=" points" better="down" note={was(percent(p.failed, before))} />
      <Tile label="Typical read time" value={seconds(c.medianMs)} delta={change(c.medianMs, p.medianMs)} better="down" note={was(seconds(p.medianMs))} />
      <Tile label={scope === 'companies' ? 'Companies using Genie' : 'People using Genie'} value={num(c[scope])} delta={change(c[scope], p[scope])} better="up" note={was(num(p[scope]))} />
    </div>
  );
}

const config = { ok: { label: 'Read', color: 'var(--violet)' }, failed: { label: 'Failed', color: 'var(--bad)' } } satisfies ChartConfig;

export function UsageChart({ series }: { series: DayCount[] | undefined }) {
  const [asTable, setAsTable] = useState(false);
  const used = series?.some((d) => d.ok || d.failed);
  return (
    <Card>
      <CardHeader>
        <CardTitle>Reads per day</CardTitle>
        <CardDescription className="text-xs">Days are in UTC, like the monthly limits</CardDescription>
        {used && <CardAction><Button size="sm" variant="ghost" onClick={() => setAsTable(!asTable)}>{asTable ? 'Show chart' : 'Show table'}</Button></CardAction>}
      </CardHeader>
      <CardContent>
        {!series ? <Skeleton className="h-64 w-full" />
          : !used ? <div className="grid h-64 place-items-center text-muted-foreground">No passports were read in this period.</div>
          : asTable ? (
            <div className="h-64 overflow-y-auto">
              <Table>
                <TableHeader><TableRow><TableHead>Day</TableHead><TableHead>Read</TableHead><TableHead>Failed</TableHead></TableRow></TableHeader>
                <TableBody>{[...series].reverse().map((d) => <TableRow key={d.day}><TableCell>{chartDay(d.day)}</TableCell><TableCell className="tabular-nums">{num(d.ok)}</TableCell><TableCell className="tabular-nums">{num(d.failed)}</TableCell></TableRow>)}</TableBody>
              </Table>
            </div>
          ) : (
            <ChartContainer config={config} className="aspect-auto h-64 w-full">
              <BarChart data={series} margin={{ left: 0, right: 0, top: 8 }} accessibilityLayer>
                <CartesianGrid vertical={false} stroke="var(--border)" />
                <XAxis dataKey="day" tickLine={false} axisLine={false} tickMargin={8} minTickGap={28} tickFormatter={chartDay} />
                <YAxis width={36} tickLine={false} axisLine={false} allowDecimals={false} />
                <ChartTooltip content={<ChartTooltipContent labelFormatter={(_, p) => chartDay(String(p[0]?.payload.day))} />} />
                <ChartLegend content={<ChartLegendContent />} />
                <BarStack radius={[4, 4, 0, 0]}>
                  <Bar dataKey="ok" fill="var(--color-ok)" maxBarSize={24} stroke="var(--card)" strokeWidth={1} isAnimationActive={false} />
                  <Bar dataKey="failed" fill="var(--color-failed)" maxBarSize={24} stroke="var(--card)" strokeWidth={1} isAnimationActive={false} />
                </BarStack>
              </BarChart>
            </ChartContainer>
          )}
      </CardContent>
    </Card>
  );
}

/** Names with a bar and a number. It reads fine without the bars, so it needs no separate table. */
export function BarList({ title, sub, color, items, empty }: { title: string; sub: string; color: string; items: { key: string; label: ReactNode; value: number }[] | undefined; empty: string }) {
  const max = Math.max(1, ...(items ?? []).map((i) => i.value));
  return (
    <Card>
      <CardHeader><CardTitle>{title}</CardTitle><CardDescription className="text-xs">{sub}</CardDescription></CardHeader>
      <CardContent>
        {!items ? <Skeleton className="h-40 w-full" /> : !items.length ? <p className="py-8 text-center text-muted-foreground">{empty}</p> : (
          <ul className="grid gap-3">{items.map((i) => (
            <li key={i.key}>
              <div className="mb-1 flex gap-3"><span className="min-w-0 flex-1 truncate">{i.label}</span><span className="font-semibold tabular-nums">{num(i.value)}</span></div>
              <div className="h-2 rounded-r bg-muted"><div className="h-2 rounded-r" style={{ width: `${(i.value / max) * 100}%`, background: color }} /></div>
            </li>
          ))}</ul>
        )}
      </CardContent>
    </Card>
  );
}

export const Reasons = ({ stats, org }: { stats: Stats | undefined; org?: string }) => (
  <BarList title="Why reads failed" sub="Failed reads never count towards a limit" color="var(--bad)" empty="No failed reads in this period."
    items={stats?.reasons.map((r) => ({ key: r.code, value: r.n, label: <Link className="hover:underline" to={`/activity?result=failed${org ? `&org=${org}` : ''}`}>{reason(r.code)}</Link> }))} />
);
