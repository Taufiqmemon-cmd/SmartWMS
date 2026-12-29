import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PrismaService } from '../prisma/prisma.service.js';
import { DEFAULT_SYSTEM_SETTINGS, SettingsService } from './settings.service.js';

describe('SettingsService', () => {
  const tx = {
    systemSetting: {
      findUnique: vi.fn(),
      upsert: vi.fn().mockResolvedValue({}),
    },
    authSession: {
      findMany: vi.fn().mockResolvedValue([]),
      update: vi.fn(),
    },
  };
  const prisma = {
    systemSetting: tx.systemSetting,
    $transaction: vi.fn(async (callback: (transaction: typeof tx) => unknown) => callback(tx)),
  };
  const service = new SettingsService(prisma as unknown as PrismaService);

  beforeEach(() => {
    vi.clearAllMocks();
    tx.systemSetting.findUnique.mockResolvedValue(null);
    tx.systemSetting.upsert.mockResolvedValue({});
    tx.authSession.findMany.mockResolvedValue([]);
  });

  it('returns application defaults when no settings have been saved', async () => {
    await expect(service.getSettings()).resolves.toEqual(DEFAULT_SYSTEM_SETTINGS);
  });

  it('persists validated updates while preserving unchanged values', async () => {
    tx.systemSetting.findUnique.mockResolvedValue({
      value: { ...DEFAULT_SYSTEM_SETTINGS, salesOrderPrefix: 'SALE-' },
    });

    const updated = await service.updateSettings('admin-1', {
      companyName: 'Northstar',
      timezone: 'Europe/London',
      currency: 'GBP',
    });

    expect(updated).toMatchObject({
      companyName: 'Northstar',
      timezone: 'Europe/London',
      currency: 'GBP',
      salesOrderPrefix: 'SALE-',
    });
    expect(tx.systemSetting.upsert).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'global' },
      update: { value: updated },
    }));
  });

  it.each([
    [{ timezone: 'Mars/Olympus' }, 'time zone'],
    [{ currency: 'XYZ' }, 'Currency'],
    [{ contactEmail: 'not-an-email' }, 'Contact email'],
    [{ negativeStockPolicy: 'yes' }, 'negativeStockPolicy'],
    [{ unexpected: true }, 'Unknown setting'],
  ])('rejects invalid update %o', async (value, message) => {
    await expect(service.updateSettings('admin-1', value)).rejects.toThrow(message);
    expect(tx.systemSetting.upsert).not.toHaveBeenCalled();
  });

  it('restores application defaults without touching business records', async () => {
    tx.systemSetting.findUnique.mockResolvedValue({
      value: { ...DEFAULT_SYSTEM_SETTINGS, purchaseOrderPrefix: 'BUY-', sessionTimeoutMinutes: 60 },
    });

    await expect(service.restoreDefaults('admin-1')).resolves.toEqual(DEFAULT_SYSTEM_SETTINGS);

    expect(tx.systemSetting.upsert).toHaveBeenCalledWith(expect.objectContaining({
      update: { value: DEFAULT_SYSTEM_SETTINGS },
    }));
    expect(tx.authSession.findMany).toHaveBeenCalled();
  });

  it('sanitizes invalid legacy values on reads', async () => {
    tx.systemSetting.findUnique.mockResolvedValue({
      value: { companyName: '', timezone: 'not-a-zone', currency: 'XYZ', negativeStockPolicy: false },
    });

    await expect(service.getSettings()).resolves.toEqual({
      ...DEFAULT_SYSTEM_SETTINGS,
      negativeStockPolicy: false,
    });
  });

  it('returns operational settings without credentials or tokens', async () => {
    tx.systemSetting.findUnique.mockResolvedValue({
      value: {
        ...DEFAULT_SYSTEM_SETTINGS,
        password: 'not-a-real-password',
        token: 'not-a-real-token',
        secret: 'not-a-real-secret',
      },
    });

    const settings = await service.getSettings();
    expect(settings).toEqual(DEFAULT_SYSTEM_SETTINGS);
    expect(settings).not.toHaveProperty('password');
    expect(settings).not.toHaveProperty('token');
    expect(settings).not.toHaveProperty('secret');
  });
});
