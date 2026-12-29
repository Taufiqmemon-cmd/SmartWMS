import { Controller, Get, Post, Req } from '@nestjs/common';
import type { Request } from 'express';
import { Roles } from '../auth/roles.decorator.js';
import { SettingsService } from './settings.service.js';

type SettingsRequest = Request & { user: { id: string } };

@Controller('settings')
export class SettingsController {
  constructor(private readonly settings: SettingsService) {}

  @Get()
  getSettings() {
    return this.settings.getSettings();
  }

  @Post('defaults')
  @Roles('ADMIN')
  restoreDefaults(@Req() request: SettingsRequest) {
    return this.settings.restoreDefaults(request.user.id);
  }
}
