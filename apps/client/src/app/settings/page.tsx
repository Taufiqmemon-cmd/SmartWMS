"use client";

import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { Bell, Building2, Boxes, RotateCcw, Save, Settings2, ShieldCheck } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { LoadingButton, PanelSkeleton } from "@/components/loading-system";
import {
  DEFAULT_SYSTEM_SETTINGS,
  isSystemSettings,
  type SystemSettings,
  useSystemSettings,
} from "@/components/system-settings-provider";

const inputClass = "mt-1.5 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 outline-none focus:border-emerald-700 focus:ring-2 focus:ring-emerald-100";
const commonTimeZones = [
  "Asia/Kolkata",
  "UTC",
  "America/Los_Angeles",
  "America/New_York",
  "America/Chicago",
  "America/Toronto",
  "Europe/London",
  "Europe/Berlin",
  "Europe/Paris",
  "Asia/Dubai",
  "Asia/Singapore",
  "Asia/Tokyo",
  "Australia/Sydney",
];
const currencies = ["INR", "USD", "EUR", "GBP", "AED"];
const defaultsDescription = [
  "Company name: SmartWMS",
  "Contact email: blank",
  "Time zone: Asia/Kolkata",
  "Currency: INR",
  "Low-stock alerts: enabled",
  "Negative stock: disabled",
  "Valuation: FIFO",
  "Purchase/sales order prefixes: PO- / SO-",
  "Session timeout: 480 minutes",
  "Appearance: device preference",
  "Low-stock threshold: 10",
  "Date format: DD/MM/YYYY",
];

