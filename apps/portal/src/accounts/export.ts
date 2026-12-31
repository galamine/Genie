/** The statement as a file. Both files are made from the numbers on the screen, in the browser. */
import { amountNumber, countryLabel, CURRENCIES, localDay, money } from '@genie/profile';
import type { Content, TableCell } from 'pdfmake/interfaces';
import { dayText, describe, owed, period, type Statement } from '@/accounts/data';

/** Cancelled entries are not sent to the agency. */
const counted = (s: Statement) => s.rows.filter((r) => r.cancelReason === null);
const fileName = (s: Statement, ending: string) => `Statement ${s.agency.name.replace(/[^\p{L}\p{N} -]/gu, '').trim()} ${s.to ?? localDay()}.${ending}`;
const contact = (s: Statement) => [s.header.address, [s.header.phone, s.header.email].filter(Boolean).join(' · ')].filter(Boolean).join('\n');

export async function downloadPdf(s: Statement) {
  const [{ default: pdfMake }, { default: fonts }] = await Promise.all([import('pdfmake/build/pdfmake'), import('pdfmake/build/vfs_fonts')]);
  pdfMake.addVirtualFileSystem(fonts);
  const { header: h, totals } = s, sum = (n: number) => money(n, h.currency), right = (text: string, bold = false): TableCell => ({ text, bold, alignment: 'right', noWrap: true });
  const head = (text: string, alignment: 'left' | 'right' = 'left'): TableCell => ({ text, alignment, bold: true, color: '#63636e', fontSize: 8 });
  const lines: TableCell[][] = counted(s).map((r) => {
    const [title, detail] = describe(r);
    return [{ text: dayText(r.date), noWrap: true }, { stack: [title, ...(detail ? [{ text: detail, color: '#63636e', fontSize: 8 }] : [])] }, right(r.debit ? sum(r.debit) : ''), right(r.credit ? sum(r.credit) : ''), right(sum(r.balance))];
  });
  const content: Content[] = [
    { columns: [
      { width: '*', stack: [...(h.logo ? [{ image: h.logo, fit: [150, 60] as [number, number], margin: [0, 0, 0, 8] as [number, number, number, number] }] : []), { text: h.company, bold: true, fontSize: 13 }, { text: contact(s), color: '#63636e' }] },
      { width: 'auto', alignment: 'right', stack: [{ text: 'Statement of account', fontSize: 16, bold: true }, { text: s.agency.name, bold: true, margin: [0, 6, 0, 0] }, { text: period(s), color: '#63636e' }, { text: `Made on ${dayText(localDay())}`, color: '#63636e' }] },
    ], columnGap: 24, margin: [0, 0, 0, 20] },
    { table: { headerRows: 1, dontBreakRows: true, widths: ['auto', '*', 'auto', 'auto', 'auto'], body: [
      [head('Date'), head('Description'), head('Debit (+)', 'right'), head('Credit (−)', 'right'), head('Balance', 'right')],
      ...(s.from ? [['', { text: 'Balance before this period' }, '', '', right(sum(s.broughtForward))] as TableCell[]] : []),
      ...lines,
      ['', { text: 'Total', bold: true }, right(sum(totals.debit), true), right(sum(totals.credit), true), right(sum(totals.balance), true)],
    ] }, layout: { hLineWidth: (i) => (i === 0 ? 0 : 0.5), vLineWidth: () => 0, hLineColor: () => '#dedee4', paddingTop: () => 6, paddingBottom: () => 6, paddingLeft: () => 4, paddingRight: () => 4 } },
    { text: `${totals.balance < 0 ? 'Advance' : 'Amount due'}: ${sum(Math.abs(totals.balance))}`, alignment: 'right', bold: true, fontSize: 13, margin: [0, 14, 4, 0] },
    ...(h.bankDetails ? [{ unbreakable: true, margin: [0, 18, 0, 0] as [number, number, number, number], stack: [{ text: 'Bank details', bold: true }, { text: h.bankDetails }] }] : []),
  ];
  await pdfMake.createPdf({
    pageSize: 'A4', pageMargins: [36, 36, 36, 48], defaultStyle: { fontSize: 9, lineHeight: 1.2 }, info: { title: `Statement: ${s.agency.name}`, author: h.company }, content,
    footer: (page, pages) => ({ text: `${s.agency.name} · Page ${page} of ${pages}`, alignment: 'center', color: '#63636e', fontSize: 8, margin: [0, 16, 0, 0] }),
  }).download(fileName(s, 'pdf'));
}

export async function downloadExcel(s: Statement) {
  const { default: writeXlsxFile } = await import('write-excel-file/browser');
  const { header: h, totals } = s, bold = { fontWeight: 'bold' as const };
  const format = `#,##0.${'0'.repeat(CURRENCIES[h.currency])}`;
  const sum = (n: number, more = {}) => ({ type: Number, value: amountNumber(n, h.currency), format, ...more });
  const text = (value: string | null) => (value ? { type: String, value } : null); // never a formula, whatever was typed
  const blankZero = (n: number) => (n ? sum(n) : null);
  await writeXlsxFile([
    [{ value: h.company, ...bold, fontSize: 14 }],
    ...contact(s).split('\n').filter(Boolean).map((value) => [{ value }]),
    [],
    [{ value: `Statement of account: ${s.agency.name}`, ...bold }],
    [{ value: `${period(s)} · Amounts in ${h.currency}` }],
    [],
    ['Date', 'Description', 'Passport number', 'Nationality', 'Note', 'Debit (+)', 'Credit (−)', 'Balance'].map((value, i) => ({ value, ...bold, backgroundColor: '#ECECF0', align: i > 4 ? ('right' as const) : ('left' as const) })),
    ...(s.from ? [[null, { value: 'Balance before this period' }, null, null, null, null, null, sum(s.broughtForward)]] : []),
    ...counted(s).map((r) => [{ type: Date, value: new Date(`${r.date}T00:00:00Z`), format: 'dd mmm yyyy', align: 'left' as const }, text(describe(r)[0]), text(r.passportNumber), text(countryLabel(r.nationality)), text(r.note), blankZero(r.debit), blankZero(r.credit), sum(r.balance)]),
    [null, { value: 'Total', ...bold }, null, null, null, sum(totals.debit, bold), sum(totals.credit, bold), sum(totals.balance, bold)],
    [],
    [{ value: totals.balance < 0 ? `Advance: ${owed(totals.balance, h.currency).replace(' advance', '')}` : `Amount due: ${owed(totals.balance, h.currency)}`, ...bold }],
    ...(h.bankDetails ? [[], [{ value: 'Bank details', ...bold }], ...h.bankDetails.split('\n').map((value) => [{ value }])] : []),
  ], { sheet: 'Statement', columns: [13, 36, 17, 16, 24, 15, 15, 15].map((width) => ({ width })) }).toFile(fileName(s, 'xlsx'));
}
