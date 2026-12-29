"use client";

import { useEffect, useRef } from "react";

const eventName = "smartwms:stock-changed";
const storageKey = "smartwms:stock-changed";
const channelName = "smartwms-stock-changes";
let channel: BroadcastChannel | null | undefined;

function getChannel(): BroadcastChannel | null {
  if (channel !== undefined) return channel;
  channel = typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel(channelName);
  return channel;
}

export function publishStockChanged(): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new Event(eventName));
  const activeChannel = getChannel();
  if (activeChannel) {
    activeChannel.postMessage({ type: "stock-changed" });
    return;
  }
  try {
    window.localStorage.setItem(storageKey, String(Date.now()));
  } catch {
    // Same-tab invalidation still works when storage is unavailable.
  }
}

export function subscribeStockChanged(callback: () => void): () => void {
  if (typeof window === "undefined") return () => undefined;
  const handler = () => callback();
  const storageHandler = (event: StorageEvent) => {
    if (event.key === storageKey) handler();
  };
  window.addEventListener(eventName, handler);
  const activeChannel = getChannel();
  if (activeChannel) activeChannel.addEventListener("message", handler);
  else window.addEventListener("storage", storageHandler);
  return () => {
    window.removeEventListener(eventName, handler);
    if (activeChannel) activeChannel.removeEventListener("message", handler);
    else window.removeEventListener("storage", storageHandler);
  };
}

export function useStockChangeRefresh(refresh: () => void): void {
  const refreshRef = useRef(refresh);
  useEffect(() => {
    refreshRef.current = refresh;
  }, [refresh]);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const unsubscribe = subscribeStockChanged(() => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = undefined;
        refreshRef.current();
      }, 50);
    });
    return () => {
      unsubscribe();
      if (timer) clearTimeout(timer);
    };
  }, []);
}
