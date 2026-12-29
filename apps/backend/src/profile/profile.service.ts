import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { DEFAULT_SYSTEM_SETTINGS } from '../settings/settings.service.js';

export type UserProfile = {
  phone: string;
  employeeId: string;
  department: string;
  designation: string;
  address: string;
  city: string;
  state: string;
  country: string;
  postalCode: string;
  bio: string;
  avatar: string;
  theme: 'light' | 'dark' | 'system';
  language: 'en';
  timezone: string;
  dateFormat: 'DD MMM YYYY' | 'MM/DD/YYYY' | 'YYYY-MM-DD';
  timeFormat: '12h' | '24h';
  notifications: { email: boolean; inApp: boolean };
};

export type CompanyProfile = {
  companyName: string;
  registeredName: string;
  logo: string;
  gstin: string;
  pan: string;
  businessType: string;
  industry: string;
  website: string;
  email: string;
  phone: string;
  addressLine1: string;
  addressLine2: string;
  city: string;
  state: string;
  country: string;
  postalCode: string;
  currency: string;
  timezone: string;
  financialYearStart: string;
  dateFormat: UserProfile['dateFormat'];
  purchaseOrderPrefix: string;
  salesOrderPrefix: string;
};

const profileDefaults: UserProfile = {
  phone: '',
  employeeId: '',
  department: '',
  designation: '',
  address: '',
  city: '',
  state: '',
  country: '',
  postalCode: '',
  bio: '',
  avatar: '',
  theme: 'system',
  language: 'en',
  timezone: 'Asia/Kolkata',
  dateFormat: 'DD MMM YYYY',
  timeFormat: '24h',
  notifications: { email: true, inApp: true },
};

const companyDefaults: CompanyProfile = {
  companyName: 'SmartWMS',
  registeredName: '',
  logo: '',
  gstin: '',
  pan: '',
  businessType: '',
  industry: '',
  website: '',
  email: '',
  phone: '',
  addressLine1: '',
  addressLine2: '',
  city: '',
  state: '',
  country: '',
  postalCode: '',
  currency: 'INR',
  timezone: 'Asia/Kolkata',
  financialYearStart: '01-04',
  dateFormat: 'DD MMM YYYY',
  purchaseOrderPrefix: 'PO-',
  salesOrderPrefix: 'SO-',
};

