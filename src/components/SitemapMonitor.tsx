import { useCallback, useEffect, useRef, useState } from "react";
import {
  CheckCircle2,
  XCircle,
  Loader2,
  RefreshCw,
  ExternalLink,
  Clock,
  Download,
  Bell,
  AlertTriangle,
} from "lucide-react";
import { toast } from "sonner";
import { sendSitemapAlertEmail, type SendResult } from "@/lib/sitemap-email";
import {
  runSitemapCheck,
  loadLastResult,
  saveLastResult,
  loadSettings,
  saveSettings,
  type SitemapCheckResult,
  type MonitorSettings,
  type RouteStatus,
} from "@/lib/sitemap-check";

type AlertEntry = {
  at: number;
  sitemapFailed: boolean;
  failing: RouteStatus[];
  summary: string;
  signature: string;
  acknowledged?: boolean;
  acknowledgedAt?: number;
};

const ALERT_KEY = "doordrop:sitemap-check:last-alert";

function loadAlert(): AlertEntry | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(ALERT_KEY);
    return raw ? (JSON.parse(raw) as AlertEntry) : null;
  } catch {
    return null;
  }
}

function saveAlert(a: AlertEntry | null) {
  if (typeof window === "undefined") return;
  try {
    if (a) window.localStorage.setItem(ALERT_KEY, JSON.stringify(a));
    else window.localStorage.removeItem(ALERT_KEY);
  } catch {
    // ignore
  }
}

function alertSignature(r: SitemapCheckResult): string {
  const sitemap = r.sitemap.ok ? "" : `sitemap:${r.sitemap.code ?? "err"}`;
  const routes = r.routes
    .filter((x) => x.status === "fail")
    .map((x) => `${x.url}:${x.code ?? "err"}`)
    .sort()
    .join("|");
  return `${sitemap}#${routes}`;
}

