import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../src/config/prisma', () => ({
  prisma: {
    user: {
      findUnique: vi.fn(),
      findFirst: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
    },
  },
}));

const { emailAdd } = vi.hoisted(() => ({ emailAdd: vi.fn() }));
vi.mock('../../src/infrastructure/queues/queues', () => ({ emailQueue: { add: emailAdd } }));

vi.mock('bcryptjs', () => ({
  default: {
    compare: vi.fn(),
    hash: vi.fn(),
  },
}));

import bcrypt from 'bcryptjs';
import { prisma } from '../../src/config/prisma';
import {
  loginWithPassword,
  changePassword,
  getUserById,
  toUserDTO,
  requestPasswordReset,
  resetPasswordWithToken,
  updateProfile,
} from '../../src/services/auth.service';
import { hashToken } from '../../src/utils/token-hash';

const p = prisma as any;
const bc = bcrypt as any;

beforeEach(() => {
  vi.clearAllMocks();
  process.env.FRONTEND_URL = 'https://app.example.com';
});

describe('auth.service', () => {
  describe('toUserDTO', () => {
    it('maps only the public fields', () => {
      const dto = toUserDTO({
        id: 'u1', name: 'Dina', email: 'd@x.com', role: 'STUDENT',
        mustChangePassword: true, password: 'secret-hash', githubUsername: 'gh',
        emailVerifiedAt: new Date(), emailVerifyTokenHash: 'h', emailNotifications: false,
        studentGroups: [{ group: { id: 'g1', name: 'קבוצה א' } }],
      } as any);
      expect(dto).toEqual({
        id: 'u1', name: 'Dina', email: 'd@x.com', role: 'STUDENT', mustChangePassword: true,
        githubUsername: 'gh', emailVerified: true, emailNotifications: false, avatarUrl: null,
        groups: [{ id: 'g1', name: 'קבוצה א' }],
      });
      expect(dto).not.toHaveProperty('password');
      expect(dto).not.toHaveProperty('emailVerifyTokenHash');
    });

    it('gives the profile picture as a download link, never the storage URL', () => {
      const dto = toUserDTO({
        id: 'u1', name: 'Dina', email: 'd@x.com', role: 'STUDENT', mustChangePassword: false,
        emailNotifications: true, avatarUrl: 'https://res.cloudinary.com/c/image/upload/v1/avatars/a.jpg',
      } as any);
      expect(dto.avatarUrl).toMatch(/^\/files\/download\/u1\/file\.jpg\?token=/);
      expect(dto.avatarUrl).not.toContain('cloudinary');
    });
  });

  describe('loginWithPassword', () => {
    it('throws 401 when user not found', async () => {
      p.user.findFirst.mockResolvedValue(null);
      await expect(loginWithPassword('none@x.com', 'pw')).rejects.toMatchObject({
        message: 'Invalid credentials', status: 401,
      });
    });

    it('throws 403 when the account has no password (OAuth-only)', async () => {
      p.user.findFirst.mockResolvedValue({ id: 'u1', password: null });
      await expect(loginWithPassword('o@x.com', 'pw')).rejects.toMatchObject({
        message: 'Use OAuth to login', status: 403,
      });
    });

    it('throws 401 when password does not match', async () => {
      p.user.findFirst.mockResolvedValue({ id: 'u1', password: 'hash' });
      bc.compare.mockResolvedValue(false);
      await expect(loginWithPassword('u@x.com', 'bad')).rejects.toMatchObject({ status: 401 });
    });

    it('returns the user on valid credentials', async () => {
      const user = { id: 'u1', password: 'hash', email: 'u@x.com' };
      p.user.findFirst.mockResolvedValue(user);
      bc.compare.mockResolvedValue(true);
      const result = await loginWithPassword('u@x.com', 'good');
      expect(result).toBe(user);
      expect(bc.compare).toHaveBeenCalledWith('good', 'hash');
    });
  
    it('looks the email up case-insensitively, ignoring spaces', async () => {
      p.user.findFirst.mockResolvedValue({ id: 'u1', password: 'hash' });
      bc.compare.mockResolvedValue(true);
      await loginWithPassword('  Dina@X.com ', 'good');
      expect(p.user.findFirst.mock.calls[0][0].where).toEqual({ email: { equals: 'Dina@X.com', mode: 'insensitive' } });
    });

    it('rejects a missing email or password with 400/401 without querying a password', async () => {
      await expect(loginWithPassword('u@x.com', undefined as any)).rejects.toMatchObject({ status: 400 });
      p.user.findFirst.mockResolvedValue(null);
      await expect(loginWithPassword(undefined as any, 'pw')).rejects.toMatchObject({ status: 401 });
      expect(bc.compare).not.toHaveBeenCalled();
    });
  });

  describe('getUserById', () => {
    it('delegates to prisma.user.findUnique with the group include', async () => {
      p.user.findUnique.mockResolvedValue({ id: 'u9' });
      const r = await getUserById('u9');
      expect(r).toEqual({ id: 'u9' });
      expect(p.user.findUnique).toHaveBeenCalledWith({
        where: { id: 'u9' },
        include: { studentGroups: { include: { group: { select: { id: true, name: true, seminar: true, year: true } } } } },
      });
    });
  });

  describe('changePassword', () => {
    it('throws 400 when new password too short', async () => {
      await expect(changePassword('u1', 'old', '123')).rejects.toMatchObject({ status: 400 });
      expect(p.user.findUnique).not.toHaveBeenCalled();
    });

    it('throws 400 when user missing or has no password', async () => {
      p.user.findUnique.mockResolvedValue(null);
      await expect(changePassword('u1', 'old', 'longenough')).rejects.toMatchObject({ status: 400 });
    });

    it('throws 401 when current password is wrong', async () => {
      p.user.findUnique.mockResolvedValue({ id: 'u1', password: 'hash' });
      bc.compare.mockResolvedValue(false);
      await expect(changePassword('u1', 'wrong', 'longenough')).rejects.toMatchObject({ status: 401 });
    });

    it('hashes and updates on success, clearing mustChangePassword', async () => {
      p.user.findUnique.mockResolvedValue({ id: 'u1', password: 'hash' });
      bc.compare.mockResolvedValue(true);
      bc.hash.mockResolvedValue('new-hash');
      p.user.update.mockResolvedValue({});
      await changePassword('u1', 'old', 'newpassword');
      expect(bc.hash).toHaveBeenCalledWith('newpassword', 12);
      expect(p.user.update).toHaveBeenCalledWith({
        where: { id: 'u1' },
        data: { password: 'new-hash', mustChangePassword: false, tokenVersion: { increment: 1 } },
      });
    });
  });

  describe('requestPasswordReset', () => {
    const HOUR = 60 * 60 * 1000;

    it('does nothing and does not fail for an unknown email', async () => {
      p.user.findFirst.mockResolvedValue(null);
      await expect(requestPasswordReset('nobody@x.com')).resolves.toBeUndefined();
      expect(p.user.update).not.toHaveBeenCalled();
      expect(emailAdd).not.toHaveBeenCalled();
    });

    it('stores only the hash of the token and mails the raw token', async () => {
      p.user.findFirst.mockResolvedValue({ id: 'u1', email: 'a@x.com', name: 'A', resetTokenExpiresAt: null });
      emailAdd.mockResolvedValue({});
      await requestPasswordReset('a@x.com');
      const stored = p.user.update.mock.calls[0][0].data;
      const [, payload] = emailAdd.mock.calls[0];
      const rawToken = new URLSearchParams(new URL(payload.resetUrl).hash.slice(1)).get('token')!;
      expect(rawToken).toHaveLength(64);
      expect(stored.resetTokenHash).toBe(hashToken(rawToken));
      expect(stored.resetTokenHash).not.toBe(rawToken);
    });

    it('sends nothing while the previous link is still fresh', async () => {
      p.user.findFirst.mockResolvedValue({
        id: 'u1', email: 'a@x.com', name: 'A', resetTokenExpiresAt: new Date(Date.now() + HOUR - 30 * 1000),
      });
      await requestPasswordReset('a@x.com');
      expect(p.user.update).not.toHaveBeenCalled();
      expect(emailAdd).not.toHaveBeenCalled();
    });

    it('issues a new link once the previous one is older than the cooldown', async () => {
      p.user.findFirst.mockResolvedValue({
        id: 'u1', email: 'a@x.com', name: 'A', resetTokenExpiresAt: new Date(Date.now() + HOUR - 10 * 60 * 1000),
      });
      emailAdd.mockResolvedValue({});
      await requestPasswordReset('a@x.com');
      expect(emailAdd).toHaveBeenCalledWith('forgot-password-link', expect.objectContaining({ email: 'a@x.com' }));
    });
  });

  describe('resetPasswordWithToken', () => {
    const live = { id: 'u1', email: 'a@x.com', name: 'A', resetTokenExpiresAt: new Date(Date.now() + 60 * 1000) };

    it('rejects an unknown token', async () => {
      p.user.findFirst.mockResolvedValue(null);
      await expect(resetPasswordWithToken('tok', 'newpassword')).rejects.toMatchObject({ status: 400 });
      expect(p.user.updateMany).not.toHaveBeenCalled();
    });

    it('rejects an expired token', async () => {
      p.user.findFirst.mockResolvedValue({ ...live, resetTokenExpiresAt: new Date(Date.now() - 1000) });
      await expect(resetPasswordWithToken('tok', 'newpassword')).rejects.toMatchObject({ status: 400 });
      expect(p.user.updateMany).not.toHaveBeenCalled();
    });

    it('rejects a too-short password without touching the database', async () => {
      await expect(resetPasswordWithToken('tok', '123')).rejects.toMatchObject({ status: 400 });
      expect(p.user.findFirst).not.toHaveBeenCalled();
    });

    it('sets the password, clears the link, ends old sessions and mails a confirmation', async () => {
      p.user.findFirst.mockResolvedValue(live);
      bc.hash.mockResolvedValue('new-hash');
      p.user.updateMany.mockResolvedValue({ count: 1 });
      emailAdd.mockResolvedValue({});
      await resetPasswordWithToken('tok', 'newpassword');
      expect(p.user.updateMany).toHaveBeenCalledWith({
        where: { id: 'u1', resetTokenHash: hashToken('tok') },
        data: {
          password: 'new-hash', mustChangePassword: false, resetTokenHash: null, resetTokenExpiresAt: null, tokenVersion: { increment: 1 },
        },
      });
      expect(emailAdd).toHaveBeenCalledWith('password-changed', { email: 'a@x.com', name: 'A' });
    });

    it('fails when another request used the same link first', async () => {
      p.user.findFirst.mockResolvedValue(live);
      bc.hash.mockResolvedValue('new-hash');
      p.user.updateMany.mockResolvedValue({ count: 0 });
      await expect(resetPasswordWithToken('tok', 'newpassword')).rejects.toMatchObject({ status: 400 });
      expect(emailAdd).not.toHaveBeenCalled();
    });

    it('still succeeds when the confirmation email cannot be queued', async () => {
      p.user.findFirst.mockResolvedValue(live);
      bc.hash.mockResolvedValue('new-hash');
      p.user.updateMany.mockResolvedValue({ count: 1 });
      emailAdd.mockRejectedValue(new Error('redis down'));
      const err = vi.spyOn(console, 'error').mockImplementation(() => {});
      await expect(resetPasswordWithToken('tok', 'newpassword')).resolves.toBeUndefined();
      err.mockRestore();
    });
  });

  describe('updateProfile - display name', () => {
    const userRow = { id: 't1', name: 'Adi Shalom', email: 'a@x.com', role: 'ADMIN', groups: [] };
    beforeEach(() => {
      p.user.findUnique.mockResolvedValue(userRow);
      p.user.findFirst.mockResolvedValue(userRow);
    });

    it('saves a trimmed single-line name', async () => {
      await updateProfile('t1', { name: '  המורה   עדי\nשלום  ' });
      expect(p.user.update).toHaveBeenCalledWith({ where: { id: 't1' }, data: { name: 'המורה עדי שלום' } });
    });

    it.each([[''], ['   ']])('refuses a blank name (%s)', async (name) => {
      await expect(updateProfile('t1', { name })).rejects.toMatchObject({ status: 400 });
      expect(p.user.update).not.toHaveBeenCalled();
    });

    it('refuses a name longer than 70 characters but accepts exactly 70', async () => {
      await expect(updateProfile('t1', { name: 'א'.repeat(71) })).rejects.toMatchObject({ status: 400 });
      await updateProfile('t1', { name: 'א'.repeat(70) });
      expect(p.user.update).toHaveBeenCalledTimes(1);
    });

    it('leaves the name alone when it is not part of the update', async () => {
      await updateProfile('t1', { emailNotifications: false });
      expect(p.user.update).toHaveBeenCalledWith({ where: { id: 't1' }, data: { emailNotifications: false } });
    });
  });

  describe('changePassword input', () => {
    it('rejects missing password fields with a 400', async () => {
      await expect(changePassword('u1', undefined as any, undefined as any)).rejects.toMatchObject({ status: 400 });
      expect(p.user.update).not.toHaveBeenCalled();
    });
  });
});
