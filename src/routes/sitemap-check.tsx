import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { CheckCircle2, XCircle, Loader2, RefreshCw, ExternalLink } from "lucide-react";
import { RequireAuth } from "@/components/RequireAuth";
import { ADMIN_ROLES } from "@/lib/roles";

export const Route = createFileRoute("/sitemap-check")({
  head: () => ({
    meta: [
      { title: "Sitemap Validator — DoorDrop" },
      {
        name: "description",
        content: "Automated check that sitemap.xml is reachable and every listed route responds.",
      },
      { name: "robots", content: "noindex" },
      { property: "og:title", content: "Sitemap Validator — DoorDrop" },
      { property: "og:description", content: "Verify sitemap.xml health and route reachability." },
    ],
  }),
  component: SitemapCheckAdminOnlyPage,
});

/** The validator probes every route and is an operations tool, so it is ADMIN only. */
function SitemapCheckAdminOnlyPage() {
  return (
    <RequireAuth roles={ADMIN_ROLES}>
      <SitemapCheckPage />
    </RequireAuth>
  );
}

type RouteStatus = {
  url: string;
  status: "pending" | "ok" | "fail";
  code?: number;
  error?: string;
};

const KEY_ROUTES = [
  "/",
  "/blog/best-delivery-bangalore",
  "/tracking",
  "/checkout",
  "/auth",
  "/profile",
];

