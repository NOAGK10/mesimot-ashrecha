import { and, asc, eq } from 'drizzle-orm';
import type { BusinessDto, BusinessInput } from '@org/shared';
import type { AppContext } from '../../context';
import { businesses } from '../../db/schema';
import { forbidden, notFound } from '../../lib/errors';
import { policy } from '../identity/policy';
import type { Principal } from '../identity/principal';

/**
 * The organisation's list of businesses, written by hand in the site: name, phone, e-mail, notes before
 * and what came out of the talk, and a status (new, talked, not talked, not interested, call back). Managers and members only.
 */

function assertTeam(p: Principal) {
  if (!policy.canCreateTask(p)) throw forbidden();
}

type Row = typeof businesses.$inferSelect;
const toDto = (r: Row): BusinessDto => ({
  id: r.id,
  name: r.name,
  ownerName: r.ownerName,
  phone: r.phone,
  email: r.email,
  notesBefore: r.notesBefore,
  notesAfter: r.notesAfter,
  status: r.status,
  statusAt: r.statusAt?.toISOString() ?? null,
  createdAt: r.createdAt.toISOString(),
});

export async function listBusinesses(ctx: AppContext, p: Principal): Promise<BusinessDto[]> {
  assertTeam(p);
  const rows = await ctx.db.select().from(businesses).where(eq(businesses.orgId, p.orgId)).orderBy(asc(businesses.createdAt), asc(businesses.id));
  return rows.map(toDto);
}

export async function createBusiness(ctx: AppContext, p: Principal, input: BusinessInput): Promise<BusinessDto> {
  assertTeam(p);
  const now = ctx.now();
  const [row] = await ctx.db
    .insert(businesses)
    .values({
      ...input,
      orgId: p.orgId,
      createdByPersonId: p.personId,
      statusAt: input.status === 'new' ? null : now,
      statusByPersonId: input.status === 'new' ? null : p.personId,
      createdAt: now,
      updatedAt: now,
    })
    .returning();
  return toDto(row!);
}

export async function updateBusiness(ctx: AppContext, p: Principal, id: string, input: Partial<BusinessInput>): Promise<BusinessDto> {
  assertTeam(p);
  const where = and(eq(businesses.id, id), eq(businesses.orgId, p.orgId));
  const [old] = await ctx.db.select().from(businesses).where(where);
  if (!old) throw notFound('Business');
  const now = ctx.now();
  const contactChange = input.status === undefined || input.status === old.status ? {} : { statusAt: now, statusByPersonId: p.personId };
  const [row] = await ctx.db
    .update(businesses)
    .set({ ...input, ...contactChange, updatedAt: now })
    .where(where)
    .returning();
  return toDto(row!);
}

export async function deleteBusiness(ctx: AppContext, p: Principal, id: string): Promise<void> {
  assertTeam(p);
  const gone = await ctx.db.delete(businesses).where(and(eq(businesses.id, id), eq(businesses.orgId, p.orgId))).returning({ id: businesses.id });
  if (!gone.length) throw notFound('Business');
}
