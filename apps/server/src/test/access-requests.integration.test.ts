import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { approveAccess, listAccessRequests, rejectAccess } from '../modules/identity/access-requests';
import { loginWithGoogle } from '../modules/identity/auth-service';
import { updatePerson } from '../modules/identity/people-service';
import { dispatchDueNotifications } from '../modules/notifications/dispatcher';
import { createHarness, type Harness } from './harness';

let h: Harness;
beforeAll(async () => {
  h = await createHarness();
});
afterAll(() => h.close());

const mailsTo = (email: string) => h.mailer.sent.filter((m) => m.to === email);
const signIn = (email: string) => loginWithGoogle(h.ctx, `google:${email}`);

describe('access requests', () => {
  it('signing in without access leaves one request and e-mails the managers once', async () => {
    await expect(signIn('newbie@example.org')).rejects.toMatchObject({ code: 'access_requested' });
    await expect(signIn('newbie@example.org')).rejects.toMatchObject({ code: 'access_requested' });
    const requests = await listAccessRequests(h.ctx, h.manager);
    expect(requests).toHaveLength(1);
    expect(requests[0]).toMatchObject({ email: 'newbie@example.org', attempts: 2 });

    await dispatchDueNotifications(h.ctx);
    const toBoss = mailsTo('boss@example.org').filter((m) => m.subject.includes('מבקש/ת גישה'));
    expect(toBoss).toHaveLength(1);
    expect(toBoss[0]!.text).toContain('newbie@example.org');
    expect(toBoss[0]!.text).toContain('http://app.test/people#requests');
    expect(mailsTo('partner@example.org').filter((m) => m.subject.includes('מבקש/ת גישה'))).toHaveLength(1);
  });

  it('members cannot see or decide requests', async () => {
    await expect(listAccessRequests(h.ctx, h.member)).rejects.toThrow();
  });

  it('approving adds the person with the chosen access, e-mails them, and they can sign in', async () => {
    const [r] = await listAccessRequests(h.ctx, h.manager);
    await approveAccess(h.ctx, h.manager, r!.id, { role: 'member', displayName: 'נועם החדש' });
    expect(await listAccessRequests(h.ctx, h.manager)).toHaveLength(0);
    await dispatchDueNotifications(h.ctx);
    expect(mailsTo('newbie@example.org').map((m) => m.subject)).toContain('Test Org · הגישה שלך לאתר אושרה');
    await expect(signIn('newbie@example.org')).resolves.toHaveProperty('token');
  });

  it('a rejected request stays rejected and does not ask the managers again', async () => {
    await expect(signIn('stranger@example.org')).rejects.toMatchObject({ code: 'access_requested' });
    const [r] = await listAccessRequests(h.ctx, h.manager);
    await rejectAccess(h.ctx, h.manager, r!.id);
    await dispatchDueNotifications(h.ctx);
    expect(mailsTo('boss@example.org').filter((m) => m.text.includes('stranger@example.org'))).toHaveLength(0);
    await expect(signIn('stranger@example.org')).rejects.toMatchObject({ code: 'access_rejected' });
    expect(await listAccessRequests(h.ctx, h.manager)).toHaveLength(0);
  });

  it('a contact (no sign-in) can ask, and approving gives the existing contact access', async () => {
    await expect(signIn('contact@example.org')).rejects.toMatchObject({ code: 'access_requested' });
    const [r] = await listAccessRequests(h.ctx, h.manager);
    await approveAccess(h.ctx, h.manager, r!.id, { role: 'guest' });
    await expect(signIn('contact@example.org')).resolves.toHaveProperty('token');
  });

  it('someone a manager blocked gets no request', async () => {
    await updatePerson(h.ctx, h.manager, h.guest.personId, { active: false });
    await expect(signIn('guest@example.org')).rejects.toMatchObject({ status: 403 });
    expect(await listAccessRequests(h.ctx, h.manager)).toHaveLength(0);
  });
});
