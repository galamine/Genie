/** Money is always a whole number of the currency's smallest unit (paise, baisa), so sums are exact. */
export const CURRENCIES = { INR: 2, OMR: 3, AED: 2, SAR: 2, QAR: 2, BHD: 3, KWD: 3, USD: 2 } as const;
export type Currency = keyof typeof CURRENCIES;
export const CURRENCY_CODES = Object.keys(CURRENCIES) as [Currency, ...Currency[]];
export const MAX_AMOUNT = 1_000_000_000_000;

/** What someone typed ("8,500.50") as smallest units, or null when it is not an amount in this currency. */
export function parseAmount(text: string, currency: Currency): number | null {
  const m = text.trim().replace(/,/g, '').match(/^(-?)(\d{1,10})(?:\.(\d*))?$/);
  const places = CURRENCIES[currency];
  if (!m || (m[3] ?? '').length > places) return null;
  const n = Number(m[2] + (m[3] ?? '').padEnd(places, '0'));
  return n > MAX_AMOUNT ? null : m[1] && n ? -n : n;
}

const major = (n: number, currency: Currency) => n / 10 ** CURRENCIES[currency];
/** For an amount box: "8500" or "8500.50". */
export const amountText = (n: number, currency: Currency) => major(n, currency).toFixed(CURRENCIES[currency]).replace(/\.0+$/, '');
/** For a spreadsheet cell. */
export const amountNumber = major;
/** "₹8,500". Whole amounts are shown without decimals, unless `decimals` asks for them, as in a column of amounts. */
export const money = (n: number, currency: Currency, decimals = false) =>
  new Intl.NumberFormat(currency === 'INR' ? 'en-IN' : 'en-US', {
    style: 'currency', currency, currencyDisplay: currency === 'USD' ? 'symbol' : 'narrowSymbol',
    minimumFractionDigits: decimals || n % 10 ** CURRENCIES[currency] ? CURRENCIES[currency] : 0, maximumFractionDigits: CURRENCIES[currency],
  }).format(major(n, currency));

/** Whether a new charge takes an agency above its credit limit. No limit = never. */
export const overLimit = (balance: number, charge: number, limit: number | null | undefined) => limit != null && balance + charge > limit;

/** What a charge is for, as the statement says it. The first one is chosen for a new charge. */
export const VISA_TYPES = ['Oman 10 days visa', 'Oman 30 days visa', 'Other visa'] as const;
export type VisaType = (typeof VISA_TYPES)[number];

export const PAYMENT_MODES = ['Cash', 'Bank transfer', 'UPI', 'Cheque', 'Card', 'Other'] as const;
export type PaymentMode = (typeof PAYMENT_MODES)[number];
