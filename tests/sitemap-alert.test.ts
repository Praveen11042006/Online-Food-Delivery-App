import { describe, expect, test } from "bun:test";
import {
  createRateLimiter,
  normalizeEmail,
  parseServerRecipients,
  validateAlertPayload,
} from "../src/lib/sitemap-alert";

const validPayload = {
  summary: "1 route(s) failing.",
  sitemapFailed: false,
  failing: [{ url: "/checkout", code: 500, statusText: "Internal Server Error", durationMs: 120 }],
  sitemap: { ok: true, code: 200, urlCount: 12 },
  ranAt: 1_700_000_000_000,
};

describe("recipient handling", () => {
  test("normalizes valid addresses", () => {
    expect(normalizeEmail("  Ops@Example.COM ")).toBe("ops@example.com");
  });

  test("rejects malformed addresses", () => {
    for (const bad of ["", "not-an-email", "a@b", "a b@c.com", null, undefined, 42]) {
      expect(normalizeEmail(bad as unknown)).toBeNull();
    }
  });

  test("rejects overlong addresses", () => {
    expect(normalizeEmail(`${"a".repeat(250)}@example.com`)).toBeNull();
  });

  test("server allowlist de-duplicates and drops invalid entries", () => {
    const list = parseServerRecipients("ops@example.com, OPS@example.com ,bad,,dev@example.io");
    expect(list).toEqual(["ops@example.com", "dev@example.io"]);
  });

  test("missing server configuration yields no recipients", () => {
    expect(parseServerRecipients(undefined)).toEqual([]);
    expect(parseServerRecipients("")).toEqual([]);
  });
});

describe("validateAlertPayload", () => {
  test("accepts a well-formed payload", () => {
    const result = validateAlertPayload(validPayload);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.failing).toHaveLength(1);
      expect(result.value.sitemap.urlCount).toBe(12);
    }
  });

  test("rejects non-object bodies", () => {
    for (const bad of [null, undefined, "x", 42, [], []]) {
      expect(validateAlertPayload(bad).ok).toBe(false);
    }
  });

  test("rejects a missing or empty summary", () => {
    expect(validateAlertPayload({ ...validPayload, summary: "" }).ok).toBe(false);
    expect(validateAlertPayload({ ...validPayload, summary: 12 }).ok).toBe(false);
  });

  test("rejects an overlong summary", () => {
    expect(validateAlertPayload({ ...validPayload, summary: "x".repeat(2001) }).ok).toBe(false);
  });

  test("rejects too many failing routes", () => {
    const failing = Array.from({ length: 51 }, (_, i) => ({ url: `/r/${i}`, code: 500 }));
    expect(validateAlertPayload({ ...validPayload, failing }).ok).toBe(false);
  });

  test("rejects route entries that are not same-origin paths", () => {
    const failing = [{ url: "https://evil.example.com/phish", code: 500 }];
    expect(validateAlertPayload({ ...validPayload, failing }).ok).toBe(false);
  });

  test("rejects an invalid sitemap block", () => {
    expect(validateAlertPayload({ ...validPayload, sitemap: null }).ok).toBe(false);
    expect(
      validateAlertPayload({ ...validPayload, sitemap: { ok: true, code: 200, urlCount: -1 } }).ok,
    ).toBe(false);
  });

  test("rejects a missing timestamp", () => {
    expect(validateAlertPayload({ ...validPayload, ranAt: 0 }).ok).toBe(false);
  });

  test("client-supplied recipients are ignored entirely", () => {
    const result = validateAlertPayload({
      ...validPayload,
      recipients: ["victim@example.com"],
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(Object.keys(result.value)).not.toContain("recipients");
    }
  });
});

describe("rate limiter", () => {
  test("allows up to the limit then blocks with a retry hint", () => {
    const check = createRateLimiter({ max: 3, windowMs: 1000 });
    expect(check("user-1", 0).allowed).toBe(true);
    expect(check("user-1", 100).allowed).toBe(true);
    expect(check("user-1", 200).allowed).toBe(true);
    const blocked = check("user-1", 300);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterMs).toBeGreaterThan(0);
  });

  test("limits are per caller", () => {
    const check = createRateLimiter({ max: 1, windowMs: 1000 });
    expect(check("a", 0).allowed).toBe(true);
    expect(check("b", 0).allowed).toBe(true);
    expect(check("a", 10).allowed).toBe(false);
  });

  test("window slides so callers recover", () => {
    const check = createRateLimiter({ max: 1, windowMs: 1000 });
    expect(check("a", 0).allowed).toBe(true);
    expect(check("a", 500).allowed).toBe(false);
    expect(check("a", 1500).allowed).toBe(true);
  });
});
