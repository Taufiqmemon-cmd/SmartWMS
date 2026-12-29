import { Logger } from '@nestjs/common';

const logger = new Logger('EnvValidation');
const MAX_UPLOAD_SIZE_BYTES = 4 * 1024 * 1024;

function isProduction(): boolean {
  return process.env.NODE_ENV === 'production';
}

function requireEnv(key: string): string {
  const value = process.env[key];
  if (!value || value.trim() === '') {
    const msg = `Missing required environment variable: ${key}`;
    if (isProduction()) {
      logger.error(msg);
      throw new Error(msg);
    }
    logger.warn(`${msg} (using development fallback)`);
  }
  return value ?? '';
}

function getEnv(key: string, fallback: string): string {
  const value = process.env[key];
  if (!value || value.trim() === '') {
    if (isProduction()) {
      const msg = `Missing required environment variable in production: ${key}`;
      logger.error(msg);
      throw new Error(msg);
    }
    return fallback;
  }
  return value;
}

export function validateEnv(): void {
  if (isProduction()) {
    logger.log('Running in PRODUCTION mode - enforcing strict environment validation');

    const databaseUrl = requireEnv('DATABASE_URL');
    let parsedDatabaseUrl: URL;
    try {
      parsedDatabaseUrl = new URL(databaseUrl);
    } catch {
      throw new Error('DATABASE_URL must be a valid PostgreSQL connection URL');
    }
    if (!['postgres:', 'postgresql:'].includes(parsedDatabaseUrl.protocol)) {
      throw new Error('DATABASE_URL must use the PostgreSQL protocol');
    }
    const sslMode = parsedDatabaseUrl.searchParams.get('sslmode')?.toLowerCase();
    if (sslMode !== 'require' && sslMode !== 'verify-full') {
      throw new Error('DATABASE_URL must require TLS using sslmode=require or sslmode=verify-full');
    }

    const origins = requireEnv('WEB_ORIGINS').split(',').map((origin) => origin.trim());
    if (origins.length === 0 || origins.some((origin) => !origin)) {
      throw new Error('WEB_ORIGINS must contain one or more exact HTTPS origins');
    }
    for (const origin of origins) {
      let parsedOrigin: URL;
      try {
        parsedOrigin = new URL(origin);
      } catch {
        throw new Error('WEB_ORIGINS must contain valid exact HTTPS origins');
      }
      if (
        parsedOrigin.protocol !== 'https:' ||
        parsedOrigin.origin !== origin ||
        parsedOrigin.username ||
        parsedOrigin.password ||
        origin.includes('*') ||
        ['localhost', '127.0.0.1', '[::1]'].includes(parsedOrigin.hostname.toLowerCase())
      ) {
        throw new Error('WEB_ORIGINS must contain only exact public HTTPS origins');
      }
    }

    const bootstrapToken = requireEnv('ADMIN_BOOTSTRAP_TOKEN');
    if (bootstrapToken.length < 32) {
      throw new Error('ADMIN_BOOTSTRAP_TOKEN must be at least 32 characters');
    }
    if (requireEnv('AUTH_RATE_LIMIT_HMAC_KEY').length < 32) {
      throw new Error('AUTH_RATE_LIMIT_HMAC_KEY must be at least 32 characters');
    }
    if (process.env.COOKIE_SECURE !== undefined && process.env.COOKIE_SECURE !== 'true') {
      throw new Error('COOKIE_SECURE cannot be disabled in production');
    }
    const trustProxyHops = requireEnv('TRUST_PROXY_HOPS');
    if (!/^(0|[1-5])$/.test(trustProxyHops)) {
      throw new Error('TRUST_PROXY_HOPS must be an integer between 0 and 5');
    }

    const aiProvider = getEnv('SMARTWMS_AI_PROVIDER', 'gemini').trim().toLowerCase();
    if (!['groq', 'gemini'].includes(aiProvider)) {
      throw new Error('SMARTWMS_AI_PROVIDER must be "groq" or "gemini" in production');
    }
    requireEnv('SMARTWMS_AI_API_KEY');
    requireEnv('SMARTWMS_AI_MODEL');
    const aiTimeout = Number(process.env.SMARTWMS_AI_TIMEOUT_MS || '20000');
    if (!Number.isInteger(aiTimeout) || aiTimeout < 1000 || aiTimeout > 60_000) {
      throw new Error('SMARTWMS_AI_TIMEOUT_MS must be between 1000 and 60000');
    }

    logger.log('Production environment validation passed');
  } else {
    logger.log('Running in DEVELOPMENT mode - using permissive defaults');
  }
}

export function getDatabaseUrl(): string {
  const value = process.env.DATABASE_URL?.trim();
  if (!value) throw new Error('DATABASE_URL is required');
  return value;
}

export function getWebOrigins(): string[] {
  const originsStr = getEnv('WEB_ORIGINS', 'http://localhost:3000,http://localhost:3001');
  return originsStr.split(',').map(o => o.trim()).filter(Boolean);
}

export function getAdminBootstrapToken(): string | undefined {
  const token = process.env.ADMIN_BOOTSTRAP_TOKEN;
  if (!token || token.trim() === '') {
    if (isProduction()) {
      logger.error('ADMIN_BOOTSTRAP_TOKEN is required in production');
      throw new Error('ADMIN_BOOTSTRAP_TOKEN is required in production');
    }
    return undefined;
  }
  return token.trim();
}

export function getObserveConfig(): { appKey: string; appSecret: string } | null {
  const key = process.env.OBSERVE_APP_KEY;
  const secret = process.env.OBSERVE_APP_SECRET;
  if (!key || !secret || key === 'YOUR_APP_KEY' || secret === 'YOUR_APP_SECRET') {
    if (isProduction()) {
      logger.warn('OBSERVE_APP_KEY/SECRET not configured - observability disabled');
      return null;
    }
    return null;
  }
  return { appKey: key, appSecret: secret };
}

export function getPort(): number {
  const parsed = Number(process.env.PORT || '4001');
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 65535) {
    throw new Error('PORT must be an integer between 1 and 65535');
  }
  return parsed;
}

export function getNodeEnv(): string {
  return process.env.NODE_ENV || 'development';
}

export function isCookieSecure(): boolean {
  if (isProduction()) return true;
  const explicit = process.env.COOKIE_SECURE;
  if (explicit !== undefined) {
    return explicit === 'true';
  }
  return false;
}

export function getTrustProxyHops(): number {
  const value = process.env.TRUST_PROXY_HOPS;
  if (!value) {
    if (isProduction()) throw new Error('TRUST_PROXY_HOPS is required in production');
    return 0;
  }
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 0 || parsed > 5) {
    throw new Error('TRUST_PROXY_HOPS must be an integer between 0 and 5');
  }
  return parsed;
}

export function getMaxUploadSize(): number {
  const configuredSize = process.env.MAX_UPLOAD_SIZE?.trim();
  if (!configuredSize) return MAX_UPLOAD_SIZE_BYTES;

  if (!/^\d+$/.test(configuredSize)) {
    throw new Error('MAX_UPLOAD_SIZE must be a positive integer no greater than 4194304 bytes (4 MiB)');
  }

  const parsed = Number(configuredSize);
  if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > MAX_UPLOAD_SIZE_BYTES) {
    throw new Error('MAX_UPLOAD_SIZE must be a positive integer no greater than 4194304 bytes (4 MiB)');
  }
  return parsed;
}