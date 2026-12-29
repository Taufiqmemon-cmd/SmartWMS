import { Module } from '@nestjs/common';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { AuthGuard } from './auth.guard.js';
import { BootstrapThrottlerGuard } from './bootstrap.throttler.js';
import { SettingsModule } from '../settings/settings.module.js';

@Module({
  imports: [SettingsModule],
  controllers: [AuthController],
  providers: [
    AuthService,
    AuthGuard,
    BootstrapThrottlerGuard,
  ],
  exports: [AuthGuard, AuthService],
})
export class AuthModule {}