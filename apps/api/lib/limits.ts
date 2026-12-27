import { and, eq, gte, sql } from 'drizzle-orm';
import { db, schema } from './db.js';

/** True when the company has used all its passport reads for this month (UTC). A null cap means unlimited. */
export async function limitReached(orgId: string, cap: number | null): Promise<boolean> {
  if (cap === null) return false;
  const monthStart = new Date(); monthStart.setUTCDate(1); monthStart.setUTCHours(0, 0, 0, 0);
  const [row] = await db().select({ n: sql<number>`count(*)::int` }).from(schema.extractions)
    .where(and(eq(schema.extractions.orgId, orgId), eq(schema.extractions.ok, true), gte(schema.extractions.createdAt, monthStart)));
  return (row?.n ?? 0) >= cap;
}
