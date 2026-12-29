import { describe, expect, it, vi } from 'vitest';
import { ROLES_KEY } from '../auth/roles.decorator.js';
import { SettingsController } from './settings.controller.js';
import { DEFAULT_SYSTEM_SETTINGS } from './settings.service.js';
import { AdminController } from '../admin/admin.controller.js';

describe('SettingsController', () => {
  it('requires an administrator to restore defaults', () => {
    expect(Reflect.getMetadata(ROLES_KEY, SettingsController.prototype.restoreDefaults)).toEqual(['ADMIN']);
  });

  it('returns settings for authenticated users through the settings service', async () => {
    const settings = { getSettings: vi.fn().mockResolvedValue(DEFAULT_SYSTEM_SETTINGS) };
    const controller = new SettingsController(settings as never);

    await expect(controller.getSettings()).resolves.toEqual(DEFAULT_SYSTEM_SETTINGS);
    expect(settings.getSettings).toHaveBeenCalledOnce();
  });

  it('does not add route-level role metadata to the settings read endpoint', () => {
    expect(Reflect.getMetadata(ROLES_KEY, SettingsController.prototype.getSettings)).toBeUndefined();
  });

  it('keeps settings write operations admin-only', () => {
    expect(Reflect.getMetadata(ROLES_KEY, SettingsController.prototype.restoreDefaults)).toEqual(['ADMIN']);
  });

  it('keeps the administrative settings read and update endpoints admin-only', () => {
    expect(Reflect.getMetadata(ROLES_KEY, AdminController.prototype.settings)).toEqual(['ADMIN']);
    expect(Reflect.getMetadata(ROLES_KEY, AdminController.prototype.saveSettings)).toEqual(['ADMIN']);
  });
});
