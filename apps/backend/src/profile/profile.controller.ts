import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Param,
  Patch,
  Post,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import { Roles } from '../auth/roles.decorator.js';
import { AuthService } from '../auth/auth.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { ProfileService } from './profile.service.js';

type ProfileRequest = Request & { user: { id: string; sessionId: string } };
type CompanyRequest = Request & { user: { id: string; role: string } };

@Controller('profile')
export class ProfileController {
  constructor(
    private readonly profiles: ProfileService,
    private readonly auth: AuthService,
    private readonly prisma: PrismaService,
  ) {}

  @Get()
  getProfile(@Req() request: ProfileRequest) {
    return this.profiles.getProfile(request.user.id);
  }

  @Patch()
  updateProfile(@Req() request: ProfileRequest, @Body() body: unknown) {
    return this.profiles.updateProfile(request.user.id, body);
  }

  @Get('sessions')
  async sessions(@Req() request: ProfileRequest) {
    const sessions = await this.prisma.authSession.findMany({
      where: { userId: request.user.id, revokedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { createdAt: 'desc' },
      select: { id: true, createdAt: true, expiresAt: true },
    });
    return sessions.map((session) => ({
      ...session,
      current: session.id === request.user.sessionId,
    }));
  }

  @Delete('sessions/:id')
  async revokeSession(@Req() request: ProfileRequest, @Param('id') sessionId: string) {
    const session = await this.prisma.authSession.findFirst({
      where: { id: sessionId, userId: request.user.id, revokedAt: null },
      select: { id: true },
    });
    if (!session) throw new BadRequestException('Active session not found');
    await this.prisma.authSession.update({
      where: { id: session.id },
      data: { revokedAt: new Date() },
    });
    return { success: true };
  }

  @Post('password')
  changePassword(@Req() request: ProfileRequest, @Body() body: unknown) {
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      throw new BadRequestException('Password change must be an object');
    }
    const data = body as Record<string, unknown>;
    if (
      typeof data.currentPassword !== 'string' ||
      typeof data.newPassword !== 'string' ||
      typeof data.confirmPassword !== 'string' ||
      data.newPassword !== data.confirmPassword
    ) {
      throw new BadRequestException('Current password and matching new password confirmation are required');
    }
    return this.auth.changePassword(
      request.user.id,
      request.user.sessionId,
      data.currentPassword,
      data.newPassword,
    );
  }
}

@Controller('company-profile')
export class CompanyProfileController {
  constructor(private readonly profiles: ProfileService) {}

  @Get()
  getCompanyProfile() {
    return this.profiles.getCompanyProfile();
  }

  @Patch()
  @Roles('ADMIN')
  updateCompanyProfile(@Req() request: CompanyRequest, @Body() body: unknown) {
    if (request.user?.role !== 'ADMIN') throw new ForbiddenException('Administrator access required');
    return this.profiles.updateCompanyProfile(body);
  }
}
