import { sql } from 'drizzle-orm';
import { bigint, boolean, date, index, integer, jsonb, pgEnum, pgTable, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import type { Currency, LetterLayout, TripDefaults } from './profile.js';

export const roleEnum = pgEnum('role', ['genie_admin', 'org_admin', 'operator']);

export const orgs = pgTable('orgs', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  /** Optional monthly extraction cap. null = unlimited. */
  monthlyCap: integer('monthly_cap'),
  /** false = nobody in the company can sign in or read passports. */
  active: boolean('active').notNull().default(true),
  /** Agency accounts. Off until the company agrees that Genie keeps passenger names, passport numbers and nationalities. */
  ledger: boolean('ledger').notNull().default(false),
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
  /** Data URL. Carries a signature and stamp: only ever sent to that company's signed-in people and to Galamane admins. */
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

export type AuditAction = 'company.limit' | 'company.active' | 'company.ledger' | 'company.letter' | 'user.role' | 'user.active' | 'user.reset' | 'invite.create' | 'invite.cancel';

/** What Genie admins changed in the portal, and what company admins changed about their staff. Written in the same SQL statement as the change (lib/audit.ts). */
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

/** Reset codes (lib/resets.ts). Only a hash is stored, so a code can be shown once, when it is created. */
export const passwordResets = pgTable('password_resets', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id').notNull().references(() => users.id),
  tokenHash: text('token_hash').notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  usedAt: timestamp('used_at', { withTimezone: true }),
});

// ---- Agency accounts (lib/ledger.ts). The only tables with passenger details, and only for companies with `ledger` on. ----

/** What the top of a company's statements shows, and the currency of its accounts. No row = the defaults. */
export const ledgerSettings = pgTable('ledger_settings', {
  orgId: uuid('org_id').primaryKey().references(() => orgs.id),
  currency: text('currency').$type<Currency>().notNull().default('INR'),
  address: text('address'),
  bankDetails: text('bank_details'),
  /** Data URL. */
  logo: text('logo'),
  /** The last invoice number given to a charge. One row per company, so two charges at once never get the same number. */
  lastInvoice: integer('last_invoice').notNull().default(0),
});

export const agencies = pgTable('agencies', {
  id: uuid('id').primaryKey().defaultRandom(),
  orgId: uuid('org_id').notNull().references(() => orgs.id),
  name: text('name').notNull(),
  /** false = no new charges or payments. Its statement stays. */
  active: boolean('active').notNull().default(true),
  /** Fills in the amount of a new charge. In the currency's smallest unit, like the limit. */
  usualPrice: bigint('usual_price', { mode: 'number' }),
  /** Genie warns, and never blocks, when a charge takes the balance above this. */
  creditLimit: bigint('credit_limit', { mode: 'number' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex('agencies_name').on(t.orgId, sql`lower(${t.name})`)]);

/** The passport log. These three details and nothing else. Removed after 90 days if never billed, or 30 days while only read. */
export const passengers = pgTable('passengers', {
  id: uuid('id').primaryKey().defaultRandom(),
  orgId: uuid('org_id').notNull().references(() => orgs.id),
  name: text('name'),
  passportNumber: text('passport_number'),
  nationality: text('nationality'),
  /** Read by an extension that reports fills, and not filled, billed or marked since. False for older extensions, so a real visa is never hidden. */
  readOnly: boolean('read_only').notNull().default(false),
  /** Set = marked "No charge". */
  noChargeAt: timestamp('no_charge_at', { withTimezone: true }),
  noChargeBy: uuid('no_charge_by').references(() => users.id),
  createdBy: uuid('created_by').notNull().references(() => users.id),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index('passengers_log').on(t.orgId, t.createdAt), index('passengers_age').on(t.createdAt)]);

export type EntryKind = 'opening' | 'charge' | 'payment';

/** Never deleted. A cancelled entry stays, and stops counting. Balance = opening + charges − payments. */
export const ledgerEntries = pgTable('ledger_entries', {
  id: uuid('id').primaryKey().defaultRandom(),
  orgId: uuid('org_id').notNull().references(() => orgs.id),
  agencyId: uuid('agency_id').notNull().references(() => agencies.id),
  kind: text('kind').$type<EntryKind>().notNull(),
  /** In the currency's smallest unit. Above zero, except an opening balance, which is below zero for an advance. */
  amount: bigint('amount', { mode: 'number' }).notNull(),
  date: date('date').notNull(),
  // Charges. The passenger's details as they were billed. passengerId is null for a charge typed in the portal.
  passengerId: uuid('passenger_id').references(() => passengers.id),
  passengerName: text('passenger_name'),
  passportNumber: text('passport_number'),
  nationality: text('nationality'),
  /** Null for charges made before Genie asked for it. */
  visaType: text('visa_type'),
  /** Counts up per company. Never changed or used again, also after a correction or cancellation. */
  invoiceNumber: integer('invoice_number'),
  // Payments
  mode: text('mode'),
  note: text('note'),
  createdBy: uuid('created_by').notNull().references(() => users.id),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
  cancelReason: text('cancel_reason'),
}, (t) => [
  index('ledger_statement').on(t.agencyId, t.date),
  index('ledger_passport').on(t.orgId, t.passportNumber),
  index('ledger_passenger').on(t.passengerId),
  uniqueIndex('one_active_charge').on(t.passengerId).where(sql`kind = 'charge' and cancelled_at is null`),
  uniqueIndex('one_invoice_number').on(t.orgId, t.invoiceNumber),
  uniqueIndex('one_opening').on(t.agencyId).where(sql`kind = 'opening'`),
]);

/** Corrections and cancellations: the old and new values, who and when. Written in the same SQL statement as the change. */
export const ledgerChanges = pgTable('ledger_changes', {
  id: uuid('id').primaryKey().defaultRandom(),
  orgId: uuid('org_id').notNull().references(() => orgs.id),
  /** Null when the agency itself was changed. */
  entryId: uuid('entry_id').references(() => ledgerEntries.id),
  agencyId: uuid('agency_id').notNull().references(() => agencies.id),
  action: text('action').$type<'correct' | 'cancel' | 'agency'>().notNull(),
  before: jsonb('before').notNull(),
  after: jsonb('after').notNull(),
  actorId: uuid('actor_id').notNull().references(() => users.id),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index('ledger_changes_entry').on(t.entryId)]);
