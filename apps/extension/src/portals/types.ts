import type { ArabicNames, Profile } from '@genie/profile';

/** Values a portal can be filled from: the neutral profile + per-applicant extras + org defaults. */
export interface FillSource {
  profile: Profile;
  extra: { email: string; phone: string; phoneCode: string };
  defaults: { applying: string; lastDest: string; residence: string };
  /** Only once the operator has checked it. Null = Latin text everywhere. */
  arabic?: ArabicNames | null;
}

export type MatchKind =
  | 'text'          // plain input
  | 'date'          // DD-MM-YYYY input (datepicker)
  | 'country-json'  // <select> whose option values are JSON with countryISO3
  | 'doctype-json'  // <select> whose option values are JSON with code
  | 'option'        // <select> matched by value or visible text
  | 'phone-code';   // country-code picker of the phone widget

export interface FieldSpec {
  id: string;               // element id on the portal page (exact, from saved HTML)
  label: string;            // shown in results
  kind: MatchKind;
  /** The value to fill, already in the portal's format; '' = nothing to fill. */
  value: (s: FillSource) => string;
  maxLength?: number;
  /** Allowed characters (regex char class body). Others are removed and reported. */
  allowed?: string;
}

/** A document row the panel can attach a file to. */
export interface DocSpec {
  id: string;               // id of the row's file input
  label: string;
  source: 'passport' | 'letter';
  /** The details the file depends on, to notice later edits. */
  value: (s: FillSource) => string;
}

export interface StepSpec { key: string; title: string; detectIds: string[]; fields: FieldSpec[]; docs?: DocSpec[] }

export interface PortalAdapter {
  id: string;
  name: string;
  hostMatch: (url: string) => boolean;
  steps: StepSpec[];
  /** Once this field is filled, the applicant counts as a real application, not a test read. */
  startedBy: { step: string; field: string };
}

export type FillOutcome = 'filled' | 'not_found' | 'rejected' | 'no_option' | 'skipped';
export interface FieldResult { id: string; label: string; outcome: FillOutcome; detail: string }
