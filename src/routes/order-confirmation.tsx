import { createFileRoute, Link, useSearch } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { CheckCircle2, MapPin, ArrowRight, Loader2 } from "lucide-react";
import { formatINR } from "@/lib/cart-store";
import { orderStatusLabel, orderStatusMessage, orderStatusTone } from "@/lib/order-status";
import { ORDER_ID_PATTERN } from "@/lib/orders-server";
import { readCustomerOrder, type CustomerOrder } from "@/lib/orders-server";

export const Route = createFileRoute("/order-confirmation")({
  head: () => ({
    meta: [
      { title: "Order confirmed — DoorDrop" },
      { name: "description", content: "Your order is on its way." },
      { name: "robots", content: "noindex" },
    ],
  }),
  validateSearch: (raw: Record<string, unknown>) => ({
    id: typeof raw.id === "string" ? raw.id : "",
  }),
  component: OrderConfirmation,
});

type State =
  | { kind: "loading" }
  | { kind: "ready"; order: CustomerOrder }
  | { kind: "missing" }
  | { kind: "error"; message: string };

function OrderConfirmation() {
  const { id } = useSearch({ from: "/order-confirmation" });
  const [state, setState] = useState<State>({ kind: "loading" });

  useEffect(() => {
    let cancelled = false;
    if (!ORDER_ID_PATTERN.test(id)) {
      setState({ kind: "missing" });
      return;
    }
    setState({ kind: "loading" });
    readCustomerOrder(id)
      .then((order) => {
        if (cancelled) return;
        setState(order ? { kind: "ready", order } : { kind: "missing" });
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        setState({
          kind: "error",
          message: error instanceof Error ? error.message : "We couldn't load this order.",
        });
      });
    return () => {
      cancelled = true;
    };
  }, [id]);

  return (
    <div className="min-h-[80vh] grid place-items-center px-4 py-16 relative overflow-hidden">
      <div className="pointer-events-none absolute inset-0 -z-0">
        <div className="absolute top-1/4 left-1/2 -translate-x-1/2 h-72 w-72 rounded-full bg-amber-gradient opacity-20 blur-3xl" />
      </div>

      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5 }}
        className="max-w-lg w-full text-center"
      >
        <motion.div
          initial={{ scale: 0 }}
          animate={{ scale: 1 }}
          transition={{ delay: 0.1, type: "spring", stiffness: 260, damping: 18 }}
          className="mx-auto h-24 w-24 rounded-full bg-amber-gradient grid place-items-center shadow-glow"
        >
          {state.kind === "loading" ? (
            <Loader2 className="h-12 w-12 text-primary-foreground animate-spin" strokeWidth={2} />
          ) : (
            <motion.div
              initial={{ scale: 0, rotate: -90 }}
              animate={{ scale: 1, rotate: 0 }}
              transition={{ delay: 0.35, type: "spring", stiffness: 300, damping: 14 }}
            >
              <CheckCircle2 className="h-12 w-12 text-primary-foreground" strokeWidth={2} />
            </motion.div>
          )}
        </motion.div>

        {state.kind === "ready" ? (
          <>
            <p className="text-xs text-primary font-mono uppercase tracking-widest mt-6">
              Order #{state.order.orderNumber}
            </p>
            <h1 className="font-display text-4xl md:text-5xl mt-2">Order confirmed!</h1>
            <p className="text-muted-foreground mt-3">{orderStatusMessage(state.order.status)}</p>

            <div className="mt-6 rounded-2xl bg-card border border-border p-5 text-left shadow-card">
              <div className="flex items-center justify-between gap-3">
                <p className="font-display text-lg">{state.order.restaurantName}</p>
                <span
                  className={`text-xs font-semibold px-2.5 py-1 rounded-full ${
                    orderStatusTone(state.order.status) === "success"
                      ? "bg-success/20 text-success"
                      : orderStatusTone(state.order.status) === "danger"
                        ? "bg-destructive/20 text-destructive"
                        : "bg-primary/20 text-primary"
                  }`}
                >
                  {orderStatusLabel(state.order.status)}
                </span>
              </div>
              <div className="mt-3 space-y-1.5 text-sm">
                {state.order.items.map((line) => (
                  <div key={`${line.name}-${line.qty}`} className="flex justify-between">
                    <span className="text-muted-foreground">
                      <span className="text-foreground font-mono">{line.qty}×</span> {line.name}
                    </span>
                    <span className="font-mono">{formatINR(line.lineTotal)}</span>
                  </div>
                ))}
              </div>
              <div className="my-3 h-px bg-border" />
              <div className="flex justify-between items-baseline">
                <span className="font-display text-lg">Total</span>
                <span className="font-display text-2xl text-amber-gradient">
                  {formatINR(state.order.total)}
                </span>
              </div>
              <p className="mt-2 text-xs text-muted-foreground">
                {state.order.paymentMethod === "COD"
                  ? "Cash on delivery — pay when your order arrives."
                  : "Payment is pending. We'll update this order once your payment is confirmed."}
              </p>
            </div>

            <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
              <Link
                to="/tracking"
                search={{ id: state.order.id }}
                className="inline-flex items-center gap-2 rounded-full bg-amber-gradient text-primary-foreground font-semibold px-6 h-12 shadow-glow hover:scale-[1.02] active:scale-95 transition"
              >
                <MapPin className="h-4 w-4" /> Track your order <ArrowRight className="h-4 w-4" />
              </Link>
              <Link
                to="/"
                className="inline-flex items-center rounded-full border border-border px-6 h-12 text-sm font-medium hover:border-primary/50"
              >
                Order something else
              </Link>
            </div>
          </>
        ) : state.kind === "loading" ? (
          <>
            <p className="text-xs text-primary font-mono uppercase tracking-widest mt-6">
              Loading order…
            </p>
            <h1 className="font-display text-4xl md:text-5xl mt-2">Fetching your order</h1>
            <p className="text-muted-foreground mt-3">This only takes a moment.</p>
          </>
        ) : (
          <>
            <h1 className="font-display text-4xl md:text-5xl mt-6">
              {state.kind === "missing" ? "Order not found" : "Couldn't load this order"}
            </h1>
            <p className="text-muted-foreground mt-3">
              {state.kind === "missing"
                ? "We couldn't find that order on your account. Check your order history."
                : state.message}
            </p>
            <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
              <Link
                to="/profile"
                className="inline-flex items-center gap-2 rounded-full bg-amber-gradient text-primary-foreground font-semibold px-6 h-12 shadow-glow hover:scale-[1.02] active:scale-95 transition"
              >
                Your orders <ArrowRight className="h-4 w-4" />
              </Link>
              <Link
                to="/"
                className="inline-flex items-center rounded-full border border-border px-6 h-12 text-sm font-medium hover:border-primary/50"
              >
                Browse kitchens
              </Link>
            </div>
          </>
        )}
      </motion.div>
    </div>
  );
}