function SitemapCheckPage() {
  const [sitemapStatus, setSitemapStatus] = useState<"pending" | "ok" | "fail">("pending");
  const [sitemapCode, setSitemapCode] = useState<number | null>(null);
  const [sitemapError, setSitemapError] = useState<string | null>(null);
  const [urls, setUrls] = useState<string[]>([]);
  const [routeChecks, setRouteChecks] = useState<RouteStatus[]>([]);
  const [runId, setRunId] = useState(0);

  useEffect(() => {
    let cancelled = false;

    async function run() {
      setSitemapStatus("pending");
      setSitemapError(null);
      setSitemapCode(null);
      setUrls([]);
      setRouteChecks([]);

      try {
        const res = await fetch("/sitemap.xml", { cache: "no-store" });
        if (cancelled) return;
        setSitemapCode(res.status);
        if (!res.ok) {
          setSitemapStatus("fail");
          setSitemapError(`Sitemap returned HTTP ${res.status}`);
          return;
        }
        const text = await res.text();
        const locs = Array.from(text.matchAll(/<loc>([^<]+)<\/loc>/g)).map((m) => m[1]);
        if (cancelled) return;
        setUrls(locs);
        setSitemapStatus("ok");

        // Coverage: verify every KEY_ROUTES path appears in sitemap
        const origin = window.location.origin;
        const initial: RouteStatus[] = KEY_ROUTES.map((path) => ({
          url: path,
          status: "pending",
        }));
        setRouteChecks(initial);

        const results: RouteStatus[] = [];
        for (const path of KEY_ROUTES) {
          if (cancelled) return;
          try {
            const r = await fetch(path, { method: "GET", cache: "no-store" });
            results.push({
              url: path,
              status: r.ok ? "ok" : "fail",
              code: r.status,
            });
          } catch (e) {
            results.push({
              url: path,
              status: "fail",
              error: e instanceof Error ? e.message : "Network error",
            });
          }
          if (!cancelled) setRouteChecks([...results, ...initial.slice(results.length)]);
        }
      } catch (e) {
        if (cancelled) return;
        setSitemapStatus("fail");
        setSitemapError(e instanceof Error ? e.message : "Failed to fetch sitemap");
      }
    }

    run();
    return () => {
      cancelled = true;
    };
  }, [runId]);

  const listedPaths = new Set(
    urls.map((u) => {
      try {
        return new URL(u).pathname;
      } catch {
        return u;
      }
    }),
  );

  const okCount = routeChecks.filter((r) => r.status === "ok").length;
  const failCount = routeChecks.filter((r) => r.status === "fail").length;

  return (
    <div className="container mx-auto max-w-4xl px-4 py-10">
      <div className="flex items-start justify-between gap-4 mb-8">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Sitemap Validator</h1>
          <p className="text-muted-foreground mt-2">
            Automated check that{" "}
            <code className="text-sm bg-muted px-1.5 py-0.5 rounded">/sitemap.xml</code> is
            reachable and every key route responds.
          </p>
        </div>
        <button
          onClick={() => setRunId((n) => n + 1)}
          className="inline-flex items-center gap-2 rounded-lg border border-border bg-card px-3 py-2 text-sm font-medium hover:bg-accent transition-colors"
        >
          <RefreshCw className="h-4 w-4" /> Re-run
        </button>
      </div>

      {/* Sitemap card */}
      <section className="rounded-xl border border-border bg-card p-5 mb-6">
        <div className="flex items-center gap-3 mb-3">
          <StatusIcon status={sitemapStatus} />
          <h2 className="text-lg font-semibold">sitemap.xml</h2>
          {sitemapCode !== null && (
            <span className="text-xs text-muted-foreground">HTTP {sitemapCode}</span>
          )}
          <a
            href="/sitemap.xml"
            target="_blank"
            rel="noreferrer"
            className="ml-auto inline-flex items-center gap-1 text-sm text-primary hover:underline"
          >
            Open <ExternalLink className="h-3.5 w-3.5" />
          </a>
        </div>
        {sitemapError && <p className="text-sm text-destructive">{sitemapError}</p>}
        {sitemapStatus === "ok" && (
          <p className="text-sm text-muted-foreground">
            Parsed <strong className="text-foreground">{urls.length}</strong> URLs from sitemap.
          </p>
        )}
      </section>

      {/* Key routes card */}
      <section className="rounded-xl border border-border bg-card p-5 mb-6">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-semibold">Key routes</h2>
          <span className="text-xs text-muted-foreground">
            {okCount} passing · {failCount} failing
          </span>
        </div>
        <ul className="divide-y divide-border">
          {routeChecks.map((r) => {
            const inSitemap = listedPaths.has(r.url);
            return (
              <li key={r.url} className="flex items-center gap-3 py-2.5">
                <StatusIcon status={r.status} />
                <code className="text-sm font-mono">{r.url}</code>
                {r.code !== undefined && (
                  <span className="text-xs text-muted-foreground">HTTP {r.code}</span>
                )}
                <span
                  className={`ml-auto text-xs px-2 py-0.5 rounded-full ${
                    inSitemap
                      ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                      : "bg-amber-500/10 text-amber-600 dark:text-amber-400"
                  }`}
                >
                  {inSitemap ? "In sitemap" : "Not in sitemap"}
                </span>
              </li>
            );
          })}
          {routeChecks.length === 0 && sitemapStatus === "pending" && (
            <li className="py-4 text-sm text-muted-foreground">Waiting for sitemap…</li>
          )}
        </ul>
      </section>

      {/* All URLs card */}
      {urls.length > 0 && (
        <section className="rounded-xl border border-border bg-card p-5">
          <h2 className="text-lg font-semibold mb-3">All URLs in sitemap ({urls.length})</h2>
          <ul className="max-h-80 overflow-auto text-sm font-mono space-y-1">
            {urls.map((u) => (
              <li key={u} className="text-muted-foreground truncate">
                <a
                  href={u}
                  target="_blank"
                  rel="noreferrer"
                  className="hover:text-foreground hover:underline"
                >
                  {u}
                </a>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function StatusIcon({ status }: { status: "pending" | "ok" | "fail" }) {
  if (status === "ok") return <CheckCircle2 className="h-5 w-5 text-emerald-500" aria-label="OK" />;
  if (status === "fail")
    return <XCircle className="h-5 w-5 text-destructive" aria-label="Failed" />;
  return <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-label="Checking" />;
}
