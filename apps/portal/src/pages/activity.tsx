import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { Chip, ErrorNote, PageHead, Pick, SearchBox } from '@/components/bits';
import { type Columns, columnsFor, DataTable } from '@/components/data-table';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { type Read, useCompanies, useLog } from '@/lib/api';
import { dateTime, plural, reason, seconds } from '@/lib/format';

const col = columnsFor<Read>();
const columns: Columns<Read> = [
  col.accessor('createdAt', { header: 'When', cell: (c) => dateTime(c.getValue()) }),
  col.accessor('company', { header: 'Company and person', cell: ({ row: { original: r } }) => (
    <div className="max-w-52">
      {r.orgId ? <Link className="block truncate hover:underline" to={`/companies/${r.orgId}`}>{r.company}</Link> : 'No company'}
      <div className="truncate text-xs text-muted-foreground" title={r.email}>{r.person || r.email}</div>
    </div>
  ) }),
  col.accessor('ok', { header: 'Result', cell: ({ row: { original: r } }) => (r.ok ? <Chip tone="ok">Read</Chip> : (
    <div className="flex items-center gap-2">
      <Chip tone="bad">Failed</Chip>
      <div className="max-w-56 min-w-0"><div className="truncate">{reason(r.code ?? 'UNEXPECTED')}</div>{r.detail && <div className="truncate text-xs text-muted-foreground" title={r.detail}>{r.detail}</div>}</div>
    </div>
  )) }),
  col.accessor('ref', { header: 'Reference', cell: (c) => (c.getValue() ? <code className="select-all">{c.getValue()}</code> : '–') }),
  col.accessor('durationMs', { header: 'Time', cell: (c) => <span className="tabular-nums">{seconds(c.getValue())}</span> }),
  col.display({ id: 'fields', header: 'Verified / review / flagged', cell: ({ row: { original: r } }) => (r.ok ? `${r.verified} / ${r.review} / ${r.flagged}` : '–') }),
];

/** Start of that day (or of a later one) where the reader is. */
function midnight(day: string, plus = 0) {
  if (!day) return undefined;
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, m - 1, d + plus).toISOString();
}
/** The API takes up to 200 characters, so send only the reference from a pasted report. */
const refIn = (text: string) => text.match(/\b[0-9a-f]{4}-[0-9a-f]{4}\b/i)?.[0] ?? text.trim().slice(0, 20);

export function Activity() {
  const [params, setParams] = useSearchParams();
  const get = (k: string) => params.get(k) ?? '';
  const set = (k: string, v: string) => setParams((p) => { if (v) p.set(k, v); else p.delete(k); if (k !== 'page') p.delete('page'); return p; }, { replace: true });
  const page = Math.max(0, Math.trunc(Number(get('page'))) || 0);
  const companies = useCompanies().data ?? [];

  const [typed, setTyped] = useState(get('ref'));
  useEffect(() => {
    const t = setTimeout(() => { const ref = refIn(typed); if (ref !== get('ref')) set('ref', ref); }, 300);
    return () => clearTimeout(t);
  }, [typed]);

  const { data, error, refetch } = useLog<Read>('reads', { page, org: get('org'), result: get('result'), ref: get('ref'), from: midnight(get('from')), to: midnight(get('to'), 1) });
  const filtered = ['org', 'result', 'ref', 'from', 'to'].some(get);
  return (
    <>
      <PageHead title="Activity" sub={data && `${plural(data.total, filtered ? 'matching read' : 'read')}. Genie never stores passport data.`} />
      {error && <ErrorNote retry={refetch}>{error.message}</ErrorNote>}
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <SearchBox placeholder="Error reference, or paste the report" aria-label="Search by error reference" value={typed} onChange={(e) => setTyped(e.target.value)} />
        <Pick label="Company" value={get('org')} onChange={(v) => set('org', v)} options={[['', 'All companies'], ...companies.map((c) => [c.id, c.name] as const)]} />
        <Pick label="Result" value={get('result')} onChange={(v) => set('result', v)} options={[['', 'All results'], ['ok', 'Read'], ['failed', 'Failed']]} />
        <label className="flex items-center gap-2 text-xs text-muted-foreground">From <Input type="date" className="w-38 bg-card text-foreground" value={get('from')} max={get('to')} onChange={(e) => set('from', e.target.value)} /></label>
        <label className="flex items-center gap-2 text-xs text-muted-foreground">To <Input type="date" className="w-38 bg-card text-foreground" value={get('to')} min={get('from')} onChange={(e) => set('to', e.target.value)} /></label>
        {filtered && <Button size="sm" variant="ghost" onClick={() => { setTyped(''); setParams({}, { replace: true }); }}>Clear filters</Button>}
      </div>
      {(data || !error) && <DataTable columns={columns} data={data?.rows} server={{ page, pageSize: data?.pageSize ?? 50, total: data?.total ?? 0, onPage: (p) => set('page', p ? String(p) : '') }}
        empty={get('ref') ? 'No failed read has this reference. Sign-in, limit and upload errors are not in this list.' : filtered ? 'No reads match these filters.' : 'No passports have been read yet.'} />}
    </>
  );
}
