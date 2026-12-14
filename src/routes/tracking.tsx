import { createFileRoute, Link, useSearch } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { motion } from "framer-motion";
import { Check, ChefHat, PackageCheck, Bike, PartyPopper, Loader2, ArrowRight } from "lucide-react";
import { formatINR } from "@/lib/cart-store";
import {
  TRACKING_STEP_LABELS,
  orderStatusLabel,
  orderStatusMessage,
  trackingStepIndex,
} from "@/lib/order-status";
import { readCustomerOrder, readCustomerOrders, type CustomerOrder } from "@/lib/orders-server";

export const Route = createFileRoute("/tracking")({
  head: () => ({
    meta: [
      { title: "Track your order — DoorDrop" },
      {
        name: "description",
        content: "Follow your DoorDrop order from the kitchen to your door.",
      },
      { property: "og:title", content: "Track your order — DoorDrop" },
      { property: "og:url", content: "https://yum-delivery-vue.lovable.app/tracking" },
      { name: "robots", content: "noindex" },
    ],
    links: [{ rel: "canonical", href: "https://yum-delivery-vue.lovable.app/tracking" }],
  }),
  validateSearch: (raw: Record<string, unknown>) => ({
    id: typeof raw.id === "string" ? raw.id : "",
  }),
  component: Tracking,
});

const STEP_ICONS = [Check, Check, ChefHat, PackageCheck, Bike, PartyPopper];

type State =
  | { kind: "loading" }
  | { kind: "ready"; order: CustomerOrder }
  | { kind: "empty" }
  | { kind: "error"; message: string };

