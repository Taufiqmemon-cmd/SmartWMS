"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { apiFetch } from "@/lib/api";

export type SystemSettings = {
  companyName: string;
  contactEmail: string;
  timezone: string;
  currency: string;
  lowStockAlerts: boolean;
  negativeStockPolicy: boolean;
  valuationMethod: "FIFO" | "LIFO" | "WEIGHTED_AVERAGE";
  purchaseOrderPrefix: string;
  salesOrderPrefix: string;
  sessionTimeoutMinutes: number;
  theme: "light" | "dark" | "system";
  lowStockThreshold: number;
  dateFormat: "DD/MM/YYYY" | "MM/DD/YYYY" | "YYYY-MM-DD";
};

export const DEFAULT_SYSTEM_SETTINGS: SystemSettings = {
  companyName: "SmartWMS",
  contactEmail: "",
  timezone: "Asia/Kolkata",
  currency: "INR",
  lowStockAlerts: true,
  negativeStockPolicy: false,
  valuationMethod: "FIFO",
  purchaseOrderPrefix: "PO-",
  salesOrderPrefix: "SO-",
  sessionTimeoutMinutes: 480,
  theme: "system",
  lowStockThreshold: 10,
  dateFormat: "DD/MM/YYYY",
};

type SettingsContextValue = {
  settings: SystemSettings;
  profile: ProfilePreferences;
  loading: boolean;
  error: string;
  refresh: () => Promise<SystemSettings>;
  applySettings: (settings: SystemSettings) => void;
  applyProfile: (profile: ProfilePreferences) => void;
  formatCurrency: (value: number | string | null | undefined) => string;
  formatDate: (value: string | Date | null | undefined) => string;
  formatDateTime: (value: string | Date | null | undefined) => string;
  formatTime: (value: string | Date | null | undefined) => string;
};

export type ProfilePreferences = {
  theme: "light" | "dark" | "system";
  timezone: string;
  dateFormat: "DD MMM YYYY" | "MM/DD/YYYY" | "YYYY-MM-DD";
  timeFormat: "12h" | "24h";
};

const defaultProfile: ProfilePreferences = {
  theme: "system",
  timezone: "Asia/Kolkata",
  dateFormat: "DD MMM YYYY",
  timeFormat: "24h",
};

const SettingsContext = createContext<SettingsContextValue | null>(null);

export function isSystemSettings(value: unknown): value is SystemSettings {
  if (!value || typeof value !== "object") return false;
  const settings = value as Record<string, unknown>;
  return typeof settings.companyName === "string" &&
    typeof settings.contactEmail === "string" &&
    typeof settings.timezone === "string" &&
    typeof settings.currency === "string" &&
    typeof settings.lowStockAlerts === "boolean" &&
    typeof settings.negativeStockPolicy === "boolean" &&
    ["FIFO", "LIFO", "WEIGHTED_AVERAGE"].includes(String(settings.valuationMethod)) &&
    typeof settings.purchaseOrderPrefix === "string" &&
    typeof settings.salesOrderPrefix === "string" &&
    typeof settings.sessionTimeoutMinutes === "number" &&
    ["light", "dark", "system"].includes(String(settings.theme)) &&
    typeof settings.lowStockThreshold === "number" &&
    ["DD/MM/YYYY", "MM/DD/YYYY", "YYYY-MM-DD"].includes(String(settings.dateFormat));
}

function applyTheme(theme: ProfilePreferences["theme"]) {
  const root = document.documentElement;
  const media = window.matchMedia("(prefers-color-scheme: dark)");
  const resolved = theme === "system" ? media.matches : theme === "dark";
  root.dataset.theme = resolved ? "dark" : "light";
  root.style.colorScheme = resolved ? "dark" : "light";
}

export function SystemSettingsProvider({
  userId,
  initialTheme = "system",
  children,
}: {
  userId: string | null;
  initialTheme?: ProfilePreferences["theme"];
  children: React.ReactNode;
}) {
  return (
    <SystemSettingsStateProvider
      key={userId ?? "anonymous"}
      userId={userId}
      initialTheme={userId ? initialTheme : "system"}
    >
      {children}
    </SystemSettingsStateProvider>
  );
}

