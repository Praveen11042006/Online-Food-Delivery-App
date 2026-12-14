import { describe, expect, test } from "bun:test";
import {
  describeAuthError,
  normalizeEmail,
  passwordProblem,
  safeRedirectPath,
  validateEmail,
  validateSignUp,
} from "../src/lib/auth-validation";

describe("auth validation", () => {
  test("normalizes and accepts valid email addresses", () => {
    expect(normalizeEmail("  Anaya@Example.COM ")).toBe("anaya@example.com");
    expect(validateEmail("anaya@example.com")).toBeNull();
    expect(validateEmail("")).not.toBeNull();
    expect(validateEmail("not-an-email")).not.toBeNull();
    expect(validateEmail("a@b")).not.toBeNull();
  });

  test("enforces password strength", () => {
    expect(passwordProblem("")).not.toBeNull();
    expect(passwordProblem("short1")).not.toBeNull();
    expect(passwordProblem("alllettersonly")).not.toBeNull();
    expect(passwordProblem("12345678")).not.toBeNull();
    expect(passwordProblem("doordrop2026")).toBeNull();
    expect(passwordProblem("a".repeat(73) + "1")).not.toBeNull();
  });

  test("sign-up requires a name and matching passwords", () => {
    const base = { name: "Anaya Rao", email: "anaya@example.com", password: "doordrop2026" };
    expect(validateSignUp({ ...base, confirm: "doordrop2026" })).toBeNull();
    expect(validateSignUp({ ...base, name: "  ", confirm: "doordrop2026" })).not.toBeNull();
    expect(validateSignUp({ ...base, confirm: "doordrop2027" })).not.toBeNull();
    expect(validateSignUp({ ...base, email: "bad", confirm: "doordrop2026" })).not.toBeNull();
  });

  test("only internal redirect paths are accepted", () => {
    expect(safeRedirectPath("/profile")).toBe("/profile");
    expect(safeRedirectPath("/admin?tab=orders")).toBe("/admin?tab=orders");
    for (const unsafe of [
      "https://evil.example",
      "//evil.example/profile",
      "/\\evil.example",
      "javascript:alert(1)",
      "profile",
      "",
      undefined,
      null,
      42,
      "/path/with\\backslash",
      "/with\u0000null",
      "/" + "a".repeat(600),
    ]) {
      expect(safeRedirectPath(unsafe)).toBeNull();
    }
  });

  test("maps provider errors to safe sentences", () => {
    expect(describeAuthError("Invalid login credentials")).toBe("Email or password is incorrect.");
    expect(describeAuthError("Email not confirmed")).toContain("Confirm your email");
    expect(describeAuthError("User already registered")).toContain("already exists");
    // Regression: a sign-up with a domain that cannot receive mail used to show a
    // generic "We could not complete that request" sentence.
    expect(describeAuthError('Email address "a@no-such-domain.test" is invalid')).toContain(
      "valid email address",
    );
    expect(describeAuthError("email_address_invalid")).toContain("valid email address");
    expect(describeAuthError("Request failed", 429)).toContain("Too many attempts");
    expect(describeAuthError(undefined, undefined)).toBe("Something went wrong. Please try again.");
    // Unknown provider text is never echoed verbatim.
    expect(describeAuthError("internal provider stack trace xyz")).not.toContain("xyz");
  });
});
