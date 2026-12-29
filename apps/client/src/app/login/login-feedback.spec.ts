import { describe, expect, it } from "vitest";
import { loginErrorMessage, loginNetworkError, loginRedirect } from "./login-feedback";

describe("login feedback", () => {
  it.each([
    [400, "Enter a valid username or email and password."],
    [401, "Username or password is incorrect."],
    [429, "Too many sign-in attempts. Please try again later."],
    [500, "Sign-in is temporarily unavailable. Please try again later."],
    [503, "Sign-in is temporarily unavailable. Please try again later."],
  ])("maps HTTP %s to safe feedback", (status, expected) => {
    expect(loginErrorMessage(status)).toBe(expected);
  });

  it("uses safe fallbacks when an API message is not text", () => {
    expect(loginErrorMessage(400)).toBe("Enter a valid username or email and password.");
    expect(loginErrorMessage(429)).toBe("Too many sign-in attempts. Please try again later.");
  });

  it.each([
    ["/shipments", "/shipments"],
    ["/shipments?status=ready#list", "/shipments?status=ready#list"],
    [null, "/dashboard"],
    ["https://evil.example", "/dashboard"],
    ["//evil.example", "/dashboard"],
    ["/\\\\evil.example", "/dashboard"],
    ["/%2f%2fevil.example", "/dashboard"],
    ["/bad\u0000path", "/dashboard"],
  ])("keeps redirect %s safe", (next, expected) => {
    expect(loginRedirect(next)).toBe(expected);
  });

  it("uses stable connection and timeout messages", () => {
    expect(loginNetworkError(new TypeError("Failed to fetch"), false)).toBe("Unable to connect to SmartWMS. Check your connection and try again.");
    expect(loginNetworkError(new DOMException("Aborted", "AbortError"), true)).toBe("Sign-in timed out. Check your connection and try again.");
  });
});
