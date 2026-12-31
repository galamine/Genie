/**
 * Turns the raw vision extraction into a portal-neutral profile plus a per-field status:
 *  verified — backed by a valid MRZ check digit AND matching the printed page
 *  review   — only on the printed page (no MRZ coverage), or inferred
 *  flagged  — mismatch, failed check digit, missing required value, or a sanity rule
 */
import { parse as parseMrz } from 'mrz';
import { cleanArabic, dateProblem, needsArabic, type ArabicNames, type FieldStatus, type Profile, type ProfileKey } from './profile.js';
import type { RawExtraction } from './gemini.js';

export interface VerifyResult {
  profile: Profile;
  status: Partial<Record<ProfileKey, FieldStatus>>;
  warnings: string[];
  mrz: { present: boolean; checkDigitsValid: boolean };
  arabic: ArabicNames | null;
}

/** Suggestions only: nothing on the passport proves them, so the operator checks them before they are used. */
function arabicOf(raw: RawExtraction, p: Profile): ArabicNames | null {
  if (!needsArabic(p.nationality)) return null;
  const a = raw.arabic, take = (latin: string | null, arabic: string | null | undefined) => (latin ? cleanArabic(arabic) : null);
  return {
    givenNames: take(p.givenNames, a?.given_names), surname: take(p.surname, a?.surname), placeOfBirth: take(p.placeOfBirth, a?.place_of_birth),
    placeOfIssue: take(p.placeOfIssue, a?.place_of_issue), motherName: take(p.motherName, a?.mother_name),
  };
}

const v = (reason: string): FieldStatus => ({ status: 'verified', reason });
const r = (reason: string): FieldStatus => ({ status: 'review', reason });
const f = (reason: string): FieldStatus => ({ status: 'flagged', reason });

/**
 * Models often miscount the long run of "<" near the end of line 2. Resize that run so the line is 44 long.
 * Fillers count as zero, so the check digits still prove or disprove the line.
 */
export function repairLine2Filler(line: string | null | undefined): string | null {
  const s = line?.toUpperCase().replace(/[«‹]/g, '<').replace(/[^A-Z0-9<]/g, '');
  if (!s || s.length === 44 || Math.abs(s.length - 44) > 6) return line ?? null;
  const m = s.match(/^([A-Z0-9<]{28}[A-Z0-9]*)(<{3,})([0-9<]?[0-9])$/);
  const fill = m ? 44 - m[1].length - m[3].length : 0;
  return m && fill > 0 ? m[1] + '<'.repeat(fill) + m[3] : line ?? null;
}

export function normalizeMrzLine(line: string | null | undefined): string | null {
  if (!line) return null;
  const s = line.toUpperCase().replace(/[«‹]/g, '<').replace(/\s+/g, '').replace(/[^A-Z0-9<]/g, '');
  if (s.length < 30) return null;
  return s.length >= 44 ? s.slice(0, 44) : s.padEnd(44, '<');
}

/** YYMMDD → ISO. Birth dates: a year after this year's YY is 19xx. Expiry dates: always 20xx. */
export function mrzDateToIso(yymmdd: string | null | undefined, kind: 'birth' | 'expiry', today = new Date()): string | null {
  if (!yymmdd || !/^\d{6}$/.test(yymmdd)) return null;
  const yy = Number(yymmdd.slice(0, 2));
  const nowYY = today.getUTCFullYear() % 100;
  const century = kind === 'expiry' ? 2000 : yy > nowYY ? 1900 : 2000;
  return `${century + yy}-${yymmdd.slice(2, 4)}-${yymmdd.slice(4, 6)}`;
}

const lettersOnly = (s: string | null | undefined) => (s ?? '').toUpperCase().replace(/[^A-Z]/g, '');
const clean = (s: string | null | undefined) => {
  const t = (s ?? '').replace(/\s+/g, ' ').trim().toUpperCase();
  return t === '' ? null : t;
};

