import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { businessInputSchema, businessUpdateSchema } from '@org/shared';
import { createBusiness, deleteBusiness, listBusinesses, updateBusiness } from '../modules/businesses/business-service';
import { createHarness, type Harness } from './harness';

let h: Harness;
beforeAll(async () => {
  h = await createHarness();
});
afterAll(() => h.close());

const blank = (fields: Record<string, unknown> = {}) => businessInputSchema.parse(fields);

describe('businesses', () => {
  it('the team writes businesses, notes, what came out and a status', async () => {
    const b = await createBusiness(h.ctx, h.member, blank({ name: 'מאפיית השכונה', ownerName: 'רונית', phone: '050-1234567', notesBefore: 'לשאול על תרומת חלות' }));
    expect(b).toMatchObject({ status: 'new', statusAt: null, ownerName: 'רונית' });
    const talked = await updateBusiness(h.ctx, h.manager, b.id, { status: 'talked', notesAfter: 'מוכנים לתרום 50 חלות' });
    expect(talked).toMatchObject({ status: 'talked', notesAfter: 'מוכנים לתרום 50 חלות', notesBefore: 'לשאול על תרומת חלות' });
    expect(talked.statusAt).not.toBeNull();
    expect((await updateBusiness(h.ctx, h.member, b.id, { status: 'call_back' })).status).toBe('call_back');
    expect((await listBusinesses(h.ctx, h.member)).map((x) => x.name)).toContain('מאפיית השכונה');
  });

  it('an empty row can be added and filled in later, and deleted', async () => {
    const b = await createBusiness(h.ctx, h.manager, blank());
    expect((await updateBusiness(h.ctx, h.manager, b.id, { name: 'מכולת יוסי' })).name).toBe('מכולת יוסי');
    await deleteBusiness(h.ctx, h.manager, b.id);
    expect((await listBusinesses(h.ctx, h.manager)).some((x) => x.id === b.id)).toBe(false);
  });

  it('an update keeps the fields that were not sent', async () => {
    const b = await createBusiness(h.ctx, h.member, blank({ name: 'מכולת יוסי', phone: '052-7654321', notesBefore: 'רק אחרי 16:00' }));
    const after = await updateBusiness(h.ctx, h.member, b.id, businessUpdateSchema.parse({ status: 'not_interested', ownerName: 'יוסי לוי' }));
    expect(after).toMatchObject({ name: 'מכולת יוסי', phone: '052-7654321', notesBefore: 'רק אחרי 16:00', status: 'not_interested', ownerName: 'יוסי לוי' });
  });

  it('only the five statuses are accepted', () => {
    expect(businessUpdateSchema.safeParse({ status: 'maybe' }).success).toBe(false);
  });

  it('guests cannot see the list', async () => {
    await expect(listBusinesses(h.ctx, h.guest)).rejects.toThrow();
  });
});
