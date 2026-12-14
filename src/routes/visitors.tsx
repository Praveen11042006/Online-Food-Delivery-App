import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { RefreshCw, Search, Globe, Users } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { RequireAuth } from "@/components/RequireAuth";
import { ADMIN_ROLES } from "@/lib/roles";

const URL_SELF = "https://yum-delivery-vue.lovable.app/visitors";

export const Route = createFileRoute("/visitors")({
  head: () => ({
    meta: [
      { title: "Visitors & search traffic · DoorDrop" },
      {
        name: "description",
        content:
          "See how many DoorDrop visitors arrive from Google and which delivery guides and listings they land on.",
      },
      { name: "robots", content: "noindex" },
      { property: "og:title", content: "Visitors & search traffic · DoorDrop" },
      {
        property: "og:description",
        content: "Traffic sources and top landing pages for DoorDrop.",
      },
      { property: "og:type", content: "website" },
      { property: "og:url", content: URL_SELF },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: VisitorsAdminOnlyPage,
});

/**
 * Page-view analytics are administrative data: the table only allows ADMIN reads
 * (RLS), so the page is gated the same way and never rendered for customers.
 */
function VisitorsAdminOnlyPage() {
  return (
    <RequireAuth roles={ADMIN_ROLES}>
      <VisitorsPage />
    </RequireAuth>
  );
}

type Row = { path: string; source: string; referrer_host: string | null; created_at: string };

const LABELS: Record<string, string> = {
  google: "Google",
  search: "Other search engines",
  social: "Social",
  referral: "Other websites",
  direct: "Direct / unknown",
};

function VisitorsPage() {
  const { data, isLoading, error, refetch, isFetching } = useQuery({
    queryKey: ["page-views"],
    queryFn: async (): Promise<Row[]> => {
      const { data, error } = await supabase
        .from("page_views")
        .select("path, source, referrer_host, created_at")
        .order("created_at", { ascending: false })
        .limit(5000);
      if (error) throw error;
      return (data ?? []) as Row[];
    },
  });

  const rows = data ?? [];
  const total = rows.length;
  const bySource = new Map<string, number>();
  for (const r of rows) bySource.set(r.source, (bySource.get(r.source) ?? 0) + 1);
  const googleRows = rows.filter((r) => r.source === "google");

  const landings = new Map<string, number>();
  for (const r of googleRows) landings.set(r.path, (landings.get(r.path) ?? 0) + 1);
  const topLandings = [...landings.entries()].sort((a, b) => b[1] - a[1]);

  const last7 = rows.filter(
    (r) => Date.now() - new Date(r.created_at).getTime() < 7 * 24 * 60 * 60 * 1000,
  );

  return (
    <main className="mx-auto max-w-4xl px-4 sm:px-6 py-12">
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="text-xs uppercase tracking-widest text-primary font-mono">Traffic</p>
          <h1 className="font-display text-4xl mt-2">Where visitors come from</h1>
          <p className="text-muted-foreground mt-3 max-w-2xl text-sm">
            Every new visit records its landing page and referring site. Numbers start from the
            moment tracking went live — earlier visits are not included.
          </p>
        </div>
        <button
          onClick={() => refetch()}
          className="inline-flex items-center gap-2 rounded-lg border border-border bg-card px-3 py-2 text-sm font-medium hover:bg-accent transition"
        >
          <RefreshCw className={`h-4 w-4 ${isFetching ? "animate-spin" : ""}`} /> Refresh
        </button>
      </div>

      {isLoading && <p className="mt-10 text-sm text-muted-foreground">Loading visits…</p>}
      {error && (
        <p className="mt-10 text-sm text-destructive">Could not load visits. Try refreshing.</p>
      )}

      {!isLoading && !error && (
        <>
          <div className="mt-8 grid gap-4 sm:grid-cols-3">
            <Stat icon={<Users className="h-4 w-4" />} label="Total visits" value={total} />
            <Stat
              icon={<Search className="h-4 w-4" />}
              label="From Google"
              value={bySource.get("google") ?? 0}
            />
            <Stat icon={<Globe className="h-4 w-4" />} label="Last 7 days" value={last7.length} />
          </div>

          <section className="mt-12">
            <h2 className="font-display text-2xl mb-4">Traffic sources</h2>
            {total === 0 ? (
              <p className="text-sm text-muted-foreground">No visits recorded yet.</p>
            ) : (
              <ul className="rounded-2xl border border-border bg-card divide-y divide-border">
                {[...bySource.entries()]
                  .sort((a, b) => b[1] - a[1])
                  .map(([source, count]) => (
                    <li key={source} className="flex items-center gap-4 px-5 py-3 text-sm">
                      <span className="font-medium">{LABELS[source] ?? source}</span>
                      <span className="ml-auto text-muted-foreground">
                        {Math.round((count / total) * 100)}%
                      </span>
                      <span className="w-12 text-right font-mono">{count}</span>
                    </li>
                  ))}
              </ul>
            )}
          </section>

          <section className="mt-12">
            <h2 className="font-display text-2xl mb-4">
              Pages people landed on from Google ({googleRows.length})
            </h2>
            {topLandings.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                No Google visits recorded yet. Once the site is indexed and someone arrives from a
                search result, the guide or listing they opened shows up here.
              </p>
            ) : (
              <ul className="rounded-2xl border border-border bg-card divide-y divide-border">
                {topLandings.map(([path, count]) => (
                  <li key={path} className="flex items-center gap-4 px-5 py-3 text-sm">
                    <Link to={path} className="font-mono truncate hover:text-primary">
                      {path}
                    </Link>
                    <span className="ml-auto w-12 text-right font-mono">{count}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}
    </main>
  );
}

function Stat({ icon, label, value }: { icon: React.ReactNode; label: string; value: number }) {
  return (
    <div className="rounded-2xl border border-border bg-card p-5">
      <p className="flex items-center gap-2 text-xs uppercase tracking-wide text-muted-foreground">
        {icon} {label}
      </p>
      <p className="mt-2 font-display text-3xl">{value}</p>
    </div>
  );
}
