"use client";

import { useEffect, useState } from "react";
import { apiFetch } from "@/lib/api";
import { publishImportCompleted, type ImportSyncEvent } from "@/lib/import-sync";

type ImportChangesPage = {
  events: ImportSyncEvent[];
  cursor: { completedAt: string; importId: string };
  hasMore: boolean;
};

function isImportSyncEvent(value: unknown): value is ImportSyncEvent {
  if (!value || typeof value !== "object") return false;
  const event = value as Partial<ImportSyncEvent>;
  return typeof event.eventId === "string"
    && typeof event.importId === "string"
    && typeof event.module === "string"
    && (event.status === "completed" || event.status === "partial")
    && typeof event.completedAt === "string"
    && Array.isArray(event.affectedModules)
    && event.affectedModules.every((module) => typeof module === "string");
}

function parseChangesPage(value: unknown): ImportChangesPage {
  if (!value || typeof value !== "object") throw new Error("Import sync returned an invalid response.");
  const page = value as Partial<ImportChangesPage>;
  if (
    !Array.isArray(page.events) ||
    !page.cursor ||
    typeof page.cursor.completedAt !== "string" ||
    typeof page.cursor.importId !== "string" ||
    typeof page.hasMore !== "boolean" ||
    !page.events.every(isImportSyncEvent)
  ) throw new Error("Import sync returned an invalid response.");
  return page as ImportChangesPage;
}

export function ImportSyncMonitor() {
  const [unavailable, setUnavailable] = useState(false);

  useEffect(() => {
    let active = true;
    let inFlight = false;
    let cursor: ImportChangesPage["cursor"] | null = null;
    let controller: AbortController | null = null;

    const synchronize = async () => {
      if (!active || inFlight) return;
      inFlight = true;
      try {
        let hasMore = true;
        while (active && hasMore) {
          controller = new AbortController();
          const query = new URLSearchParams({ limit: "100" });
          if (cursor) {
            query.set("after", cursor.completedAt);
            query.set("afterId", cursor.importId);
          }
          const response = await apiFetch(`/imports/changes?${query}`, {
            cache: "no-store",
            signal: controller.signal,
          });
          if (!response.ok) throw new Error(`Import synchronization failed (${response.status}).`);
          const page = parseChangesPage(await response.json());
          page.events.forEach(publishImportCompleted);
          cursor = page.cursor;
          hasMore = page.hasMore;
        }
        if (active) setUnavailable(false);
      } catch {
        if (active && !controller?.signal.aborted) setUnavailable(true);
      } finally {
        inFlight = false;
      }
    };

    const timer = window.setInterval(() => void synchronize(), 15_000);
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") void synchronize();
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    void synchronize();

    return () => {
      active = false;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      controller?.abort();
    };
  }, []);

  if (!unavailable) return null;
  return (
    <p
      role="status"
      aria-live="polite"
      className="fixed bottom-4 left-4 z-50 max-w-xs rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 shadow-sm"
    >
      Live import synchronization is temporarily unavailable; retrying automatically.
    </p>
  );
}