export default function SettingsPage() {
  const [config, setConfig] = useState<SystemSettings>(DEFAULT_SYSTEM_SETTINGS);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [saving, setSaving] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [showRestoreConfirmation, setShowRestoreConfirmation] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const { applySettings } = useSystemSettings();

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError("");
    setError("");
    setMessage("");
    try {
      const response = await apiFetch("/admin/settings");
      const result: unknown = await response.json();
      if (!response.ok) {
        const message = result && typeof result === "object" && "message" in result
          ? String((result as { message: unknown }).message)
          : "Could not load settings.";
        throw new Error(response.status === 403
          ? "Admin access required. Sign in with an administrator account."
          : message);
      }
      if (!isSystemSettings(result)) throw new Error("The settings response was invalid.");
      setConfig(result);
      applySettings(result);
    } catch (cause) {
      setLoadError(cause instanceof Error ? cause.message : "Could not load settings.");
    } finally {
      setLoading(false);
    }
  }, [applySettings]);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  const timeZones = useMemo(
    () => [...new Set([config.timezone, ...commonTimeZones])].sort((a, b) => a.localeCompare(b)),
    [config.timezone],
  );
  const disabled = loading || saving || restoring;

  function change<K extends keyof SystemSettings>(key: K, value: SystemSettings[K]) {
    setConfig((current) => ({ ...current, [key]: value }));
    setError("");
    setMessage("");
  }

  function validate(): string {
    if (!config.companyName.trim() || config.companyName.trim().length > 100) {
      return "Company name must be between 1 and 100 characters.";
    }
    if (config.contactEmail.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(config.contactEmail.trim())) {
      return "Enter a valid contact email address.";
    }
    if (!/^[A-Za-z0-9_-]{1,20}$/.test(config.purchaseOrderPrefix.trim())) {
      return "Purchase order prefix must contain 1-20 letters, numbers, hyphens, or underscores.";
    }
    if (!/^[A-Za-z0-9_-]{1,20}$/.test(config.salesOrderPrefix.trim())) {
      return "Sales order prefix must contain 1-20 letters, numbers, hyphens, or underscores.";
    }
    if (!Number.isInteger(config.sessionTimeoutMinutes) ||
      config.sessionTimeoutMinutes < 15 || config.sessionTimeoutMinutes > 1440) {
      return "Session timeout must be between 15 and 1440 minutes.";
    }
    if (!Number.isInteger(config.lowStockThreshold) ||
      config.lowStockThreshold < 0 || config.lowStockThreshold > 100000) {
      return "Low-stock threshold must be a whole number between 0 and 100000.";
    }
    return "";
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (disabled) return;
    const validationError = validate();
    if (validationError) {
      setError(validationError);
      setMessage("");
      return;
    }

    setSaving(true);
    setError("");
    setMessage("");
    try {
      const response = await apiFetch("/admin/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(config),
      });
      const result: unknown = await response.json();
      if (!response.ok) {
        const message = result && typeof result === "object" && "message" in result
          ? String((result as { message: unknown }).message)
          : "Could not save settings.";
        throw new Error(message);
      }
      if (!isSystemSettings(result)) throw new Error("The saved settings response was invalid.");
      setConfig(result);
      applySettings(result);
      setMessage("Settings saved successfully.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save settings.");
    } finally {
      setSaving(false);
    }
  }

  async function restoreDefaults() {
    if (disabled) return;
    setRestoring(true);
    setError("");
    setMessage("");
    try {
      const response = await apiFetch("/settings/defaults", { method: "POST" });
      const result: unknown = await response.json();
      if (!response.ok) {
        const message = result && typeof result === "object" && "message" in result
          ? String((result as { message: unknown }).message)
          : "Could not restore defaults.";
        throw new Error(message);
      }
      if (!isSystemSettings(result)) throw new Error("The restored settings response was invalid.");
      setConfig(result);
      applySettings(result);
      setShowRestoreConfirmation(false);
      setMessage("Application defaults were restored and saved.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not restore defaults.");
    } finally {
      setRestoring(false);
    }
  }

  return (
    <main className="min-h-screen bg-slate-50 px-4 py-6 pb-24 sm:px-6 sm:py-8 lg:px-8">
      <div className="mx-auto max-w-5xl space-y-6">
        <header className="flex items-start gap-3">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-emerald-100 text-emerald-800">
            <Settings2 />
          </span>
          <div>
            <p className="text-sm font-semibold text-emerald-800">Administration</p>
            <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">System settings</h1>
            <p className="mt-2 text-sm text-slate-600">Settings are stored in the database and applied across the application.</p>
          </div>
        </header>

        {error && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">{error}</div>}
        {message && <div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800">{message}</div>}

        {loading ? (
          <PanelSkeleton className="h-[520px]" />
        ) : loadError ? (
          <section className="rounded-xl border border-red-200 bg-white p-5">
            <p role="alert" className="text-sm text-red-800">{loadError}</p>
            <button type="button" onClick={() => void load()} className="mt-4 min-h-11 rounded-lg bg-emerald-800 px-4 text-sm font-semibold text-white hover:bg-emerald-900">
              Retry loading settings
            </button>
          </section>
        ) : (
          <form onSubmit={save} className="space-y-5">
            <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-6">
              <h2 className="flex items-center gap-2 font-semibold text-slate-900"><Building2 size={18} className="text-emerald-700" />Company and locale</h2>
              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                <label className="text-sm font-medium text-slate-700">Company name
                  <input required maxLength={100} disabled={disabled} value={config.companyName} onChange={(event) => change("companyName", event.target.value)} className={inputClass} />
                </label>
                <label className="text-sm font-medium text-slate-700">Contact email
                  <input type="email" maxLength={254} disabled={disabled} value={config.contactEmail} onChange={(event) => change("contactEmail", event.target.value)} className={inputClass} />
                </label>
                <label className="text-sm font-medium text-slate-700">Time zone
                  <select disabled={disabled} value={config.timezone} onChange={(event) => change("timezone", event.target.value)} className={inputClass}>
                    {timeZones.map((timeZone) => <option key={timeZone} value={timeZone}>{timeZone.replaceAll("_", " ")}</option>)}
                  </select>
                </label>
                <label className="text-sm font-medium text-slate-700">Currency
                  <select disabled={disabled} value={config.currency} onChange={(event) => change("currency", event.target.value)} className={inputClass}>
                    {currencies.map((currency) => <option key={currency} value={currency}>{currency}</option>)}
                  </select>
                </label>
                <label className="text-sm font-medium text-slate-700">Date format
                  <select disabled={disabled} value={config.dateFormat} onChange={(event) => change("dateFormat", event.target.value as SystemSettings["dateFormat"])} className={inputClass}>
                    <option value="DD/MM/YYYY">DD/MM/YYYY</option>
                    <option value="MM/DD/YYYY">MM/DD/YYYY</option>
                    <option value="YYYY-MM-DD">YYYY-MM-DD</option>
                  </select>
                  <span className="mt-1 block text-xs font-normal text-slate-500">Used across supported reports and tables with the configured time zone.</span>
                </label>
              </div>
            </section>

            <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-6">
              <h2 className="flex items-center gap-2 font-semibold text-slate-900"><Boxes size={18} className="text-emerald-700" />Inventory and orders</h2>
              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                <label className="text-sm font-medium text-slate-700">Inventory valuation
                  <select disabled={disabled} value={config.valuationMethod} onChange={(event) => change("valuationMethod", event.target.value as SystemSettings["valuationMethod"])} className={inputClass}>
                    <option value="FIFO">FIFO</option>
                    <option value="LIFO">LIFO</option>
                    <option value="WEIGHTED_AVERAGE">Weighted average</option>
                  </select>
                </label>
                <label className="text-sm font-medium text-slate-700">Purchase order prefix
                  <input required maxLength={20} disabled={disabled} value={config.purchaseOrderPrefix} onChange={(event) => change("purchaseOrderPrefix", event.target.value)} className={inputClass} />
                </label>
                <label className="text-sm font-medium text-slate-700">Sales order prefix
                  <input required maxLength={20} disabled={disabled} value={config.salesOrderPrefix} onChange={(event) => change("salesOrderPrefix", event.target.value)} className={inputClass} />
                </label>
                <label className="text-sm font-medium text-slate-700">Low-stock threshold
                  <input type="number" min={0} max={100000} step={1} disabled={disabled} value={config.lowStockThreshold} onChange={(event) => change("lowStockThreshold", Number(event.target.value))} className={inputClass} />
                  <span className="mt-1 block text-xs font-normal text-slate-500">Global fallback quantity for low-stock alerts. A product-specific minimum stock takes precedence.</span>
                </label>
                <label className="flex min-h-11 items-center gap-3 rounded-lg border border-slate-200 px-3 text-sm text-slate-700">
                  <input type="checkbox" disabled={disabled} checked={config.negativeStockPolicy} onChange={(event) => change("negativeStockPolicy", event.target.checked)} className="h-4 w-4 accent-emerald-700" />
                  Allow negative stock
                </label>
              </div>
            </section>

            <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-6">
              <h2 className="flex items-center gap-2 font-semibold text-slate-900"><Bell size={18} className="text-emerald-700" />Alerts and security</h2>
              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                <label className="flex min-h-11 items-center gap-3 rounded-lg border border-slate-200 px-3 text-sm text-slate-700">
                  <input type="checkbox" disabled={disabled} checked={config.lowStockAlerts} onChange={(event) => change("lowStockAlerts", event.target.checked)} className="h-4 w-4 accent-emerald-700" />
                  Enable low-stock alerts
                </label>
                <label className="text-sm font-medium text-slate-700">Session timeout (minutes)
                  <input type="number" min={15} max={1440} step={1} disabled={disabled} value={config.sessionTimeoutMinutes} onChange={(event) => change("sessionTimeoutMinutes", Number(event.target.value))} className={inputClass} />
                </label>
              </div>
              <p className="mt-3 flex items-center gap-1.5 text-xs text-slate-500"><ShieldCheck size={14} />Only administrators can change settings. No passwords or tokens are stored here.</p>
            </section>

            <div className="flex flex-col-reverse justify-end gap-3 border-t border-slate-200 py-4 sm:flex-row sm:items-center">
              <button type="button" disabled={disabled} onClick={() => setShowRestoreConfirmation(true)} className="min-h-11 rounded-lg border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-60">
                <span className="inline-flex items-center gap-2"><RotateCcw size={16} />Restore defaults</span>
              </button>
              <LoadingButton type="submit" pending={saving} pendingLabel="Saving settings…" disabled={disabled} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-emerald-800 px-5 text-sm font-semibold text-white hover:bg-emerald-900 disabled:opacity-60">
                <Save size={16} />Save settings
              </LoadingButton>
            </div>
          </form>
        )}
      </div>

      {showRestoreConfirmation && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-950/60 p-4">
          <section role="dialog" aria-modal="true" aria-labelledby="restore-title" aria-describedby="restore-description" className="w-full max-w-lg rounded-2xl bg-white p-5 shadow-2xl sm:p-6">
            <h2 id="restore-title" className="text-lg font-semibold text-slate-900">Restore application defaults?</h2>
            <p id="restore-description" className="mt-2 text-sm text-slate-600">This saves the following settings. Inventory, products, orders, users, and other business records will not be changed.</p>
            <ul className="mt-4 grid gap-2 rounded-xl bg-slate-50 p-4 text-sm text-slate-700 sm:grid-cols-2">
              {defaultsDescription.map((item) => <li key={item}>{item}</li>)}
            </ul>
            {error && <p role="alert" className="mt-4 text-sm text-red-700">{error}</p>}
            <div className="mt-5 flex flex-col-reverse justify-end gap-3 sm:flex-row">
              <button type="button" disabled={restoring} onClick={() => { setShowRestoreConfirmation(false); setError(""); }} className="min-h-11 rounded-lg border border-slate-300 px-4 text-sm font-semibold text-slate-700 disabled:opacity-60">Cancel</button>
              <LoadingButton type="button" pending={restoring} pendingLabel="Restoring…" onClick={() => void restoreDefaults()} className="min-h-11 rounded-lg bg-rose-700 px-4 text-sm font-semibold text-white hover:bg-rose-800 disabled:opacity-60">Confirm restore</LoadingButton>
            </div>
          </section>
        </div>
      )}
    </main>
  );
}