function Tracking() {
  const { id } = useSearch({ from: "/tracking" });
  const [state, setState] = useState<State>({ kind: "loading" });

  useEffect(() => {
    let cancelled = false;
    setState({ kind: "loading" });

    (async () => {
      try {
        if (id) {
          const order = await readCustomerOrder(id);
          if (cancelled) return;
          setState(order ? { kind: "ready", order } : { kind: "empty" });
          return;
        }
        // No id: show the newest order on this account, which is what a customer
        // arriving from the nav link expects.
        const orders = await readCustomerOrders(1);
        const newest = orders[0];
        if (!newest) {
          if (!cancelled) setState({ kind: "empty" });
          return;
        }
        const order = await readCustomerOrder(newest.id);
        if (cancelled) return;
        setState(order ? { kind: "ready", order } : { kind: "empty" });
      } catch (error: unknown) {
        if (cancelled) return;
        setState({
          kind: "error",
          message: error instanceof Error ? error.message : "We couldn't load this order.",
        });
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [id]);

  const order = state.kind === "ready" ? state.order : null;
  const step = order ? trackingStepIndex(order.status) : null;
  const history = useMemo(() => (order ? [...order.history].reverse() : []), [order]);

  return (
    <div className="mx-auto max-w-7xl px-4 sm:px-6 py-10 pb-24">
      <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}>
        <p className="text-xs text-primary font-mono uppercase tracking-widest">
          {order ? `Order #${order.orderNumber}` : "Track your order"}
        </p>
        <h1 className="font-display text-4xl md:text-5xl mt-1">
          {order ? orderStatusLabel(order.status) : "Your order"}
        </h1>
        <p className="text-muted-foreground mt-2">
          {order
            ? orderStatusMessage(order.status)
            : "Follow your order from the kitchen to your door."}
        </p>
      </motion.div>

      {state.kind === "loading" && (
        <div className="mt-8 flex items-center gap-3 text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading your order…
        </div>
      )}

      {state.kind === "error" && (
        <div className="mt-8 rounded-2xl bg-card border border-border p-6">
          <p className="text-sm text-destructive-foreground">{state.message}</p>
        </div>
      )}

      {state.kind === "empty" && (
        <div className="mt-8 rounded-2xl bg-card border border-border p-8 text-center">
          <p className="font-display text-2xl">
            {id ? "We couldn't find that order" : "No orders to track yet"}
          </p>
          <p className="text-muted-foreground mt-2 text-sm">
            {id
              ? "It may belong to another account, or the link may be out of date."
              : "Place an order and its live status will appear here."}
          </p>
          <Link
            to="/"
            className="mt-5 inline-flex items-center gap-2 rounded-full bg-amber-gradient text-primary-foreground font-semibold px-6 h-11 shadow-glow hover:scale-[1.02] active:scale-95 transition"
          >
            Browse kitchens <ArrowRight className="h-4 w-4" />
          </Link>
        </div>
      )}

      {order && (
        <div className="mt-8 grid lg:grid-cols-5 gap-6">
          <div className="lg:col-span-3 rounded-2xl bg-card border border-border p-6 shadow-card">
            <h2 className="font-display text-2xl">Your order</h2>
            <p className="text-sm text-muted-foreground mt-1">{order.restaurantName}</p>
            <div className="mt-4 space-y-2 text-sm">
              {order.items.map((line) => (
                <div key={`${line.name}-${line.qty}`} className="flex justify-between">
                  <span className="text-muted-foreground">
                    <span className="text-foreground font-mono">{line.qty}×</span> {line.name}
                  </span>
                  <span className="font-mono">{formatINR(line.lineTotal)}</span>
                </div>
              ))}
            </div>
            <div className="my-4 h-px bg-border" />
            <div className="space-y-1.5 text-sm">
              <div className="flex justify-between text-muted-foreground">
                <span>Subtotal</span>
                <span className="font-mono text-foreground">{formatINR(order.subtotal)}</span>
              </div>
              <div className="flex justify-between text-muted-foreground">
                <span>Delivery</span>
                <span className="font-mono text-foreground">{formatINR(order.deliveryFee)}</span>
              </div>
              <div className="flex justify-between text-muted-foreground">
                <span>Taxes</span>
                <span className="font-mono text-foreground">{formatINR(order.taxes)}</span>
              </div>
              {(order.itemDiscount > 0 || order.deliveryDiscount > 0) && (
                <div className="flex justify-between text-muted-foreground">
                  <span>Discount{order.couponCode ? ` (${order.couponCode})` : ""}</span>
                  <span className="font-mono text-foreground">
                    -{formatINR(order.itemDiscount + order.deliveryDiscount)}
                  </span>
                </div>
              )}
            </div>
            <div className="my-4 h-px bg-border" />
            <div className="flex justify-between items-baseline">
              <span className="font-display text-xl">Total</span>
              <span className="font-display text-3xl text-amber-gradient">
                {formatINR(order.total)}
              </span>
            </div>
            <p className="mt-3 text-xs text-muted-foreground">
              {order.paymentMethod === "COD"
                ? "Cash on delivery."
                : "Payment pending confirmation from the provider."}
            </p>
            <p className="mt-4 rounded-xl bg-secondary px-3 py-2 text-xs text-muted-foreground">
              Live rider location isn't available for this order yet. This page shows the status
              your kitchen has actually set.
            </p>
          </div>

          <div className="lg:col-span-2 space-y-5">
            <div className="rounded-2xl bg-card border border-border p-6 shadow-card">
              <h2 className="font-display text-2xl mb-5">Order status</h2>
              <ol className="relative">
                {TRACKING_STEP_LABELS.map((label, index) => {
                  const done = step !== null && index <= step;
                  const Icon = STEP_ICONS[index];
                  return (
                    <li key={label} className="relative pl-10 pb-6 last:pb-0">
                      {index < TRACKING_STEP_LABELS.length - 1 && (
                        <span className="absolute left-[14px] top-7 bottom-0 w-px bg-border overflow-hidden">
                          <motion.span
                            initial={{ scaleY: 0 }}
                            animate={{ scaleY: step !== null && index < step ? 1 : 0 }}
                            transition={{ duration: 0.5 }}
                            style={{ transformOrigin: "top" }}
                            className="block h-full w-full bg-amber-gradient"
                          />
                        </span>
                      )}
                      <motion.span
                        animate={done ? { scale: [1, 1.2, 1] } : {}}
                        transition={{ duration: 0.4 }}
                        className={`absolute left-0 top-0 h-7 w-7 rounded-full grid place-items-center ${
                          done
                            ? "bg-amber-gradient text-primary-foreground shadow-glow"
                            : "bg-secondary text-muted-foreground"
                        }`}
                      >
                        <Icon className="h-3.5 w-3.5" strokeWidth={2.5} />
                      </motion.span>
                      <p
                        className={`text-sm font-medium ${done ? "text-foreground" : "text-muted-foreground"}`}
                      >
                        {label}
                      </p>
                    </li>
                  );
                })}
              </ol>
              {order.status === "CANCELLED" && (
                <p className="mt-4 rounded-xl border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive-foreground">
                  This order was cancelled.
                </p>
              )}
            </div>

            <div className="rounded-2xl bg-card border border-border p-5 shadow-card">
              <h2 className="font-display text-xl mb-3">Order updates</h2>
              <ul className="space-y-2 text-sm">
                {history.map((entry) => (
                  <li key={`${entry.status}-${entry.at}`} className="flex justify-between gap-3">
                    <span className="text-foreground">{orderStatusLabel(entry.status)}</span>
                    <span className="text-xs text-muted-foreground">
                      {new Date(entry.at).toLocaleTimeString("en-IN", {
                        hour: "numeric",
                        minute: "2-digit",
                      })}
                    </span>
                  </li>
                ))}
                {history.length === 0 && (
                  <li className="text-xs text-muted-foreground">No status updates yet.</li>
                )}
              </ul>
              <p className="mt-4 text-xs text-muted-foreground">
                Rider details appear here once a delivery partner is assigned to this order.
              </p>
            </div>

            <Link
              to="/"
              className="block text-center text-sm text-muted-foreground hover:text-primary transition"
            >
              ← Order something else
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}
