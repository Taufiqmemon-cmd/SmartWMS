import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';

export const DEFAULT_SYSTEM_SETTINGS: SystemSettings = {
  companyName: 'SmartWMS',
  contactEmail: '',
  timezone: 'Asia/Kolkata',
  currency: 'INR',
  lowStockAlerts: true,
  negativeStockPolicy: false,
  valuationMethod: 'FIFO',
  purchaseOrderPrefix: 'PO-',
  salesOrderPrefix: 'SO-',
  sessionTimeoutMinutes: 480,
  theme: 'system',
  lowStockThreshold: 10,
  dateFormat: 'DD/MM/YYYY',
};

export type SystemSettings = {
  companyName: string;
  contactEmail: string;
  timezone: string;
  currency: string;
  lowStockAlerts: boolean;
  negativeStockPolicy: boolean;
  valuationMethod: 'FIFO' | 'LIFO' | 'WEIGHTED_AVERAGE';
  purchaseOrderPrefix: string;
  salesOrderPrefix: string;
  sessionTimeoutMinutes: number;
  theme: 'light' | 'dark' | 'system';
  lowStockThreshold: number;
  dateFormat: 'DD/MM/YYYY' | 'MM/DD/YYYY' | 'YYYY-MM-DD';
};

const currencies = new Set(['INR', 'USD', 'EUR', 'GBP', 'AED']);
const valuationMethods = new Set(['FIFO', 'LIFO', 'WEIGHTED_AVERAGE']);
const themes = new Set(['light', 'dark', 'system']);
const dateFormats = new Set(['DD/MM/YYYY', 'MM/DD/YYYY', 'YYYY-MM-DD']);
const settingKeys = new Set(Object.keys(DEFAULT_SYSTEM_SETTINGS));

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isValidTimezone(value: string): boolean {
  try {
    new Intl.DateTimeFormat('en', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

function sanitizeStored(value: unknown): SystemSettings {
  const settings = { ...DEFAULT_SYSTEM_SETTINGS };
  if (!isRecord(value)) return settings;

  if (typeof value.companyName === 'string' && value.companyName.trim().length > 0 && value.companyName.trim().length <= 100) {
    settings.companyName = value.companyName.trim();
  }
  if (typeof value.contactEmail === 'string' && value.contactEmail.length <= 254 &&
    (value.contactEmail === '' || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.contactEmail.trim()))) {
    settings.contactEmail = value.contactEmail.trim();
  }
  if (typeof value.timezone === 'string' && isValidTimezone(value.timezone)) settings.timezone = value.timezone;
  if (typeof value.currency === 'string' && currencies.has(value.currency)) settings.currency = value.currency;
  if (typeof value.lowStockAlerts === 'boolean') settings.lowStockAlerts = value.lowStockAlerts;
  if (typeof value.negativeStockPolicy === 'boolean') settings.negativeStockPolicy = value.negativeStockPolicy;
  if (typeof value.valuationMethod === 'string' && valuationMethods.has(value.valuationMethod)) {
    settings.valuationMethod = value.valuationMethod as SystemSettings['valuationMethod'];
  }
  if (typeof value.purchaseOrderPrefix === 'string' && /^[A-Za-z0-9_-]{1,20}$/.test(value.purchaseOrderPrefix)) {
    settings.purchaseOrderPrefix = value.purchaseOrderPrefix;
  }
  if (typeof value.salesOrderPrefix === 'string' && /^[A-Za-z0-9_-]{1,20}$/.test(value.salesOrderPrefix)) {
    settings.salesOrderPrefix = value.salesOrderPrefix;
  }
  if (typeof value.sessionTimeoutMinutes === 'number' && Number.isInteger(value.sessionTimeoutMinutes) &&
    value.sessionTimeoutMinutes >= 15 && value.sessionTimeoutMinutes <= 1440) {
    settings.sessionTimeoutMinutes = value.sessionTimeoutMinutes;
  }
  if (typeof value.theme === 'string' && themes.has(value.theme)) {
    settings.theme = value.theme as SystemSettings['theme'];
  }
  if (typeof value.lowStockThreshold === 'number' && Number.isInteger(value.lowStockThreshold) &&
    value.lowStockThreshold >= 0 && value.lowStockThreshold <= 100000) {
    settings.lowStockThreshold = value.lowStockThreshold;
  }
  if (typeof value.dateFormat === 'string' && dateFormats.has(value.dateFormat)) {
    settings.dateFormat = value.dateFormat as SystemSettings['dateFormat'];
  }
  return settings;
}

function validateUpdate(incoming: unknown, current: SystemSettings): SystemSettings {
  if (!isRecord(incoming)) throw new BadRequestException('Settings must be an object');
  const keys = Object.keys(incoming);
  if (!keys.length) throw new BadRequestException('Provide at least one setting to update');
  for (const key of keys) {
    if (!settingKeys.has(key)) throw new BadRequestException(`Unknown setting: ${key}`);
  }

  const next = { ...current };
  for (const [key, value] of Object.entries(incoming)) {
    switch (key as keyof SystemSettings) {
      case 'companyName':
        if (typeof value !== 'string' || value.trim().length < 1 || value.trim().length > 100) {
          throw new BadRequestException('Company name must be between 1 and 100 characters');
        }
        next.companyName = value.trim();
        break;
      case 'contactEmail':
        if (typeof value !== 'string' || value.trim().length > 254 ||
          (value.trim() !== '' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim()))) {
          throw new BadRequestException('Contact email must be a valid email address or blank');
        }
        next.contactEmail = value.trim();
        break;
      case 'timezone':
        if (typeof value !== 'string' || !isValidTimezone(value.trim())) {
          throw new BadRequestException('Time zone must be a valid IANA time zone');
        }
        next.timezone = value.trim();
        break;
      case 'currency':
        if (typeof value !== 'string' || !currencies.has(value)) {
          throw new BadRequestException(`Currency must be one of: ${[...currencies].join(', ')}`);
        }
        next.currency = value;
        break;
      case 'lowStockAlerts':
      case 'negativeStockPolicy':
        if (typeof value !== 'boolean') throw new BadRequestException(`${key} must be true or false`);
        if (key === 'lowStockAlerts') next.lowStockAlerts = value;
        else next.negativeStockPolicy = value;
        break;
      case 'valuationMethod':
        if (typeof value !== 'string' || !valuationMethods.has(value)) {
          throw new BadRequestException('Inventory valuation method is invalid');
        }
        next.valuationMethod = value as SystemSettings['valuationMethod'];
        break;
      case 'purchaseOrderPrefix':
      case 'salesOrderPrefix':
        if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{1,20}$/.test(value.trim())) {
          throw new BadRequestException(`${key} must contain 1-20 letters, numbers, hyphens, or underscores`);
        }
        if (key === 'purchaseOrderPrefix') next.purchaseOrderPrefix = value.trim();
        else next.salesOrderPrefix = value.trim();
        break;
      case 'sessionTimeoutMinutes':
        if (typeof value !== 'number' || !Number.isInteger(value) || value < 15 || value > 1440) {
          throw new BadRequestException('Session timeout must be between 15 and 1440 minutes');
        }
        next.sessionTimeoutMinutes = value;
        break;
      case 'theme':
        if (typeof value !== 'string' || !themes.has(value)) {
          throw new BadRequestException('Theme must be light, dark, or system');
        }
        next.theme = value as SystemSettings['theme'];
        break;
      case 'lowStockThreshold':
        if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > 100000) {
          throw new BadRequestException('Low-stock threshold must be a whole number between 0 and 100000');
        }
        next.lowStockThreshold = value;
        break;
      case 'dateFormat':
        if (typeof value !== 'string' || !dateFormats.has(value)) {
          throw new BadRequestException('Date format is invalid');
        }
        next.dateFormat = value as SystemSettings['dateFormat'];
        break;
    }
  }
  return next;
}

