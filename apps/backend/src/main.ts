import { config as loadEnv } from 'dotenv';
import { resolve } from 'node:path';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import helmet from 'helmet';
import { Logger } from '@nestjs/common';
import { AppModule, ObserveInstrument } from './app.module.js';
import { validateEnv, getWebOrigins, getPort, getNodeEnv, getTrustProxyHops } from './common/env.validation.js';
import { requestCorrelationMiddleware } from './common/request-correlation.middleware.js';

const backendEnvPath = resolve(process.cwd(), '.env');
const rootEnvPath = resolve(process.cwd(), '../../.env');
const inheritedEnvKeys = new Set(Object.keys(process.env));
loadEnv({ path: [backendEnvPath, rootEnvPath], quiet: true });
const rootEnv = loadEnv({ path: rootEnvPath, processEnv: {}, quiet: true }).parsed ?? {};
for (const key of [
  'SMARTWMS_AI_PROVIDER',
  'SMARTWMS_AI_API_KEY',
  'SMARTWMS_AI_MODEL',
  'SMARTWMS_AI_TIMEOUT_MS',
  'OLLAMA_BASE_URL',
]) {
  if (!inheritedEnvKeys.has(key) && !process.env[key]?.trim() && rootEnv[key]?.trim()) {
    process.env[key] = rootEnv[key];
  }
}

async function bootstrap() {
  const logger = new Logger('Bootstrap');
  // Validate environment before starting
  validateEnv();
  const isProd = getNodeEnv() === 'production';

  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    instrument: ObserveInstrument,
  });
  app.enableShutdownHooks();
  app.use(requestCorrelationMiddleware);
  app.set('trust proxy', getTrustProxyHops());

  // Security headers with Helmet
  app.use(helmet({
    contentSecurityPolicy: isProd ? {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'", "'unsafe-inline'", "'unsafe-eval'"],
        styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
        fontSrc: ["'self'", "https://fonts.gstatic.com", "data:"],
        imgSrc: ["'self'", "data:", "blob:"],
        connectSrc: ["'self'"],
        frameAncestors: ["'none'"],
        baseUri: ["'self'"],
        formAction: ["'self'"],
      },
    } : false,
    crossOriginEmbedderPolicy: false,
    crossOriginOpenerPolicy: { policy: 'same-origin' },
    crossOriginResourcePolicy: { policy: 'same-origin' },
    dnsPrefetchControl: { allow: false },
    frameguard: { action: 'deny' },
    hidePoweredBy: true,
    hsts: isProd ? { maxAge: 31536000, includeSubDomains: true, preload: true } : false,
    ieNoOpen: true,
    noSniff: true,
    originAgentCluster: true,
    permittedCrossDomainPolicies: { permittedPolicies: 'none' },
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
    xssFilter: true,
  }));

  // Configure CORS with validated origins
  const allowedOrigins = getWebOrigins();
  app.enableCors({ origin: allowedOrigins, credentials: true, exposedHeaders: ['x-request-id'] });

  const port = getPort();
  await app.listen(port, '0.0.0.0');
  logger.log(`SmartWMS API listening on 0.0.0.0:${port}`);
}
await bootstrap();
