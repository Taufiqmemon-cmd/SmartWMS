import { describe, expect, it, vi } from 'vitest';
import { AuthService } from './auth.service.js';
import { ConflictException, InternalServerErrorException, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { randomBytes, scrypt as scryptCallback } from 'node:crypto';
import { promisify } from 'node:util';
import { SettingsService } from '../settings/settings.service.js';
const scrypt = promisify(scryptCallback);

function createMockPrisma(user: Record<string, unknown> | null = null) {
  const tx = {
    $queryRaw: vi.fn().mockResolvedValue([{ attempts: 1 }]),
    user: {
      count: vi.fn().mockResolvedValue(0),
      create: vi.fn(),
    },
  };
  const prisma = {
    $transaction: vi.fn(async (callback: (client: typeof tx) => unknown) => callback(tx)),
    authRateLimitBucket: { deleteMany: vi.fn().mockResolvedValue({ count: 0 }) },
    user: { findFirst: vi.fn().mockResolvedValue(user) },
    systemSetting: { findUnique: vi.fn().mockResolvedValue(null) },
    authSession: {
      create: vi.fn().mockResolvedValue({}),
      update: vi.fn().mockResolvedValue({}),
    },
  };
  return { prisma, tx };
}

describe('AuthService', () => {
  it('creates only a hashed session token after valid credentials', async () => {
    const salt = randomBytes(16).toString('base64url');
    const hash = await scrypt('correct horse battery staple', salt, 64) as Buffer;
    const user = { id: 'u1', name: 'Admin', username: 'admin', email: 'admin@example.test', role: 'ADMIN', isActive: true, passwordHash: `$scrypt$${salt}$${hash.toString('base64url')}` };
    const { prisma } = createMockPrisma(user);
    const service = new AuthService(prisma as never, new SettingsService(prisma as never));
    const result = await service.login(user.email, 'correct horse battery staple', '127.0.0.1');
    expect(result.user).toEqual({ id: user.id, name: user.name, username: user.username, email: user.email, role: user.role });
    expect(result.token).toHaveLength(43);
    const stored = prisma.authSession.create.mock.calls[0][0].data;
    expect(stored.tokenHash).not.toBe(result.token);
    expect(stored.tokenHash).toMatch(/^[a-f0-9]{64}$/);
    expect(stored.userId).toBe(user.id);
  });

  it('does not reveal whether an account exists when login fails', async () => {
    const { prisma } = createMockPrisma();
    const service = new AuthService(prisma as never, new SettingsService(prisma as never));
    await expect(service.login('missing@example.test', 'wrong-password', '127.0.0.1')).rejects.toBeInstanceOf(UnauthorizedException);
    expect(prisma.authSession.create).not.toHaveBeenCalled();
  });

  it('returns a generic service error when the rate limit database dependency fails', async () => {
    const { prisma } = createMockPrisma();
    prisma.$transaction.mockRejectedValue(Object.assign(new Error('database detail must not be exposed'), { code: 'P1001' }));
    const service = new AuthService(prisma as never, new SettingsService(prisma as never));
    await expect(service.login('person@example.test', 'password', '127.0.0.1'))
      .rejects.toBeInstanceOf(ServiceUnavailableException);
    await expect(service.login('person@example.test', 'password', '127.0.0.1'))
      .rejects.toMatchObject({ response: { message: 'Sign-in is temporarily unavailable. Please try again later.' } });
  });

  it('keeps unexpected programming failures classified as HTTP 500', async () => {
    const { prisma } = createMockPrisma();
    prisma.$transaction.mockRejectedValue(new TypeError('implementation detail must not be exposed'));
    const service = new AuthService(prisma as never, new SettingsService(prisma as never));
    await expect(service.login('person@example.test', 'password', '127.0.0.1'))
      .rejects.toBeInstanceOf(InternalServerErrorException);
  });

  it('uses the configured session timeout when creating a session', async () => {
    const salt = randomBytes(16).toString('base64url');
    const hash = await scrypt('correct horse battery staple', salt, 64) as Buffer;
    const user = { id: 'u1', name: 'Admin', username: 'admin', email: 'admin@example.test', role: 'ADMIN', isActive: true, passwordHash: `$scrypt$${salt}$${hash.toString('base64url')}` };
    const { prisma } = createMockPrisma(user);
    prisma.systemSetting.findUnique.mockResolvedValue({ value: { sessionTimeoutMinutes: 45 } });
    const before = Date.now();
    const result = await new AuthService(prisma as never, new SettingsService(prisma as never)).login(user.email, 'correct horse battery staple', '127.0.0.1');
    expect(result.expiresAt.getTime()).toBeGreaterThanOrEqual(before + 45 * 60 * 1000);
  });

  it('falls back to eight hours for an invalid stored session timeout', async () => {
    const salt = randomBytes(16).toString('base64url');
    const hash = await scrypt('password123456', salt, 64) as Buffer;
    const user = { id: 'u1', name: 'User', username: 'user', email: 'user@example.test', role: 'OPERATOR', isActive: true, passwordHash: `$scrypt$${salt}$${hash.toString('base64url')}` };
    const { prisma } = createMockPrisma(user);
    prisma.systemSetting.findUnique.mockResolvedValue({ value: { sessionTimeoutMinutes: 5 } });
    const before = Date.now();
    const result = await new AuthService(prisma as never, new SettingsService(prisma as never)).login(user.email, 'password123456', '127.0.0.1');
    expect(result.expiresAt.getTime()).toBeGreaterThanOrEqual(before + 480 * 60 * 1000);
  });

  it('rate limits repeated failed login attempts for the same identifier and IP', async () => {
    const { prisma, tx } = createMockPrisma();
    tx.$queryRaw.mockImplementation(() => Promise.resolve([
      { attempts: Math.ceil(tx.$queryRaw.mock.calls.length / 2) },
    ]));
    const service = new AuthService(prisma as never, new SettingsService(prisma as never));
    for (let attempt = 0; attempt < 5; attempt++) {
      await expect(service.login('blocked@example.test', 'wrong', '127.0.0.1')).rejects.toBeInstanceOf(UnauthorizedException);
    }
    await expect(service.login('blocked@example.test', 'wrong', '127.0.0.1')).rejects.toMatchObject({ status: 429 });
  });

  it('revokes a logout session', async () => {
    const { prisma } = createMockPrisma();
    await new AuthService(prisma as never, new SettingsService(prisma as never)).logout('session-1');
    expect(prisma.authSession.update).toHaveBeenCalledWith({
      where: { id: 'session-1' },
      data: { revokedAt: expect.any(Date) },
    });
  });

  it('creates the first administrator inside a serializable transaction', async () => {
    const token = 'test-bootstrap-token-with-at-least-32-characters';
    const admin = { id: 'admin-1', name: 'Admin', username: 'admin', email: 'admin@example.test', role: 'ADMIN' };
    const { prisma, tx } = createMockPrisma();
    tx.user.create.mockResolvedValue(admin);
    vi.stubEnv('ADMIN_BOOTSTRAP_TOKEN', token);

    try {
      const result = await new AuthService(prisma as never, new SettingsService(prisma as never)).bootstrap(token, admin.name, admin.username, admin.email, 'a-long-enough-test-password');

      expect(result).toEqual(admin);
      expect(tx.user.count).toHaveBeenCalledWith({ where: { role: 'ADMIN' } });
      expect(tx.user.create).toHaveBeenCalledOnce();
      expect(prisma.$transaction).toHaveBeenCalledWith(expect.any(Function), {
        isolationLevel: expect.any(String),
      });
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('returns a conflict if serializable bootstrap detects a concurrent administrator setup', async () => {
    const token = 'test-bootstrap-token-with-at-least-32-characters';
    const { prisma, tx } = createMockPrisma();
    let transactionCount = 0;
    prisma.$transaction.mockImplementation(async (callback: (client: typeof tx) => unknown) => {
      transactionCount++;
      if (transactionCount === 1) return callback(tx);
      throw { code: 'P2034' };
    });
    vi.stubEnv('ADMIN_BOOTSTRAP_TOKEN', token);

    try {
      await expect(
        new AuthService(prisma as never, new SettingsService(prisma as never)).bootstrap(token, 'Admin', 'admin', 'admin@example.test', 'a-long-enough-test-password'),
      ).rejects.toBeInstanceOf(ConflictException);
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