function SystemSettingsStateProvider({
  userId,
  initialTheme,
  children,
}: {
  userId: string | null;
  initialTheme: ProfilePreferences["theme"];
  children: React.ReactNode;
}) {
  const [settings, setSettings] = useState(DEFAULT_SYSTEM_SETTINGS);
  const [profile, setProfile] = useState<ProfilePreferences>({ ...defaultProfile, theme: initialTheme });
  const [loading, setLoading] = useState(Boolean(userId));
  const [error, setError] = useState("");

  const applySettings = useCallback((next: SystemSettings) => {
    setSettings(next);
    setError("");
  }, []);

  const applyProfile = useCallback((next: ProfilePreferences) => {
    setProfile(next);
    setError("");
    applyTheme(next.theme);
    if (userId) window.localStorage.setItem(`smartwms-theme:${userId}`, next.theme);
  }, [userId]);

  const refresh = useCallback(async () => {
    const [settingsResponse, profileResponse] = await Promise.all([
      apiFetch("/settings"),
      apiFetch("/profile"),
    ]);
    const [settingsBody, profileBody]: [unknown, unknown] = await Promise.all([
      settingsResponse.json(),
      profileResponse.json(),
    ]);
    if (!settingsResponse.ok || !profileResponse.ok) {
      const body = !settingsResponse.ok ? settingsBody : profileBody;
      const message = body && typeof body === "object" && "message" in body
        ? String((body as { message: unknown }).message)
        : "Could not load system settings.";
      throw new Error(message);
    }
    if (!isSystemSettings(settingsBody)) throw new Error("The system settings response was invalid.");
    if (!profileBody || typeof profileBody !== "object" || !("profile" in profileBody)) {
      throw new Error("The user preference response was invalid.");
    }
    const raw = (profileBody as { profile: Record<string, unknown> }).profile;
    if (
      !["light", "dark", "system"].includes(String(raw.theme)) ||
      typeof raw.timezone !== "string" ||
      !["DD MMM YYYY", "MM/DD/YYYY", "YYYY-MM-DD"].includes(String(raw.dateFormat)) ||
      !["12h", "24h"].includes(String(raw.timeFormat))
    ) throw new Error("The user preferences response was invalid.");
    applySettings(settingsBody);
    applyProfile({
      theme: raw.theme as ProfilePreferences["theme"],
      timezone: raw.timezone,
      dateFormat: raw.dateFormat as ProfilePreferences["dateFormat"],
      timeFormat: raw.timeFormat as ProfilePreferences["timeFormat"],
    });
    return settingsBody;
  }, [applyProfile, applySettings]);

  useEffect(() => {
    if (!userId) return;
    const cachedTheme = window.localStorage.getItem(`smartwms-theme:${userId}`);
    if (cachedTheme === "light" || cachedTheme === "dark" || cachedTheme === "system") {
      // The persisted preference is read after mount to avoid accessing localStorage during SSR.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setProfile((current) => ({ ...current, theme: cachedTheme }));
      applyTheme(cachedTheme);
    }
    let active = true;
    void refresh()
      .catch((cause: unknown) => {
        if (active) setError(cause instanceof Error ? cause.message : "Could not load system settings.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [applyProfile, refresh, userId]);

  useEffect(() => {
    applyTheme(profile.theme);
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const updateSystemTheme = () => {
      if (profile.theme === "system") applyTheme("system");
    };
    media.addEventListener("change", updateSystemTheme);
    return () => media.removeEventListener("change", updateSystemTheme);
  }, [profile.theme]);

  const value = useMemo<SettingsContextValue>(() => ({
    settings,
    profile,
    loading,
    error,
    refresh,
    applySettings,
    applyProfile,
    formatCurrency(input) {
      if (input === null || input === undefined || input === "") return "—";
      const amount = Number(input);
      if (!Number.isFinite(amount)) return "—";
      return new Intl.NumberFormat(undefined, {
        style: "currency",
        currency: settings.currency,
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      }).format(amount);
    },
    formatDate(input) {
      if (input === null || input === undefined) return "—";
      const date = input instanceof Date ? input : new Date(input);
      if (!Number.isFinite(date.getTime())) return "Invalid date";
      const dateFormat = settings.dateFormat || profile.dateFormat;
      return new Intl.DateTimeFormat("en", {
        timeZone: profile.timezone || settings.timezone,
        ...(dateFormat === "MM/DD/YYYY"
          ? { month: "2-digit" as const, day: "2-digit" as const, year: "numeric" as const }
          : dateFormat === "YYYY-MM-DD"
            ? { year: "numeric" as const, month: "2-digit" as const, day: "2-digit" as const }
            : dateFormat === "DD/MM/YYYY"
              ? { day: "2-digit" as const, month: "2-digit" as const, year: "numeric" as const }
              : { day: "2-digit" as const, month: "short" as const, year: "numeric" as const }),
      }).format(date);
    },
    formatDateTime(input) {
      if (input === null || input === undefined) return "—";
      const date = input instanceof Date ? input : new Date(input);
      if (!Number.isFinite(date.getTime())) return "Invalid date";
      const dateFormat = settings.dateFormat || profile.dateFormat;
      return new Intl.DateTimeFormat("en", {
        timeZone: profile.timezone || settings.timezone,
        ...(dateFormat === "MM/DD/YYYY"
          ? { month: "2-digit" as const, day: "2-digit" as const, year: "numeric" as const }
          : dateFormat === "YYYY-MM-DD"
            ? { year: "numeric" as const, month: "2-digit" as const, day: "2-digit" as const }
            : dateFormat === "DD/MM/YYYY"
              ? { day: "2-digit" as const, month: "2-digit" as const, year: "numeric" as const }
              : { day: "2-digit" as const, month: "short" as const, year: "numeric" as const }),
        hour: "2-digit",
        minute: "2-digit",
        hour12: profile.timeFormat === "12h",
        timeZoneName: "short",
      }).format(date);
    },
    formatTime(input) {
      if (input === null || input === undefined) return "—";
      const date = input instanceof Date ? input : new Date(input);
      if (!Number.isFinite(date.getTime())) return "Invalid date";
      return new Intl.DateTimeFormat("en", {
        timeZone: profile.timezone || settings.timezone,
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hour12: profile.timeFormat === "12h",
        timeZoneName: "short",
      }).format(date);
    },
  }), [applyProfile, applySettings, error, loading, profile, refresh, settings]);

  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>;
}

export function useSystemSettings() {
  const context = useContext(SettingsContext);
  if (!context) throw new Error("useSystemSettings must be used within SystemSettingsProvider");
  return context;
}
