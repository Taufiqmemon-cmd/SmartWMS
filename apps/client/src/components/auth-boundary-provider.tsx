import { cookies } from "next/headers";

import { AuthBoundary, type AuthUser } from "./auth-boundary";
import { apiUrl } from "@/lib/api";

type ThemePreference = "light" | "dark" | "system";

function isAuthUser(value: unknown): value is AuthUser {
  return !!value &&
    typeof value === "object" &&
    "id" in value && typeof value.id === "string" &&
    "name" in value && typeof value.name === "string" &&
    "email" in value && typeof value.email === "string" &&
    "role" in value && typeof value.role === "string" &&
    (!('avatar' in value) || typeof value.avatar === "string");
}

async function getInitialSession(): Promise<{ user: AuthUser | null; unavailable: boolean; theme: ThemePreference }> {
  const cookieStore = await cookies();
  const sessionCookie = cookieStore.get("smartwms_session");
  if (!sessionCookie?.value) return { user: null, unavailable: false, theme: "system" };

  try {
    const res = await fetch(apiUrl("/auth/me"), {
      headers: { Cookie: `smartwms_session=${sessionCookie.value}` },
      credentials: "include",
      cache: "no-store",
    });
    if (res.status === 401) return { user: null, unavailable: false, theme: "system" };
    if (!res.ok) throw new Error(`Session verification returned HTTP ${res.status}`);
    const user: unknown = await res.json();
    if (!isAuthUser(user)) throw new Error("Session verification returned an invalid user");
    let theme: ThemePreference = "system";
    try {
      const profileResponse = await fetch(apiUrl("/profile"), {
        headers: { Cookie: `smartwms_session=${sessionCookie.value}` },
        credentials: "include",
        cache: "no-store",
      });
      if (profileResponse.ok) {
        const profile: unknown = await profileResponse.json();
        if (profile && typeof profile === "object" && "profile" in profile) {
          const preferences = (profile as { profile?: { theme?: unknown } }).profile;
          if (preferences?.theme === "light" || preferences?.theme === "dark" || preferences?.theme === "system") {
            theme = preferences.theme;
          }
        }
      } else {
        console.error("Could not load the initial SmartWMS theme preference");
      }
    } catch {
      console.error("Could not load the initial SmartWMS theme preference");
    }
    return { user, unavailable: false, theme };
  } catch (error) {
    console.error("Could not verify the SmartWMS session", error);
    return { user: null, unavailable: true, theme: "system" };
  }
}

export async function AuthBoundaryProvider({ children }: { children: React.ReactNode }) {
  const { user, unavailable, theme } = await getInitialSession();
  const script = `(function(){var t='${theme}';var d=t==='system'?window.matchMedia('(prefers-color-scheme: dark)').matches:t==='dark';document.documentElement.dataset.theme=d?'dark':'light';document.documentElement.style.colorScheme=d?'dark':'light';})();`;
  return <>
    <script dangerouslySetInnerHTML={{ __html: script }} />
    <AuthBoundary initialUser={user} initialAuthUnavailable={unavailable} initialTheme={theme}>{children}</AuthBoundary>
  </>;
}
