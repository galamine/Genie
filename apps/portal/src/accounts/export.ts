/** The statement as a file. Both files are made from the numbers on the screen, in the browser. */
import { amountNumber, countryLabel, type Currency, CURRENCIES, localDay, money } from '@genie/profile';
import type { Content, TableCell } from 'pdfmake/interfaces';
import regular from '@expo-google-fonts/noto-sans-arabic/400Regular/NotoSansArabic_400Regular.ttf?url';
import bold from '@expo-google-fonts/noto-sans-arabic/700Bold/NotoSansArabic_700Bold.ttf?url';
import { hasArabic, pdfText } from '@/accounts/arabic';
import { type Ages, dayText, describe, invoiceText, type Month, type Monthly, owed, period, type Statement } from '@/accounts/data';
import { COLUMNS } from '@/accounts/import';

/** Cancelled entries are not sent to the agency. */
const counted = (s: Statement) => s.rows.filter((r) => r.cancelReason === null);
const fileName = (s: Statement, ending: string) => `Statement ${s.agency.name.replace(/[^\p{L}\p{N} -]/gu, '').trim()} ${s.to ?? localDay()}.${ending}`;
const contact = (s: Statement) => [s.header.address, [s.header.phone, s.header.email].filter(Boolean).join(' · ')].filter(Boolean).join('\n');

const ROBOTO = { normal: 'Roboto-Regular.ttf', bold: 'Roboto-Medium.ttf', italics: 'Roboto-Italic.ttf', bolditalics: 'Roboto-MediumItalic.ttf' };
async function base64(url: string): Promise<string> {
  const res = await fetch(url);
  if (!res.ok) throw new Error('font');
  const bytes = new Uint8Array(await res.arrayBuffer());
  let text = '';
  for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(text);
}

