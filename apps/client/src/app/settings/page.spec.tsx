import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { apiFetch } from '@/lib/api';
import { DEFAULT_SYSTEM_SETTINGS, type SystemSettings } from '@/components/system-settings-provider';
import SettingsPage from './page';

vi.mock('@/lib/api', () => ({ apiFetch: vi.fn() }));
vi.mock('@/components/system-settings-provider', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/components/system-settings-provider')>();
  return { ...actual, useSystemSettings: () => ({ applySettings: vi.fn() }) };
});

function response(data: unknown, ok = true) {
  return { ok, json: vi.fn().mockResolvedValue(data) } as unknown as Response;
}

describe('SettingsPage', () => {
  let container: HTMLDivElement;
  let root: Root;
  let currentSettings: SystemSettings;

  beforeEach(() => {
    Object.defineProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT', { configurable: true, value: true });
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    currentSettings = { ...DEFAULT_SYSTEM_SETTINGS };
    vi.mocked(apiFetch).mockImplementation(async (input, init) => {
      const path = new URL(String(input), 'http://localhost:4001').pathname;
      if (path === '/admin/settings' && !init?.method) return response(currentSettings);
      if (path === '/admin/settings' && init?.method === 'PATCH') {
        currentSettings = { ...currentSettings, ...JSON.parse(String(init.body)) };
        return response(currentSettings);
      }
      if (path === '/settings/defaults' && init?.method === 'POST') {
        currentSettings = { ...DEFAULT_SYSTEM_SETTINGS };
        return response(currentSettings);
      }
      throw new Error(`Unexpected settings API request: ${path}`);
    });
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.clearAllMocks();
  });

  async function mount() {
    await act(async () => root.render(<SettingsPage />));
    await act(async () => new Promise((resolve) => setTimeout(resolve, 10)));
  }

  it('loads settings and submits them through the admin API', async () => {
    await mount();
    const saveButton = [...container.querySelectorAll('button')]
      .find((button) => button.textContent?.includes('Save settings'));
    await act(async () => {
      saveButton?.click();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    const saveCall = vi.mocked(apiFetch).mock.calls.find(([, init]) => init?.method === 'PATCH');
    expect(JSON.parse(String(saveCall?.[1]?.body))).toEqual(DEFAULT_SYSTEM_SETTINGS);
    expect(container.textContent).toContain('Settings saved successfully.');
  });

  it('requires confirmation before restoring defaults', async () => {
    await mount();
    await act(async () => {
      [...container.querySelectorAll('button')]
        .find((button) => button.textContent?.includes('Restore defaults'))
        ?.click();
    });

    expect(container.textContent).toContain('Company name: SmartWMS');
    expect(apiFetch).not.toHaveBeenCalledWith('/settings/defaults', expect.anything());

    await act(async () => {
      [...container.querySelectorAll('button')]
        .find((button) => button.textContent?.includes('Confirm restore'))
        ?.click();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(apiFetch).toHaveBeenCalledWith('/settings/defaults', { method: 'POST' });
    expect(container.textContent).toContain('Application defaults were restored and saved.');
  });
});
