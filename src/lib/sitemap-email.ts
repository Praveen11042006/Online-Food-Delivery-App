import type { RouteStatus, SitemapCheckResult } from "./sitemap-check";

export type SendResult = { ok: true } | { ok: false; error: string };

/**
 * Sends the alert via the server endpoint. Recipients are chosen by the server from
 * `SITEMAP_ALERT_RECIPIENTS`; the browser cannot nominate addresses.
 */
export async function sendSitemapAlertEmail(input: {
  summary: string;
  sitemapFailed: boolean;
  failing: RouteStatus[];
  sitemap: SitemapCheckResult["sitemap"];
  ranAt: number;
}): Promise<SendResult> {
  try {
    const res = await fetch("/api/public/hooks/send-sitemap-alert", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    });
    if (!res.ok) {
      const body = await res.text().catch(() => "");
      return { ok: false, error: `HTTP ${res.status} ${res.statusText}${body ? ` · ${body}` : ""}` };
    }
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Network error" };
  }
}