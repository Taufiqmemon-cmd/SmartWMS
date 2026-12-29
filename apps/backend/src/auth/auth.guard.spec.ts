import { describe, expect, it, vi } from 'vitest';
import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { AuthGuard } from './auth.guard.js';
import { Reflector } from '@nestjs/core';
import { createHash } from 'node:crypto';
import { READ_ONLY_POST_KEY, ROLES_KEY } from './roles.decorator.js';

function context(cookie?: string, method = 'GET', authorization?: string) {
  const request = { method, headers: { cookie, authorization }, body: {} as Record<string, unknown> };
  return { getHandler: () => ({}), getClass: () => ({}), switchToHttp: () => ({ getRequest: () => request }) } as never;
}

describe('AuthGuard', () => {
  it('rejects anonymous requests', async () => {
    const reflector = { getAllAndOverride: vi.fn().mockReturnValue(false) } as unknown as Reflector;
    const guard = new AuthGuard(reflector, { authSession: { findUnique: vi.fn() } } as never);
    await expect(guard.canActivate(context())).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('accepts a valid session and binds audit actor fields to its user', async () => {
    const user = { id: 'user-1', name: 'Operator', email: 'operator@example.test', role: 'OPERATOR', isActive: true };
    const session = { id: 'session-1', userId: user.id, revokedAt: null, expiresAt: new Date(Date.now() + 60_000), user };
    const token = 'opaque-session-token';
    const findUnique = vi.fn().mockResolvedValue(session);
    const reflector = { getAllAndOverride: vi.fn().mockReturnValue(false) } as unknown as Reflector;
    const guard = new AuthGuard(reflector, { authSession: { findUnique } } as never);
    const ctx = context(`smartwms_session=${token}`, 'POST') as any;
    expect(await guard.canActivate(ctx)).toBe(true);
    expect(findUnique).toHaveBeenCalledWith({ where: { tokenHash: createHash('sha256').update(token).digest('hex') }, include: { user: true } });
    expect(ctx.switchToHttp().getRequest().user.id).toBe(user.id);
  });

  it('accepts a valid bearer session for mobile clients', async () => {
    const user = { id: 'user-2', name: 'Mobile Operator', email: 'mobile@example.test', role: 'OPERATOR', isActive: true };
    const token = 'mobile-session-token';
    const findUnique = vi.fn().mockResolvedValue({ id: 'session-2', revokedAt: null, expiresAt: new Date(Date.now() + 60_000), user });
    const reflector = { getAllAndOverride: vi.fn().mockReturnValue(false) } as unknown as Reflector;
    const guard = new AuthGuard(reflector, { authSession: { findUnique } } as never);
    expect(await guard.canActivate(context(undefined, 'GET', `Bearer ${token}`))).toBe(true);
    expect(findUnique).toHaveBeenCalledWith({ where: { tokenHash: createHash('sha256').update(token).digest('hex') }, include: { user: true } });
  });

  it('keeps viewer sessions read-only', async () => {
    const user = { id: 'viewer-1', name: 'Viewer', email: 'viewer@example.test', role: 'VIEWER', isActive: true };
    const reflector = { getAllAndOverride: vi.fn().mockReturnValue(false) } as unknown as Reflector;
    const guard = new AuthGuard(reflector, { authSession: { findUnique: vi.fn().mockResolvedValue({ id: 's1', revokedAt: null, expiresAt: new Date(Date.now() + 60_000), user }) } } as never);
    await expect(guard.canActivate(context('smartwms_session=valid', 'POST'))).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('allows viewers to use explicitly read-only POST endpoints', async () => {
    const user = { id: 'viewer-1', name: 'Viewer', email: 'viewer@example.test', role: 'VIEWER', isActive: true };
    const reflector = {
      getAllAndOverride: vi.fn((key: string) => key === READ_ONLY_POST_KEY ? true : false),
    } as unknown as Reflector;
    const guard = new AuthGuard(reflector, {
      authSession: {
        findUnique: vi.fn().mockResolvedValue({
          id: 's1',
          revokedAt: null,
          expiresAt: new Date(Date.now() + 60_000),
          user,
        }),
      },
    } as never);

    await expect(guard.canActivate(context('smartwms_session=valid', 'POST'))).resolves.toBe(true);
  });

  it('rejects cross-origin cookie mutation attempts', async () => {
    const user = { id: 'operator-1', name: 'Operator', email: 'operator@example.test', role: 'OPERATOR', isActive: true };
    const reflector = { getAllAndOverride: vi.fn().mockReturnValue(false) } as unknown as Reflector;
    const guard = new AuthGuard(reflector, { authSession: { findUnique: vi.fn().mockResolvedValue({ id: 's1', revokedAt: null, expiresAt: new Date(Date.now() + 60_000), user }) } } as never);
    const ctx = context('smartwms_session=valid', 'POST') as any;
    ctx.switchToHttp().getRequest().headers.origin = 'https://untrusted.example';
    await expect(guard.canActivate(ctx)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('allows an authorized role for an operation', async () => {
    const user = { id: 'manager-1', name: 'Manager', email: 'manager@example.test', role: 'MANAGER', isActive: true };
    const reflector = { getAllAndOverride: vi.fn((key: string) => key === ROLES_KEY ? ['ADMIN', 'MANAGER'] : false) } as unknown as Reflector;
    const guard = new AuthGuard(reflector, { authSession: { findUnique: vi.fn().mockResolvedValue({ id: 's1', revokedAt: null, expiresAt: new Date(Date.now() + 60_000), user }) } } as never);
    await expect(guard.canActivate(context('smartwms_session=valid', 'POST'))).resolves.toBe(true);
  });

  it.each(['ADMIN', 'MANAGER', 'SUPERVISOR', 'OPERATOR', 'VIEWER'])(
    'allows authenticated %s access to routes without role metadata',
    async (role) => {
      const user = { id: `${role.toLowerCase()}-1`, name: role, email: `${role.toLowerCase()}@example.test`, role, isActive: true };
      const reflector = { getAllAndOverride: vi.fn().mockReturnValue(false) } as unknown as Reflector;
      const guard = new AuthGuard(reflector, {
        authSession: {
          findUnique: vi.fn().mockResolvedValue({
            id: `session-${role}`,
            revokedAt: null,
            expiresAt: new Date(Date.now() + 60_000),
            user,
          }),
        },
      } as never);

      await expect(guard.canActivate(context(`smartwms_session=${role}`, 'GET'))).resolves.toBe(true);
    },
  );

  it('rejects a role that is not authorized for an operation', async () => {
    const user = { id: 'operator-1', name: 'Operator', email: 'operator@example.test', role: 'OPERATOR', isActive: true };
    const reflector = { getAllAndOverride: vi.fn((key: string) => key === ROLES_KEY ? ['ADMIN', 'MANAGER'] : false) } as unknown as Reflector;
    const guard = new AuthGuard(reflector, { authSession: { findUnique: vi.fn().mockResolvedValue({ id: 's1', revokedAt: null, expiresAt: new Date(Date.now() + 60_000), user }) } } as never);
    await expect(guard.canActivate(context('smartwms_session=valid', 'POST'))).rejects.toBeInstanceOf(ForbiddenException);
  });

  const roleMatrix = (['ADMIN', 'MANAGER', 'SUPERVISOR', 'OPERATOR', 'VIEWER'] as const).flatMap((role) => [
    { role, route: 'admin-only', allowed: ['ADMIN'], method: 'POST', expected: role === 'ADMIN' },
    { role, route: 'operational-write', allowed: ['ADMIN', 'MANAGER', 'SUPERVISOR', 'OPERATOR'], method: 'POST', expected: role !== 'VIEWER' },
    { role, route: 'read-only', allowed: undefined, method: 'GET', expected: true },
  ]);

  it.each(roleMatrix)('enforces $role against $route route policy', async ({ role, allowed, method, expected }) => {
    const user = { id: `${role.toLowerCase()}-matrix`, name: role, email: `${role.toLowerCase()}@example.test`, role, isActive: true };
    const reflector = {
      getAllAndOverride: vi.fn((key: string) => key === ROLES_KEY ? allowed : false),
    } as unknown as Reflector;
    const guard = new AuthGuard(reflector, {
      authSession: {
        findUnique: vi.fn().mockResolvedValue({
          id: `session-${role}`,
          revokedAt: null,
          expiresAt: new Date(Date.now() + 60_000),
          user,
        }),
      },
    } as never);
    const result = guard.canActivate(context(`smartwms_session=${role}`, method));
    if (expected) await expect(result).resolves.toBe(true);
    else await expect(result).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('rejects expired and revoked sessions', async () => {
    const user = { id: 'u1', name: 'User', email: 'u@example.test', role: 'OPERATOR', isActive: true };
    const reflector = { getAllAndOverride: vi.fn().mockReturnValue(false) } as unknown as Reflector;
    const findUnique = vi.fn()
      .mockResolvedValueOnce({ id: 'expired', revokedAt: null, expiresAt: new Date(Date.now() - 1_000), user })
      .mockResolvedValueOnce({ id: 'revoked', revokedAt: new Date(), expiresAt: new Date(Date.now() + 60_000), user });
    const guard = new AuthGuard(reflector, { authSession: { findUnique } } as never);
    await expect(guard.canActivate(context('smartwms_session=expired'))).rejects.toBeInstanceOf(UnauthorizedException);
    await expect(guard.canActivate(context('smartwms_session=revoked'))).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('rejects disabled users', async () => {
    const user = { id: 'u1', name: 'Disabled', email: 'disabled@example.test', role: 'OPERATOR', isActive: false };
    const reflector = { getAllAndOverride: vi.fn().mockReturnValue(false) } as unknown as Reflector;
    const guard = new AuthGuard(reflector, { authSession: { findUnique: vi.fn().mockResolvedValue({ id: 's1', revokedAt: null, expiresAt: new Date(Date.now() + 60_000), user }) } } as never);
    await expect(guard.canActivate(context('smartwms_session=valid'))).rejects.toBeInstanceOf(UnauthorizedException);
  });
});
