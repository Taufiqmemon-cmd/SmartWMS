import { Injectable, UnauthorizedException, HttpException, BadRequestException, ConflictException, ServiceUnavailableException, InternalServerErrorException, Logger } from '@nestjs/common';
import { createHash, createHmac, randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { PrismaService } from '../prisma/prisma.service.js';
import { Prisma } from '../generated/prisma/client.js';
import { getAdminBootstrapToken } from '../common/env.validation.js';
import { SettingsService } from '../settings/settings.service.js';
const scrypt = promisify(scryptCallback);
const developmentRateLimitKey = randomBytes(32);

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);
  private lastRateLimitCleanupAt = 0;
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
  ) {}
  async login(identifier: string, password: string, ip: string) {
    try {
      const now = Date.now();
      const normalizedIdentifier = identifier.trim().toLowerCase();
      const identityKey = this.rateLimitKey('login-identity', normalizedIdentifier);
      await this.consumeLoginRateLimit(identityKey, ip, now);
      const user = await this.prisma.user.findFirst({ where: { OR: [{ email: normalizedIdentifier }, { username: normalizedIdentifier }] } });
      if (!user || !user.isActive || !(await this.verifyPassword(password, user.passwordHash))) {
        this.logger.warn(`Authentication failed for identifier from ${ip}`);
        throw new UnauthorizedException('Email or password is incorrect');
      }
      await this.prisma.authRateLimitBucket.deleteMany({ where: { key: identityKey } });
      const { sessionTimeoutMinutes: timeout } = await this.settings.getSettings();
      const token = randomBytes(32).toString('base64url'); const expiresAt = new Date(now + timeout * 60 * 1000);
      await this.prisma.authSession.create({ data: { userId: user.id, tokenHash: createHash('sha256').update(token).digest('hex'), expiresAt } });
      this.logger.log(`Authentication succeeded for user ${user.id}`);
      return { token, expiresAt, user: { id: user.id, name: user.name, username: user.username, email: user.email, role: user.role } };
    } catch (error) {
      if (error instanceof HttpException) throw error;
      if (this.isDependencyFailure(error)) {
        this.logger.error('Login dependency unavailable (database connection or schema check failed)');
        throw new ServiceUnavailableException('Sign-in is temporarily unavailable. Please try again later.');
      }
      this.logger.error('Unexpected login failure');
      throw new InternalServerErrorException('Unable to sign in right now. Please try again later.');
    }
  }
  async bootstrap(token: string | undefined, name: string, username: string, email: string, password: string, ip = 'unknown') {
    await this.consumeBootstrapRateLimit(ip, Date.now());
    const expected = getAdminBootstrapToken();
    if (!expected) throw new ServiceUnavailableException('Administrator setup is not configured. Set ADMIN_BOOTSTRAP_TOKEN to a random value of at least 32 characters, then restart the API.');
    if (!token || !this.equal(token, expected)) throw new UnauthorizedException('Bootstrap token is invalid');
    if (password.length < 12) throw new BadRequestException('Password must be at least 12 characters');
    if (!/^[a-zA-Z0-9._-]{3,32}$/.test(username)) throw new BadRequestException('Username must be 3-32 characters and use letters, numbers, dot, underscore, or hyphen');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new BadRequestException('A valid email address is required');
    const salt = randomBytes(16).toString('base64url'); const hash = await scrypt(password, salt, 64) as Buffer;
    try {
      const user = await this.prisma.$transaction(async (tx) => {
        const adminCount = await tx.user.count({ where: { role: 'ADMIN' } });
        if (adminCount > 0) throw new ConflictException('An administrator already exists');
        return tx.user.create({
          data: {
            name: name.trim(),
            username: username.toLowerCase(),
            email: email.toLowerCase(),
            passwordHash: `$scrypt$${salt}$${hash.toString('base64url')}`,
            role: 'ADMIN',
          },
        });
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
      return { id: user.id, name: user.name, username: user.username, email: user.email, role: user.role };
    } catch (error) {
      if (error instanceof ConflictException) throw error;
      const code = typeof error === 'object' && error !== null && 'code' in error
        ? (error as { code?: string }).code
        : undefined;
      if (code === 'P2002') throw new ConflictException('An account with this email or username already exists');
      if (code === 'P2034') throw new ConflictException('Administrator setup was completed concurrently. Refresh and sign in.');
      throw error;
    }
  }
  async createUser(input: { name: string; username: string; email: string; password: string; role: string }) {
    if (!input.name.trim() || input.name.trim().length > 100) throw new BadRequestException('Name must be between 1 and 100 characters');
    if (!/^[a-zA-Z0-9._-]{3,32}$/.test(input.username)) throw new BadRequestException('Username must be 3-32 characters and use letters, numbers, dot, underscore, or hyphen');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.email)) throw new BadRequestException('A valid email address is required');
    if (input.password.length < 12 || input.password.length > 1024) throw new BadRequestException('Password must be between 12 and 1024 characters');
    if (!['ADMIN', 'MANAGER', 'SUPERVISOR', 'OPERATOR', 'VIEWER'].includes(input.role)) throw new BadRequestException('Role is invalid');

    const salt = randomBytes(16).toString('base64url');
    const hash = await scrypt(input.password, salt, 64) as Buffer;
    try {
      return await this.prisma.user.create({
        data: {
          name: input.name.trim(),
          username: input.username.toLowerCase(),
          email: input.email.trim().toLowerCase(),
          passwordHash: `$scrypt$${salt}$${hash.toString('base64url')}`,
          role: input.role as 'ADMIN' | 'MANAGER' | 'SUPERVISOR' | 'OPERATOR' | 'VIEWER',
        },
        select: { id: true, name: true, username: true, email: true, role: true, isActive: true, createdAt: true },
      });
    } catch (error) {
      if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002') {
        throw new ConflictException('An account with this email or username already exists');
      }
      throw error;
    }
  }
  async changePassword(userId: string, currentSessionId: string, currentPassword: string, newPassword: string) {
    if (newPassword.length < 12 || newPassword.length > 1024) {
      throw new BadRequestException('New password must be between 12 and 1024 characters');
    }
    if (currentPassword === newPassword) throw new BadRequestException('New password must differ from the current password');
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { passwordHash: true } });
    if (!user || !(await this.verifyPassword(currentPassword, user.passwordHash))) {
      throw new UnauthorizedException('Current password is incorrect');
    }
    const salt = randomBytes(16).toString('base64url');
    const hash = await scrypt(newPassword, salt, 64) as Buffer;
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: userId },
        data: { passwordHash: `$scrypt$${salt}$${hash.toString('base64url')}` },
      });
      await tx.authSession.updateMany({
        where: { userId, revokedAt: null, id: { not: currentSessionId } },
        data: { revokedAt: new Date() },
      });
    });
    return { success: true };
  }
  async logout(sessionId: string) { await this.prisma.authSession.update({ where: { id: sessionId }, data: { revokedAt: new Date() } }); }
  private rateLimitKey(scope: string, value: string): string {
    const secret = process.env.AUTH_RATE_LIMIT_HMAC_KEY ?? developmentRateLimitKey;
    return createHmac('sha256', secret).update(`${scope}\0${value}`).digest('hex');
  }
  private isDependencyFailure(error: unknown): boolean {
    if (!error || typeof error !== 'object') return false;
    const value = error as { code?: unknown; name?: unknown; message?: unknown; cause?: unknown };
    const code = typeof value.code === 'string' ? value.code : '';
    const name = typeof value.name === 'string' ? value.name : '';
    if (/^(P1000|P1001|P1002|P1003|P1017|P2021|P2022|P2037)$/.test(code)) return true;
    const message = typeof value.message === 'string' ? value.message : '';
    if (/PrismaClientInitializationError|PrismaClientKnownRequestError/.test(name) && /P1001|P1002|P1017|P2021|P2022/.test(message)) return true;
    return value.cause !== undefined && this.isDependencyFailure(value.cause);
  }
  private async consumeLoginRateLimit(identityKey: string, ip: string, now: number): Promise<void> {
    const ipKey = this.rateLimitKey('login-ip', ip);
    const cutoff = new Date(now - 15 * 60 * 1000);
    const attempts = await this.prisma.$transaction(async (tx) => {
      const identityAttempts = await this.incrementRateLimitBucket(tx, identityKey, now, cutoff);
      const ipAttempts = await this.incrementRateLimitBucket(tx, ipKey, now, cutoff);
      return { identityAttempts, ipAttempts };
    });
    this.cleanupExpiredRateLimitBuckets(now);
    if (attempts.identityAttempts > 5 || attempts.ipAttempts > 30) {
      throw new HttpException('Too many login attempts. Try again in 15 minutes.', 429);
    }
  }
  private async consumeBootstrapRateLimit(ip: string, now: number): Promise<void> {
    const key = this.rateLimitKey('bootstrap-ip', ip);
    const attempts = await this.prisma.$transaction((tx) =>
      this.incrementRateLimitBucket(tx, key, now, new Date(now - 15 * 60 * 1000)),
    );
    this.cleanupExpiredRateLimitBuckets(now);
    if (attempts > 5) throw new HttpException('Too many administrator setup attempts. Try again in 15 minutes.', 429);
  }
  private async incrementRateLimitBucket(
    tx: Prisma.TransactionClient,
    key: string,
    now: number,
    cutoff: Date,
  ): Promise<number> {
    const timestamp = new Date(now);
    const rows = await tx.$queryRaw<Array<{ attempts: number }>>(Prisma.sql`
      INSERT INTO "AuthRateLimitBucket" ("key", "windowStartedAt", "attempts", "updatedAt")
      VALUES (${key}, ${timestamp}, 1, ${timestamp})
      ON CONFLICT ("key") DO UPDATE SET
        "attempts" = CASE
          WHEN "AuthRateLimitBucket"."windowStartedAt" <= ${cutoff} THEN 1
          ELSE "AuthRateLimitBucket"."attempts" + 1
        END,
        "windowStartedAt" = CASE
          WHEN "AuthRateLimitBucket"."windowStartedAt" <= ${cutoff} THEN ${timestamp}
          ELSE "AuthRateLimitBucket"."windowStartedAt"
        END,
        "updatedAt" = ${timestamp}
      RETURNING "attempts"
    `);
    return rows[0].attempts;
  }
  private cleanupExpiredRateLimitBuckets(now: number): void {
    if (now - this.lastRateLimitCleanupAt < 60_000) return;
    this.lastRateLimitCleanupAt = now;
    void this.prisma.authRateLimitBucket
      .deleteMany({ where: { windowStartedAt: { lt: new Date(now - 24 * 60 * 60 * 1000) } } })
      .catch((error: unknown) => {
        const message = error instanceof Error ? error.message : 'Unknown cleanup error';
        this.logger.warn(`Unable to clean expired authentication rate-limit buckets: ${message}`);
      });
  }
  private async verifyPassword(password: string, stored: string) {
    const parts = stored.split('$'); if (parts.length !== 4 || parts[1] !== 'scrypt') return false;
    try { const expected = Buffer.from(parts[3], 'base64url'); const actual = await scrypt(password, parts[2], expected.length) as Buffer; return expected.length === actual.length && timingSafeEqual(expected, actual); } catch { return false; }
  }
  private equal(a: string, b: string) { const x = Buffer.from(a); const y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y); }
}
