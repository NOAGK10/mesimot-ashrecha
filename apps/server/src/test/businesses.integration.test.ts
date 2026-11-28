import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { businessUpdateSchema } from '@org/shared';
import { createBusiness, deleteBusiness, listBusinesses, updateBusiness } from '../modules/businesses/business-service';
import { createHarness, type Harness } from './harness';

let h: Harness;
beforeAll(async () => {
  h = await createHarness();
});
afterAll(() => h.close());

describe('businesses', () => {
  it('the team writes businesses, notes and whether they were contacted', async () => {
    const b = await createBusiness(h.ctx, h.member, { name: 'מאפיית השכונה', phone: '050-1234567', email: '', notesBefore: 'לשאול על תרומת חלות', notesAfter: '', contacted: false });
    expect(b.contacted).toBe(false);
    const talked = await updateBusiness(h.ctx, h.manager, b.id, { contacted: true, notesAfter: 'מוכנים לתרום 50 חלות' });
    expect(talked).toMatchObject({ contacted: true, notesAfter: 'מוכנים לתרום 50 חלות', notesBefore: 'לשאול על תרומת חלות' });
    expect(talked.contactedAt).not.toBeNull();
    expect((await updateBusiness(h.ctx, h.member, b.id, { contacted: false })).contactedAt).toBeNull();
    expect((await listBusinesses(h.ctx, h.member)).map((x) => x.name)).toContain('מאפיית השכונה');
  });

  it('an empty row can be added and filled in later, and deleted', async () => {
    const b = await createBusiness(h.ctx, h.manager, { name: '', phone: '', email: '', notesBefore: '', notesAfter: '', contacted: false });
    expect((await updateBusiness(h.ctx, h.manager, b.id, { name: 'מכולת יוסי' })).name).toBe('מכולת יוסי');
    await deleteBusiness(h.ctx, h.manager, b.id);
    expect((await listBusinesses(h.ctx, h.manager)).some((x) => x.id === b.id)).toBe(false);
  });

  it('an update keeps the fields that were not sent', async () => {
    const b = await createBusiness(h.ctx, h.member, { name: 'מכולת יוסי', phone: '052-7654321', email: '', notesBefore: 'רק אחרי 16:00', notesAfter: '', contacted: false });
    const after = await updateBusiness(h.ctx, h.member, b.id, businessUpdateSchema.parse({ contacted: true }));
    expect(after).toMatchObject({ name: 'מכולת יוסי', phone: '052-7654321', notesBefore: 'רק אחרי 16:00', contacted: true });
  });

  it('guests cannot see the list', async () => {
    await expect(listBusinesses(h.ctx, h.guest)).rejects.toThrow();
  });
});
