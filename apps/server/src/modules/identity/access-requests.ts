import { and, desc, eq, isNull, sql } from 'drizzle-orm';
import type { AccessRequestDto, ApproveAccessInput } from '@org/shared';
import type { AppContext } from '../../context';
import { accessRequests, notifications, organizations, people } from '../../db/schema';
import { AppError, forbidden, notFound } from '../../lib/errors';
import { recordAudit } from '../audit/audit';
import { createPerson } from './people-service';
import { policy } from './policy';
import { actorOf, type Principal } from './principal';

/**
 * Someone who signs in with Google but is not on the people list does not just get turned away:
 * their request waits for a manager, who approves it (choosing the access level) or rejects it.
 * Managers are e-mailed about a new request once; the person is e-mailed when approved.
 * Someone a manager blocked (deactivated) gets no request – the block stands.
 */

export const accessRequestedError = () =>
  new AppError(403, 'access_requested', 'Your request was sent to the organization’s managers');
const accessRejectedError = () => new AppError(403, 'access_rejected', 'This account has no access to the organization');

/** Called when sign-in finds no person who may log in with this e-mail. Always throws. */
export async function requestAccess(ctx: AppContext, identity: { email: string; name?: string | null }): Promise<never> {
  const email = identity.email.toLowerCase();
  const [person] = await ctx.db
    .select({ deactivatedAt: people.deactivatedAt, deletedAt: people.deletedAt })
    .from(people)
    .where(and(sql`lower(${people.email}) = ${email}`, isNull(people.deletedAt)));
  // Blocked on purpose by a manager.
  if (person?.deactivatedAt) throw forbidden('This account has no access to the organization');
  // Single-organisation deployment.
  const [org] = await ctx.db.select({ id: organizations.id }).from(organizations).limit(1);
  if (!org) throw forbidden('This account has no access to the organization');

  const now = ctx.now();
  const name = (identity.name ?? '').trim().slice(0, 100) || email.split('@')[0]!;
  const [existing] = await ctx.db
    .select()
    .from(accessRequests)
    .where(and(eq(accessRequests.orgId, org.id), eq(accessRequests.email, email)));
  if (existing?.status === 'rejected') throw accessRejectedError();
  if (existing?.status === 'pending') {
    await ctx.db.update(accessRequests).set({ lastAttemptAt: now, attempts: existing.attempts + 1 }).where(eq(accessRequests.id, existing.id));
    throw accessRequestedError();
  }
  await ctx.db.transaction(async (tx) => {
    // A request approved earlier whose person was later removed starts over as a new request.
    const [row] = existing
      ? await tx
          .update(accessRequests)
          .set({ status: 'pending', name, createdAt: now, lastAttemptAt: now, attempts: 1, decidedAt: null, decidedByPersonId: null })
          .where(eq(accessRequests.id, existing.id))
          .returning()
      : await tx.insert(accessRequests).values({ orgId: org.id, email, name, createdAt: now, lastAttemptAt: now }).returning();
    const managers = await tx
      .select({ id: people.id })
      .from(people)
      .where(and(eq(people.orgId, org.id), eq(people.role, 'manager'), isNull(people.deactivatedAt), isNull(people.deletedAt)));
    if (managers.length) {
      await tx.insert(notifications).values(
        managers.map((m) => ({ orgId: org.id, personId: m.id, kind: 'access_request' as const, accessRequestId: row!.id, sendAt: now })),
      );
    }
  });
  throw accessRequestedError();
}

const toDto = (r: typeof accessRequests.$inferSelect): AccessRequestDto => ({
  id: r.id,
  email: r.email,
  name: r.name,
  createdAt: r.createdAt.toISOString(),
  lastAttemptAt: r.lastAttemptAt.toISOString(),
  attempts: r.attempts,
});

/** Requests waiting for a decision, newest first. Managers only. */
export async function listAccessRequests(ctx: AppContext, p: Principal): Promise<AccessRequestDto[]> {
  if (!policy.canManagePeople(p)) throw forbidden();
  const rows = await ctx.db
    .select()
    .from(accessRequests)
    .where(and(eq(accessRequests.orgId, p.orgId), eq(accessRequests.status, 'pending')))
    .orderBy(desc(accessRequests.createdAt));
  return rows.map(toDto);
}

async function pendingRequest(ctx: AppContext, p: Principal, id: string) {
  if (!policy.canManagePeople(p)) throw forbidden();
  const [r] = await ctx.db
    .select()
    .from(accessRequests)
    .where(and(eq(accessRequests.id, id), eq(accessRequests.orgId, p.orgId), eq(accessRequests.status, 'pending')));
  if (!r) throw notFound('Request');
  return r;
}

/** Adds the person with the chosen access (or gives access to an existing contact) and e-mails them. */
export async function approveAccess(ctx: AppContext, p: Principal, id: string, input: ApproveAccessInput): Promise<void> {
  const r = await pendingRequest(ctx, p, id);
  const displayName = input.displayName?.trim() || r.name;
  const [contact] = await ctx.db
    .select()
    .from(people)
    .where(and(eq(people.orgId, p.orgId), sql`lower(${people.email}) = ${r.email}`, isNull(people.deletedAt)));
  let personId: string;
  if (contact) {
    // Already listed as a contact (no sign-in): give them the chosen access.
    await ctx.db.update(people).set({ role: input.role }).where(eq(people.id, contact.id));
    await recordAudit(ctx.db, { orgId: p.orgId, entityType: 'person', entityId: contact.id, type: 'person.updated', actor: actorOf(p), data: { role: input.role, via: 'access_request' } });
    personId = contact.id;
  } else {
    personId = (await createPerson(ctx, p, { displayName, email: r.email, role: input.role, jobTitle: null })).id;
  }
  const now = ctx.now();
  await ctx.db.transaction(async (tx) => {
    await tx.update(accessRequests).set({ status: 'approved', decidedAt: now, decidedByPersonId: p.personId }).where(eq(accessRequests.id, id));
    // Other managers no longer need to be told about it.
    await tx
      .update(notifications)
      .set({ status: 'cancelled' })
      .where(and(eq(notifications.accessRequestId, id), eq(notifications.kind, 'access_request'), eq(notifications.status, 'pending')));
    await tx.insert(notifications).values({ orgId: p.orgId, personId, kind: 'access_approved', accessRequestId: id, sendAt: now });
  });
}

/** The person stays out; signing in again shows "no access" and does not ask the managers again. */
export async function rejectAccess(ctx: AppContext, p: Principal, id: string): Promise<void> {
  await pendingRequest(ctx, p, id);
  await ctx.db.update(accessRequests).set({ status: 'rejected', decidedAt: ctx.now(), decidedByPersonId: p.personId }).where(eq(accessRequests.id, id));
  await ctx.db
    .update(notifications)
    .set({ status: 'cancelled' })
    .where(and(eq(notifications.accessRequestId, id), eq(notifications.status, 'pending')));
}
