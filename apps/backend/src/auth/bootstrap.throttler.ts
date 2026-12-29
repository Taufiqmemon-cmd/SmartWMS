import { Injectable, ExecutionContext } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';
import { getNodeEnv } from '../common/env.validation.js';

const isProd = getNodeEnv() === 'production';

@Injectable()
export class BootstrapThrottlerGuard extends ThrottlerGuard {
  protected getTracker(req: Record<string, any>): Promise<string> {
    return Promise.resolve(req.ip ?? 'unknown');
  }

  protected getTTL(): Promise<number> {
    return Promise.resolve(isProd ? 3600000 : 60000);
  }

  protected getLimit(): Promise<number> {
    return Promise.resolve(isProd ? 3 : 10);
  }

  protected generateKey(context: ExecutionContext, suffix: string, name: string): string {
    const req = context.switchToHttp().getRequest();
    const ip = req.ip ?? 'unknown';
    return `bootstrap:${ip}:${suffix}:${name}`;
  }
}