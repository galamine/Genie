import type { Profile } from './index.js';

/** The fields the visa portal labels "(only in arabic)". Its own check is dropped for Indian passports. */
export const ARABIC_KEYS = ['givenNames', 'surname', 'placeOfBirth', 'placeOfIssue', 'motherName'] as const satisfies readonly (keyof Profile)[];
export type ArabicKey = (typeof ARABIC_KEYS)[number];
export type ArabicNames = Record<ArabicKey, string | null>;
export const NO_ARABIC: ArabicNames = { givenNames: null, surname: null, placeOfBirth: null, placeOfIssue: null, motherName: null };
export const needsArabic = (nationality: string | null | undefined) => !!nationality && nationality !== 'IND';

/** The letters of standard Arabic, for a regular expression. */
export const ARABIC_LETTERS = '\u0621-\u063A\u0641-\u064A';
/** Letters and single spaces only: vowel marks go, and Persian or Urdu forms of the same letter become the Arabic one. */
export function cleanArabic(s: string | null | undefined): string | null {
  const plain = (s ?? '').normalize('NFKC').replace(/[\u064B-\u065F\u0670\u0640\u200C-\u200F]/g, '').replace(/[\u06CC\u06D2]/g, '\u064A').replace(/\u06A9/g, '\u0643').replace(/[\u06C1\u06BE]/g, '\u0647');
  return plain.replace(new RegExp(`[^${ARABIC_LETTERS}]+`, 'g'), ' ').trim() || null;
}