@Injectable()
export class SettingsService {
  private readonly logger = new Logger(SettingsService.name);

  constructor(private readonly prisma: PrismaService) {}

  async getSettings(): Promise<SystemSettings> {
    const saved = await this.prisma.systemSetting.findUnique({ where: { id: 'global' } });
    return sanitizeStored(saved?.value);
  }

  async updateSettings(actorId: string, incoming: unknown): Promise<SystemSettings> {
    return this.prisma.$transaction(async (tx) => {
      const saved = await tx.systemSetting.findUnique({ where: { id: 'global' } });
      const current = sanitizeStored(saved?.value);
      const settings = validateUpdate(incoming, current);
      await tx.systemSetting.upsert({
        where: { id: 'global' },
        create: { id: 'global', value: settings as Prisma.InputJsonValue },
        update: { value: settings as Prisma.InputJsonValue },
      });
      if (settings.sessionTimeoutMinutes !== current.sessionTimeoutMinutes) {
        await this.updateActiveSessions(tx, settings.sessionTimeoutMinutes);
      }
      this.logger.log(`Administrator ${actorId} changed system settings`);
      return settings;
    });
  }

  async restoreDefaults(actorId: string): Promise<SystemSettings> {
    return this.prisma.$transaction(async (tx) => {
      const saved = await tx.systemSetting.findUnique({ where: { id: 'global' } });
      const current = sanitizeStored(saved?.value);
      const settings: SystemSettings = { ...DEFAULT_SYSTEM_SETTINGS };
      await tx.systemSetting.upsert({
        where: { id: 'global' },
        create: { id: 'global', value: settings as Prisma.InputJsonValue },
        update: { value: settings as Prisma.InputJsonValue },
      });
      if (settings.sessionTimeoutMinutes !== current.sessionTimeoutMinutes) {
        await this.updateActiveSessions(tx, settings.sessionTimeoutMinutes);
      }
      this.logger.log(`Administrator ${actorId} restored system settings defaults`);
      return settings;
    });
  }

  private async updateActiveSessions(
    tx: Prisma.TransactionClient,
    timeoutMinutes: number,
  ): Promise<void> {
    const now = new Date();
    const activeSessions = await tx.authSession.findMany({
      where: { revokedAt: null, expiresAt: { gt: now } },
      select: { id: true, createdAt: true },
    });
    for (const session of activeSessions) {
      const expiresAt = new Date(session.createdAt.getTime() + timeoutMinutes * 60 * 1000);
      await tx.authSession.update({
        where: { id: session.id },
        data: { expiresAt: expiresAt > now ? expiresAt : now },
      });
    }
  }
}
