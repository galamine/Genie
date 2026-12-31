/**
 * @genie/profile — the portal-neutral applicant profile.
 * The API returns this shape; portal adapters in the extension convert it to each portal's formats.
 * Dates are ISO (YYYY-MM-DD), countries ISO 3166-1 alpha-3, sex M/F/X. Never portal-specific values here.
 */
import { z } from 'zod';

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'YYYY-MM-DD');
const iso3 = z.string().regex(/^[A-Z]{3}$/, 'ISO3 country code');

export const ProfileSchema = z.object({
  surname: z.string().nullable(),
  givenNames: z.string().nullable(),
  sex: z.enum(['M', 'F', 'X']).nullable(),
  dateOfBirth: isoDate.nullable(),
  placeOfBirth: z.string().nullable(),
  countryOfBirth: iso3.nullable(),
  nationality: iso3.nullable(),
  passportNumber: z.string().nullable(),
  passportType: z.string().nullable(),
  issuingCountry: iso3.nullable(),
  dateOfIssue: isoDate.nullable(),
  dateOfExpiry: isoDate.nullable(),
  placeOfIssue: z.string().nullable(),
  motherName: z.string().nullable(),
  fatherName: z.string().nullable(),
  spouseName: z.string().nullable(),
  address: z.string().nullable(),
  maritalStatus: z.enum(['Single', 'Married']).nullable(),
});
export type Profile = z.infer<typeof ProfileSchema>;
export type ProfileKey = keyof Profile;
export const PROFILE_KEYS = Object.keys(ProfileSchema.shape) as ProfileKey[];

export const FieldStatusSchema = z.object({
  status: z.enum(['verified', 'review', 'flagged']),
  reason: z.string(),
});
export type FieldStatus = z.infer<typeof FieldStatusSchema>;

export const ExtractResponseSchema = z.object({
  profile: ProfileSchema,
  status: z.record(z.string(), FieldStatusSchema),
  pages: z.object({ front: z.string(), last: z.string() }),
  warnings: z.array(z.string()),
  mrz: z.object({ present: z.boolean(), checkDigitsValid: z.boolean() }),
  /** The entry in the company's passport log. Null when accounts are off, or the entry could not be saved. */
  passenger: z.object({ id: z.string(), billed: z.boolean(), filled: z.boolean() }).nullable().optional(),
  /** Suggested Arabic spelling, for passports that need it. An operator must check it. */
  arabic: z.object({ givenNames: z.string().nullable(), surname: z.string().nullable(), placeOfBirth: z.string().nullable(), placeOfIssue: z.string().nullable(), motherName: z.string().nullable() }).nullable().optional(),
});
export type ExtractResponse = z.infer<typeof ExtractResponseSchema>;

export const FIELD_LABELS: Record<ProfileKey, string> = {
  surname: 'Surname', givenNames: 'Given names', sex: 'Sex', dateOfBirth: 'Date of birth',
  placeOfBirth: 'Place of birth', countryOfBirth: 'Country of birth', nationality: 'Nationality',
  passportNumber: 'Passport no.', passportType: 'Type', issuingCountry: 'Issuing country',
  dateOfIssue: 'Issue date', dateOfExpiry: 'Expiry date', placeOfIssue: 'Place of issue',
  motherName: "Mother's name", fatherName: "Father's name", spouseName: 'Spouse', address: 'Address',
  maritalStatus: 'Marital status',
};

export { dateProblem, isoToDmy, dmyToIso, localDay, monthsBetween } from './dates.js';
export { companyComplete, CompanySchema, NewCompanySchema, goodPassword, PASSWORD_MIN, SignupSchema, TripDefaultsSchema, type Company, type NewCompany, type CompanyDraft, type TripDefaults } from './company.js';
export { LetterLayoutSchema, type LetterLayout, type LetterTemplate } from './letter.js';
export { ERRORS, isErrorCode, type ErrorAction, type ErrorCode } from './errors.js';
export { amountNumber, amountText, CURRENCIES, CURRENCY_CODES, MAX_AMOUNT, money, overLimit, parseAmount, PAYMENT_MODES, VISA_TYPES, type Currency, type PaymentMode, type VisaType } from './money.js';
export { ARABIC_KEYS, ARABIC_LETTERS, cleanArabic, needsArabic, NO_ARABIC, type ArabicKey, type ArabicNames } from './arabic.js';
export { allCountries, countryLabel } from './countries.js';
