import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { motion } from "framer-motion";
import {
  Bike,
  IndianRupee,
  MapPin,
  Package,
  Star,
  Clock,
  CheckCircle2,
  PhoneCall,
} from "lucide-react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { RequireAuth } from "@/components/RequireAuth";
import { ADMIN_ROLES, DELIVERY_ROLES } from "@/lib/roles";
import { useAuth } from "@/stores/auth-store";
import { SAMPLE_DATA_NOTICE, sampleOffset } from "@/lib/demo-data";

export const Route = createFileRoute("/partner")({
  head: () => ({
    meta: [{ title: "Partner · DoorDrop" }, { name: "robots", content: "noindex" }],
  }),
  component: PartnerOnlyDashboard,
});

/**
 * Deny-by-default: only an ADMIN or a signed-in DELIVERY_PARTNER reaches the
 * rider console. The role comes from verified `app_metadata`, never from metadata
 * the account holder can edit.
 */
function PartnerOnlyDashboard() {
  return (
    <RequireAuth roles={DELIVERY_ROLES}>
      <PartnerDashboard />
    </RequireAuth>
  );
}

// Fixed sample numbers: the same values on every render and on the server.
const earnings = Array.from({ length: 7 }, (_, i) => ({
  day: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"][i],
  amount: 620 + Math.round(Math.sin(i) * 140 + i * 55) + sampleOffset(11, i, 90),
  trips: 8 + Math.round(Math.cos(i) * 3 + i / 2),
}));

const available = [
  {
    id: "DD-91204",
    pickup: "Ember & Co.",
    drop: "Indiranagar 12th Main",
    distance: 3.2,
    payout: 78,
    eta: 22,
  },
  {
    id: "DD-91208",
    pickup: "Sakura Bay",
    drop: "Koramangala 5th Blk",
    distance: 4.8,
    payout: 112,
    eta: 28,
  },
  {
    id: "DD-91211",
    pickup: "Fornello",
    drop: "HSR Layout Sector 2",
    distance: 2.6,
    payout: 64,
    eta: 18,
  },
  {
    id: "DD-91214",
    pickup: "Saffron House",
    drop: "Whitefield ITPL",
    distance: 6.1,
    payout: 148,
    eta: 34,
  },
];

const history = [
  { id: "DD-91099", drop: "Domlur", payout: 82, rating: 5, when: "2h ago" },
  { id: "DD-91082", drop: "Jayanagar", payout: 96, rating: 5, when: "4h ago" },
  { id: "DD-91060", drop: "MG Road", payout: 58, rating: 4, when: "Yesterday" },
  { id: "DD-91041", drop: "BTM Layout", payout: 124, rating: 5, when: "Yesterday" },
];

type Tab = "queue" | "earnings" | "history";

