import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { motion } from "framer-motion";
import {
  AlertTriangle,
  LayoutDashboard,
  RefreshCw,
  Search,
  ShoppingBag,
  Store,
  TrendingUp,
  Users,
} from "lucide-react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { SitemapMonitor } from "@/components/SitemapMonitor";
import { RequireAuth } from "@/components/RequireAuth";
import { ADMIN_ROLES } from "@/lib/roles";
import { formatINR } from "@/lib/cart-store";
import { formatPlacedAt } from "@/lib/orders";
import { RESTAURANT_STATUS_LABELS, describePayment } from "@/lib/partner-orders";
import {
  DEFAULT_RANGE_DAYS,
  RANGE_OPTIONS,
  buildDailySeries,
  defaultRange,
  filterOrdersByRange,
  summarizeOrders,
  summarizeRestaurants,
  type AdminOrderRow,
} from "@/lib/admin-metrics";
import { readAdminOrders, readAdminRestaurants } from "@/lib/admin-metrics-server";

export const Route = createFileRoute("/admin")({
  head: () => ({
    meta: [{ title: "Admin · DoorDrop" }, { name: "robots", content: "noindex" }],
  }),
  component: AdminOnlyDashboard,
});

/**
 * Deny-by-default: only a signed-in account whose server-verified
 * `app_metadata.role` is ADMIN reaches this dashboard. The guard is defence in
 * depth; RLS ("Admins read all orders" / "Admins read all restaurants") decides
 * what the queries below can actually return.
 */
function AdminOnlyDashboard() {
  return (
    <RequireAuth roles={ADMIN_ROLES}>
      <AdminDashboard />
    </RequireAuth>
  );
}

type Tab = "overview" | "restaurants" | "orders" | "users";

/**
 * The cuisine pie is the one panel still drawn from the bundled demo numbers.
 * It is labelled as such on screen.
 */
const CUISINE_MIX = [
  { name: "Indian", value: 32 },
  { name: "Italian", value: 22 },
  { name: "Japanese", value: 14 },
  { name: "American", value: 18 },
  { name: "Mexican", value: 8 },
  { name: "Desserts", value: 6 },
];
const PIE = ["#f59e0b", "#fcd34d", "#fb923c", "#f97316", "#eab308", "#a3a3a3"];

const CUISINE_NOTICE = "Demo data — not live analytics";
const USERS_NOTICE =
  "Customer directory unavailable — no approved customer-data source is configured.";