export function verify(raw: RawExtraction, today = new Date()): VerifyResult {
  const d = raw.data_page;
  const l = raw.last_page;
  const warnings: string[] = [...raw.quality_issues];
  const todayIso = today.toISOString().slice(0, 10);

  const profile: Profile = {
    surname: clean(d.surname),
    givenNames: clean(d.given_names),
    sex: d.sex,
    dateOfBirth: d.date_of_birth,
    placeOfBirth: clean(d.place_of_birth),
    countryOfBirth: d.country_of_birth_iso3,
    nationality: d.nationality_iso3,
    passportNumber: clean(d.passport_number)?.replace(/\s/g, '') ?? null,
    passportType: clean(d.passport_type),
    issuingCountry: d.issuing_country_iso3,
    dateOfIssue: d.date_of_issue,
    dateOfExpiry: d.date_of_expiry,
    placeOfIssue: clean(d.place_of_issue),
    motherName: clean(l.mother_name),
    fatherName: clean(l.father_name),
    spouseName: clean(l.spouse_name),
    address: clean(l.address),
    maritalStatus: null,
  };
  const status: VerifyResult['status'] = {};

  // ---- MRZ ----
  const line1 = normalizeMrzLine(d.mrz_line1);
  const line2 = normalizeMrzLine(repairLine2Filler(d.mrz_line2));
  let mrzPresent = false;
  let allDigitsValid = false;
  if (line1 && line2) {
    mrzPresent = true;
    const res = parseMrz([line1, line2], { autocorrect: true });
    const fld = res.fields;
    const digitOk = (name: string) => res.details.find((x) => x.field === name)?.valid ?? false;
    const corrected = (name: string) => (res.details.find((x) => x.field === name)?.autocorrect.length ?? 0) > 0;
    allDigitsValid = ['documentNumberCheckDigit', 'birthDateCheckDigit', 'expirationDateCheckDigit', 'compositeCheckDigit'].every(digitOk);
    if (!digitOk('compositeCheckDigit')) warnings.push('MRZ composite check digit does not match: re-check the photo of the data page.');

    // Passport number
    const mrzDoc = (fld.documentNumber ?? '').replace(/</g, '');
    if (!digitOk('documentNumberCheckDigit')) status.passportNumber = f(`MRZ check digit fails for ${mrzDoc || 'passport number'}`);
    else if (!profile.passportNumber) { profile.passportNumber = mrzDoc; status.passportNumber = r('Read from MRZ only'); }
    else if (profile.passportNumber !== mrzDoc) status.passportNumber = f(`Printed ${profile.passportNumber} ≠ MRZ ${mrzDoc}`);
    else status.passportNumber = corrected('documentNumber') ? r('MRZ needed OCR correction') : v('MRZ check digit ✓');

    // Dates
    for (const [key, mrzField, kind] of [['dateOfBirth', 'birthDate', 'birth'], ['dateOfExpiry', 'expirationDate', 'expiry']] as const) {
      const mrzIso = mrzDateToIso(fld[mrzField], kind, today);
      if (!digitOk(`${mrzField}CheckDigit`)) status[key] = f('MRZ check digit fails');
      else if (!profile[key]) { profile[key] = mrzIso; status[key] = r('Read from MRZ only'); }
      else if (profile[key] !== mrzIso) status[key] = f(`Printed ${profile[key]} ≠ MRZ ${mrzIso}`);
      else status[key] = v('MRZ check digit ✓');
    }

    // Sex
    const mrzSex = fld.sex === 'male' ? 'M' : fld.sex === 'female' ? 'F' : fld.sex ? 'X' : null;
    if (!profile.sex) { profile.sex = mrzSex; status.sex = r('Read from MRZ only'); }
    else status.sex = profile.sex === mrzSex ? v('Matches MRZ') : f(`Printed ${profile.sex} ≠ MRZ ${mrzSex}`);

    // Countries
    for (const [key, mrzField] of [['nationality', 'nationality'], ['issuingCountry', 'issuingState']] as const) {
      const code = (fld[mrzField] ?? '').replace(/</g, '') || null;
      if (!code) { status[key] = profile[key] ? r('Printed page only') : f('Not readable'); continue; }
      if (!profile[key]) { profile[key] = code; status[key] = v('From MRZ'); }
      else status[key] = profile[key] === code ? v('Matches MRZ') : f(`Printed ${profile[key]} ≠ MRZ ${code}`);
    }

    // Type
    const docCode = (fld.documentCode ?? '').replace(/</g, '');
    if (!profile.passportType) profile.passportType = docCode || null;
    status.passportType = profile.passportType === docCode ? v('Matches MRZ') : r(`MRZ document code ${docCode}`);

    // Names: MRZ letters only, may be truncated (line 1 is 44 chars)
    const mrzLast = lettersOnly(fld.lastName);
    const mrzFirst = lettersOnly(fld.firstName);
    const nameOk = (printed: string | null, mrz: string) => {
      const p = lettersOnly(printed);
      return p === mrz || (mrz.length >= 3 && p.startsWith(mrz) && line1.endsWith('<') === false);
    };
    if (!profile.surname) {
      status.surname = f('Surname empty on passport: choose what goes in Family Name');
    } else status.surname = nameOk(profile.surname, mrzLast) ? v('Matches MRZ') : f(`Printed ${profile.surname} ≠ MRZ ${fld.lastName ?? ''}`);
    if (!profile.givenNames) status.givenNames = f('Given names not readable');
    else if (!profile.surname && mrzFirst === '' && lettersOnly(profile.givenNames) === mrzLast) status.givenNames = v('Matches MRZ (single name)');
    else status.givenNames = nameOk(profile.givenNames, mrzFirst) ? v('Matches MRZ') : f(`Printed ${profile.givenNames} ≠ MRZ ${fld.firstName ?? ''}`);
  } else {
    warnings.push('MRZ (the two lines at the bottom of the data page) could not be read: nothing can be verified. Retake the photo if possible.');
    for (const k of ['surname', 'givenNames', 'sex', 'dateOfBirth', 'nationality', 'passportNumber', 'passportType', 'issuingCountry', 'dateOfExpiry'] as const) {
      status[k] = profile[k] ? r('MRZ unreadable: printed page only') : f('Not readable');
    }
    if (!profile.surname && profile.givenNames) status.surname = f('Surname empty on passport: choose what goes in Family Name');
  }

  // ---- printed-page-only fields ----
  const pageOnly = (key: ProfileKey, label: string, required: boolean) => {
    status[key] = profile[key] ? r(label) : required ? f('Not found: type it in') : r('Not on passport');
  };
  pageOnly('placeOfBirth', 'Printed page only', true);
  pageOnly('dateOfIssue', 'Printed page only', true);
  pageOnly('placeOfIssue', 'Printed page only', true);
  pageOnly('motherName', 'Last page only', true);
  pageOnly('fatherName', 'Last page only', false);
  pageOnly('spouseName', 'Last page only', false);
  pageOnly('address', 'Last page only', false);
  status.countryOfBirth = profile.countryOfBirth ? r('Inferred from place of birth') : f('Not found: choose it');
  // An empty spouse line means Single only if the page that has the line was seen.
  const types = raw.images.map((i) => i.page_type);
  const sawLastPage = types.includes('last_page') || !!(profile.motherName || profile.fatherName || profile.spouseName);
  profile.maritalStatus = profile.spouseName ? 'Married' : sawLastPage ? 'Single' : null;
  status.maritalStatus = !sawLastPage ? f('No last page: choose it')
    : r(profile.spouseName ? 'Spouse name on last page' : 'No spouse name on last page');

  // ---- sanity rules (override earlier status) ----
  for (const key of ['dateOfBirth', 'dateOfIssue', 'dateOfExpiry'] as const) {
    const problem = dateProblem(key, profile, todayIso);
    if (problem) status[key] = f(problem);
  }

  // ---- page classification ----
  if (!types.includes('data_page')) warnings.push('No passport data page found in the uploaded images.');
  if (!sawLastPage) warnings.push("No last page (parents / address): type the mother's name and choose the marital status.");

  return { profile, status, warnings, mrz: { present: mrzPresent, checkDigitsValid: allDigitsValid }, arabic: arabicOf(raw, profile) };
}