export async function downloadPdf(s: Statement) {
  const [{ default: pdfMake }, { default: fonts }] = await Promise.all([import('pdfmake/build/pdfmake'), import('pdfmake/build/vfs_fonts')]);
  pdfMake.addVirtualFileSystem(fonts);
  if (hasArabic(JSON.stringify([s.header.company, s.header.address, s.header.bankDetails, s.agency.name, s.rows.map((r) => [r.name, r.note])]))) {
    const [normal, strong] = await Promise.all([regular, bold].map(base64));
    pdfMake.addVirtualFileSystem({ 'arabic.ttf': normal, 'arabic-bold.ttf': strong });
    pdfMake.addFonts({ Roboto: ROBOTO, Arabic: { normal: 'arabic.ttf', bold: 'arabic-bold.ttf' } });
  }
  const { header: h, totals } = s, sum = (n: number) => money(n, h.currency, true), right = (text: string, bold = false): TableCell => ({ text, bold, alignment: 'right', noWrap: true });
  const head = (text: string, alignment: 'left' | 'right' = 'left'): TableCell => ({ text, alignment, bold: true, color: '#63636e', fontSize: 8 });
  const lines: TableCell[][] = counted(s).map((r) => {
    const { title, name, detail } = describe(r);
    return [{ text: dayText(r.date), noWrap: true }, { text: invoiceText(r.invoiceNumber), noWrap: true }, { stack: [{ text: pdfText(title), bold: true }, ...(name ? [{ text: pdfText(name) }] : []), ...(detail ? [{ text: pdfText(detail), color: '#63636e', fontSize: 8 }] : [])] }, right(r.debit ? sum(r.debit) : ''), right(r.credit ? sum(r.credit) : ''), right(sum(r.balance))];
  });
  const content: Content[] = [
    { columns: [
      { width: '*', stack: [...(h.logo ? [{ image: h.logo, fit: [150, 60] as [number, number], margin: [0, 0, 0, 8] as [number, number, number, number] }] : []), { text: pdfText(h.company), bold: true, fontSize: 13 }, { text: pdfText(contact(s)), color: '#63636e' }] },
      { width: 'auto', alignment: 'right', stack: [{ text: 'Statement of account', fontSize: 16, bold: true }, { text: pdfText(s.agency.name), bold: true, margin: [0, 6, 0, 0] }, { text: period(s), color: '#63636e' }, { text: `Made on ${dayText(localDay())}`, color: '#63636e' }] },
    ], columnGap: 24, margin: [0, 0, 0, 20] },
    { table: { headerRows: 1, dontBreakRows: true, widths: ['auto', 'auto', '*', 'auto', 'auto', 'auto'], body: [
      [head('Date'), head('Invoice no.'), head('Description'), head('Debit (+)', 'right'), head('Credit (−)', 'right'), head('Balance', 'right')],
      ...(s.from ? [['', '', { text: 'Balance before this period' }, '', '', right(sum(s.broughtForward))] as TableCell[]] : []),
      ...lines,
      ['', '', { text: 'Total', bold: true }, right(sum(totals.debit), true), right(sum(totals.credit), true), right(sum(totals.balance), true)],
    ] }, layout: { hLineWidth: (i) => (i === 0 ? 0 : 0.5), vLineWidth: () => 0, hLineColor: () => '#dedee4', paddingTop: () => 3, paddingBottom: () => 2, paddingLeft: () => 4, paddingRight: () => 4 } },
    // Side by side and kept together, so the bank details never end up alone on a page.
    { unbreakable: true, margin: [4, 12, 4, 0], stack: [{ columnGap: 24, columns: [
      { width: '*', stack: h.bankDetails ? [{ text: 'Bank details', bold: true }, { text: pdfText(h.bankDetails) }] : [] },
      { width: 'auto', text: `${totals.balance < 0 ? 'Advance' : 'Amount due'}: ${sum(Math.abs(totals.balance))}`, alignment: 'right', bold: true, fontSize: 13 },
    ] }] },
  ];
  await pdfMake.createPdf({
    pageSize: 'A4', pageMargins: [36, 36, 36, 48], defaultStyle: { fontSize: 9, lineHeight: 1.1 }, info: { title: `Statement: ${s.agency.name}`, author: h.company }, content,
    footer: (page, pages) => ({ text: pdfText(`${s.agency.name} · Page ${page} of ${pages}`), alignment: 'center', color: '#63636e', fontSize: 8, margin: [0, 16, 0, 0] }),
  }).download(fileName(s, 'pdf'));
}

const BOLD = { fontWeight: 'bold' as const };
const cells = (currency: Currency) => (n: number, more = {}) => ({ type: Number, value: amountNumber(n, currency), format: `#,##0.${'0'.repeat(CURRENCIES[currency])}`, ...more });
const text = (value: string | null) => (value ? { type: String, value } : null); // never a formula, whatever was typed
const heads = (names: readonly string[], left: number) => names.map((value, i) => ({ value, ...BOLD, backgroundColor: '#ECECF0', align: i < left ? ('left' as const) : ('right' as const) }));

export async function downloadExcel(s: Statement) {
  const { default: writeXlsxFile } = await import('write-excel-file/browser');
  const { header: h, totals } = s, bold = BOLD, sum = cells(h.currency);
  const blankZero = (n: number) => (n ? sum(n) : null);
  await writeXlsxFile([
    [{ value: h.company, ...bold, fontSize: 14 }],
    ...contact(s).split('\n').filter(Boolean).map((value) => [{ value }]),
    [],
    [{ value: `Statement of account: ${s.agency.name}`, ...bold }],
    [{ value: `${period(s)} · Amounts in ${h.currency}` }],
    [],
    heads(['Date', 'Invoice no.', 'Description', 'Passenger', 'Passport number', 'Nationality', 'Note', 'Debit (+)', 'Credit (−)', 'Balance'], 7),
    ...(s.from ? [[null, null, { value: 'Balance before this period' }, null, null, null, null, null, null, sum(s.broughtForward)]] : []),
    ...counted(s).map((r) => [{ type: Date, value: new Date(`${r.date}T00:00:00Z`), format: 'dd mmm yyyy', align: 'left' as const }, text(invoiceText(r.invoiceNumber)), text(describe(r).title), text(r.name), text(r.passportNumber), text(countryLabel(r.nationality)), text(r.note), blankZero(r.debit), blankZero(r.credit), sum(r.balance)]),
    [null, null, { value: 'Total', ...bold }, null, null, null, null, sum(totals.debit, bold), sum(totals.credit, bold), sum(totals.balance, bold)],
    [],
    [{ value: totals.balance < 0 ? `Advance: ${owed(totals.balance, h.currency).replace(' advance', '')}` : `Amount due: ${owed(totals.balance, h.currency)}`, ...bold }],
    ...(h.bankDetails ? [[], [{ value: 'Bank details', ...bold }], ...h.bankDetails.split('\n').map((value) => [{ value }])] : []),
  ], { sheet: 'Statement', columns: [13, 12, 28, 36, 17, 16, 24, 15, 15, 15].map((width) => ({ width })) }).toFile(fileName(s, 'xlsx'));
}

