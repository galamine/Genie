import { ERRORS, isErrorCode, type ErrorCode } from '@genie/profile';

/** The only error type the panel shows. `ref` matches the server log. */
export class GenieError extends Error {
  readonly at = new Date();
  constructor(public code: ErrorCode, public ref?: string, public status?: number) { super(ERRORS[code].title); }
}

export const toGenieError = (e: unknown) => (e instanceof GenieError ? e : new GenieError('UNEXPECTED'));

/** For replies without a known code, e.g. a timeout page from the host. */
export function fromResponse(status: number, body: { code?: unknown; ref?: unknown }): GenieError {
  const code: ErrorCode = isErrorCode(body.code) ? body.code
    : status === 401 ? 'SESSION_EXPIRED' : status === 413 ? 'IMAGE_TOO_LARGE' : status === 504 ? 'SERVICE_TIMEOUT' : 'SERVER_ERROR';
  return new GenieError(code, typeof body.ref === 'string' ? body.ref : undefined, status);
}

/** Text for "Copy details". Safe to share: no applicant, passport or login data. */
export function errorReport(e: GenieError, version: string): string {
  const info = ERRORS[e.code];
  return [
    'Genie error report', `Problem: ${info.title}`, `What to do: ${info.help}`, `Code: ${e.code}`,
    e.ref && `Reference: ${e.ref}`, e.status && `Server status: ${e.status}`, `Time: ${e.at.toISOString()}`, `Genie version: ${version}`,
  ].filter(Boolean).join('\n');
}
