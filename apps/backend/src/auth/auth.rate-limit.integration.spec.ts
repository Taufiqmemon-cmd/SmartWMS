import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createHash, createHmac, randomBytes, scrypt as scryptCallback } from 'node:crypto';
import { promisify } from 'node:util';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { ThrottlerModule } from '@nestjs/throttler';
import request from 'supertest';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { SettingsService } from '../settings/settings.service.js';

const scrypt = promisify(scryptCallback);
const testDatabaseUrl = process.env.TEST_DATABASE_URL;
let safeTestDatabase = false;
if (testDatabaseUrl) {
  try {
    const url = new URL(testDatabaseUrl);
    const databaseName = decodeURIComponent(url.pathname.slice(1));
    safeTestDatabase =
      ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) &&
      /test|integration/i.test(databaseName);
  } catch {
    safeTestDatabase = false;
  }
  if (!safeTestDatabase) {
    throw new Error('TEST_DATABASE_URL must target a local database with test or integration in its name');
  }
}

const databaseDescribe = safeTestDatabase ? describe : describe.skip;

databaseDescribe('AuthService shared PostgreSQL rate limiter', () => {
  let prisma: PrismaService;
  let auth: AuthService;
  let app: NestExpressApplication;
  const identifier = `limit-${Date.now()}@example.test`;
  const ip = '127.0.0.1';
  const rateLimitSecret = 'isolated-test-hmac-key-only';
  const identityKey = createHmac('sha256', rateLimitSecret).update(`login-identity\0${identifier}`).digest('hex');
  const ipKey = createHmac('sha256', rateLimitSecret).update(`login-ip\0${ip}`).digest('hex');
  const originalDatabaseUrl = process.env.DATABASE_URL;
  const originalRateLimitSecret = process.env.AUTH_RATE_LIMIT_HMAC_KEY;

  beforeAll(async () => {
    process.env.DATABASE_URL = testDatabaseUrl;
    process.env.AUTH_RATE_LIMIT_HMAC_KEY = rateLimitSecret;
    prisma = new PrismaService();
    await prisma.$connect();
    auth = new AuthService(prisma, new SettingsService(prisma));
    const moduleRef = await Test.createTestingModule({
      imports: [ThrottlerModule.forRoot([{ ttl: 60_000, limit: 10 }])],
      controllers: [AuthController],
      providers: [AuthService, SettingsService, { provide: PrismaService, useValue: prisma }],
    }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>();
    app.set('trust proxy', 1);
    await app.init();
  });

  afterEach(async () => {
    await prisma.authRateLimitBucket.deleteMany({ where: { key: { in: [identityKey, ipKey] } } });
  });

  afterAll(async () => {
    if (app) await app.close();
    if (prisma) await prisma.$disconnect();
    if (originalDatabaseUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = originalDatabaseUrl;
    if (originalRateLimitSecret === undefined) delete process.env.AUTH_RATE_LIMIT_HMAC_KEY;
    else process.env.AUTH_RATE_LIMIT_HMAC_KEY = originalRateLimitSecret;
  });

  it('enforces a shared per-identifier limit across concurrent login requests', async () => {
    const results = await Promise.allSettled(
      Array.from({ length: 6 }, () => auth.login(identifier, 'not-a-valid-password', ip)),
    );
    const rejected = results.filter((result) => result.status === 'rejected');

    expect(rejected.filter((result) => result.reason?.getStatus?.() === 429)).toHaveLength(1);
    expect(rejected.filter((result) => result.reason?.getStatus?.() === 401)).toHaveLength(5);
    const buckets = await prisma.authRateLimitBucket.findMany({
      where: { key: { in: [identityKey, ipKey] } },
      select: { attempts: true },
    });
    expect(buckets).toHaveLength(2);
    expect(buckets.every((bucket) => bucket.attempts === 6)).toBe(true);
  });

  it('authenticates a synthetic account and issues a secure session cookie through the login route', async () => {
    const loginIdentifier = `login-${randomBytes(12).toString('hex')}@example.test`;
    const username = `login-${randomBytes(8).toString('hex')}`;
    const password = randomBytes(32).toString('base64url');
    const ip = '198.51.100.44';
    const salt = randomBytes(16).toString('base64url');
    const passwordHash = await scrypt(password, salt, 64) as Buffer;
    const user = await prisma.user.create({
      data: {
        name: 'Isolated Login Test',
        username,
        email: loginIdentifier,
        passwordHash: `$scrypt$${salt}$${passwordHash.toString('base64url')}`,
        role: 'OPERATOR',
      },
    });
    const loginIdentityKey = createHmac('sha256', rateLimitSecret).update(`login-identity\0${loginIdentifier}`).digest('hex');
    const loginIpKey = createHmac('sha256', rateLimitSecret).update(`login-ip\0${ip}`).digest('hex');

    try {
      const response = await request(app.getHttpServer())
        .post('/auth/login')
        .set('X-Forwarded-For', ip)
        .send({ identifier: loginIdentifier, password })
        .expect(200);
      const setCookie = response.headers['set-cookie'];
      const cookies = Array.isArray(setCookie) ? setCookie : setCookie ? [setCookie] : [];
      const cookie = cookies.find((value) => value.startsWith('smartwms_session='));
      expect(response.body.user).toMatchObject({ id: user.id, username, email: loginIdentifier, role: 'OPERATOR' });
      expect(response.body).not.toHaveProperty('token');
      expect(cookie).toContain('HttpOnly');
      expect(cookie).toContain('SameSite=Lax');
      const token = cookie?.match(/^smartwms_session=([^;]+)/)?.[1];
      expect(token).toBeTruthy();
      const session = await prisma.authSession.findFirst({ where: { userId: user.id } });
      expect(session?.tokenHash).toBe(createHash('sha256').update(token ?? '').digest('hex'));
    } finally {
      await prisma.authSession.deleteMany({ where: { userId: user.id } });
      await prisma.user.delete({ where: { id: user.id } });
      await prisma.authRateLimitBucket.deleteMany({ where: { key: { in: [loginIdentityKey, loginIpKey] } } });
    }
  });
});
