import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../src/config/prisma', () => ({
  prisma: { user: { findMany: vi.fn(), update: vi.fn() } },
}));
vi.mock('../../src/services/auth.service', () => ({ findUserByEmail: vi.fn() }));
vi.mock('../../src/services/provider-avatar.service', () => ({ adoptProviderAvatar: vi.fn() }));

import { prisma } from '../../src/config/prisma';
import { findUserByEmail } from '../../src/services/auth.service';
import { adoptProviderAvatar } from '../../src/services/provider-avatar.service';
import { signInWithProvider, gmailKey } from '../../src/services/oauth-login.service';

const find = findUserByEmail as unknown as ReturnType<typeof vi.fn>;
const findMany = prisma.user.findMany as unknown as ReturnType<typeof vi.fn>;
const update = prisma.user.update as unknown as ReturnType<typeof vi.fn>;

const student = { id: 'u1', email: 'dina@example.com', oauthProvider: null, emailVerifiedAt: null, avatarUrl: null };

beforeEach(() => {
  vi.clearAllMocks();
  find.mockResolvedValue(null);
  findMany.mockResolvedValue([]);
});

describe('gmailKey', () => {
  it('ignores dots, +tags, letter case and googlemail.com', () => {
    expect(gmailKey('Di.Na+school@GoogleMail.com')).toBe('dina@gmail.com');
    expect(gmailKey('dina@gmail.com')).toBe('dina@gmail.com');
  });
  it('has no key for other domains', () => {
    expect(gmailKey('dina@example.com')).toBeNull();
  });
});

describe('signInWithProvider', () => {
  it('signs in a registered student, links the provider and marks the address verified', async () => {
    find.mockResolvedValue(student);
    const res = await signInWithProvider('google', { id: 'g1', emails: [{ value: 'Dina@Example.com', verified: true }], photos: [{ value: 'p' }] });
    expect(res).toEqual({ ok: true, user: student });
    expect(update).toHaveBeenCalledWith({
      where: { id: 'u1' },
      data: expect.objectContaining({ oauthProvider: 'google', oauthId: 'g1', emailVerifiedAt: expect.any(Date) }),
    });
    expect(adoptProviderAvatar).toHaveBeenCalledWith(student, 'p');
  });

  it('does not rewrite an account that is already linked and verified', async () => {
    find.mockResolvedValue({ ...student, oauthProvider: 'google', emailVerifiedAt: new Date() });
    await signInWithProvider('google', { id: 'g1', emails: [{ value: 'dina@example.com' }] });
    expect(update).not.toHaveBeenCalled();
  });

  it('accepts an address the provider does not flag at all (unknown, as before)', async () => {
    find.mockResolvedValue(student);
    const res = await signInWithProvider('google', { id: 'g1', emails: [{ value: 'dina@example.com' }] });
    expect(res.ok).toBe(true);
  });

  it('refuses an address the provider says is unverified, without touching accounts', async () => {
    const res = await signInWithProvider('google', { id: 'g1', emails: [{ value: 'dina@example.com', verified: false }] });
    expect(res).toEqual({ ok: false, reason: 'email_unverified' });
    expect(find).not.toHaveBeenCalled();
  });

  it('refuses a profile without any address', async () => {
    expect(await signInWithProvider('github', { id: 'x', emails: [] })).toEqual({ ok: false, reason: 'no_email' });
    expect(await signInWithProvider('github', { id: 'x' })).toEqual({ ok: false, reason: 'no_email' });
  });

  it('reports an unknown address as unregistered', async () => {
    const res = await signInWithProvider('google', { id: 'g1', emails: [{ value: 'nobody@example.com', verified: true }] });
    expect(res).toEqual({ ok: false, reason: 'unregistered' });
  });

  it("tries the provider's other verified addresses, primary first, skipping unverified ones", async () => {
    find.mockImplementation(async (email: string) => (email === 'school@example.com' ? student : null));
    const res = await signInWithProvider('github', {
      id: 'gh1',
      emails: [
        { value: 'spam@example.com', verified: false },
        { value: 'other@example.com', verified: true },
        { value: 'school@example.com', verified: true, primary: true },
      ],
    });
    expect(res.ok).toBe(true);
    expect(find.mock.calls.map((c) => c[0])).toEqual(['school@example.com']);
  });

  it('matches a Gmail address registered with different dots when exactly one account fits', async () => {
    findMany.mockResolvedValue([{ id: 'u1', email: 'di.na@gmail.com' }, { id: 'u2', email: 'other@gmail.com' }]);
    find.mockImplementation(async (email: string) => (email === 'di.na@gmail.com' ? student : null));
    const res = await signInWithProvider('google', { id: 'g1', emails: [{ value: 'dina@gmail.com', verified: true }] });
    expect(res).toEqual({ ok: true, user: student });
  });

  it('does not guess between two Gmail accounts that differ only by dots', async () => {
    findMany.mockResolvedValue([{ id: 'u1', email: 'di.na@gmail.com' }, { id: 'u2', email: 'd.ina@gmail.com' }]);
    const res = await signInWithProvider('google', { id: 'g1', emails: [{ value: 'dina@gmail.com', verified: true }] });
    expect(res).toEqual({ ok: false, reason: 'unregistered' });
  });

  it('does not look up Gmail variants for other domains', async () => {
    await signInWithProvider('google', { id: 'g1', emails: [{ value: 'dina@example.com', verified: true }] });
    expect(findMany).not.toHaveBeenCalled();
  });
});
