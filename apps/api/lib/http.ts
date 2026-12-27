import { randomBytes } from 'node:crypto';
import { and, eq, gt, sql } from 'drizzle-orm';
import { jwtVerify, SignJWT } from 'jose';
import type { z } from 'zod';
import { db, schema } from './db.js';
import { ERRORS, type ErrorCode } from './profile.js';

export const TOKEN_TTL = '7d';

/** CORS: only Chrome extension origins (plus an optional allow-list of extension ids). */
export function corsHeaders(req: Request): Record<string, string> {
  const origin = req.headers.get('origin') ?? '';
  const allowedIds = (process.env.ALLOWED_EXTENSION_IDS ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  const m = origin.match(/^chrome-extension:\/\/([a-p]{32})$/);
  const ok = m && (allowedIds.length === 0 || allowedIds.includes(m[1]));
  return ok
    ? { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Headers': 'authorization, content-type', 'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, OPTIONS', Vary: 'Origin' }
    : {};
}

export function json(req: Request, body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...corsHeaders(req) } });
}
export const preflight = (req: Request) => new Response(null, { status: 204, headers: corsHeaders(req) });

const secret = () => {
  const s = process.env.JWT_SECRET;
  if (!s || s.length < 32) throw new Error('JWT_SECRET must be set (32+ chars)');
  return new TextEncoder().encode(s);
};

export async function signToken(userId: string, sessionVersion = 0): Promise<string> {
  return new SignJWT({ v: sessionVersion }).setProtectedHeader({ alg: 'HS256' }).setSubject(userId).setIssuedAt().setExpirationTime(TOKEN_TTL).sign(secret());
}

export class HttpError extends Error {
  constructor(public status: number, public code: ErrorCode) { super(code); }
}

/** Verifies the bearer token AND re-checks the user row, so deactivation takes effect immediately. */
export async function requireUser(req: Request) {
  const auth = req.headers.get('authorization') ?? '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : null;
  if (!token) throw new HttpError(401, 'SESSION_EXPIRED');
  let sub: string | undefined, version: unknown;
  try {
    ({ payload: { sub, v: version = 0 } } = await jwtVerify(token, secret()));
  } catch {
    throw new HttpError(401, 'SESSION_EXPIRED');
  }
  const [row] = await db().select({ user: schema.users, orgActive: schema.orgs.active }).from(schema.users)
    .leftJoin(schema.orgs, eq(schema.orgs.id, schema.users.orgId)).where(eq(schema.users.id, sub!)).limit(1);
  if (!row?.user.active || row.orgActive === false) throw new HttpError(401, 'ACCOUNT_DISABLED');
  if (version !== row.user.sessionVersion) throw new HttpError(401, 'SESSION_EXPIRED'); // password changed since
  return row.user;
}

/** Galamane staff only: sees and controls every company. */
export async function requireAdmin(req: Request) {
  const user = await requireUser(req);
  if (user.role !== 'genie_admin') throw new HttpError(403, 'NOT_ALLOWED');
  return user;
}

/** Parses a JSON body, or fails with the given code. */
export async function readBody<T>(req: Request, shape: z.ZodType<T>, code: ErrorCode = 'BAD_REQUEST'): Promise<T> {
  const parsed = shape.safeParse(await req.json().catch(() => null));
  if (!parsed.success) throw new HttpError(400, code);
  return parsed.data;
}

/** Parses the query string, or fails with BAD_REQUEST. */
export function readQuery<T>(req: Request, shape: z.ZodType<T>): T {
  const parsed = shape.safeParse(Object.fromEntries(new URL(req.url).searchParams));
  if (!parsed.success) throw new HttpError(400, 'BAD_REQUEST');
  return parsed.data;
}

/** Login rate limit: max 5 failed attempts per email per 15 minutes. */
export async function tooManyFailures(email: string): Promise<boolean> {
  const since = new Date(Date.now() - 15 * 60 * 1000);
  const [row] = await db()
    .select({ n: sql<number>`count(*)::int` })
    .from(schema.loginAttempts)
    .where(and(eq(schema.loginAttempts.email, email), eq(schema.loginAttempts.ok, false), gt(schema.loginAttempts.createdAt, since)));
  return (row?.n ?? 0) >= 5;
}

/** Error name and driver code only. Messages can quote query parameters or request data, so they are never logged. */
export function safeDetail(e: unknown): string {
  const err = e as { name?: string; code?: string; cause?: { name?: string; code?: string } };
  return [err?.name, err?.code, err?.cause?.name, err?.cause?.code].filter(Boolean).join(' ') || 'unknown';
}

/** Every error reply is { error, code, ref }. The same ref is in the server log, so a copied report can be traced. */
export function handle(fn: (req: Request, ref: string) => Promise<Response>) {
  return async (req: Request) => {
    const ref = randomBytes(4).toString('hex').toUpperCase().replace(/^(.{4})/, '$1-');
    let status = 500, code: ErrorCode = 'SERVER_ERROR';
    try {
      return await fn(req, ref);
    } catch (e) {
      if (e instanceof HttpError) ({ status, code } = e);
      if (status >= 500) console.error(`[${ref}] ${code} ${e instanceof HttpError ? '' : safeDetail(e)}`);
      return json(req, { error: `${ERRORS[code].title}. ${ERRORS[code].help}`, code, ref }, status);
    }
  };
}
