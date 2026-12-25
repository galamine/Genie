/**
 * Storage split (privacy):
 *  chrome.storage.local   — login token (7 days), API URL, org trip defaults. No passport data.
 *  chrome.storage.session — the current applicant (images, extraction, edits). Cleared when the browser closes,
 *                           on "New applicant" and on logout. Survives portal reloads and panel close/reopen.
 */
import type { ExtractResponse, FieldStatus, Profile } from '@genie/profile';
import type { FieldResult } from '../portals/types';

declare const __GENIE_API_URL__: string;

export interface Auth { token: string; user: { email: string; role: string; org: string | null } }
export interface Settings { apiUrl: string; defaults: { applying: string; lastDest: string; residence: string } }
/** Outcome of the last fill of one portal page. `values` is what was sent, to notice later edits. */
export interface PageFill { items: FieldResult[]; end?: 'done' | 'stopped' | 'reloaded'; values: string }
export interface Applicant {
  images: { front: string | null; last: string | null };   // compressed JPEG data URLs
  result: ExtractResponse | null;
  profile: Profile | null;                                   // operator-edited copy of result.profile
  status: Record<string, FieldStatus | { status: 'ok'; reason: string }>;
  confirmed: string[];
  extra: { email: string; phone: string; phoneCode: string };
  fills?: Record<string, PageFill>;                          // by portal step key
}

export const DEFAULT_SETTINGS: Settings = {
  apiUrl: __GENIE_API_URL__,
  defaults: { applying: 'OMN', lastDest: 'OMN', residence: 'IND' },
};
export const EMPTY_APPLICANT: Applicant = {
  images: { front: null, last: null }, result: null, profile: null, status: {}, confirmed: [],
  extra: { email: '', phone: '', phoneCode: '+91' },
};

export async function loadAll() {
  const local = await chrome.storage.local.get(['auth', 'settings']);
  const session = await chrome.storage.session.get(['applicant']);
  return {
    auth: (local.auth as Auth | undefined) ?? null,
    settings: { ...DEFAULT_SETTINGS, ...(local.settings as Partial<Settings> | undefined) } as Settings,
    applicant: (session.applicant as Applicant | undefined) ?? EMPTY_APPLICANT,
  };
}
export const saveAuth = (auth: Auth | null) => (auth ? chrome.storage.local.set({ auth }) : chrome.storage.local.remove('auth'));
export const saveSettings = (settings: Settings) => chrome.storage.local.set({ settings });
export const saveApplicant = (applicant: Applicant) => chrome.storage.session.set({ applicant });
export const clearApplicant = () => chrome.storage.session.remove('applicant');