export const monthText = (month: string) => new Date(`${month}-01T00:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const total = <T,>(rows: T[], of: (r: T) => number) => rows.reduce((n, r) => n + of(r), 0);

export async function downloadAges({ currency, on, rows }: Ages) {
  const { default: writeXlsxFile } = await import('write-excel-file/browser');
  const sum = cells(currency), keys = ['d30', 'd60', 'd90', 'older', 'balance'] as const;
  await writeXlsxFile([
    [{ value: `Who owes what on ${dayText(on)}`, ...BOLD, fontSize: 14 }],
    [{ value: `Amounts in ${currency}. A balance below zero is an advance.` }],
    [],
    heads(['Agency', '0–30 days', '31–60 days', '61–90 days', 'Over 90 days', 'Balance'], 1),
    ...rows.map((r) => [text(r.name), ...keys.map((k) => sum(r[k]))]),
    [{ value: 'Total', ...BOLD }, ...keys.map((k) => sum(total(rows, (r) => r[k]), BOLD))],
  ], { sheet: 'Who owes what', columns: [34, 15, 15, 15, 15, 16].map((width) => ({ width })) }).toFile(`Who owes what ${on}.xlsx`);
}

export async function downloadMonth({ currency, month, agencies, people }: Month) {
  const { default: writeXlsxFile } = await import('write-excel-file/browser');
  const sum = cells(currency);
  const part = (head: string, rows: Monthly[]) => [
    heads([head, 'Visas', 'Charged', 'Payments'], 1),
    ...rows.map((r) => [text(r.name), { type: Number, value: r.visas }, sum(r.charged), sum(r.paid)]),
    [{ value: 'Total', ...BOLD }, { type: Number, value: total(rows, (r) => r.visas), ...BOLD }, sum(total(rows, (r) => r.charged), BOLD), sum(total(rows, (r) => r.paid), BOLD)],
  ];
  await writeXlsxFile([
    [{ value: `Summary for ${monthText(month)}`, ...BOLD, fontSize: 14 }], [{ value: `Amounts in ${currency}` }], [],
    ...part('Agency', agencies), [], ...part('Added by', people),
  ], { sheet: 'Summary', columns: [34, 10, 16, 16].map((width) => ({ width })) }).toFile(`Summary ${month}.xlsx`);
}

/** The sheet that "Import from Excel" reads, with made-up agencies. */
export async function downloadSample() {
  const { default: writeXlsxFile } = await import('write-excel-file/browser');
  const date = { type: Date, value: new Date(`${localDay()}T00:00:00Z`), format: 'dd-mmm-yyyy' };
  const row = (name: string, n: number, type: string) => [{ value: name }, { type: Number, value: n, format: '#,##0.00' }, { value: type }, date];
  await writeXlsxFile([heads(COLUMNS, 4), row('Sample Travels A', 45000, 'Owes us'), row('Sample Travels B', 12500.5, 'Owes us'), row('Sample Travels C', 8000, 'Advance')],
    { sheet: 'Agencies', columns: [34, 20, 18, 18].map((width) => ({ width })) }).toFile('Agencies sample.xlsx');
}