const profileKeys = new Set(Object.keys(profileDefaults));
const companyKeys = new Set(Object.keys(companyDefaults));
const currencies = new Set(['INR', 'USD', 'EUR', 'GBP', 'AED']);
const dateFormats = new Set(['DD MMM YYYY', 'MM/DD/YYYY', 'YYYY-MM-DD']);
const imagePattern = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/;
const textLimits: Record<string, number> = {
  phone: 30,
  employeeId: 50,
  department: 80,
  designation: 80,
  address: 200,
  bio: 500,
  registeredName: 150,
  gstin: 15,
  pan: 10,
  businessType: 80,
  industry: 80,
  addressLine1: 150,
  addressLine2: 150,
  city: 80,
  state: 80,
  country: 80,
  postalCode: 20,
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function validTimezone(value: string): boolean {
  try {
    new Intl.DateTimeFormat('en', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

function validateImage(value: unknown, field: string): string {
  if (typeof value !== 'string') throw new BadRequestException(`${field} must be an image data URL`);
  if (!value) return '';
  const match = imagePattern.exec(value);
  if (!match || Buffer.from(match[2], 'base64').length > 1024 * 1024) {
    throw new BadRequestException(`${field} must be a PNG, JPEG, or WebP image no larger than 1 MB`);
  }
  return value;
}

function applyTextPatch(
  target: Record<string, unknown>,
  key: string,
  value: unknown,
  maxLength: number,
): void {
  if (typeof value !== 'string' || value.trim().length > maxLength) {
    throw new BadRequestException(`${key} must be text no longer than ${maxLength} characters`);
  }
  target[key] = value.trim();
}

function patchProfile(current: UserProfile, incoming: unknown): UserProfile {
  if (!isRecord(incoming) || !Object.keys(incoming).length) {
    throw new BadRequestException('Provide profile fields to update');
  }
  for (const key of Object.keys(incoming)) {
    if (!profileKeys.has(key)) throw new BadRequestException(`Unknown profile field: ${key}`);
  }

  const next = { ...current };
  for (const [key, value] of Object.entries(incoming)) {
    if (key in textLimits) {
      applyTextPatch(next, key, value, textLimits[key]);
    } else if (key === 'avatar') {
      next.avatar = validateImage(value, 'Profile picture');
    } else if (key === 'theme') {
      if (!['light', 'dark', 'system'].includes(String(value))) throw new BadRequestException('Theme is invalid');
      next.theme = value as UserProfile['theme'];
    } else if (key === 'language') {
      if (value !== 'en') throw new BadRequestException('Only English is currently available');
      next.language = 'en';
    } else if (key === 'timezone') {
      if (typeof value !== 'string' || !validTimezone(value.trim())) throw new BadRequestException('Time zone must be a valid IANA time zone');
      next.timezone = value.trim();
    } else if (key === 'dateFormat') {
      if (typeof value !== 'string' || !dateFormats.has(value)) throw new BadRequestException('Date format is invalid');
      next.dateFormat = value as UserProfile['dateFormat'];
    } else if (key === 'timeFormat') {
      if (value !== '12h' && value !== '24h') throw new BadRequestException('Time format must be 12h or 24h');
      next.timeFormat = value;
    } else if (key === 'notifications') {
      if (!isRecord(value) || typeof value.email !== 'boolean' || typeof value.inApp !== 'boolean') {
        throw new BadRequestException('Notification preferences must specify email and in-app values');
      }
      next.notifications = { email: value.email, inApp: value.inApp };
    }
  }
  return next;
}

function patchCompany(current: CompanyProfile, incoming: unknown): CompanyProfile {
  if (!isRecord(incoming) || !Object.keys(incoming).length) {
    throw new BadRequestException('Provide company fields to update');
  }
  for (const key of Object.keys(incoming)) {
    if (!companyKeys.has(key)) throw new BadRequestException(`Unknown company field: ${key}`);
  }

  const next = { ...current };
  for (const [key, value] of Object.entries(incoming)) {
    if (key === 'logo') {
      next.logo = validateImage(value, 'Company logo');
    } else if (key in textLimits) {
      applyTextPatch(next, key, value, textLimits[key]);
    } else if (key === 'companyName') {
      applyTextPatch(next, key, value, 100);
      if (!(value as string).trim()) throw new BadRequestException('Company name is required');
    } else if (key === 'currency') {
      if (typeof value !== 'string' || !currencies.has(value)) throw new BadRequestException('Currency is not supported');
      next.currency = value;
    } else if (key === 'timezone') {
      if (typeof value !== 'string' || !validTimezone(value.trim())) throw new BadRequestException('Time zone must be a valid IANA time zone');
      next.timezone = value.trim();
    } else if (key === 'dateFormat') {
      if (typeof value !== 'string' || !dateFormats.has(value)) throw new BadRequestException('Date format is invalid');
      next.dateFormat = value as CompanyProfile['dateFormat'];
    } else if (key === 'financialYearStart') {
      if (typeof value !== 'string' || !/^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(value)) {
        throw new BadRequestException('Financial year start must use MM-DD format');
      }
      next.financialYearStart = value;
    } else if (key === 'purchaseOrderPrefix' || key === 'salesOrderPrefix') {
      if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{1,20}$/.test(value.trim())) {
        throw new BadRequestException(`${key} must contain 1-20 letters, numbers, hyphens, or underscores`);
      }
      next[key] = value.trim();
    } else if (key === 'email') {
      if (typeof value !== 'string' || value.length > 254 || (value.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim()))) {
        throw new BadRequestException('Company email must be valid or blank');
      }
      next.email = value.trim();
    } else if (key === 'website') {
      if (typeof value !== 'string' || value.length > 200) throw new BadRequestException('Website URL is too long');
      if (value.trim()) {
        let url: URL;
        try {
          url = new URL(value.trim());
        } catch {
          throw new BadRequestException('Website must be a valid HTTP or HTTPS URL');
        }
        if (!['http:', 'https:'].includes(url.protocol)) throw new BadRequestException('Website must be a valid HTTP or HTTPS URL');
      }
      next.website = value.trim();
    }
  }
  return next;
}

@Injectable()
export class ProfileService {
  constructor(private readonly prisma: PrismaService) {}

  async getProfile(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, name: true, username: true, email: true, role: true, createdAt: true },
    });
    if (!user) throw new NotFoundException('User profile not found');
    const [stored, lastSession] = await Promise.all([
      this.prisma.systemSetting.findUnique({ where: { id: `user-profile:${userId}` }, select: { value: true } }),
      this.prisma.authSession.findFirst({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        select: { createdAt: true },
      }),
    ]);
    const profile = isRecord(stored?.value) ? stored.value : {};
    return {
      ...user,
      lastLoginAt: lastSession?.createdAt ?? null,
      profile: {
        ...profileDefaults,
        ...profile,
        notifications: isRecord(profile.notifications)
          ? {
              email: profile.notifications.email === false ? false : true,
              inApp: profile.notifications.inApp === false ? false : true,
            }
          : profileDefaults.notifications,
      },
    };
  }

  async updateProfile(userId: string, incoming: unknown) {
    if (!isRecord(incoming)) throw new BadRequestException('Profile update must be an object');
    const personalFields = new Set(['name', 'username', 'email']);
    const userPatch: { name?: string; username?: string; email?: string } = {};
    const profilePatch: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(incoming)) {
      if (personalFields.has(key)) {
        const maxLength = key === 'name' ? 100 : key === 'email' ? 254 : 32;
        if (typeof value !== 'string' || !value.trim() || value.trim().length > maxLength) {
          throw new BadRequestException(`${key} is required and must be at most ${maxLength} characters`);
        }
        if (key === 'username' && !/^[a-zA-Z0-9._-]{3,32}$/.test(value.trim())) {
          throw new BadRequestException('Username must be 3-32 letters, numbers, dots, underscores, or hyphens');
        }
        if (key === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim())) {
          throw new BadRequestException('A valid email address is required');
        }
        const normalized = key === 'username' || key === 'email' ? value.trim().toLowerCase() : value.trim();
        if (key === 'name') userPatch.name = normalized;
        else if (key === 'username') userPatch.username = normalized;
        else userPatch.email = normalized;
      } else {
        profilePatch[key] = value;
      }
    }
    if (!Object.keys(incoming).length) throw new BadRequestException('Provide profile fields to update');

    try {
      if (Object.keys(userPatch).length) {
        await this.prisma.user.update({ where: { id: userId }, data: userPatch });
      }
      if (Object.keys(profilePatch).length) {
        const stored = await this.prisma.systemSetting.findUnique({
          where: { id: `user-profile:${userId}` },
          select: { value: true },
        });
        const current = isRecord(stored?.value) ? { ...profileDefaults, ...stored.value } as UserProfile : profileDefaults;
        const profile = patchProfile(current, profilePatch);
        await this.prisma.systemSetting.upsert({
          where: { id: `user-profile:${userId}` },
          create: { id: `user-profile:${userId}`, value: profile as Prisma.InputJsonValue },
          update: { value: profile as Prisma.InputJsonValue },
        });
      }
    } catch (error) {
      if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002') {
        throw new BadRequestException('That email address or username is already in use');
      }
      throw error;
    }
    return this.getProfile(userId);
  }

  async getCompanyProfile(): Promise<CompanyProfile> {
    const stored = await this.prisma.systemSetting.findUnique({
      where: { id: 'company-profile' },
      select: { value: true },
    });
    return {
      ...companyDefaults,
      ...(isRecord(stored?.value) ? stored.value : {}),
    } as CompanyProfile;
  }

  async updateCompanyProfile(incoming: unknown): Promise<CompanyProfile> {
    const current = await this.getCompanyProfile();
    const company = patchCompany(current, incoming);
    const companySettings = {
      companyName: company.companyName,
      contactEmail: company.email,
      timezone: company.timezone,
      currency: company.currency,
      purchaseOrderPrefix: company.purchaseOrderPrefix,
      salesOrderPrefix: company.salesOrderPrefix,
    };
    await this.prisma.$transaction(async (tx) => {
      const saved = await tx.systemSetting.findUnique({
        where: { id: 'global' },
        select: { value: true },
      });
      await tx.systemSetting.upsert({
        where: { id: 'company-profile' },
        create: { id: 'company-profile', value: company as Prisma.InputJsonValue },
        update: { value: company as Prisma.InputJsonValue },
      });
      await tx.systemSetting.upsert({
        where: { id: 'global' },
        create: {
          id: 'global',
          value: { ...DEFAULT_SYSTEM_SETTINGS, ...companySettings } as Prisma.InputJsonValue,
        },
        update: {
          value: {
            ...DEFAULT_SYSTEM_SETTINGS,
            ...(isRecord(saved?.value) ? saved.value : {}),
            ...companySettings,
          } as Prisma.InputJsonValue,
        },
      });
    });
    return company;
  }
}
