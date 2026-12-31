/** Agencies and opening balances from an Excel sheet. Everything is checked here first; the server saves all rows or none. */
import { type Currency, CURRENCIES, dmyToIso, MAX_AMOUNT, parseAmount } from '@genie/profile';

export const COLUMNS = ['Agency name', 'Opening balance', 'Balance type', 'Balance date'] as const;
export const MAX_ROWS = 500;
type Cell = string | number | boolean | Date | null | undefined;
/** `row` is the row number in the sheet. `amount` is below zero for an advance. */
export interface ImportRow { row: number; name: string; amount: number | null; date: string | null; problems: string[] }

const text = (c: Cell) => (c instanceof Date || c == null ? '' : String(c).replace(/\s+/g, ' ').trim());
const HEADS: [key: 'name' | 'type' | 'date' | 'amount', is: RegExp][] = [['type', /type|owes/i], ['date', /date/i], ['amount', /balance|amount|due/i], ['name', /agency|name/i]];

function readAmount(c: Cell, currency: Currency): number | null {
  if (typeof c !== 'number') return parseAmount(text(c), currency);
  const exact = c * 10 ** CURRENCIES[currency], n = Math.round(exact);
  return Math.abs(exact - n) < 1e-4 && Math.abs(n) <= MAX_AMOUNT ? n || 0 : null; // 10.005 rupees is a mistake, not 10.01
}
const readDate = (c: Cell) => {
  if (c instanceof Date) return Number.isNaN(c.getTime()) ? null : c.toISOString().slice(0, 10);
  const s = text(c);
  return /^\d{4}-\d\d-\d\d$/.test(s) ? dmyToIso(s.split('-').reverse().join('-')) : dmyToIso(s.replace(/[/.]/g, '-'));
};

export function readAgencies(sheet: Cell[][], currency: Currency, existing: string[], today: string): ImportRow[] {
  let cols: Partial<Record<(typeof HEADS)[number][0], number>> = {};
  const head = sheet.slice(0, 10).findIndex((cells) => {
    cols = {};
    cells.forEach((c, i) => { const key = HEADS.find(([, is]) => is.test(text(c)))?.[0]; if (key && cols[key] === undefined) cols[key] = i; });
    return cols.name !== undefined && cols.amount !== undefined;
  });
  if (head < 0) throw new Error(`The sheet needs a heading row with "${COLUMNS[0]}" and "${COLUMNS[1]}". Download the sample to see it.`);
  const at = (cells: Cell[], key: keyof typeof cols) => (cols[key] === undefined ? null : cells[cols[key]!]);
  const taken = new Set(existing.map((n) => n.toLowerCase())), seen = new Set<string>();

  const rows = sheet.slice(head + 1).flatMap((cells, i): ImportRow[] => {
    if (cells.every((c) => text(c) === '' && !(c instanceof Date))) return [];
    const problems: string[] = [], name = text(at(cells, 'name')), key = name.toLowerCase(), type = text(at(cells, 'type')).toLowerCase();
    if (!name) problems.push('Agency name is missing');
    else if (name.length > 120) problems.push('Agency name is too long');
    else if (taken.has(key)) problems.push('This agency is already in Genie');
    else if (seen.has(key)) problems.push('This agency is in the sheet twice');
    seen.add(key);

    let amount = readAmount(at(cells, 'amount'), currency);
    const advance = /^(advance|paid in advance|credit)$/.test(type), owes = /^(owes us|owed|owed by the agency|debit)$/.test(type);
    if (amount === null) problems.push(`Opening balance is not an amount in ${currency}`);
    else if (type && !advance && !owes) problems.push('Balance type must be "Owes us" or "Advance"');
    else if (owes && amount < 0) problems.push('Opening balance is below zero: choose "Advance" for money paid early');
    else if (advance && amount) amount = -Math.abs(amount);

    const given = at(cells, 'date'), date = given == null || text(given) === '' && !(given instanceof Date) ? today : readDate(given);
    if (!date) problems.push('Balance date is not a date (use DD-MM-YYYY)');
    else if (date > today) problems.push('Balance date is in the future');
    else if (date < '2000-01-01') problems.push('Balance date is too old');
    return [{ row: head + i + 2, name, amount, date, problems }];
  });
  if (!rows.length) throw new Error('The sheet has no agencies under the heading row.');
  if (rows.length > MAX_ROWS) throw new Error(`The sheet has ${rows.length} agencies. Import up to ${MAX_ROWS} at a time.`);
  return rows;
}
