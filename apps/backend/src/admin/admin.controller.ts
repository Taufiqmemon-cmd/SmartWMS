import { BadRequestException, Body, Controller, ForbiddenException, Get, HttpException, Logger, NotFoundException, Patch, Post, Query, Req, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import type { Request } from 'express';
import { PrismaService } from '../prisma/prisma.service.js';
import { Roles } from '../auth/roles.decorator.js';
import { SettingsService } from '../settings/settings.service.js';
import { AuthService } from '../auth/auth.service.js';
import { ProfileService } from '../profile/profile.service.js';
import { createHmac, timingSafeEqual } from 'node:crypto';

type SessionRequest = Request & { user: { id: string; role: string; sessionId: string } };
const roles = ['ADMIN', 'MANAGER', 'SUPERVISOR', 'OPERATOR', 'VIEWER'] as const;

@Controller('admin')
export class AdminController {
  private readonly logger = new Logger(AdminController.name);
  private readonly verifiedSessionIds = new Set<string>();
  private readonly pinFailures = new Map<string, { count: number; lockedUntil: number }>();
  constructor(
    private readonly prisma: PrismaService,
    private readonly settingsService: SettingsService,
    private readonly auth: AuthService,
    private readonly profiles: ProfileService,
  ) {}

  @Get('overview') @Roles('ADMIN')
  async overview(@Req() request: SessionRequest) {
    this.requireAdmin(request);
    this.requirePin(request);
    const [totalUsers, activeUsers, warehouses, products, inventory, suppliers, purchaseOrders, salesOrders, activeSessions] = await Promise.all([
      this.prisma.user.count(), this.prisma.user.count({ where: { isActive: true } }),
      this.prisma.warehouse.count(), this.prisma.product.count(), this.prisma.inventory.count(),
      this.prisma.supplier.count(), this.prisma.purchaseOrder.count(), this.prisma.salesOrder.count(),
      this.prisma.authSession.count({ where: { revokedAt: null, expiresAt: { gt: new Date() } } }),
    ]);
    const databaseStatus = await this.prisma.$queryRaw<Array<{ ok: number }>>`SELECT 1 AS ok`;
    return {
      totalUsers,
      activeUsers,
      inactiveUsers: totalUsers - activeUsers,
      warehouses,
      products,
      suppliers,
      totalOrders: purchaseOrders + salesOrders,
      activeSessions,
      inventoryRecords: inventory,
      systemStatus: { api: 'operational', database: databaseStatus[0]?.ok === 1 ? 'operational' : 'degraded' },
      auditLogAvailable: false,
    };
  }

  @Get('users') @Roles('ADMIN')
  async users(
    @Req() request: SessionRequest,
    @Query('search') searchValue?: string,
    @Query('role') roleValue?: string,
    @Query('status') statusValue?: string,
    @Query('page') pageValue?: string,
    @Query('pageSize') pageSizeValue?: string,
  ) {
    this.requireAdmin(request);
    const page = Math.max(1, Number.parseInt(pageValue ?? '1', 10) || 1);
    const pageSize = Math.min(100, Math.max(1, Number.parseInt(pageSizeValue ?? '20', 10) || 20));
    const term = searchValue?.trim();
    if (roleValue && !roles.includes(roleValue as (typeof roles)[number])) throw new BadRequestException('Role filter is invalid');
    if (statusValue && !['active', 'inactive'].includes(statusValue)) throw new BadRequestException('Status filter is invalid');
    const where = {
      ...(roleValue ? { role: roleValue as (typeof roles)[number] } : {}),
      ...(statusValue ? { isActive: statusValue === 'active' } : {}),
      ...(term ? { OR: [
        { name: { contains: term, mode: 'insensitive' as const } },
        { username: { contains: term, mode: 'insensitive' as const } },
        { email: { contains: term, mode: 'insensitive' as const } },
      ] } : {}),
    };
    const [data, total] = await Promise.all([
      this.prisma.user.findMany({
        where,
        select: {
          id: true, name: true, username: true, email: true, role: true, isActive: true, createdAt: true,
          sessions: { orderBy: { createdAt: 'desc' }, take: 1, select: { createdAt: true } },
        },
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.prisma.user.count({ where }),
    ]);
    return {
      data: data.map(({ sessions, ...user }) => ({ ...user, lastLoginAt: sessions[0]?.createdAt ?? null })),
      total, page, pageSize, pageCount: Math.ceil(total / pageSize),
    };
  }

  @Post('users') @Roles('ADMIN')
  async createUser(@Req() request: SessionRequest, @Body() body: unknown) {
    this.requireAdmin(request);
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new BadRequestException('Request body must be an object');
    const data = body as Record<string, unknown>;
    if (
      typeof data.name !== 'string' || typeof data.username !== 'string' ||
      typeof data.email !== 'string' || typeof data.password !== 'string' ||
      typeof data.role !== 'string'
    ) {
      throw new BadRequestException('Name, username, email, password, and role are required');
    }
    return this.auth.createUser({
      name: data.name,
      username: data.username,
      email: data.email,
      password: data.password,
      role: data.role,
    });
  }

  @Patch('users/:id') @Roles('ADMIN')
  async updateUser(@Req() request: SessionRequest, @Body() body: unknown) {
    this.requireAdmin(request);
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new BadRequestException('Request body must be an object');
    const data = body as Record<string, unknown>;
    const update: { role?: (typeof roles)[number]; isActive?: boolean; name?: string; username?: string; email?: string } = {};
    if ('role' in data) {
      if (typeof data.role !== 'string' || !roles.includes(data.role as (typeof roles)[number])) throw new BadRequestException('Role is invalid');
      update.role = data.role as (typeof roles)[number];
    }
    if ('isActive' in data) {
      if (typeof data.isActive !== 'boolean') throw new BadRequestException('isActive must be true or false');
      update.isActive = data.isActive;
    }
    if ('name' in data) {
      if (typeof data.name !== 'string' || !data.name.trim() || data.name.trim().length > 100) throw new BadRequestException('Name must be between 1 and 100 characters');
      update.name = data.name.trim();
    }
    if ('username' in data) {
      if (typeof data.username !== 'string' || !/^[a-zA-Z0-9._-]{3,32}$/.test(data.username.trim())) throw new BadRequestException('Username must be 3-32 letters, numbers, dots, underscores, or hyphens');
      update.username = data.username.trim().toLowerCase();
    }
    if ('email' in data) {
      if (typeof data.email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email.trim()) || data.email.trim().length > 254) throw new BadRequestException('A valid email address is required');
      update.email = data.email.trim().toLowerCase();
    }
    if (!Object.keys(update).length) throw new BadRequestException('Provide a role or active status to update');
    const targetId = Array.isArray(request.params.id) ? request.params.id[0] : request.params.id;
    if (!targetId) throw new BadRequestException('User id is required');
    const target = await this.prisma.user.findUnique({ where: { id: targetId } });
    if (!target) throw new NotFoundException('User not found');
    if (target.id === request.user.id && (update.isActive === false || (update.role && update.role !== 'ADMIN'))) throw new BadRequestException('You cannot deactivate yourself or remove your own administrator role');
    if (target.role === 'ADMIN' && target.isActive && (update.isActive === false || (update.role && update.role !== 'ADMIN'))) {
      const admins = await this.prisma.user.count({ where: { role: 'ADMIN', isActive: true } });
      if (admins <= 1) throw new BadRequestException('The last active administrator cannot be deactivated or demoted');
    }
    try {
      return await this.prisma.$transaction(async (tx) => {
      const user = await tx.user.update({ where: { id: target.id }, data: update, select: { id: true, name: true, username: true, email: true, role: true, isActive: true, createdAt: true } });
      if (update.isActive === false) await tx.authSession.updateMany({ where: { userId: target.id, revokedAt: null }, data: { revokedAt: new Date() } });
      this.logger.log(`Administrator ${request.user.id} updated user ${target.id}`);
      return user;
      });
    } catch (error) {
      if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002') {
        throw new BadRequestException('That email address or username is already in use');
      }
      throw error;
    }
  }

  @Get('users/:id/profile') @Roles('ADMIN')
  async userProfile(@Req() request: SessionRequest) {
    this.requireAdmin(request);
    const targetId = Array.isArray(request.params.id) ? request.params.id[0] : request.params.id;
    if (!targetId) throw new BadRequestException('User id is required');
    return this.profiles.getProfile(targetId);
  }

  @Get('users/:id/sessions') @Roles('ADMIN')
  async userSessions(@Req() request: SessionRequest) {
    this.requireAdmin(request);
    const targetId = Array.isArray(request.params.id) ? request.params.id[0] : request.params.id;
    if (!targetId) throw new BadRequestException('User id is required');
    return this.prisma.authSession.findMany({
      where: { userId: targetId, revokedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { createdAt: 'desc' },
      select: { id: true, createdAt: true, expiresAt: true },
    });
  }

  @Post('users/:id/sessions/:sessionId/revoke') @Roles('ADMIN')
  async revokeUserSession(@Req() request: SessionRequest) {
    this.requireAdmin(request);
    const userId = Array.isArray(request.params.id) ? request.params.id[0] : request.params.id;
    const sessionId = Array.isArray(request.params.sessionId) ? request.params.sessionId[0] : request.params.sessionId;
    if (!userId || !sessionId) throw new BadRequestException('User and session IDs are required');
    const result = await this.prisma.authSession.updateMany({
      where: { id: sessionId, userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    if (!result.count) throw new NotFoundException('Active user session not found');
    this.logger.log(`Administrator ${request.user.id} revoked a session for user ${userId}`);
    return { success: true };
  }

  @Get('security') @Roles('ADMIN')
  async security(@Req() request: SessionRequest) {
    this.requireAdmin(request);
    this.requirePin(request);
    const recentSessions = await this.prisma.authSession.findMany({
      where: { createdAt: { gte: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000) } },
      orderBy: { createdAt: 'desc' },
      take: 20,
      select: {
        createdAt: true, expiresAt: true, revokedAt: true,
        user: { select: { id: true, name: true, username: true, role: true, isActive: true } },
      },
    });
    return {
      activeSessions: await this.prisma.authSession.count({
        where: { revokedAt: null, expiresAt: { gt: new Date() } },
      }),
      loginRateLimiting: 'enabled',
      recentSessions,
      auditLogAvailable: false,
    };
  }

  @Get('settings') @Roles('ADMIN')
  async settings(@Req() request: SessionRequest) {
    this.requireAdmin(request);
    return this.settingsService.getSettings();
  }

  @Patch('settings') @Roles('ADMIN')
  async saveSettings(@Req() request: SessionRequest, @Body() body: unknown) {
    this.requireAdmin(request);
    return this.settingsService.updateSettings(request.user.id, body);
  }

  @Get('pin/status') @Roles('ADMIN')
  pinStatus(@Req() request: SessionRequest) {
    this.requireAdmin(request);
    const configured = process.env.ADMIN_ACCESS_PIN;
    if (!configured || !/^\d{4}$/.test(configured)) {
      return { configured: false, verified: false, message: 'Administrator PIN is not configured correctly.' };
    }
    return { configured: true, verified: this.verifiedSessionIds.has(request.user.sessionId) };
  }

  @Post('pin/verify') @Roles('ADMIN')
  async verifyPin(@Req() request: SessionRequest, @Body() body: unknown) {
    this.requireAdmin(request);
    const configured = process.env.ADMIN_ACCESS_PIN;
    if (!configured || !/^\d{4}$/.test(configured)) {
      throw new ServiceUnavailableException('Administrator PIN configuration is unavailable.');
    }
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      throw new BadRequestException('PIN is required');
    }
    const pin = (body as Record<string, unknown>).pin;
    if (typeof pin !== 'string' || !/^\d{4}$/.test(pin)) {
      throw new BadRequestException('Enter a four-digit PIN');
    }
    const key = createHmac('sha256', 'smartwms-admin-pin-rate-limit')
      .update(`${request.user.id}:${request.user.sessionId}`)
      .digest('hex');
    const now = Date.now();
    const failure = this.pinFailures.get(key);
    if (failure && failure.lockedUntil > now) {
      throw new HttpException('Too many incorrect attempts. Try again later.', 429);
    }
    if (failure && failure.lockedUntil <= now) this.pinFailures.delete(key);
    const expected = Buffer.from(configured);
    const actual = Buffer.from(pin);
    const valid = actual.length === expected.length && timingSafeEqual(actual, expected);
    if (!valid) {
      const current = this.pinFailures.get(key);
      const count = (current?.count ?? 0) + 1;
      this.pinFailures.set(key, {
        count,
        lockedUntil: count >= 5 ? now + 15 * 60 * 1000 : 0,
      });
      this.logger.warn(`Incorrect administrator PIN attempt for user ${request.user.id}`);
      throw new UnauthorizedException('Incorrect PIN');
    }
    this.pinFailures.delete(key);
    this.verifiedSessionIds.add(request.user.sessionId);
    this.logger.log(`Administrator PIN verification succeeded for user ${request.user.id}`);
    return { verified: true };
  }

  private requireAdmin(request: SessionRequest) {
    if (request.user?.role !== 'ADMIN') throw new ForbiddenException('Administrator access required');
  }

  private requirePin(request: SessionRequest) {
    if (!this.verifiedSessionIds.has(request.user.sessionId)) {
      throw new ForbiddenException('Administrator PIN verification required');
    }
  }
}