function PartnerDashboard() {
  const [tab, setTab] = useState<Tab>("queue");
  const [online, setOnline] = useState(true);
  const role = useAuth((state) => state.role);
  const canSeeAdmin = ADMIN_ROLES.includes(role);

  const total = earnings.reduce((a, b) => a + b.amount, 0);
  const trips = earnings.reduce((a, b) => a + b.trips, 0);

  return (
    <div className="mx-auto max-w-7xl px-4 sm:px-6 py-10">
      <div className="flex flex-wrap items-end justify-between gap-4 mb-8">
        <div className="flex items-center gap-4">
          <div className="h-14 w-14 rounded-full bg-amber-gradient text-primary-foreground grid place-items-center shadow-glow">
            <Bike className="h-6 w-6" />
          </div>
          <div>
            <p className="text-xs uppercase tracking-widest text-muted-foreground">Rider console</p>
            <h1 className="font-display text-4xl mt-1">Hey, Arjun 👋</h1>
          </div>
        </div>
        <div className="flex items-center gap-3">
          {canSeeAdmin && (
            <Link
              to="/admin"
              className="rounded-full border border-border px-4 h-10 inline-flex items-center text-sm hover:border-primary/50 transition"
            >
              Admin view →
            </Link>
          )}
          <button
            onClick={() => setOnline((o) => !o)}
            className={`inline-flex items-center gap-2 rounded-full h-10 px-4 text-sm font-semibold transition ${
              online
                ? "bg-amber-gradient text-primary-foreground shadow-glow"
                : "bg-card border border-border text-muted-foreground"
            }`}
          >
            <span
              className={`h-2 w-2 rounded-full ${online ? "bg-white animate-pulse" : "bg-muted-foreground"}`}
            />
            {online ? "Online" : "Offline"}
          </button>
        </div>
      </div>

      <p className="mb-6 rounded-xl border border-border bg-card px-4 py-3 text-xs text-muted-foreground">
        {SAMPLE_DATA_NOTICE}
      </p>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        <Kpi
          label="Today's earnings"
          value={`₹${earnings[earnings.length - 1].amount}`}
          icon={IndianRupee}
          trend="+18%"
        />
        <Kpi
          label="Trips this week"
          value={String(trips)}
          icon={Package}
          trend={`${earnings[earnings.length - 1].trips} today`}
        />
        <Kpi label="Weekly payout" value={`₹${total}`} icon={IndianRupee} trend="Payout Fri" />
        <Kpi label="Rider rating" value="4.92" icon={Star} trend="Top 5%" />
      </div>

      <div className="flex gap-1 p-1 rounded-full glass border border-border w-fit mb-6">
        {(
          [
            { k: "queue", label: "Available orders" },
            { k: "earnings", label: "Earnings" },
            { k: "history", label: "History" },
          ] as const
        ).map((t) => (
          <button
            key={t.k}
            onClick={() => setTab(t.k)}
            className={`rounded-full px-4 h-9 text-sm font-medium transition ${
              tab === t.k
                ? "bg-amber-gradient text-primary-foreground shadow-glow"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === "queue" && (
        <div className="grid md:grid-cols-2 gap-4">
          {available.map((o, i) => (
            <motion.div
              key={o.id}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: i * 0.06 }}
              className="rounded-2xl bg-card border border-border p-5 shadow-card hover:border-primary/50 transition"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-mono text-muted-foreground">{o.id}</span>
                <span className="inline-flex items-center gap-1 text-xs text-primary font-mono">
                  <Clock className="h-3 w-3" />
                  {o.eta}m
                </span>
              </div>
              <div className="mt-3 space-y-2">
                <div className="flex items-start gap-2">
                  <span className="h-2 w-2 mt-1.5 rounded-full bg-primary" />
                  <div>
                    <p className="text-xs uppercase text-muted-foreground">Pickup</p>
                    <p className="text-sm font-medium">{o.pickup}</p>
                  </div>
                </div>
                <div className="ml-1 border-l border-dashed border-border h-4" />
                <div className="flex items-start gap-2">
                  <MapPin className="h-3 w-3 mt-1 text-muted-foreground" />
                  <div>
                    <p className="text-xs uppercase text-muted-foreground">Drop</p>
                    <p className="text-sm font-medium">{o.drop}</p>
                  </div>
                </div>
              </div>
              <div className="flex items-center justify-between mt-4 pt-4 border-t border-border">
                <div>
                  <p className="font-display text-2xl">₹{o.payout}</p>
                  <p className="text-xs text-muted-foreground">{o.distance} km</p>
                </div>
                <button className="rounded-full bg-amber-gradient text-primary-foreground text-sm font-semibold h-10 px-5 shadow-glow hover:scale-105 active:scale-95 transition">
                  Accept
                </button>
              </div>
            </motion.div>
          ))}
        </div>
      )}

      {tab === "earnings" && (
        <div className="rounded-2xl bg-card border border-border p-5 shadow-card">
          <div className="flex items-center justify-between mb-4">
            <h3 className="font-display text-xl">This week</h3>
            <span className="text-xs text-muted-foreground font-mono">7-day trend</span>
          </div>
          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={earnings}>
                <defs>
                  <linearGradient id="pay" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#f59e0b" stopOpacity={0.5} />
                    <stop offset="100%" stopColor="#f59e0b" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" opacity={0.4} />
                <XAxis dataKey="day" stroke="hsl(var(--muted-foreground))" fontSize={11} />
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
                  dataKey="amount"
                  stroke="#f59e0b"
                  strokeWidth={2.5}
                  fill="url(#pay)"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}

      {tab === "history" && (
        <div className="rounded-2xl bg-card border border-border overflow-hidden">
          <table className="w-full text-sm">
            <thead className="text-xs uppercase text-muted-foreground bg-muted/30">
              <tr>
                <th className="text-left px-5 py-3">Order</th>
                <th className="text-left px-5 py-3">Drop</th>
                <th className="text-right px-5 py-3">Payout</th>
                <th className="text-right px-5 py-3">Rating</th>
                <th className="text-right px-5 py-3">When</th>
                <th className="text-right px-5 py-3">Actions</th>
              </tr>
            </thead>
            <tbody>
              {history.map((h) => (
                <tr key={h.id} className="border-t border-border hover:bg-muted/20 transition">
                  <td className="px-5 py-3 font-mono">{h.id}</td>
                  <td className="px-5 py-3">{h.drop}</td>
                  <td className="px-5 py-3 text-right font-mono">₹{h.payout}</td>
                  <td className="px-5 py-3 text-right">
                    <span className="inline-flex items-center gap-1 text-xs">
                      <Star className="h-3 w-3 fill-primary text-primary" />
                      {h.rating}.0
                    </span>
                  </td>
                  <td className="px-5 py-3 text-right text-muted-foreground text-xs">{h.when}</td>
                  <td className="px-5 py-3 text-right">
                    <button className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-primary transition">
                      <PhoneCall className="h-3 w-3" /> Support
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="p-4 border-t border-border flex items-center gap-2 text-xs text-muted-foreground">
            <CheckCircle2 className="h-3.5 w-3.5 text-primary" />
            All deliveries in the past 30 days completed on time.
          </div>
        </div>
      )}
    </div>
  );
}

function Kpi({
  label,
  value,
  icon: Icon,
  trend,
}: {
  label: string;
  value: string;
  icon: React.ComponentType<{ className?: string }>;
  trend: string;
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
      <p className="text-xs text-primary mt-1 font-mono">{trend}</p>
    </motion.div>
  );
}
