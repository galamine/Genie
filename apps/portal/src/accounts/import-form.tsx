import { type Currency, localDay, money } from '@genie/profile';
import { Download } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { change, dayText } from '@/accounts/data';
import { downloadSample } from '@/accounts/export';
import { FormDialog } from '@/accounts/forms';
import { type ImportRow, readAgencies } from '@/accounts/import';
import { Chip, ErrorNote } from '@/components/bits';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { plural } from '@/lib/format';

/** Reads the sheet in the browser and shows every row before anything is saved. */
export function ImportForm({ trigger, currency, existing }: { trigger: ReactNode; currency: Currency; existing: string[] }) {
  const [rows, setRows] = useState<ImportRow[]>(), [error, setError] = useState('');
  const bad = rows?.filter((r) => r.problems.length).length ?? 0;
  const pick = async (file: File | undefined) => {
    setRows(undefined); setError('');
    if (!file) return;
    let sheet;
    try {
      const { readSheet } = await import('read-excel-file/universal-single-thread'); // without a worker: the security policy allows none
      sheet = await readSheet(file);
    } catch { return setError('This file could not be read. Save it as .xlsx in Excel, then choose it again.'); }
    try { setRows(readAgencies(sheet, currency, existing, localDay())); } catch (e) { setError((e as Error).message); }
  };
  const work = async () => {
    if (!rows || bad) return;
    await change({ do: 'importAgencies', agencies: rows.map(({ name, amount, date }) => ({ name, amount, date })) });
    setRows(undefined);
    return `${plural(rows.length, 'agency', 'agencies')} added`;
  };
  return (
    <FormDialog trigger={trigger} work={work} off={!rows || bad > 0} title="Import agencies from Excel" action={rows && !bad ? `Import ${plural(rows.length, 'agency', 'agencies')}` : 'Import'}
      text="Adds each agency with what it owes on the day you move to Genie. Nothing is saved until you press Import.">
      {error && <ErrorNote>{error}</ErrorNote>}
      <div className="grid gap-2">
        <Label htmlFor="import-file">Excel file (.xlsx)</Label>
        <Input id="import-file" type="file" accept=".xlsx" onChange={(e) => void pick(e.target.files?.[0])} />
        <div><Button type="button" size="sm" variant="ghost" onClick={() => void downloadSample()}><Download />Download the sample</Button></div>
      </div>
      {rows && (
        <>
          {bad ? <p role="alert" className="rounded-xl bg-warn-bg px-4 py-3 text-warn">{plural(bad, 'row needs', 'rows need')} fixing. Correct the sheet, then choose the file again.</p>
            : <p role="status">Check the list, then import. Amounts are in {currency}.</p>}
          <div className="max-h-64 overflow-auto rounded-xl border">
            <Table>
              <TableHeader><TableRow><TableHead>Row</TableHead><TableHead>Agency</TableHead><TableHead className="text-right">Opening balance</TableHead><TableHead>Date</TableHead></TableRow></TableHeader>
              <TableBody>{[...rows].sort((a, b) => Number(!a.problems.length) - Number(!b.problems.length)).map((r) => (
                <TableRow key={r.row}>
                  <TableCell className="align-top text-muted-foreground">{r.row}</TableCell>
                  <TableCell className="whitespace-normal align-top">{r.name || '–'}{r.problems.map((p) => <div key={p} className="text-xs text-bad">{p}</div>)}</TableCell>
                  <TableCell className="text-right align-top">{r.amount === null ? '–' : <>{money(Math.abs(r.amount), currency)}{r.amount < 0 && <> <Chip tone="ok">advance</Chip></>}</>}</TableCell>
                  <TableCell className="align-top">{r.date ? dayText(r.date) : '–'}</TableCell>
                </TableRow>
              ))}</TableBody>
            </Table>
          </div>
        </>
      )}
    </FormDialog>
  );
}
