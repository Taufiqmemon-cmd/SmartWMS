import { BadRequestException, Body, Controller, Get, Headers, HttpCode, Post, Req, Res, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { AuthService } from './auth.service.js';
import { Public } from './public.decorator.js';
import { BootstrapThrottlerGuard } from './bootstrap.throttler.js';
import { getNodeEnv, isCookieSecure } from '../common/env.validation.js';

const isProd = getNodeEnv() === 'production';
const loginThrottle = { default: { ttl: isProd ? 900000 : 60000, limit: isProd ? 5 : 20 } };

@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}
  @Public() @Post('login') @HttpCode(200) @Throttle(loginThrottle)
  async login(@Body() body: unknown, @Req() request: Request, @Res({ passthrough: true }) response: Response) {
    const d = this.object(body); const identifier = typeof d.identifier === 'string' ? d.identifier : d.email;
    if (typeof identifier !== 'string' || typeof d.password !== 'string' || identifier.length > 254 || d.password.length > 1024) throw new BadRequestException('Username or email and password are required');
    const result = await this.auth.login(identifier, d.password, request.ip ?? 'unknown'); response.setHeader('Set-Cookie', this.cookie(result.token, result.expiresAt)); return { user: result.user, expiresAt: result.expiresAt };
  }
  @Public() @Post('mobile/login') @HttpCode(200) @Throttle(loginThrottle)
  async mobileLogin(@Body() body: unknown, @Req() request: Request) {
    const d = this.object(body); const identifier = typeof d.identifier === 'string' ? d.identifier : d.email;
    if (typeof identifier !== 'string' || typeof d.password !== 'string' || identifier.length > 254 || d.password.length > 1024) throw new BadRequestException('Username or email and password are required');
    const result = await this.auth.login(identifier, d.password, request.ip ?? 'unknown');
    return { token: result.token, user: result.user, expiresAt: result.expiresAt };
  }
  @Public() @Post('bootstrap') @UseGuards(BootstrapThrottlerGuard)
  async bootstrap(@Headers('x-admin-bootstrap-token') token: string | undefined, @Body() body: unknown, @Req() request: Request) {
    const d = this.object(body); if (typeof d.name !== 'string' || !d.name.trim() || typeof d.username !== 'string' || typeof d.email !== 'string' || typeof d.password !== 'string') throw new BadRequestException('Name, username, email, and password are required');
    return { user: await this.auth.bootstrap(token, d.name, d.username, d.email, d.password, request.ip ?? 'unknown') };
  }
  @Get('me') me(@Req() request: Request & { user: { id: string; name: string; email: string; role: string } }) { return request.user; }
  @Post('logout') @HttpCode(200)
  async logout(@Req() request: Request & { user: { sessionId: string } }, @Res({ passthrough: true }) response: Response) {
    await this.auth.logout(request.user.sessionId); response.setHeader('Set-Cookie', this.clearCookie()); return { success: true };
  }
  private object(body: unknown) { if (!body || typeof body !== 'object' || Array.isArray(body)) throw new BadRequestException('Request body must be an object'); return body as Record<string, unknown>; }
  private cookie(token: string, expiresAt: Date) { const maxAge = Math.floor((expiresAt.getTime() - Date.now()) / 1000); return `smartwms_session=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAge}${isCookieSecure() ? '; Secure' : ''}`; }
  private clearCookie() { return 'smartwms_session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0' + (isCookieSecure() ? '; Secure' : ''); }
}
