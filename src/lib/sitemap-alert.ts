/**
 * Validation and abuse-control helpers for the sitemap alert endpoint.
 *
 * The endpoint previously accepted an arbitrary recipient list from the browser, which
 * turned it into an open e-mail relay. Recipients are now owned by the server, and the
 * client only describes *what* happened.
 */

export const MAX_SUMMARY_LENGTH = 2000;
export const MAX_FAILING_ROUTES = 50;
export const MAX_URL_LENGTH = 512;
export const MAX_EMAIL_LENGTH = 254;

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export type AlertRoute = {
  url: string;
  code?: number;
  statusText?: string;
  durationMs?: number;
  error?: string;
};

export type AlertSitemap = {
  ok: boolean;
  code: number | null;
  statusText?: string;
  durationMs?: number;
  error?: string;
  urlCount: number;
};

export type SitemapAlertPayload = {
  summary: string;
  sitemapFailed: boolean;
  failing: AlertRoute[];
  sitemap: AlertSitemap;
  ranAt: number;
};

export function normalizeEmail(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const email = value.trim().toLowerCase();
  if (email.length === 0 || email.length > MAX_EMAIL_LENGTH) return null;
  if (!EMAIL_PATTERN.test(email)) return null;
  return email;
}

/** Parses the server-owned recipient list (env var) into validated addresses. */
export function parseServerRecipients(raw: string | undefined | null): string[] {
  if (!raw) return [];
  const seen = new Set<string>();
  for (const part of raw.split(",")) {
    const email = normalizeEmail(part);
    if (email) seen.add(email);
  }
  return [...seen];
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const optionalString = (value: unknown, max: number): string | undefined =>
  typeof value === "string" && value.length > 0 ? value.slice(0, max) : undefined;

const optionalNumber = (value: unknown): number | undefined =>
  typeof value === "number" && Number.isFinite(value) ? value : undefined;

function sanitizeRoute(raw: unknown): AlertRoute | null {
  if (!isRecord(raw)) return null;
  const url = typeof raw.url === "string" ? raw.url.slice(0, MAX_URL_LENGTH) : "";
  if (!url.startsWith("/")) return null;
  return {
    url,
    code: optionalNumber(raw.code),
    statusText: optionalString(raw.statusText, 64),
    durationMs: optionalNumber(raw.durationMs),
    error: optionalString(raw.error, 300),
  };
}

export type PayloadValidation =
  | { ok: true; value: SitemapAlertPayload }
  | { ok: false; error: string };

export function validateAlertPayload(raw: unknown): PayloadValidation {
  if (!isRecord(raw)) return { ok: false, error: "Invalid JSON body" };

  const summary = typeof raw.summary === "string" ? raw.summary.trim() : "";
  if (summary.length === 0) return { ok: false, error: "Missing summary" };
  if (summary.length > MAX_SUMMARY_LENGTH) return { ok: false, error: "Summary too long" };

  if (typeof raw.sitemapFailed !== "boolean") {
    return { ok: false, error: "Missing sitemapFailed flag" };
  }

  const failingRaw = Array.isArray(raw.failing) ? raw.failing : [];
  if (failingRaw.length > MAX_FAILING_ROUTES) {
    return { ok: false, error: "Too many failing routes" };
  }
  const failing: AlertRoute[] = [];
  for (const entry of failingRaw) {
    const route = sanitizeRoute(entry);
    if (!route) return { ok: false, error: "Invalid failing route entry" };
    failing.push(route);
  }

  if (!isRecord(raw.sitemap)) return { ok: false, error: "Missing sitemap detail" };
  const sitemapRaw = raw.sitemap;
  const urlCount = optionalNumber(sitemapRaw.urlCount);
  if (urlCount === undefined || urlCount < 0) {
    return { ok: false, error: "Invalid sitemap urlCount" };
  }
  if (typeof sitemapRaw.ok !== "boolean") {
    return { ok: false, error: "Invalid sitemap status" };
  }

  const ranAt = optionalNumber(raw.ranAt);
  if (ranAt === undefined || ranAt <= 0) {
    return { ok: false, error: "Missing ranAt timestamp" };
  }

  return {
    ok: true,
    value: {
      summary,
      sitemapFailed: raw.sitemapFailed,
      failing,
      sitemap: {
        ok: sitemapRaw.ok,
        code: sitemapRaw.code === null ? null : (optionalNumber(sitemapRaw.code) ?? null),
        statusText: optionalString(sitemapRaw.statusText, 64),
        durationMs: optionalNumber(sitemapRaw.durationMs),
        error: optionalString(sitemapRaw.error, 300),
        urlCount: Math.floor(urlCount),
      },
      ranAt,
    },
  };
}

export type RateLimitResult = { allowed: boolean; retryAfterMs: number };

/**
 * Small in-memory sliding-window limiter. Cloudflare isolates are short-lived, so this
 * is a best-effort defence; it is combined with authentication so the endpoint can no
 * longer be driven anonymously.
 */
export function createRateLimiter(options: { max: number; windowMs: number }) {
  const hits = new Map<string, number[]>();

  const prune = (key: string, now: number): number[] => {
    const windowStart = now - options.windowMs;
    const recent = (hits.get(key) ?? []).filter((ts) => ts > windowStart);
    if (recent.length === 0) hits.delete(key);
    else hits.set(key, recent);
    return recent;
  };

  return function check(key: string, now: number = Date.now()): RateLimitResult {
    const recent = prune(key, now);
    if (recent.length >= options.max) {
      const oldest = recent[0] ?? now;
      return { allowed: false, retryAfterMs: Math.max(0, oldest + options.windowMs - now) };
    }
    recent.push(now);
    hits.set(key, recent);
    return { allowed: true, retryAfterMs: 0 };
  };
}

export const sitemapAlertLimiter = createRateLimiter({ max: 5, windowMs: 60_000 });
