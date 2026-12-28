import { boolean, integer, jsonb, pgEnum, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import type { LetterLayout, TripDefaults } from './profile.js';

export const roleEnum = pgEnum('role', ['genie_admin', 'org_admin', 'operator']);

export const orgs = pgTable('orgs', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  /** Optional monthly extraction cap. null = unlimited. */
  monthlyCap: integer('monthly_cap'),
  /** false = nobody in the company can sign in or read passports. */
  active: boolean('active').notNull().default(true),
  // Company profile. Null until the company completes it.
  country: text('country'),
  contactName: text('contact_name'),
  phone: text('phone'),
  email: text('email'),
  licenceNo: text('licence_no'),
  defaults: jsonb('defaults').$type<TripDefaults>(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

/** A company's signed sponsor letter. Its own table, so the image is only read when a letter is asked for. */
export const orgLetters = pgTable('org_letters', {
  orgId: uuid('org_id').primaryKey().references(() => orgs.id),
  /** Data URL. Carries a signature and stamp: only ever sent to that company's signed-in people. */
  image: text('image').notNull(),
  layout: jsonb('layout').$type<LetterLayout>().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const users = pgTable('users', {
  id: uuid('id').primaryKey().defaultRandom(),
  orgId: uuid('org_id').references(() => orgs.id),
  name: text('name'),
  email: text('email').notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  /** Part of every token. Raising it signs the person out everywhere. */
  sessionVersion: integer('session_version').notNull().default(0),
  role: roleEnum('role').notNull().default('operator'),
  active: boolean('active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

/** Invite codes. Only a hash is stored, so a code can be shown once, when it is created. */
export const invites = pgTable('invites', {
  id: uuid('id').primaryKey().defaultRandom(),
  codeHash: text('code_hash').notNull().unique(),
  /** Last characters, to tell codes apart in the portal. */
  hint: text('hint').notNull(),
  /** Null = for a new company. Set when its first person signs up. */
  orgId: uuid('org_id').references(() => orgs.id),
  maxUses: integer('max_uses').notNull(),
  uses: integer('uses').notNull().default(0),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  revokedAt: timestamp('revoked_at', { withTimezone: true }),
  createdBy: uuid('created_by').notNull().references(() => users.id),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

/** Usage log. NEVER store passport data here: counts and timings only. */
export const extractions = pgTable('extractions', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id').notNull().references(() => users.id),
  orgId: uuid('org_id').references(() => orgs.id),
  portal: text('portal').notNull(),
  model: text('model').notNull(),
  ok: boolean('ok').notNull(),
  error: text('error'),
  durationMs: integer('duration_ms').notNull(),
  tokensIn: integer('tokens_in').notNull().default(0),
  tokensOut: integer('tokens_out').notNull().default(0),
  verified: integer('verified').notNull().default(0),
  review: integer('review').notNull().default(0),
  flagged: integer('flagged').notNull().default(0),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

/** Fill telemetry. Field ids and outcomes only, never values. */
export const fillEvents = pgTable('fill_events', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id').notNull().references(() => users.id),
  portal: text('portal').notNull(),
  step: text('step').notNull(),
  extensionVersion: text('extension_version').notNull(),
  results: jsonb('results').$type<{ field: string; outcome: 'filled' | 'not_found' | 'rejected' | 'no_option' | 'skipped' }[]>().notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const loginAttempts = pgTable('login_attempts', {
  id: uuid('id').primaryKey().defaultRandom(),
  email: text('email').notNull(),
  ok: boolean('ok').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export type AuditAction = 'company.limit' | 'company.active' | 'user.role' | 'user.active' | 'invite.create' | 'invite.cancel';

/** What Genie admins changed in the portal. Written in the same SQL statement as the change (lib/audit.ts). */
export const adminAudit = pgTable('admin_audit', {
  id: uuid('id').primaryKey().defaultRandom(),
  actorId: uuid('actor_id').notNull().references(() => users.id),
  action: text('action').$type<AuditAction>().notNull(),
  orgId: uuid('org_id').references(() => orgs.id),
  /** Company name, person's email or last characters of a code, as it was at the time. */
  subject: text('subject').notNull(),
  before: jsonb('before'),
  after: jsonb('after'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

/** Used from Dec 28 (forgot / reset password). Stores a hash of the token, never the token. */
export const passwordResets = pgTable('password_resets', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id').notNull().references(() => users.id),
  tokenHash: text('token_hash').notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  usedAt: timestamp('used_at', { withTimezone: true }),
});
