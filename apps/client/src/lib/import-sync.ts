"use client";

import { useEffect, useRef } from "react";

export type ImportSyncEvent = {
  eventId: string;
  importId: string;
  module: string;
  status: "completed" | "partial";
  affectedModules: string[];
  completedAt: string;
};

const eventName = "smartwms:import-completed";
const storageKey = "smartwms:import-completed";
const channelName = "smartwms-import-changes";
let channel: BroadcastChannel | null | undefined;
const seenEventIds = new Set<string>();

function getChannel(): BroadcastChannel | null {
  if (channel !== undefined) return channel;
  try {
    channel = typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel(channelName);
  } catch {
    channel = null;
  }
  return channel;
}

function parseImportEvent(value: unknown): ImportSyncEvent | null {
  if (!value || typeof value !== "object") return null;
  const event = value as Partial<ImportSyncEvent>;
  if (
    typeof event.eventId !== "string" ||
    typeof event.importId !== "string" ||
    typeof event.module !== "string" ||
    (event.status !== "completed" && event.status !== "partial") ||
    typeof event.completedAt !== "string" ||
    !Array.isArray(event.affectedModules) ||
    !event.affectedModules.every((module) => typeof module === "string")
  ) return null;
  return event as ImportSyncEvent;
}

function deliverImportEvent(value: unknown): void {
  if (typeof window === "undefined") return;
  const event = parseImportEvent(value);
  if (!event || seenEventIds.has(event.eventId)) return;
  seenEventIds.add(event.eventId);
  window.dispatchEvent(new CustomEvent<ImportSyncEvent>(eventName, { detail: event }));
}

export function publishImportCompleted(value: unknown): void {
  if (typeof window === "undefined") return;
  const event = parseImportEvent(value);
  if (!event) return;
  deliverImportEvent(event);
  let activeChannel = getChannel();
  if (activeChannel) {
    try {
      activeChannel.postMessage(event);
      return;
    } catch {
      activeChannel.close();
      activeChannel = null;
      channel = null;
    }
  }
  try {
    window.localStorage.setItem(storageKey, JSON.stringify({ ...event, nonce: Date.now() }));
  } catch {
    // Same-tab synchronization remains available if cross-tab storage is blocked.
  }
}

export function subscribeImportCompleted(callback: (event: ImportSyncEvent) => void): () => void {
  if (typeof window === "undefined") return () => undefined;
  const eventHandler = (event: Event) => {
    const detail = (event as CustomEvent<ImportSyncEvent>).detail;
    if (detail) callback(detail);
  };
  const channelHandler = (event: MessageEvent<unknown>) => deliverImportEvent(event.data);
  const storageHandler = (event: StorageEvent) => {
    if (event.key !== storageKey || !event.newValue) return;
    try {
      deliverImportEvent(JSON.parse(event.newValue));
    } catch {
      return;
    }
  };
  window.addEventListener(eventName, eventHandler);
  const activeChannel = getChannel();
  if (activeChannel) activeChannel.addEventListener("message", channelHandler);
  else window.addEventListener("storage", storageHandler);
  return () => {
    window.removeEventListener(eventName, eventHandler);
    if (activeChannel) activeChannel.removeEventListener("message", channelHandler);
    else window.removeEventListener("storage", storageHandler);
  };
}

export function useImportModuleRefresh(modules: readonly string[], refresh: () => void): void {
  const refreshRef = useRef(refresh);
  const moduleKey = modules.join("\0");
  useEffect(() => {
    refreshRef.current = refresh;
  }, [refresh]);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const subscribedModules = new Set(moduleKey.split("\0"));
    const unsubscribe = subscribeImportCompleted((event) => {
      if (!event.affectedModules.some((module) => subscribedModules.has(module))) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = undefined;
        refreshRef.current();
      }, 80);
    });
    return () => {
      unsubscribe();
      if (timer) clearTimeout(timer);
    };
  }, [moduleKey]);
}
