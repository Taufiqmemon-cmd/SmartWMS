"use client";

import { useCallback, useEffect, useRef, useState, type ClipboardEvent, type ReactNode } from "react";
import { Eye, EyeOff, ShieldCheck } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { LoadingButton } from "@/components/loading-system";

type PinStatus = {
  configured?: boolean;
  verified?: boolean;
  message?: string;
};

function responseMessage(body: unknown, fallback: string): string {
  if (
    body &&
    typeof body === "object" &&
    "message" in body &&
    typeof (body as { message?: unknown }).message === "string"
  ) {
    return (body as { message: string }).message;
  }
  return fallback;
}

export function AdminPinGate({
  children,
  onVerified,
}: {
  children: ReactNode;
  onVerified?: () => void;
}) {
  const [checking, setChecking] = useState(true);
  const [verified, setVerified] = useState(false);
  const [configured, setConfigured] = useState(true);
  const [pin, setPin] = useState(["", "", "", ""]);
  const [showPin, setShowPin] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [statusError, setStatusError] = useState("");
  const pinRefs = useRef<Array<HTMLInputElement | null>>([]);
  const notified = useRef(false);

  const markVerified = useCallback(() => {
    if (notified.current) return;
    notified.current = true;
    setVerified(true);
    onVerified?.();
  }, [onVerified]);

  const loadStatus = useCallback(async () => {
    setChecking(true);
    setError("");
    setStatusError("");
    try {
      const response = await apiFetch("/admin/pin/status");
      const body = await response.json() as PinStatus;
      if (!response.ok) {
        throw new Error(responseMessage(body, "Could not verify administrator access."));
      }
      setConfigured(body.configured !== false);
      if (body.configured === false) {
        setChecking(false);
        return;
      }
      if (body.verified) {
        markVerified();
        return;
      }
      setChecking(false);
    } catch (cause) {
      setStatusError(cause instanceof Error ? cause.message : "Could not verify administrator access.");
      setChecking(false);
    }
  }, [markVerified]);

  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (active) void loadStatus();
    });
    return () => {
      active = false;
    };
  }, [loadStatus]);

  async function verify(forcedValue?: string) {
    if (loading) return;
    const value = forcedValue ?? pin.join("");
    if (!/^\d{4}$/.test(value)) {
      setError("Enter all four PIN digits.");
      return;
    }
    setLoading(true);
    setError("");
    try {
      const response = await apiFetch("/admin/pin/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pin: value }),
      });
      const body = await response.json();
      if (!response.ok) {
        throw new Error(responseMessage(body, "PIN verification failed."));
      }
      setPin(["", "", "", ""]);
      markVerified();
    } catch (cause) {
      setPin(["", "", "", ""]);
      setError(cause instanceof Error ? cause.message : "PIN verification failed.");
      pinRefs.current[0]?.focus();
    } finally {
      setLoading(false);
    }
  }

  function setDigit(index: number, digit: string) {
    const clean = digit.replace(/\D/g, "").slice(-1);
    setPin((current) => current.map((value, position) => position === index ? clean : value));
    setError("");
    if (clean && index < 3) pinRefs.current[index + 1]?.focus();
  }

  function handlePaste(event: ClipboardEvent<HTMLDivElement>) {
    event.preventDefault();
    const digits = event.clipboardData.getData("text").replace(/\D/g, "").slice(0, 4).split("");
    if (digits.length === 4) {
      setPin([digits[0], digits[1], digits[2], digits[3]]);
      setError("");
      void verify(digits.join(""));
    }
  }

  if (verified) return <>{children}</>;

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-10">
      <section className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl sm:p-8" aria-labelledby="admin-pin-title">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-emerald-100 text-emerald-800">
          <ShieldCheck />
        </div>
        <h1 id="admin-pin-title" className="mt-4 text-center text-2xl font-bold text-slate-900">Administrator PIN</h1>
        {checking ? (
          <p role="status" className="mt-4 text-center text-sm text-slate-600">Checking administrator PIN access…</p>
        ) : statusError ? (
          <>
            <p role="alert" className="mt-4 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800">{statusError}</p>
            <button type="button" onClick={() => void loadStatus()} className="mt-4 min-h-10 w-full rounded-lg border text-sm font-semibold">Retry status check</button>
          </>
        ) : !configured ? (
          <p role="alert" className="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
            Administrator PIN access is not configured. Set ADMIN_ACCESS_PIN to exactly four digits and restart the API.
          </p>
        ) : (
          <>
            <p className="mt-2 text-center text-sm text-slate-600">Enter your four-digit PIN to open protected administrator access.</p>
            <div className="mt-6 flex justify-center gap-3" onPaste={handlePaste}>
              {pin.map((digit, index) => (
                <input
                  key={index}
                  ref={(element) => { pinRefs.current[index] = element; }}
                  aria-label={`PIN digit ${index + 1}`}
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  type={showPin ? "text" : "password"}
                  maxLength={1}
                  value={digit}
                  onChange={(event) => setDigit(index, event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Backspace" && !pin[index] && index > 0) pinRefs.current[index - 1]?.focus();
                    if (event.key === "Enter") void verify();
                    if (event.key === "ArrowLeft" && index > 0) pinRefs.current[index - 1]?.focus();
                    if (event.key === "ArrowRight" && index < 3) pinRefs.current[index + 1]?.focus();
                  }}
                  className="h-14 w-12 rounded-lg border border-slate-300 text-center text-xl font-bold text-slate-900 outline-none focus:border-emerald-700 focus:ring-2 focus:ring-emerald-100"
                />
              ))}
            </div>
            <button
              type="button"
              aria-label={showPin ? "Hide PIN" : "Show PIN"}
              onClick={() => setShowPin((visible) => !visible)}
              className="mx-auto mt-3 flex min-h-9 items-center gap-2 rounded-lg px-3 text-sm text-slate-600 hover:bg-slate-100"
            >
              {showPin ? <EyeOff size={16} /> : <Eye size={16} />}
              {showPin ? "Hide PIN" : "Show PIN"}
            </button>
            {error && <p role="alert" className="mt-3 rounded-lg border border-red-200 bg-red-50 p-3 text-center text-sm text-red-800">{error}</p>}
            <LoadingButton
              pending={loading}
              pendingLabel="Unlocking…"
              disabled={!/^\d{4}$/.test(pin.join(""))}
              onClick={() => void verify()}
              className="mt-4 min-h-11 w-full rounded-lg bg-emerald-800 px-4 text-sm font-semibold text-white hover:bg-emerald-900 disabled:opacity-50"
            >
              Unlock
            </LoadingButton>
          </>
        )}
      </section>
    </main>
  );
}
