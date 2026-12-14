export type RouteStatus = {
  url: string;
  status: "ok" | "fail" | "slow";
  code?: number;
  statusText?: string;
  durationMs?: number;
  error?: string;
};

/** Responses slower than this are reported as "slow" (still reachable). */
export const SLOW_MS = 1500;

export type SitemapCheckResult = {
  ranAt: number;
  sitemap: {
    ok: boolean;
    code: number | null;
    statusText?: string;
    durationMs?: number;
    error?: string;
    urlCount: number;
  };
  routes: RouteStatus[];
  urls: string[];
};

export const KEY_ROUTES = [
  "/",
  "/blog/best-delivery-bangalore",
  "/blog/search",
  "/sitemap-blog.xml",
  "/sitemap-pages.xml",
  "/feed.google-shopping.xml",
  "/tracking",
  "/checkout",
  "/auth",
  "/profile",
];

export async function runSitemapCheck(): Promise<SitemapCheckResult> {
  const ranAt = Date.now();
  let urls: string[] = [];
  let sitemapCode: number | null = null;
  let sitemapOk = false;
  let sitemapError: string | undefined;
  let sitemapStatusText: string | undefined;
  let sitemapDuration: number | undefined;

  const sitemapStart = performance.now();
  try {
    const res = await fetch("/sitemap.xml", { cache: "no-store" });
    sitemapDuration = Math.round(performance.now() - sitemapStart);
    sitemapCode = res.status;
    sitemapStatusText = res.statusText;
    if (!res.ok) {
      sitemapError = `Sitemap returned HTTP ${res.status}`;
    } else {
      const text = await res.text();
      const locs = Array.from(text.matchAll(/<loc>([^<]+)<\/loc>/g)).map((m) => m[1]);
      if (/<sitemapindex/i.test(text)) {
        // Sitemap index: expand each child sitemap into its page URLs.
        for (const child of locs) {
          try {
            const childRes = await fetch(new URL(child).pathname, { cache: "no-store" });
            if (childRes.ok) {
              const childText = await childRes.text();
              urls.push(
                ...Array.from(childText.matchAll(/<loc>([^<]+)<\/loc>/g)).map((m) => m[1]),
              );
            }
          } catch {
            // child sitemap failure is surfaced by the route checks below
          }
        }
      } else {
        urls = locs;
      }
      sitemapOk = true;
    }
  } catch (e) {
    sitemapDuration = Math.round(performance.now() - sitemapStart);
    sitemapError = e instanceof Error ? e.message : "Failed to fetch sitemap";
  }

  const routes: RouteStatus[] = [];
  for (const path of KEY_ROUTES) {
    const start = performance.now();
    try {
      const r = await fetch(path, { method: "GET", cache: "no-store" });
      const durationMs = Math.round(performance.now() - start);
      routes.push({
        url: path,
        status: !r.ok ? "fail" : durationMs > SLOW_MS ? "slow" : "ok",
        code: r.status,
        statusText: r.statusText,
        durationMs,
        error: !r.ok
          ? `HTTP ${r.status} ${r.statusText || ""}`.trim()
          : durationMs > SLOW_MS
            ? `Slow response: ${durationMs}ms (threshold ${SLOW_MS}ms)`
            : undefined,
      });
    } catch (e) {
      const durationMs = Math.round(performance.now() - start);
      routes.push({
        url: path,
        status: "fail",
        durationMs,
        error: e instanceof Error ? e.message : "Network error",
      });
    }
  }

  return {
    ranAt,
    sitemap: {
      ok: sitemapOk,
      code: sitemapCode,
      statusText: sitemapStatusText,
      durationMs: sitemapDuration,
      error: sitemapError,
      urlCount: urls.length,
    },
    routes,
    urls,
  };
}

const STORAGE_KEY = "doordrop:sitemap-check:last";
const SETTINGS_KEY = "doordrop:sitemap-check:settings";

export function loadLastResult(): SitemapCheckResult | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as SitemapCheckResult) : null;
  } catch {
    return null;
  }
}

export function saveLastResult(r: SitemapCheckResult) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(r));
  } catch {
    // ignore
  }
}

export type MonitorSettings = {
  enabled: boolean;
  intervalMinutes: number;
  alertsEnabled: boolean;
  alertOnSitemapFail: boolean;
  failThreshold: number;
  emailAlertsEnabled: boolean;
  alertRecipients: string[];
};

const DEFAULT_SETTINGS: MonitorSettings = {
  enabled: false,
  intervalMinutes: 15,
  alertsEnabled: true,
  alertOnSitemapFail: true,
  failThreshold: 1,
  emailAlertsEnabled: false,
  alertRecipients: [],
};

export function loadSettings(): MonitorSettings {
  if (typeof window === "undefined") return DEFAULT_SETTINGS;
  try {
    const raw = window.localStorage.getItem(SETTINGS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<MonitorSettings> & { alertRecipient?: string };
      // Migrate legacy single-recipient string to array.
      if (typeof parsed.alertRecipient === "string" && parsed.alertRecipient && !parsed.alertRecipients) {
        parsed.alertRecipients = [parsed.alertRecipient];
      }
      return { ...DEFAULT_SETTINGS, ...parsed };
    }
  } catch {
    // ignore
  }
  return DEFAULT_SETTINGS;
}

export function saveSettings(s: MonitorSettings) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(s));
  } catch {
    // ignore
  }
}