export function SitemapMonitor() {
  const [result, setResult] = useState<SitemapCheckResult | null>(null);
  const [settings, setSettings] = useState<MonitorSettings>({
    enabled: false,
    intervalMinutes: 15,
    alertsEnabled: true,
    alertOnSitemapFail: true,
    failThreshold: 1,
    emailAlertsEnabled: false,
    alertRecipients: [],
  });
  const [running, setRunning] = useState(false);
  const [lastAlert, setLastAlert] = useState<AlertEntry | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const settingsRef = useRef(settings);
  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  useEffect(() => {
    setResult(loadLastResult());
    setSettings(loadSettings());
    setLastAlert(loadAlert());
  }, []);

  const triggerAlerts = useCallback((r: SitemapCheckResult, s: MonitorSettings) => {
    if (!s.alertsEnabled) return;
    const failing = r.routes.filter((x) => x.status === "fail");
    const sitemapFailed = !r.sitemap.ok;
    const signature = alertSignature(r);
    if (!sitemapFailed && failing.length === 0) {
      // All clear — drop any prior alert so future failures re-trigger.
      setLastAlert(null);
      saveAlert(null);
      return;
    }
    // Suppress if the same failure set was already acknowledged.
    const prior = settingsRef.current ? loadAlert() : null;
    if (prior?.acknowledged && prior.signature === signature) {
      return;
    }
    const entry: AlertEntry = {
      at: Date.now(),
      sitemapFailed,
      failing,
      summary: "",
      signature,
    };

    if (s.alertOnSitemapFail && sitemapFailed) {
      const sitemapDetail = `sitemap.xml — HTTP ${r.sitemap.code ?? "?"}${
        r.sitemap.statusText ? ` ${r.sitemap.statusText}` : ""
      }${r.sitemap.durationMs !== undefined ? ` · ${r.sitemap.durationMs}ms` : ""}${
        r.sitemap.error ? ` · ${r.sitemap.error}` : ""
      }`;
      toast.error("Sitemap validation failed", {
        description: sitemapDetail,
        duration: 8000,
      });
      entry.summary += `Sitemap failed: ${sitemapDetail}. `;
    }

    if (failing.length >= Math.max(1, s.failThreshold)) {
      const lines = failing.map(
        (f) =>
          `${f.url} — HTTP ${f.code ?? "?"}${
            f.statusText ? ` ${f.statusText}` : ""
          }${f.durationMs !== undefined ? ` · ${f.durationMs}ms` : ""}${
            f.error ? ` · ${f.error}` : ""
          }`
      );
      const description = lines.join("\n");
      toast.error(`${failing.length} route${failing.length === 1 ? "" : "s"} failing`, {
        description,
        duration: 10000,
      });
      entry.summary += `${failing.length} route(s) failing.`;
    }

    if (entry.summary) {
      setLastAlert(entry);
      saveAlert(entry);
      // Fire email alert (best-effort). Only for new signatures — suppression above
      // already returned early when the signature was acknowledged.
      if (s.emailAlertsEnabled) {
        void sendSitemapAlertEmail({
          summary: entry.summary,
          sitemapFailed: entry.sitemapFailed,
          failing: entry.failing,
          sitemap: r.sitemap,
          ranAt: r.ranAt,
        }).then((res: SendResult) => {
          if (res.ok) {
            toast.success("Alert email sent", {
              description: "Delivered to the server-configured recipients.",
            });
          } else {
            toast.error("Alert email failed", { description: res.error });
          }
        });
      }
    }
  }, []);

  const runNow = useCallback(async () => {
    setRunning(true);
    try {
      const r = await runSitemapCheck();
      setResult(r);
      saveLastResult(r);
      triggerAlerts(r, settingsRef.current);
    } finally {
      setRunning(false);
    }
  }, [triggerAlerts]);

  // Scheduled auto-run
  useEffect(() => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (!settings.enabled) return;
    const ms = Math.max(1, settings.intervalMinutes) * 60 * 1000;
    // Run immediately if we have no result or last run is stale
    const last = loadLastResult();
    if (!last || Date.now() - last.ranAt > ms) void runNow();
    timerRef.current = setInterval(() => void runNow(), ms);
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [settings.enabled, settings.intervalMinutes, runNow]);

  const update = (patch: Partial<MonitorSettings>) => {
    const next = { ...settings, ...patch };
    setSettings(next);
    saveSettings(next);
  };

  const downloadJson = () => {
    if (!result) return;
    const payload = JSON.stringify(result, null, 2);
    const blob = new Blob([payload], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `sitemap-monitor-${new Date(result.ranAt).toISOString().replace(/[:.]/g, "-")}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const acknowledgeAlert = () => {
    if (!lastAlert) return;
    const next: AlertEntry = { ...lastAlert, acknowledged: true, acknowledgedAt: Date.now() };
    setLastAlert(next);
    saveAlert(next);
    toast.success("Alert acknowledged", {
      description: "You won't be notified again until the failing set changes or clears.",
    });
  };

  const resolveAlert = () => {
    setLastAlert(null);
    saveAlert(null);
    toast.success("Alert resolved", {
      description: "Cleared. Future failures will trigger new alerts.",
    });
  };

  const failCount = result?.routes.filter((r) => r.status === "fail").length ?? 0;
  const okCount = result?.routes.filter((r) => r.status === "ok").length ?? 0;
  const slowCount = result?.routes.filter((r) => r.status === "slow").length ?? 0;

  return (
    <div className="rounded-xl border border-border bg-card p-5">
      <div className="flex items-start justify-between gap-4 mb-4">
        <div>
          <h3 className="text-lg font-semibold">Sitemap monitor</h3>
          <p className="text-sm text-muted-foreground">
            Automatically re-runs sitemap validation and stores the latest results.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span className="hidden sm:inline-flex items-center gap-1 text-xs text-muted-foreground">
            <Bell className="h-3.5 w-3.5" />
            {settings.alertsEnabled ? "Alerts on" : "Alerts off"}
          </span>
          <button
            onClick={downloadJson}
            disabled={!result}
            className="inline-flex items-center gap-2 rounded-lg border border-border bg-background px-3 py-2 text-sm font-medium hover:bg-accent transition-colors disabled:opacity-50"
            aria-label="Download latest sitemap monitor results as JSON"
          >
            <Download className="h-4 w-4" />
            Download JSON
          </button>
          <button
            onClick={() => void runNow()}
            disabled={running}
            className="inline-flex items-center gap-2 rounded-lg border border-border bg-background px-3 py-2 text-sm font-medium hover:bg-accent transition-colors disabled:opacity-50"
          >
            {running ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
            Run now
          </button>
        </div>
      </div>

      {/* Toggle + interval */}
      <div className="flex flex-wrap items-center gap-4 mb-5 rounded-lg bg-muted/40 p-3">
        <label className="flex items-center gap-2 text-sm font-medium cursor-pointer">
          <input
            type="checkbox"
            checked={settings.enabled}
            onChange={(e) => update({ enabled: e.target.checked })}
            className="h-4 w-4 accent-primary"
          />
          Auto-run enabled
        </label>
        <label className="flex items-center gap-2 text-sm">
          <span className="text-muted-foreground">Every</span>
          <select
            value={settings.intervalMinutes}
            onChange={(e) => update({ intervalMinutes: Number(e.target.value) })}
            className="rounded-md border border-border bg-background px-2 py-1 text-sm"
          >
            <option value={5}>5 minutes</option>
            <option value={15}>15 minutes</option>
            <option value={60}>1 hour</option>
            <option value={360}>6 hours</option>
            <option value={1440}>24 hours</option>
          </select>
        </label>
        <a
          href="/sitemap-check"
          className="ml-auto inline-flex items-center gap-1 text-sm text-primary hover:underline"
        >
          Full report <ExternalLink className="h-3.5 w-3.5" />
        </a>
      </div>

      {/* Alerts config */}
      <div className="flex flex-wrap items-center gap-4 mb-5 rounded-lg border border-border bg-background p-3">
        <label className="flex items-center gap-2 text-sm font-medium cursor-pointer">
          <input
            type="checkbox"
            checked={settings.alertsEnabled}
            onChange={(e) => update({ alertsEnabled: e.target.checked })}
            className="h-4 w-4 accent-primary"
          />
          <Bell className="h-4 w-4" /> Enable alerts
        </label>
        <label className={`flex items-center gap-2 text-sm ${!settings.alertsEnabled ? "opacity-50" : ""}`}>
          <input
            type="checkbox"
            disabled={!settings.alertsEnabled}
            checked={settings.alertOnSitemapFail}
            onChange={(e) => update({ alertOnSitemapFail: e.target.checked })}
            className="h-4 w-4 accent-primary"
          />
          Alert when sitemap.xml fails
        </label>
        <label className={`flex items-center gap-2 text-sm ${!settings.alertsEnabled ? "opacity-50" : ""}`}>
          <span className="text-muted-foreground">Alert when failing routes ≥</span>
          <input
            type="number"
            min={1}
            max={20}
            disabled={!settings.alertsEnabled}
            value={settings.failThreshold}
            onChange={(e) => update({ failThreshold: Math.max(1, Number(e.target.value) || 1) })}
            className="w-16 rounded-md border border-border bg-background px-2 py-1 text-sm"
          />
        </label>
      </div>

      {/* Email alerts config */}
      <div className="flex flex-wrap items-center gap-4 mb-5 rounded-lg border border-border bg-background p-3">
        <label className="flex items-center gap-2 text-sm font-medium cursor-pointer">
          <input
            type="checkbox"
            disabled={!settings.alertsEnabled}
            checked={settings.emailAlertsEnabled}
            onChange={(e) => update({ emailAlertsEnabled: e.target.checked })}
            className="h-4 w-4 accent-primary"
          />
          Email me on alerts
        </label>
        <span className="flex-1 min-w-[240px] text-xs text-muted-foreground">
          Recipients are managed server-side (<code className="font-mono">SITEMAP_ALERT_RECIPIENTS</code>)
          and require an admin session, so this page can no longer e-mail arbitrary addresses.
        </span>
        <span className="text-xs text-muted-foreground w-full sm:w-auto">
          Requires a verified sender domain (Cloud → Emails).
        </span>
      </div>

      {/* Latest alert panel */}
      {lastAlert && (
        <div className="mb-5 rounded-lg border border-destructive/40 bg-destructive/5 p-4">
          <div className="flex items-center gap-2 mb-2 text-destructive">
            <AlertTriangle className="h-4 w-4" />
            <span className="text-sm font-semibold">Latest alert</span>
            {lastAlert.acknowledged && (
              <span className="rounded-full bg-destructive/10 px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide">
                Acknowledged
              </span>
            )}
            <span className="ml-auto text-xs text-muted-foreground">
              {new Date(lastAlert.at).toLocaleString()}
            </span>
          </div>
          {lastAlert.sitemapFailed && result && (
            <div className="mb-2 text-sm text-destructive">
              sitemap.xml — HTTP {result.sitemap.code ?? "?"}
              {result.sitemap.statusText ? ` ${result.sitemap.statusText}` : ""}
              {result.sitemap.durationMs !== undefined ? ` · ${result.sitemap.durationMs}ms` : ""}
              {result.sitemap.error ? ` · ${result.sitemap.error}` : ""}
            </div>
          )}
          {lastAlert.failing.length > 0 && (
            <ul className="space-y-1">
              {lastAlert.failing.map((f) => (
                <li key={f.url} className="text-sm text-destructive">
                  {f.url} — HTTP {f.code ?? "?"}
                  {f.statusText ? ` ${f.statusText}` : ""}
                  {f.durationMs !== undefined ? ` · ${f.durationMs}ms` : ""}
                  {f.error ? ` · ${f.error}` : ""}
                </li>
              ))}
            </ul>
          )}
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {!lastAlert.acknowledged && (
              <button
                onClick={acknowledgeAlert}
                className="inline-flex items-center gap-1.5 rounded-md border border-destructive/40 bg-background px-3 py-1.5 text-xs font-medium text-destructive hover:bg-destructive/10 transition-colors"
              >
                Acknowledge
              </button>
            )}
            <button
              onClick={resolveAlert}
              className="inline-flex items-center gap-1.5 rounded-md border border-border bg-background px-3 py-1.5 text-xs font-medium hover:bg-accent transition-colors"
            >
              Mark resolved
            </button>
            {lastAlert.acknowledged && lastAlert.acknowledgedAt && (
              <span className="text-xs text-muted-foreground">
                Acknowledged {new Date(lastAlert.acknowledgedAt).toLocaleString()} · won't retrigger until the failing set changes.
              </span>
            )}
          </div>
        </div>
      )}

      {/* Results */}
      {result ? (
        <>
          <div className="grid grid-cols-3 gap-3 mb-4">
            <Stat
              label="Sitemap"
              value={result.sitemap.ok ? "OK" : "Failed"}
              hint={
                result.sitemap.code
                  ? `HTTP ${result.sitemap.code}${result.sitemap.durationMs !== undefined ? ` · ${result.sitemap.durationMs}ms` : ""}`
                  : result.sitemap.error ?? ""
              }
              ok={result.sitemap.ok}
            />
            <Stat label="URLs listed" value={String(result.sitemap.urlCount)} hint="in sitemap.xml" ok={result.sitemap.urlCount > 0} />
            <Stat
              label="Routes"
              value={`${okCount}/${okCount + failCount + slowCount}`}
              hint={
                failCount === 0
                  ? slowCount === 0
                    ? "All passing"
                    : `${slowCount} slow`
                  : `${failCount} failing${slowCount ? `, ${slowCount} slow` : ""}`
              }
              ok={failCount === 0}
            />
          </div>
          {result.sitemap.error && (
            <div className="mb-3 rounded-lg border border-destructive/40 bg-destructive/5 px-3 py-2 text-xs text-destructive">
              sitemap.xml: {result.sitemap.error}
            </div>
          )}
          <ul className="divide-y divide-border rounded-lg border border-border">
            {result.routes.map((r) => (
              <li key={r.url} className="flex flex-col gap-1 px-3 py-2 text-sm">
                <div className="flex items-center gap-3">
                  {r.status === "ok" ? (
                    <CheckCircle2 className="h-4 w-4 text-emerald-500 shrink-0" />
                  ) : r.status === "slow" ? (
                    <AlertTriangle className="h-4 w-4 text-primary shrink-0" />
                  ) : (
                    <XCircle className="h-4 w-4 text-destructive shrink-0" />
                  )}
                  <code className="font-mono text-xs">{r.url}</code>
                  <span className="ml-auto flex items-center gap-2 text-xs text-muted-foreground">
                    {r.code !== undefined && (
                      <span className={r.status === "fail" ? "text-destructive font-medium" : ""}>
                        HTTP {r.code}
                        {r.statusText ? ` ${r.statusText}` : ""}
                      </span>
                    )}
                    {r.durationMs !== undefined && <span>{r.durationMs}ms</span>}
                  </span>
                </div>
                {r.error && (
                  <div className="ml-7 text-xs text-destructive">{r.error}</div>
                )}
              </li>
            ))}
          </ul>
          <div className="mt-3 flex items-center gap-1.5 text-xs text-muted-foreground">
            <Clock className="h-3.5 w-3.5" />
            Last run {new Date(result.ranAt).toLocaleString()}
          </div>
        </>
      ) : (
        <p className="text-sm text-muted-foreground">No results yet. Click "Run now" or enable auto-run.</p>
      )}
    </div>
  );
}

function Stat({ label, value, hint, ok }: { label: string; value: string; hint: string; ok: boolean }) {
  return (
    <div className={`rounded-lg border p-3 ${ok ? "border-border" : "border-destructive/40 bg-destructive/5"}`}>
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className={`text-lg font-semibold ${ok ? "" : "text-destructive"}`}>{value}</div>
      <div className="text-xs text-muted-foreground mt-0.5 truncate">{hint}</div>
    </div>
  );
}
