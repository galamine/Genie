import { z } from 'zod';

const text = (max: number) => z.string().trim().min(1).max(max);
const iso3 = z.string().regex(/^[A-Z]{3}$/);

/** Trip settings shared by a whole company. An operator can still change them in their own browser. */
export const TripDefaultsSchema = z.object({ applying: iso3, lastDest: iso3, residence: iso3, phoneCode: z.string().regex(/^\+\d{1,4}$/) });
export type TripDefaults = z.infer<typeof TripDefaultsSchema>;

export const CompanySchema = z.object({
  name: text(120),
  country: iso3,
  contactName: text(120),
  phone: z.string().trim().regex(/^\+?[\d ()-]{7,20}$/),
  email: z.email().max(200),
  licenceNo: z.string().trim().max(60).nullable(),
  defaults: TripDefaultsSchema.nullable(),
});
export type Company = z.infer<typeof CompanySchema>;
/** What signup needs for a new company: its name. The rest is filled in after signing in. */
export const NewCompanySchema = CompanySchema.pick({ name: true }).strict();
export type NewCompany = z.infer<typeof NewCompanySchema> & Partial<Company>;
/** As stored: until its admin completes the profile, a company has only a name. */
export type CompanyDraft = { [K in keyof Company]: K extends 'name' ? string : Company[K] | null };
export const companyComplete = (c: CompanyDraft) => CompanySchema.safeParse(c).success;

export const PASSWORD_MIN = 10;
/** Long enough, within bcrypt's 72 bytes, and not built from the person's email name. */
export function goodPassword(password: string, email: string): boolean {
  const name = email.split('@')[0].toLowerCase();
  return password.length >= PASSWORD_MIN && new TextEncoder().encode(password).length <= 72 && !(name.length >= 4 && password.toLowerCase().includes(name));
}
export const SignupSchema = z.object({
  code: z.string().min(1).max(60),
  name: text(120),
  email: z.email().max(200).transform((s) => s.toLowerCase()),
  password: z.string().min(1).max(200), // checked with goodPassword
  company: z.union([CompanySchema, NewCompanySchema]).optional(), // older extensions send the whole profile
});
