import { CheckCircle2, CircleGauge, type LucideIcon, Moon, SquarePen, TriangleAlert } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router';
import { Chip, ErrorNote, PageBody, PageHead, PeriodSwitch, type Tone } from '@/components/bits';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { BarList, Reasons, Tiles, UsageChart } from '@/components/usage';
import { type Attention, type Days, useStats } from '@/lib/api';
import { ago, num, percent, reason } from '@/lib/format';

/** The chosen period, kept in the address so a reload or a shared link shows the same thing. */
export function usePeriod(): [Days, (d: Days) => void] {
  const [params, setParams] = useSearchParams();
  const n = Number(params.get('days'));
  return [n === 7 || n === 90 ? n : 30, (d) => setParams((old) => { const p = new URLSearchParams(old); p.set('days', String(d)); return p; }, { replace: true })];
}

interface Row { key: string; tone: Tone; word: string; icon: LucideIcon; title: ReactNode; text: string; to?: string }
function describe(a: Attention): Row {
  switch (a.kind) {
    case 'failures': return {
      key: 'failures', tone: 'bad', word: 'Failures', icon: TriangleAlert, to: '/activity?result=failed',
      title: `${percent(a.failed, a.total)} of reads failed in the last 24 hours`, text: `${num(a.failed)} of ${num(a.total)}. Most common: ${reason(a.reason)}`,
    };
    case 'limit': {
      const full = a.used >= a.cap;
      return {
        key: `limit-${a.id}`, tone: full ? 'bad' : 'warn', word: full ? 'Limit reached' : 'Near limit', icon: CircleGauge, to: `/companies/${a.id}`,
        title: a.name, text: `${num(a.used)} of ${num(a.cap)} reads used this month${full ? '. They cannot read passports' : ''}`,
      };
    }
    case 'autofill': return {
      key: `fill-${a.portal}-${a.field}`, tone: 'warn', word: 'Autofill', icon: SquarePen,
      title: <>Field <code>{a.field}</code> often does not fill</>, text: `Failed in ${num(a.failed)} of ${num(a.total)} fills in the last 7 days on ${a.portal}. The visa portal may have changed`,
    };
    case 'quiet': return { key: `quiet-${a.id}`, tone: 'off', word: 'Quiet', icon: Moon, to: `/companies/${a.id}`, title: a.name, text: `Last read ${ago(a.lastRead)}` };
  }
}

function NeedsAttention({ items }: { items: Attention[] | undefined }) {
  return (
    <Card>
      <CardHeader><CardTitle className="flex items-center gap-2">Needs attention {!!items?.length && <Chip tone="bad">{items.length}</Chip>}</CardTitle></CardHeader>
      <CardContent>
        {!items ? <Skeleton className="h-12 w-full" /> : !items.length ? (
          <p className="flex items-center gap-2 text-muted-foreground"><CheckCircle2 className="size-4 shrink-0 text-ok" aria-hidden />All clear. No failure spikes, limits, quiet companies or autofill problems.</p>
        ) : (
          <ul className="max-h-96 divide-y overflow-y-auto">{items.map(describe).map((r) => (
            <li key={r.key} className="flex items-center gap-3 py-2.5 first:pt-0 last:pb-0">
              <r.icon className={`size-4 shrink-0 ${r.tone === 'bad' ? 'text-bad' : r.tone === 'warn' ? 'text-warn' : 'text-muted-foreground'}`} role="img" aria-label={r.word} />
              <div className="min-w-0 flex-1"><div className="font-semibold break-words">{r.title}</div><div className="text-xs text-muted-foreground">{r.text}</div></div>
              {r.to && <Button asChild size="sm" variant="outline"><Link to={r.to}>Open</Link></Button>}
            </li>
          ))}</ul>
        )}
      </CardContent>
    </Card>
  );
}

export function Dashboard() {
  const [days, setDays] = usePeriod();
  const { data, error, refetch } = useStats(days);
  return (
    <>
      <PageHead title="Dashboard" sub="How companies use Genie"><PeriodSwitch value={days} onChange={setDays} /></PageHead>
      <PageBody>
        {error && <ErrorNote retry={refetch}>{error.message}</ErrorNote>}
        {(data || !error) && (
          <>
            <Tiles stats={data} scope="companies" />
            <div className="grid items-start gap-5 lg:grid-cols-3">
              <div className="lg:col-span-2"><UsageChart series={data?.series} /></div>
              <NeedsAttention items={data?.attention} />
            </div>
            <div className="grid items-start gap-5 lg:grid-cols-2">
              <Reasons stats={data} />
              <BarList title="Most active companies" sub="Passports read in this period" color="var(--violet)" empty="No passports were read in this period."
                items={data?.top.map((c) => ({ key: c.id, value: c.reads, label: <Link className="hover:underline" to={`/companies/${c.id}`}>{c.name}</Link> }))} />
            </div>
          </>
        )}
      </PageBody>
    </>
  );
}
