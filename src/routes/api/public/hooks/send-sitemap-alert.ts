import { createFileRoute } from "@tanstack/react-router";
import { authorizeAdmin } from "@/lib/authz.server";
import {
  parseServerRecipients,
  sitemapAlertLimiter,
  validateAlertPayload,
  type SitemapAlertPayload,
} from "@/lib/sitemap-alert";

/**
 * Sitemap monitor alert e-mail.
 *
 * SECURITY (Phase 0D):
 *  - Caller must be a verified ADMIN (Supabase session + signed `app_metadata.role`).
 *  - Recipients are owned by the server (`SITEMAP_ALERT_RECIPIENTS`); the browser can no
 *    longer nominate arbitrary addresses, which previously made this an open relay.
 *  - Payload is validated, rate limited (5/min per admin) and errors never echo upstream
 *    provider responses (no credential/service detail leakage).
 *  - If no provider/recipients are configured, the endpoint fails closed with 503 and
 *    sends nothing.
 */

function renderText(p: SitemapAlertPayload) {
  const lines: string[] = [];
  lines.push(`Sitemap monitor alert — ${new Date(p.ranAt).toLocaleString()}`);
  lines.push("");
  if (p.sitemapFailed) {
    lines.push(
      `sitemap.xml FAILED — HTTP ${p.sitemap.code ?? "?"}${
        p.sitemap.statusText ? ` ${p.sitemap.statusText}` : ""
      }${p.sitemap.durationMs !== undefined ? ` · ${p.sitemap.durationMs}ms` : ""}`,
    );
    lines.push("");
  }
  if (p.failing.length > 0) {
    lines.push(`${p.failing.length} route(s) failing:`);
    for (const f of p.failing) {
      lines.push(
        `  • ${f.url} — HTTP ${f.code ?? "?"}${f.statusText ? ` ${f.statusText}` : ""}${
          f.durationMs !== undefined ? ` · ${f.durationMs}ms` : ""
        }${f.error ? ` · ${f.error}` : ""}`,
      );
    }
  }
  return lines.join("\n");
}

function renderHtml(p: SitemapAlertPayload) {
  const escape = (value: string) =>
    value
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");

  const rows = p.failing
    .map(
      (f) =>
        `<tr><td style="padding:6px 10px;font-family:monospace">${escape(f.url)}</td>` +
        `<td style="padding:6px 10px">HTTP ${escape(String(f.code ?? "?"))} ${escape(f.statusText ?? "")}</td>` +
        `<td style="padding:6px 10px">${f.durationMs !== undefined ? `${f.durationMs}ms` : ""}</td>` +
        `<td style="padding:6px 10px;color:#b91c1c">${escape(f.error ?? "")}</td></tr>`,
    )
    .join("");

  return `<!doctype html><html><body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;background:#fff;color:#0f172a;padding:24px">
    <h2 style="margin:0 0 8px">Sitemap monitor alert</h2>
    <p style="color:#64748b;margin:0 0 20px">${escape(new Date(p.ranAt).toLocaleString())}</p>
    ${
      p.sitemapFailed
        ? `<div style="background:#fef2f2;border:1px solid #fecaca;padding:12px;border-radius:8px;margin-bottom:16px">
          <strong>sitemap.xml failed</strong><br/>
          HTTP ${escape(String(p.sitemap.code ?? "?"))} ${escape(p.sitemap.statusText ?? "")}
          ${p.sitemap.durationMs !== undefined ? ` · ${p.sitemap.durationMs}ms` : ""}
        </div>`
        : ""
    }
    ${
      p.failing.length > 0
        ? `<h3 style="margin:0 0 8px">${p.failing.length} route(s) failing</h3>
           <table style="border-collapse:collapse;width:100%;border:1px solid #e2e8f0"><thead><tr style="background:#f8fafc">
             <th style="text-align:left;padding:6px 10px">Route</th>
             <th style="text-align:left;padding:6px 10px">Status</th>
             <th style="text-align:left;padding:6px 10px">Time</th>
             <th style="text-align:left;padding:6px 10px">Error</th>
           </tr></thead><tbody>${rows}</tbody></table>`
        : ""
    }
  </body></html>`;
}

async function deliver(
  payload: SitemapAlertPayload,
  recipients: string[],
  origin: string,
): Promise<{ ok: boolean; status: number }> {
  let lastStatus = 0;
  for (const recipient of recipients) {
    const res = await fetch(`${origin}/lovable/email/transactional/send`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        templateName: "sitemap-alert",
        recipientEmail: recipient,
        idempotencyKey: `sitemap-alert-${payload.ranAt}-${recipient}`,
        templateData: {
          summary: payload.summary,
          html: renderHtml(payload),
          text: renderText(payload),
        },
      }),
    });
    lastStatus = res.status;
    if (!res.ok) return { ok: false, status: res.status };
  }
  return { ok: true, status: lastStatus };
}

export const Route = createFileRoute("/api/public/hooks/send-sitemap-alert")({
  server: {
    handlers: {
      GET: () =>
        Response.json(
          { ok: false, error: "Method not allowed" },
          { status: 405, headers: { Allow: "POST" } },
        ),
      POST: async ({ request }) => {
        const auth = await authorizeAdmin(request.headers.get("authorization"));
        if (!auth.ok) {
          return Response.json({ ok: false, error: auth.message }, { status: auth.status });
        }

        const limit = sitemapAlertLimiter(`sitemap-alert:${auth.caller.userId}`);
        if (!limit.allowed) {
          return Response.json(
            { ok: false, error: "Too many alerts. Try again shortly." },
            {
              status: 429,
              headers: { "Retry-After": String(Math.ceil(limit.retryAfterMs / 1000)) },
            },
          );
        }

        let raw: unknown;
        try {
          raw = await request.json();
        } catch {
          return Response.json({ ok: false, error: "Invalid JSON body" }, { status: 400 });
        }

        const validation = validateAlertPayload(raw);
        if (!validation.ok) {
          return Response.json({ ok: false, error: validation.error }, { status: 400 });
        }

        const recipients = parseServerRecipients(process.env.SITEMAP_ALERT_RECIPIENTS);
        if (recipients.length === 0) {
          return Response.json(
            {
              ok: false,
              error: "Alert e-mail is not configured. Set SITEMAP_ALERT_RECIPIENTS on the server.",
            },
            { status: 503 },
          );
        }

        const origin = new URL(request.url).origin;
        try {
          const result = await deliver(validation.value, recipients, origin);
          if (result.ok) return Response.json({ ok: true, delivered: true });
          return Response.json(
            { ok: false, error: "Alert e-mail could not be delivered" },
            { status: 503 },
          );
        } catch {
          // Never echo provider/internal error detail back to the caller.
          return Response.json(
            { ok: false, error: "Alert e-mail could not be delivered" },
            { status: 503 },
          );
        }
      },
    },
  },
});
