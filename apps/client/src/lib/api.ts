import { publishStockChanged } from "./stock-change";
import { getApiBaseUrl } from "./env.validation";

function apiBase() {
  const configured = getApiBaseUrl();
  if (typeof window === "undefined") {
    const backendUrl = process.env.BACKEND_URL?.trim();
    if (configured.startsWith("/") && backendUrl) return backendUrl.replace(/\/+$/, "");
    return configured;
  }

  if (configured.startsWith("/")) return configured;
  const target = new URL(configured);
  const localHost = ["localhost", "127.0.0.1", "[::1]"].includes(target.hostname);
  if (localHost && !["localhost", "127.0.0.1", "::1"].includes(window.location.hostname)) {
    return window.location.protocol + "//" + window.location.hostname + ":" + (target.port || "4001");
  }
  return configured;
}

export function apiUrl(path: string) {
  const configuredBase = apiBase();
  if (path.startsWith("http://") || path.startsWith("https://")) {
    if (process.env.NODE_ENV === "production") {
      const target = new URL(path);
      const locationOrigin = typeof window === "undefined" ? "http://localhost" : window.location.origin;
      const publicOrigin = new URL(getApiBaseUrl(), locationOrigin);
      if (
        target.origin !== publicOrigin.origin ||
        target.username ||
        target.password ||
        (publicOrigin.protocol === "https:" && target.protocol !== "https:")
      ) {
        throw new Error("API requests must use the configured backend origin");
      }
    }
    return path;
  }
  let normalizedPath = path.startsWith("/") ? path : `/${path}`;
  const publicBase = getApiBaseUrl();
  if (
    publicBase.startsWith("/") &&
    (normalizedPath === publicBase || normalizedPath.startsWith(`${publicBase}/`))
  ) {
    normalizedPath = normalizedPath.slice(publicBase.length) || "/";
  }
  const base = configuredBase.replace(/\/+$/, "");
  return `${base}${normalizedPath}`;
}

export function apiFetch(path: string, init: RequestInit = {}) {
  return fetch(apiUrl(path), { ...init, credentials: "include" }).then((response) => {
    if (response.ok && isStockMutation(path, init)) publishStockChanged();
    return response;
  });
}

export function isStockMutation(path: string, init: RequestInit): boolean {
  const method = (init.method || "GET").toUpperCase();
  if (method !== "POST" && method !== "PATCH") return false;
  const pathname = new URL(apiUrl(path), typeof window === "undefined" ? "http://localhost" : window.location.origin).pathname;
  const publicBase = getApiBaseUrl();
  const normalizedPathname = publicBase.startsWith("/") && pathname.startsWith(`${publicBase}/`)
    ? pathname.slice(publicBase.length)
    : pathname;
  if (/\/inventory\/(adjust|transfer|import)$/.test(normalizedPathname)) return method === "POST";
  if (/\/orders\/purchase\/[^/]+\/receive$/.test(normalizedPathname)) return method === "POST";
  if (/\/orders\/sales\/[^/]+\/reservations$/.test(normalizedPathname)) return method === "POST";
  if (/\/orders\/sales\/[^/]+\/action$/.test(normalizedPathname)) {
    if (typeof init.body !== "string") return false;
    try {
      const body = JSON.parse(init.body) as { action?: unknown };
      return body.action === "confirm" || body.action === "cancel";
    } catch {
      return false;
    }
  }
  if (/\/shipments\/[^/]+\/dispatch$/.test(normalizedPathname)) return method === "POST";
  if (/\/stock-audits\/[^/]+\/post$/.test(normalizedPathname)) return method === "POST";
  if (/\/imports\/upload$/.test(normalizedPathname) && method === "POST" && typeof FormData !== "undefined" && init.body instanceof FormData) {
    return init.body.get("module") === "inventory";
  }
  return false;
}
