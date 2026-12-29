import { describe, expect, it, vi } from 'vitest';
import { AuthController } from './auth.controller.js';
import { ThrottlerGuard } from '@nestjs/throttler';
import { AuthModule } from './auth.module.js';
import { APP_GUARD } from '@nestjs/core';
import { BadRequestException } from '@nestjs/common';

describe('AuthController throttling', () => {
  it('keeps the dedicated login limits on login endpoints, not session verification', () => {
    expect(Reflect.getMetadata('THROTTLER:LIMITdefault', AuthController.prototype.login)).toBeDefined();
    expect(Reflect.getMetadata('THROTTLER:TTLdefault', AuthController.prototype.login)).toBeDefined();
    expect(Reflect.getMetadata('THROTTLER:LIMITdefault', AuthController.prototype.mobileLogin)).toBeDefined();
    expect(Reflect.getMetadata('THROTTLER:LIMITdefault', AuthController.prototype.me)).toBeUndefined();
  });

  it('does not install a second auth-wide throttler', () => {
    const providers = Reflect.getMetadata('providers', AuthModule) ?? [];
    expect(providers).not.toContainEqual(expect.objectContaining({ provide: APP_GUARD, useClass: ThrottlerGuard }));
  });
});

describe('AuthController login validation', () => {
  it('returns 400 for malformed login payloads before calling the service', async () => {
    const login = vi.fn();
    const controller = new AuthController({ login } as never);
    await expect(controller.login({ identifier: 42, password: 'x' } as never, { ip: '127.0.0.1' } as never, { setHeader: vi.fn() } as never))
      .rejects.toBeInstanceOf(BadRequestException);
    expect(login).not.toHaveBeenCalled();
  });

  it('sets an HttpOnly same-site session cookie without returning the token', async () => {
    const expiresAt = new Date(Date.now() + 60_000);
    const auth = { login: vi.fn().mockResolvedValue({ token: 'opaque-test-token', expiresAt, user: { id: 'u1', name: 'User', email: 'user@example.test', role: 'OPERATOR' } }) };
    const setHeader = vi.fn();
    const controller = new AuthController(auth as never);
    const result = await controller.login({ identifier: 'user@example.test', password: 'test-password' }, { ip: '127.0.0.1' } as never, { setHeader } as never);
    expect(result).not.toHaveProperty('token');
    expect(setHeader).toHaveBeenCalledWith('Set-Cookie', expect.stringContaining('HttpOnly; SameSite=Lax; Path=/; Max-Age='));
    expect(setHeader.mock.calls[0][1]).not.toContain('Secure');
  });
});

describe('AuthController logout cookie', () => {
  it('revokes the session and clears the cookie securely in production', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    try {
      const logout = vi.fn().mockResolvedValue(undefined);
      const setHeader = vi.fn();
      const controller = new AuthController({ logout } as never);
      await expect(controller.logout({ user: { sessionId: 's1' } } as never, { setHeader } as never)).resolves.toEqual({ success: true });
      expect(logout).toHaveBeenCalledWith('s1');
      expect(setHeader).toHaveBeenCalledWith('Set-Cookie', 'smartwms_session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0; Secure');
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