/** `2026-12-13` → `13 Dec`, in UTC, matching the day buckets in the series. */
function dayLabel(date: string): string {
  const parsed = new Date(`${date}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return date;
  return parsed.toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });
}

function AdminDashboard() {
  const [tab, setTab] = useState<Tab>("overview");
  const [q, setQ] = useState("");
  const [days, setDays] = useState<number>(DEFAULT_RANGE_DAYS);

  const range = useMemo(() => defaultRange(days, new Date()), [days]);

  const ordersQuery = useQuery({
    queryKey: ["admin-orders", range.from, range.to],
    queryFn: () => readAdminOrders(range),
    staleTime: 30_000,
  });

  const restaurantsQuery = useQuery({
    queryKey: ["admin-restaurants"],
    queryFn: () => readAdminRestaurants(),
    staleTime: 60_000,
  });

  const orders = useMemo<AdminOrderRow[]>(
    () => (ordersQuery.data?.ok ? ordersQuery.data.rows : []),
    [ordersQuery.data],
  );
  const limited = Boolean(ordersQuery.data?.ok && ordersQuery.data.limited);
  const ordersError = ordersQuery.data && !ordersQuery.data.ok ? ordersQuery.data.message : null;

  const summary = useMemo(
    () => summarizeOrders(filterOrdersByRange(orders, range)),
    [orders, range],
  );
  const series = useMemo(() => buildDailySeries(orders, range), [orders, range]);
  const restaurantSummary = useMemo(
    () =>
      summarizeRestaurants(
        restaurantsQuery.data?.ok ? restaurantsQuery.data.rows : [],
        filterOrdersByRange(orders, range),
      ),
    [restaurantsQuery.data, orders, range],
  );

  const chartData = useMemo(
    () => series.map((point) => ({ ...point, label: dayLabel(point.date) })),
    [series],
  );

  const kitchensLoading = restaurantsQuery.isPending;
  const kitchensError =
    restaurantsQuery.data && !restaurantsQuery.data.ok ? restaurantsQuery.data.message : null;
  const restaurantNameById = new Map(
    (restaurantsQuery.data?.ok ? restaurantsQuery.data.rows : []).map((row) => [row.id, row.name]),
  );

  const visibleOrders = orders.filter((order) =>
    (restaurantNameById.get(order.restaurantId) ?? "").toLowerCase().includes(q.toLowerCase()),
  );

  return (
    <div className="mx-auto max-w-7xl px-4 sm:px-6 py-10">
      <div className="flex flex-wrap items-end justify-between gap-4 mb-8">
        <div>
          <p className="text-xs uppercase tracking-widest text-muted-foreground">Admin console</p>
          <h1 className="font-display text-4xl mt-1">Operations overview</h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex gap-1 p-1 rounded-full glass border border-border">
            {RANGE_OPTIONS.map((option) => (
              <button
                key={option}
                onClick={() => setDays(option)}
                className={`rounded-full px-3 h-8 text-xs font-medium transition ${
                  days === option
                    ? "bg-amber-gradient text-primary-foreground shadow-glow"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {option}d
              </button>
            ))}
          </div>
          <Link
            to="/partner"
            className="rounded-full border border-border px-4 h-10 inline-flex items-center text-sm hover:border-primary/50 transition"
          >
            Partner view →
          </Link>
        </div>
      </div>

      <p className="mb-6 rounded-xl border border-border bg-card px-4 py-3 text-xs text-muted-foreground">
        Orders and kitchens on this page are read live from the database for the last {days} days.
        The cuisine mix is the only demo panel, and it says so on its card.
      </p>

      {limited && (
        <p className="mb-6 rounded-xl border border-primary/30 bg-primary/10 px-4 py-3 text-xs text-primary">
          Showing the newest {orders.length} orders only. Totals are partial, not all-time figures.
        </p>
      )}

      {/* Tabs */}
      <div className="flex gap-1 p-1 rounded-full glass border border-border w-fit mb-6">
        {(
          [
            { k: "overview", label: "Overview", icon: LayoutDashboard },
            { k: "restaurants", label: "Restaurants", icon: Store },
            { k: "orders", label: "Orders", icon: ShoppingBag },
            { k: "users", label: "Users", icon: Users },
          ] as const
        ).map((t) => (
          <button
            key={t.k}
            onClick={() => setTab(t.k)}
            className={`inline-flex items-center gap-1.5 rounded-full px-4 h-9 text-sm font-medium transition ${
              tab === t.k
                ? "bg-amber-gradient text-primary-foreground shadow-glow"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <t.icon className="h-3.5 w-3.5" />
            {t.label}
          </button>
        ))}
      </div>

      {tab === "overview" && (
        <div className="space-y-6">
          {ordersQuery.isPending ? (
            <AdminSkeleton />
          ) : ordersError ? (
            <ReadError
              message={ordersError}
              onRetry={() => {
                void ordersQuery.refetch();
              }}
            />
          ) : (
            <>
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                <Kpi
                  label="Gross order value"
                  value={formatINR(summary.grossOrderValue)}
                  icon={ShoppingBag}
                  hint="all non-cancelled orders"
                />
                <Kpi
                  label="Orders"
                  value={String(summary.orderCount)}
                  icon={ShoppingBag}
                  hint={`last ${days} days · cancelled included`}
                />
                <Kpi
                  label="Average order value"
                  value={formatINR(summary.averageOrderValue)}
                  icon={TrendingUp}
                  hint={`across ${summary.countedOrderCount} non-cancelled orders`}
                />
                <Kpi
                  label="Active kitchens"
                  value={
                    kitchensLoading ? "—" : kitchensError ? "—" : String(restaurantSummary.active)
                  }
                  icon={Store}
                  hint={
                    kitchensError
                      ? "kitchen list unavailable"
                      : `${restaurantSummary.inactive} inactive of ${restaurantSummary.total}`
                  }
                />
              </div>

              {summary.orderCount === 0 && (
                <p className="rounded-xl border border-border bg-card px-4 py-3 text-sm text-muted-foreground">
                  No orders were placed in the last {days} days. The charts below stay empty until
                  one arrives.
                </p>
              )}

              <div className="grid lg:grid-cols-3 gap-5">
                <div className="lg:col-span-2 rounded-2xl bg-card border border-border p-5 shadow-card">
                  <div className="flex items-center justify-between mb-4">
                    <h3 className="font-display text-xl">Gross order value</h3>
                    <span className="text-xs text-muted-foreground font-mono">
                      Last {days} days · UTC
                    </span>
                  </div>
                  <div className="h-72">
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart data={chartData}>
                        <defs>
                          <linearGradient id="rev" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stopColor="#f59e0b" stopOpacity={0.5} />
                            <stop offset="100%" stopColor="#f59e0b" stopOpacity={0} />
                          </linearGradient>
                        </defs>
                        <CartesianGrid
                          strokeDasharray="3 3"
                          stroke="hsl(var(--border))"
                          opacity={0.4}
                        />
                        <XAxis
                          dataKey="label"
                          stroke="hsl(var(--muted-foreground))"
                          fontSize={11}
                        />
                        <YAxis stroke="hsl(var(--muted-foreground))" fontSize={11} />
                        <Tooltip
                          contentStyle={{
                            background: "hsl(var(--card))",
                            border: "1px solid hsl(var(--border))",
                            borderRadius: 12,
                          }}
                        />
                        <Area
                          type="monotone"
                          dataKey="grossOrderValue"
                          name="Gross order value (₹)"
                          stroke="#f59e0b"
                          strokeWidth={2.5}
                          fill="url(#rev)"
                        />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                  <p className="mt-3 text-xs text-muted-foreground">
                    Cancelled orders are excluded from this value. Cash-on-delivery orders still
                    marked payment pending are included, but they are not collected money.
                  </p>
                </div>

                <div className="rounded-2xl bg-card border border-border p-5 shadow-card">
                  <div className="flex items-start justify-between mb-4 gap-2">
                    <h3 className="font-display text-xl">Cuisine mix</h3>
                    <span className="rounded-full border border-border px-2 py-0.5 text-[10px] uppercase tracking-wide text-muted-foreground">
                      {CUISINE_NOTICE}
                    </span>
                  </div>
                  <div className="h-72">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={CUISINE_MIX}
                          innerRadius={55}
                          outerRadius={95}
                          dataKey="value"
                          paddingAngle={3}
                        >
                          {CUISINE_MIX.map((_, i) => (
                            <Cell key={i} fill={PIE[i % PIE.length]} />
                          ))}
                        </Pie>
                        <Tooltip
                          contentStyle={{
                            background: "hsl(var(--card))",
                            border: "1px solid hsl(var(--border))",
                            borderRadius: 12,
                          }}
                        />
                      </PieChart>
                    </ResponsiveContainer>
                  </div>
                  <div className="mt-3 grid grid-cols-2 gap-y-1.5 text-xs">
                    {CUISINE_MIX.map((c, i) => (
                      <div key={c.name} className="inline-flex items-center gap-2">
                        <span
                          className="h-2 w-2 rounded-full"
                          style={{ background: PIE[i % PIE.length] }}
                        />
                        <span className="text-muted-foreground">{c.name}</span>
                        <span className="ml-auto font-mono">{c.value}%</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              <div className="rounded-2xl bg-card border border-border p-5 shadow-card">
                <div className="flex items-center justify-between mb-4">
                  <h3 className="font-display text-xl">Orders per day</h3>
                  <span className="text-xs text-muted-foreground font-mono">live count</span>
                </div>
                <div className="h-56">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={chartData}>
                      <CartesianGrid
                        strokeDasharray="3 3"
                        stroke="hsl(var(--border))"
                        opacity={0.4}
                      />
                      <XAxis dataKey="label" stroke="hsl(var(--muted-foreground))" fontSize={11} />
                      <YAxis
                        stroke="hsl(var(--muted-foreground))"
                        fontSize={11}
                        allowDecimals={false}
                      />
                      <Tooltip
                        contentStyle={{
                          background: "hsl(var(--card))",
                          border: "1px solid hsl(var(--border))",
                          borderRadius: 12,
                        }}
                      />
                      <Bar dataKey="orders" name="Orders" fill="#f59e0b" radius={[8, 8, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <StatusStrip orders={orders} />

              <SitemapMonitor />
            </>
          )}
        </div>
      )}

      {tab === "restaurants" && (
        <div className="rounded-2xl bg-card border border-border overflow-hidden">
          <div className="p-4 border-b border-border flex items-center gap-3">
            <Search className="h-4 w-4 text-muted-foreground" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search kitchens…"
              className="bg-transparent outline-none text-sm flex-1 placeholder:text-muted-foreground"
            />
          </div>
          {restaurantsQuery.isPending ? (
            <div className="p-5 space-y-3">
              {[0, 1, 2].map((i) => (
                <div key={i} className="h-10 rounded-lg bg-secondary animate-pulse" />
              ))}
            </div>
          ) : kitchensError ? (
            <div className="p-5">
              <ReadError
                message={kitchensError}
                onRetry={() => {
                  void restaurantsQuery.refetch();
                }}
              />
            </div>
          ) : restaurantSummary.rows.length === 0 ? (
            <p className="p-5 text-sm text-muted-foreground">No kitchens are visible.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-xs uppercase text-muted-foreground bg-muted/30">
                  <tr>
                    <th className="text-left px-5 py-3">Kitchen</th>
                    <th className="text-right px-5 py-3">Status</th>
                    <th className="text-right px-5 py-3">Orders ({days}d)</th>
                    <th className="text-right px-5 py-3">Gross value ({days}d)</th>
                  </tr>
                </thead>
                <tbody>
                  {restaurantSummary.rows
                    .filter((r) => r.name.toLowerCase().includes(q.toLowerCase()))
                    .map((r) => (
                      <tr
                        key={r.id}
                        className="border-t border-border hover:bg-muted/20 transition"
                      >
                        <td className="px-5 py-3 font-medium">{r.name}</td>
                        <td className="px-5 py-3 text-right">
                          <span
                            className={`inline-flex rounded-full px-2 py-0.5 text-xs ${
                              r.isActive
                                ? "bg-primary/15 text-primary"
                                : "bg-muted text-muted-foreground"
                            }`}
                          >
                            {r.isActive ? "Active" : "Inactive"}
                          </span>
                        </td>
                        <td className="px-5 py-3 text-right font-mono">{r.orderCount}</td>
                        <td className="px-5 py-3 text-right font-mono">
                          {formatINR(r.grossOrderValue)}
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {tab === "orders" && (
        <div className="space-y-4">
          {ordersQuery.isPending ? (
            <AdminSkeleton rows={5} />
          ) : ordersError ? (
            <ReadError
              message={ordersError}
              onRetry={() => {
                void ordersQuery.refetch();
              }}
            />
          ) : visibleOrders.length === 0 ? (
            <p className="rounded-2xl border border-border bg-card px-5 py-6 text-sm text-muted-foreground">
              No orders in the last {days} days match this view.
            </p>
          ) : (
            <div className="rounded-2xl bg-card border border-border overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-xs uppercase text-muted-foreground bg-muted/30">
                  <tr>
                    <th className="text-left px-5 py-3">Order</th>
                    <th className="text-left px-5 py-3">Kitchen</th>
                    <th className="text-left px-5 py-3">Placed</th>
                    <th className="text-left px-5 py-3">Payment</th>
                    <th className="text-right px-5 py-3">Total</th>
                    <th className="text-right px-5 py-3">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleOrders.map((order) => (
                    <tr
                      key={order.id}
                      className="border-t border-border hover:bg-muted/20 transition"
                    >
                      <td className="px-5 py-3 font-mono">{order.orderNumber}</td>
                      <td className="px-5 py-3">
                        {restaurantNameById.get(order.restaurantId) ?? "—"}
                      </td>
                      <td className="px-5 py-3 text-muted-foreground text-xs">
                        {formatPlacedAt(order.placedAt)}
                      </td>
                      <td className="px-5 py-3 text-muted-foreground text-xs">
                        {describePayment(order.paymentMethod, order.paymentStatus)}
                      </td>
                      <td className="px-5 py-3 text-right font-mono">{formatINR(order.total)}</td>
                      <td className="px-5 py-3 text-right">
                        <StatusPill status={order.status} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="text-xs text-muted-foreground">
            Only order number, kitchen, time, payment state, total and status are shown. Customer
            identity and address are not read by this page.
          </p>
        </div>
      )}

      {tab === "users" && (
        <div className="rounded-2xl bg-card border border-border p-6">
          <div className="flex items-start gap-3">
            <div className="h-10 w-10 rounded-full bg-muted grid place-items-center">
              <Users className="h-5 w-5 text-muted-foreground" />
            </div>
            <div>
              <p className="font-medium">{USERS_NOTICE}</p>
              <p className="mt-1 text-sm text-muted-foreground">
                Customer accounts live in Supabase Auth, which this dashboard cannot read. No sample
                people, emails, order counts or spending figures are shown here.
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/** Status counts for every deployed value, with an honest "unknown" bucket. */
function StatusStrip({ orders }: { orders: readonly AdminOrderRow[] }) {
  const summary = summarizeOrders(orders);
  const entries = Object.entries(summary.statusCounts).filter(([, count]) => count > 0);
  if (entries.length === 0) return null;
  return (
    <div className="rounded-2xl bg-card border border-border p-5 shadow-card">
      <h3 className="font-display text-xl mb-3">Orders by status</h3>
      <div className="flex flex-wrap gap-2 text-xs">
        {entries.map(([status, count]) => (
          <span
            key={status}
            className="inline-flex items-center gap-2 rounded-full border border-border px-3 py-1"
          >
            <span className="text-muted-foreground">
              {status === "UNKNOWN"
                ? "Unknown status"
                : (RESTAURANT_STATUS_LABELS[status as keyof typeof RESTAURANT_STATUS_LABELS] ??
                  status)}
            </span>
            <span className="font-mono">{count}</span>
          </span>
        ))}
      </div>
      <p className="mt-3 text-xs text-muted-foreground">
        Values are read from the database enum. Cancelled orders are counted here and excluded from
        gross order value.
      </p>
    </div>
  );
}

function AdminSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="h-28 rounded-2xl bg-secondary animate-pulse" />
        ))}
      </div>
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="h-16 rounded-2xl bg-secondary animate-pulse" />
      ))}
    </div>
  );
}

function ReadError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="rounded-2xl border border-destructive/30 bg-destructive/5 p-5">
      <div className="flex items-start gap-3">
        <AlertTriangle className="h-5 w-5 text-destructive mt-0.5" aria-hidden />
        <div className="flex-1">
          <p className="text-sm text-destructive">{message}</p>
          <p className="mt-1 text-xs text-muted-foreground">
            No sample numbers are shown in place of live data.
          </p>
        </div>
        <button
          onClick={onRetry}
          className="inline-flex items-center gap-2 rounded-lg border border-border bg-card px-3 py-2 text-sm font-medium hover:bg-accent transition"
        >
          <RefreshCw className="h-4 w-4" /> Retry
        </button>
      </div>
    </div>
  );
}

function Kpi({
  label,
  value,
  icon: Icon,
  hint,
}: {
  label: string;
  value: string;
  icon: React.ComponentType<{ className?: string }>;
  hint: string;
}) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      className="rounded-2xl bg-card border border-border p-5 shadow-card"
    >
      <div className="flex items-center justify-between">
        <span className="text-xs uppercase tracking-wider text-muted-foreground">{label}</span>
        <div className="h-8 w-8 rounded-full bg-primary/15 grid place-items-center">
          <Icon className="h-4 w-4 text-primary" />
        </div>
      </div>
      <p className="font-display text-3xl mt-3">{value}</p>
      <p className="text-xs text-muted-foreground mt-1 font-mono">{hint}</p>
    </motion.div>
  );
}

function StatusPill({ status }: { status: string }) {
  const map: Record<string, string> = {
    DELIVERED: "bg-primary/15 text-primary",
    CANCELLED: "bg-destructive/15 text-destructive",
  };
  const label =
    (RESTAURANT_STATUS_LABELS[status as keyof typeof RESTAURANT_STATUS_LABELS] as
      | string
      | undefined) ?? "Unknown";
  return (
    <span
      className={`inline-flex rounded-full px-2 py-0.5 text-xs ${
        map[status] ?? "bg-blue-500/15 text-blue-400"
      }`}
    >
      {label}
    </span>
  );
}
