export function loginErrorMessage(status: number): string {
  if (status >= 500) return "Sign-in is temporarily unavailable. Please try again later.";
  if (status === 401) return "Username or password is incorrect.";
  if (status === 400) return "Enter a valid username or email and password.";
  if (status === 429) return "Too many sign-in attempts. Please try again later.";
  return "Login failed. Please try again.";
}

export function loginRedirect(next: string | null): string {
  if (!next || !next.startsWith("/") || next.includes("\\") || /[\u0000-\u001f]/.test(next)) return "/dashboard";
  try {
    const destination = new URL(next, "https://smartwms.invalid");
    const decodedPath = decodeURIComponent(destination.pathname);
    if (destination.origin !== "https://smartwms.invalid" || decodedPath.startsWith("//") || decodedPath.startsWith("\\")) return "/dashboard";
    return `${destination.pathname}${destination.search}${destination.hash}`;
  } catch {
    return "/dashboard";
  }
}

export function loginNetworkError(error: unknown, timedOut: boolean): string {
  if (timedOut || (error instanceof DOMException && error.name === "AbortError")) {
    return "Sign-in timed out. Check your connection and try again.";
  }
  return "Unable to connect to SmartWMS. Check your connection and try again.";
}
