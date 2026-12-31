/**
 * Royal Oman Police eVisa adapter. Field ids come from the client's saved HTML (2026-12-24).
 * Java/JSP + jQuery + DWR portal: no postback reloads on change; dropdown values are JSON.
 */
import { ARABIC_LETTERS, type ArabicKey } from '@genie/profile/arabic';
import { isoToDmy } from '@genie/profile/dates';
import type { FillSource, PortalAdapter } from './types';

const sexText = (s: string | null) => (s === 'M' ? 'Male' : s === 'F' ? 'Female' : '');
// Conservative until the portal's validations.js rules are confirmed on the live site.
const NAME = `A-Za-z ${ARABIC_LETTERS}`;
const PLACE = NAME;
const DOCNO = 'A-Za-z0-9';
/** The "(only in arabic)" fields: the checked Arabic, or the Latin text when there is none. */
const arabicOr = (key: ArabicKey) => (s: FillSource) => s.arabic?.[key] ?? s.profile[key] ?? '';

export const omanEvisa: PortalAdapter = {
  id: 'oman-evisa',
  name: 'Oman eVisa',
  hostMatch: (url) => /^https:\/\/evisa\.rop\.gov\.om\//.test(url) || url.startsWith('file:///'),
  startedBy: { step: '1', field: 'passportNo' },
  steps: [
    {
      key: '1', title: 'Travel Document Details', detectIds: ['passportNo', 'travelDocDataGson', 'givenName'],
      fields: [
        { id: 'nationalityDataGson', label: 'Nationality', kind: 'country-json', value: (s) => s.profile.nationality ?? '' },
        { id: 'issuingStateDataGson', label: 'Document’s Nationality', kind: 'country-json', value: (s) => s.profile.issuingCountry ?? '' },
        { id: 'passportNo', label: 'Travel Document Number', kind: 'text', value: (s) => s.profile.passportNumber ?? '', maxLength: 20, allowed: DOCNO },
        { id: 'travelDocDataGson', label: 'Travel Document Type', kind: 'doctype-json', value: (s) => s.profile.passportType ?? '' },
        { id: 'issueDate', label: 'Issue Date', kind: 'date', value: (s) => isoToDmy(s.profile.dateOfIssue) },
        { id: 'expiryDate', label: 'Expiry Date', kind: 'date', value: (s) => isoToDmy(s.profile.dateOfExpiry) },
        { id: 'placeOfIssue', label: 'Place of Issue', kind: 'text', value: arabicOr('placeOfIssue'), maxLength: 40, allowed: PLACE },
        { id: 'givenName', label: 'Given Name(s)', kind: 'text', value: arabicOr('givenNames'), maxLength: 110, allowed: NAME },
        { id: 'familyName', label: 'Family Name', kind: 'text', value: arabicOr('surname'), maxLength: 51, allowed: NAME },
        { id: 'gender', label: 'Gender', kind: 'option', value: (s) => sexText(s.profile.sex) },
        { id: 'dateOfBirth', label: 'Date of Birth', kind: 'date', value: (s) => isoToDmy(s.profile.dateOfBirth) },
        { id: 'countryOfBirthDataGson', label: 'Country of Birth', kind: 'country-json', value: (s) => s.profile.countryOfBirth ?? '' },
        { id: 'placeOFBirth', label: 'Place of Birth', kind: 'text', value: arabicOr('placeOfBirth'), maxLength: 40, allowed: PLACE },
      ],
    },
    {
      key: '2', title: 'Additional Details', detectIds: ['motherFirstName', 'applicantEmail', 'maritalStatus'],
      fields: [
        { id: 'motherFirstName', label: "Mother's Name", kind: 'text', value: arabicOr('motherName'), maxLength: 60, allowed: NAME },
        { id: 'maritalStatus', label: 'Marital Status', kind: 'option', value: (s) => s.profile.maritalStatus ?? '' },
        { id: 'applicantApplyingCountryDataGson', label: 'Visa Applying Country', kind: 'country-json', value: (s) => s.defaults.applying },
        { id: 'applicantLastDepCountryDataGson', label: 'Last Destination', kind: 'country-json', value: (s) => s.defaults.lastDest },
        { id: 'applicantEmail', label: 'Applicant E-Mail', kind: 'text', value: (s) => s.extra.email },
        { id: 'country_selector', label: 'Phone country code', kind: 'phone-code', value: (s) => s.extra.phoneCode },
        { id: 'phoneNumber', label: 'Applicant Phone Number', kind: 'text', value: (s) => s.extra.phone, maxLength: 20, allowed: '0-9' },
        { id: 'applicantCurrentResidenceCountry', label: 'Current Residence Country', kind: 'country-json', value: (s) => s.defaults.residence },
      ],
    },
    {
      // The applicant's photo is also required here. The operator adds it (agreed 2026-12-28).
      key: '3', title: 'Required Documents', detectIds: ['attachformid', 'requireddocs'], fields: [],
      docs: [
        { id: 'doc_BB8FA3FE-286B-4253-AD7C-090F9B271A02', label: 'Passport copy', source: 'passport', value: (s) => s.profile.passportNumber ?? '' },
        { id: 'doc_BB8FA3FE-286B-4253-AD7C-090F9B271A15', label: 'Sponsor letter', source: 'letter', value: (s) => [s.profile.givenNames, s.profile.surname, s.profile.nationality, s.profile.passportNumber, s.profile.dateOfBirth].join('|') },
      ],
    },
  ],
};

/** Step 2 required-field checks shown as blockers in the panel. */
export const requiredExtras = { email: /^[^\s@]+@[^\s@]+\.[^\s@]+$/, phone: /^\d{7,12}$/ };
