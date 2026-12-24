import type { Profile } from '@genie/profile';

/** Values a portal can be filled from: the neutral profile + per-applicant extras + org defaults. */
export interface FillSource {
  profile: Profile;
  extra: { email: string; phone: string; phoneCode: string };
  defaults: { applying: string; lastDest: string; residence: string };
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

export interface StepSpec { key: string; title: string; detectIds: string[]; fields: FieldSpec[] }

export interface PortalAdapter {
  id: string;
  name: string;
  hostMatch: (url: string) => boolean;
  steps: StepSpec[];
}

export type FillOutcome = 'filled' | 'not_found' | 'rejected' | 'no_option' | 'skipped';
export interface FieldResult { id: string; label: string; outcome: FillOutcome; detail: string }
