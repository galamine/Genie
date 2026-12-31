import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { Chip, ErrorNote, PageBody, PageHead } from '@/components/bits';
import { type Columns, columnsFor, DataTable } from '@/components/data-table';
import { DateRange, Facet, FilterBar } from '@/components/filters';
import { type Read, useCompanies, useLog } from '@/lib/api';
import { useFilters } from '@/lib/filters';
import { useRows } from '@/lib/rows';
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

const person = col.accessor('person', { header: 'Person', cell: ({ row: { original: r } }) => <span className="block max-w-36 truncate" title={r.email}>{r.person || r.email}</span> });
/** On a company's own page the company is known. */
const companyColumns = columns.map((c) => ('accessorKey' in c && c.accessorKey === 'company' ? person : c));

/** Start of that day (or of a later one) where the reader is. */
function midnight(day: string, plus = 0) {
  if (!day) return undefined;
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, m - 1, d + plus).toISOString();
}
/** The API takes up to 200 characters, so send only the reference from a pasted report. */
const refIn = (text: string) => text.match(/\b[0-9a-f]{4}-[0-9a-f]{4}\b/i)?.[0] ?? text.trim().slice(0, 20);

/** Reads with their filters: of everyone, or of one company on its own page. */
export function ReadsTable({ org }: { org?: string }) {
  const { values: f, set, clear, active, page, setPage } = useFilters('org', 'result', 'ref', 'from', 'to');
  const companies = useCompanies().data ?? [];
  const [typed, setTyped] = useState(f.ref);
  useEffect(() => {
    const t = setTimeout(() => { const ref = refIn(typed); if (ref !== f.ref) set({ ref }); }, 300);
    return () => clearTimeout(t);
  }, [typed]);

  const { data, error, refetch, isPlaceholderData: stale } = useLog<Read>('reads', { page, size: useRows(), org: org ?? f.org, result: f.result, ref: f.ref, from: midnight(f.from), to: midnight(f.to, 1) });
  return (
    <>
      {error && <ErrorNote retry={refetch}>{error.message}</ErrorNote>}
      {(data || !error) && <DataTable columns={org ? companyColumns : columns} data={data?.rows} right={['durationMs']} server={{ page, total: data?.total ?? 0, onPage: setPage, stale }}
        empty={f.ref ? 'No failed read has this reference. Sign-in, limit and upload errors are not in this list.' : active ? 'No reads match these filters.' : 'No passports have been read yet.'} bar={
          <FilterBar views={{ label: 'Result', value: f.result, onChange: (result) => set({ result }), options: [['', 'All reads'], ['ok', 'Read'], ['failed', 'Failed']] }}
            search={{ label: 'Search by error reference', placeholder: 'Error reference or report', value: typed, onChange: setTyped }}
            used={Number(!org && !!f.org) + Number(!!(f.from || f.to))} onClear={active || typed ? () => { setTyped(''); clear(); } : undefined} count={data && plural(data.total, 'read')}>
            {!org && <Facet label="Company" value={f.org} onChange={(v) => set({ org: v })} options={[['', 'All'], ...companies.map((c) => [c.id, c.name] as const)]} />}
            <DateRange from={f.from} to={f.to} onChange={(from, to) => set({ from, to })} />
          </FilterBar>} />}
    </>
  );
}

export const Activity = () => (
  <>
    <PageHead title="Activity" sub="Every passport read, without passport data: Genie never stores it here." />
    <PageBody><ReadsTable /></PageBody>
  </>
);
