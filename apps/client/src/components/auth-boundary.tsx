"use client";

import { usePathname, useRouter } from "next/navigation";
import { createContext, useContext, useEffect, useState } from "react";
import type { Dispatch, SetStateAction } from "react";
import { apiFetch } from "@/lib/api";
import { AppSidebar } from "@/components/app-sidebar";
import { startRouteProgress } from "@/components/route-progress";
import { ImportSyncMonitor } from "@/components/import-sync-monitor";
import { SmartWmsAssistant } from "@/components/smartwms-assistant";
import { SystemSettingsProvider } from "@/components/system-settings-provider";
import type { ProfilePreferences } from "@/components/system-settings-provider";

export type AuthUser = { id: string; name: string; email: string; role: string; avatar?: string };

type AuthSessionContextValue = {
  user: AuthUser | null;
  setUser: Dispatch<SetStateAction<AuthUser | null>>;
  setAuthUnavailable: Dispatch<SetStateAction<boolean>>;
  signOut: () => Promise<void>;
};

const AuthSessionContext = createContext<AuthSessionContextValue | null>(null);

export function useAuthSession() {
  const session = useContext(AuthSessionContext);
  if (!session) throw new Error("useAuthSession must be used within AuthBoundary");
  return session;
}

export function AuthBoundary({
  children,
  initialUser = null,
  initialAuthUnavailable = false,
  initialTheme = "system",
}: {
  children: React.ReactNode;
  initialUser?: AuthUser | null;
  initialAuthUnavailable?: boolean;
  initialTheme?: ProfilePreferences["theme"];
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [user, setUser] = useState(initialUser);
  const userId = user?.id;
  useEffect(() => {
    if (!userId) return;
    let active = true;
    void apiFetch("/profile", { cache: "no-store" }).then(async (response) => {
      if (!response.ok) return;
      const body = await response.json();
      if (active && body?.profile && typeof body.profile.avatar === "string") {
        setUser((current) => current?.id === userId ? { ...current, avatar: body.profile.avatar } : current);
      }
    }).catch(() => undefined);
    return () => { active = false; };
  }, [userId]);
  const [authUnavailable, setAuthUnavailable] = useState(initialAuthUnavailable);
  const [desktopSidebarOpen, setDesktopSidebarOpen] = useState(true);
  const [signingOut, setSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState("");
  const publicPage = pathname === "/" || pathname.startsWith("/login");
  const ready = publicPage || (!!user && !authUnavailable);
  useEffect(() => {
    if (!publicPage && !user && !authUnavailable) {
      startRouteProgress();
      router.replace(`/login?next=${encodeURIComponent(pathname)}`);
    }
  }, [pathname, publicPage, router, user, authUnavailable]);

  async function signOut() {
    if (signingOut) return;
    setSigningOut(true);
    setSignOutError("");
    try {
      const response = await apiFetch("/auth/logout", { method: "POST" });
      if (!response.ok) throw new Error("Unable to sign out. Please try again.");
      setUser(null);
      setAuthUnavailable(false);
      startRouteProgress();
      router.replace("/login");
    } catch (error) {
      setSignOutError(error instanceof Error ? error.message : "Unable to sign out. Please try again.");
    } finally {
      setSigningOut(false);
    }
  }

  const session = { user, setUser, setAuthUnavailable, signOut };
  const content = publicPage ? children : <>
    {user && <AppSidebar desktopOpen={desktopSidebarOpen} onToggleDesktop={() => setDesktopSidebarOpen((open) => !open)} onSignOut={() => void signOut()} signingOut={signingOut} />}
    <div className={`min-h-screen pt-14 transition-[margin] duration-[220ms] ease-in-out motion-reduce:transition-none md:pt-0 ${desktopSidebarOpen ? "md:ml-64" : "md:ml-0"} ${ready ? "" : "invisible pointer-events-none"}`} aria-hidden={!ready}>{children}</div>
    {!ready && <main role="status" className="fixed inset-0 z-40 flex items-center justify-center bg-slate-50 text-sm text-slate-500">{authUnavailable ? "Unable to verify your secure session. Please refresh to try again." : "Checking your secure session…"}</main>}
    {ready && <>
      {user && <ImportSyncMonitor />}
      {user && <SmartWmsAssistant />}
      {signOutError && <p role="alert" className="fixed bottom-16 right-4 z-50 max-w-xs rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700 shadow-sm">{signOutError}</p>}
    </>}
  </>;
  return <AuthSessionContext.Provider value={session}>
    <SystemSettingsProvider userId={user?.id ?? null} initialTheme={initialTheme}>{content}</SystemSettingsProvider>
  </AuthSessionContext.Provider>;
}
