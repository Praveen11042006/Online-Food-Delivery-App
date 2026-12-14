import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { motion } from "framer-motion";
import { useQueryClient } from "@tanstack/react-query";
import {
  Ban,
  ChefHat,
  Clock,
  IndianRupee,
  ListChecks,
  Loader2,
  MapPin,
  Receipt,
  RefreshCw,
  Store,
  Utensils,
  X,
} from "lucide-react";
import { RequireAuth } from "@/components/RequireAuth";
import { RESTAURANT_ROLES } from "@/lib/roles";
import { useAuth } from "@/stores/auth-store";
import { formatINR } from "@/lib/cart-store";
import { formatPlacedAt } from "@/lib/orders";
import type { OrderStatus } from "@/lib/order-status";
import {
  RESTAURANT_STATUS_LABELS,
  describePayment,
  restaurantActions,
  restaurantStatusLabel,
  splitRestaurantOrders,
  summarizeRestaurantDay,
  transitionErrorMessage,
  validateCancellationNote,
  type RestaurantOrderSummary,
  type TransitionOutcome,
} from "@/lib/partner-orders";
import { membershipRoleLabel, type RestaurantMembership } from "@/lib/partner-memberships";
import { transitionRestaurantOrder } from "@/lib/partner-orders-server";
import {
  PARTNER_QUERY_ROOT,
  usePartnerMemberships,
  useRestaurantOrder,
  useRestaurantOrders,
} from "@/lib/use-partner-console";

export const Route = createFileRoute("/restaurant/")({
  head: () => ({
    meta: [{ title: "Restaurant console · DoorDrop" }, { name: "robots", content: "noindex" }],
  }),
  component: RestaurantOnlyConsole,
});

/**
 * Deny-by-default gate: only a signed-in ADMIN, RESTAURANT_OWNER or
 * RESTAURANT_STAFF reaches the console. A membership row is still required, and
 * every read and transition is authorised again by RLS / the RPC.
 */
function RestaurantOnlyConsole() {
  return (
    <RequireAuth roles={RESTAURANT_ROLES}>
      <RestaurantConsole />
    </RequireAuth>
  );
}

function RestaurantConsole() {
  const memberships = usePartnerMemberships(true);
  const [selectedRestaurantId, setSelectedRestaurantId] = useState<string | null>(null);

  if (memberships.isPending) {
    return (
      <div className="mx-auto max-w-7xl px-4 sm:px-6 py-10">
        <div className="h-20 rounded-2xl bg-secondary animate-pulse" />
        <div className="mt-4 grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-28 rounded-2xl bg-secondary animate-pulse" />
          ))}
        </div>
      </div>
    );
  }

  if (memberships.isError) {
    return (
      <ConsoleNotice
        title="We couldn't load your restaurant access"
        body="Check your connection and reload the page. If it keeps failing, contact the DoorDrop team."
      />
    );
  }

  const list = memberships.data ?? [];
  const active =
    (selectedRestaurantId
      ? list.find((membership) => membership.restaurantId === selectedRestaurantId)
      : null) ??
    list[0] ??
    null;

  if (!active) return <NoRestaurantAccess />;

  return (
    <RestaurantWorkspace
      memberships={list}
      active={active}
      onSelectRestaurant={setSelectedRestaurantId}
    />
  );
}

function RestaurantWorkspace({
  memberships,
  active,
  onSelectRestaurant,
}: {
  memberships: readonly RestaurantMembership[];
  active: RestaurantMembership;
  onSelectRestaurant: (restaurantId: string) => void;
}) {
  const queryClient = useQueryClient();
  const ordersQuery = useRestaurantOrders(active.restaurantId);
  const orders = useMemo(() => ordersQuery.data ?? [], [ordersQuery.data]);
  const metrics = useMemo(() => summarizeRestaurantDay(orders, new Date()), [orders]);
  const { live, history } = useMemo(() => splitRestaurantOrders(orders), [orders]);

  const [tab, setTab] = useState<"queue" | "history">("queue");
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ kind: "success" | "error"; text: string } | null>(null);
  const [cancelFor, setCancelFor] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [reasonError, setReasonError] = useState<string | null>(null);

  const runTransition = async (
    order: { id: string; orderNumber: string },
    next: OrderStatus,
    note?: string,
  ) => {
    setBusyOrderId(order.id);
    setNotice(null);

    // `transitionRestaurantOrder` turns a rejected transport promise into a
    // safe failure, and this guard keeps the button usable even if something
    // else throws: the order is never left in a permanent busy state.
    let outcome: TransitionOutcome = {
      ok: false,
      code: "UNKNOWN",
      message: transitionErrorMessage("UNKNOWN"),
    };
    try {
      outcome = await transitionRestaurantOrder({
        orderId: order.id,
        next,
        note: note ?? null,
      });
    } catch {
      // Keep the safe default that is already in `outcome`.
    } finally {
      setBusyOrderId(null);
    }

    if (!outcome.ok) {
      setNotice({ kind: "error", text: transitionErrorMessage(outcome.code) });
      // A rejected transition usually means the row moved on; refresh the queue.
      await queryClient.invalidateQueries({ queryKey: [PARTNER_QUERY_ROOT] });
      return;
    }

    setCancelFor(null);
    setReason("");
    setReasonError(null);
    setNotice({
      kind: "success",
      text: `#${order.orderNumber} is now “${RESTAURANT_STATUS_LABELS[outcome.status]}”.`,
    });
    await queryClient.invalidateQueries({ queryKey: [PARTNER_QUERY_ROOT] });
  };

  const actionState: ActionState = {
    busyOrderId,
    cancelFor,
    reason,
    reasonError,
    onStartCancel: (orderId) => {
      setCancelFor(orderId);
      setReason("");
      setReasonError(null);
    },
    onAbortCancel: () => {
      setCancelFor(null);
      setReason("");
      setReasonError(null);
    },
    onReasonChange: (value) => {
      setReason(value);
      setReasonError(null);
    },
    onAdvance: (order) => {
      void runTransition(order, order.next);
    },
    onConfirmCancel: (order) => {
      const validation = validateCancellationNote(reason);
      if (!validation.ok) {
        setReasonError(validation.message);
        return;
      }
      void runTransition(order, "CANCELLED", validation.note ?? undefined);
    },
  };

  const refreshing = ordersQuery.isFetching && !ordersQuery.isPending;

  return (
    <div className="mx-auto max-w-7xl px-4 sm:px-6 py-10">
      <div className="flex flex-wrap items-end justify-between gap-4 mb-6">
        <div className="flex items-center gap-4">
          <div className="h-14 w-14 rounded-full bg-amber-gradient text-primary-foreground grid place-items-center shadow-glow">
            <ChefHat className="h-6 w-6" />
          </div>
          <div>
            <p className="text-xs uppercase tracking-widest text-muted-foreground">
              Restaurant console
            </p>
            <h1 className="font-display text-4xl mt-1">{active.restaurantName}</h1>
            <p className="text-xs text-muted-foreground mt-1">
              Signed in as {membershipRoleLabel(active.role)} · only this kitchen&apos;s orders are
              visible
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <span className="hidden sm:inline-flex items-center gap-1.5 text-xs text-muted-foreground font-mono">
            <Clock className="h-3 w-3" /> refreshes every 20s
          </span>
          <button
            onClick={() => void ordersQuery.refetch()}
            disabled={refreshing}
            className="inline-flex items-center gap-2 rounded-full border border-border px-4 h-10 text-sm hover:border-primary/50 transition disabled:opacity-60"
          >
            <RefreshCw className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`} />
            Refresh
          </button>
        </div>
      </div>

      {memberships.length > 1 && (
        <div className="flex gap-1 p-1 rounded-full glass border border-border w-fit mb-6 overflow-x-auto max-w-full">
          {memberships.map((membership) => (
            <button
              key={membership.restaurantId}
              onClick={() => {
                onSelectRestaurant(membership.restaurantId);
                setSelectedOrderId(null);
                setNotice(null);
              }}
              className={`inline-flex items-center gap-1.5 rounded-full px-4 h-9 text-sm font-medium whitespace-nowrap transition ${
                membership.restaurantId === active.restaurantId
                  ? "bg-amber-gradient text-primary-foreground shadow-glow"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <Store className="h-3.5 w-3.5" />
              {membership.restaurantName}
            </button>
          ))}
        </div>
      )}

      {notice && (
        <div
          role={notice.kind === "error" ? "alert" : "status"}
          className={`mb-5 rounded-xl border px-4 py-3 text-sm flex items-start justify-between gap-3 ${
            notice.kind === "error"
              ? "border-destructive/40 bg-destructive/10 text-destructive"
              : "border-primary/40 bg-primary/10 text-foreground"
          }`}
        >
          <span>{notice.text}</span>
          <button
            onClick={() => setNotice(null)}
            className="text-muted-foreground hover:text-foreground"
            aria-label="Dismiss message"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        <Kpi
          label="Awaiting acceptance"
          value={String(metrics.awaitingAcceptance)}
          icon={ListChecks}
          note={`${metrics.liveQueue} live`}
        />
        <Kpi
          label="In the kitchen"
          value={String(metrics.preparing)}
          icon={ChefHat}
          note="accepted or cooking"
        />
        <Kpi
          label="Ready for pickup"
          value={String(metrics.readyForPickup)}
          icon={Clock}
          note="waiting on a rider"
        />
        <Kpi
          label="Order value today"
          value={formatINR(metrics.valueToday)}
          icon={IndianRupee}
          note={`${metrics.ordersToday} placed`}
        />
      </div>

      <div className="flex gap-1 p-1 rounded-full glass border border-border w-fit mb-6">
        {(
          [
            { key: "queue", label: "Live queue" },
            { key: "history", label: "History" },
          ] as const
        ).map((item) => (
          <button
            key={item.key}
            onClick={() => setTab(item.key)}
            className={`rounded-full px-4 h-9 text-sm font-medium transition ${
              tab === item.key
                ? "bg-amber-gradient text-primary-foreground shadow-glow"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {selectedOrderId && (
        <OrderDetailPanel
          restaurantId={active.restaurantId}
          orderId={selectedOrderId}
          state={actionState}
          onClose={() => setSelectedOrderId(null)}
        />
      )}

      {ordersQuery.isPending && (
        <div className="grid md:grid-cols-2 gap-4">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-48 rounded-2xl bg-secondary animate-pulse" />
          ))}
        </div>
      )}

      {ordersQuery.isError && (
        <div className="rounded-2xl bg-card border border-border p-6 text-sm">
          <p className="font-semibold">We couldn&apos;t load this kitchen&apos;s orders.</p>
          <p className="text-muted-foreground mt-1">
            Check your connection, then refresh. If it keeps failing, your membership may have been
            removed.
          </p>
        </div>
      )}

      {ordersQuery.isSuccess && tab === "queue" && (
        <>
          {live.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-border py-16 text-center">
              <p className="font-display text-2xl">No live orders</p>
              <p className="text-sm text-muted-foreground mt-2">
                New orders for this kitchen appear here automatically.
              </p>
            </div>
          ) : (
            <div className="grid md:grid-cols-2 gap-4">
              {live.map((order, index) => (
                <OrderCard
                  key={order.id}
                  order={order}
                  index={index}
                  selected={selectedOrderId === order.id}
                  state={actionState}
                  onOpen={() => setSelectedOrderId(order.id)}
                />
              ))}
            </div>
          )}
        </>
      )}

      {ordersQuery.isSuccess && tab === "history" && (
        <div className="rounded-2xl bg-card border border-border overflow-hidden">
          {history.length === 0 ? (
            <div className="py-16 text-center">
              <p className="font-display text-2xl">No finished orders yet</p>
              <p className="text-sm text-muted-foreground mt-2">
                Delivered and cancelled orders from the last 50 appear here.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-xs uppercase text-muted-foreground bg-muted/30">
                  <tr>
                    <th className="text-left px-5 py-3">Order</th>
                    <th className="text-left px-5 py-3">Placed</th>
                    <th className="text-right px-5 py-3">Items</th>
                    <th className="text-right px-5 py-3">Total</th>
                    <th className="text-right px-5 py-3">Status</th>
                    <th className="text-right px-5 py-3" />
                  </tr>
                </thead>
                <tbody>
                  {history.map((order) => (
                    <tr
                      key={order.id}
                      className="border-t border-border hover:bg-muted/20 transition"
                    >
                      <td className="px-5 py-3 font-mono">#{order.orderNumber}</td>
                      <td className="px-5 py-3 text-muted-foreground text-xs">
                        {formatPlacedAt(order.placedAt)}
                      </td>
                      <td className="px-5 py-3 text-right font-mono">{order.itemCount}</td>
                      <td className="px-5 py-3 text-right font-mono">{formatINR(order.total)}</td>
                      <td className="px-5 py-3 text-right">
                        <StatusPill status={order.status} />
                      </td>
                      <td className="px-5 py-3 text-right">
                        <button
                          onClick={() => setSelectedOrderId(order.id)}
                          className="text-xs text-muted-foreground hover:text-primary transition"
                        >
                          View
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

type ActionState = {
  busyOrderId: string | null;
  cancelFor: string | null;
  reason: string;
  reasonError: string | null;
  onStartCancel: (orderId: string) => void;
  onAbortCancel: () => void;
  onReasonChange: (value: string) => void;
  onAdvance: (order: { id: string; orderNumber: string; next: OrderStatus }) => void;
  onConfirmCancel: (order: { id: string; orderNumber: string }) => void;
};

function OrderCard({
  order,
  index,
  selected,
  state,
  onOpen,
}: {
  order: RestaurantOrderSummary;
  index: number;
  selected: boolean;
  state: ActionState;
  onOpen: () => void;
}) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: Math.min(index, 6) * 0.05 }}
      className={`rounded-2xl bg-card border p-5 shadow-card transition ${
        selected ? "border-primary/60" : "border-border hover:border-primary/40"
      }`}
    >
      <div className="flex items-center justify-between gap-3">
        <span className="text-xs font-mono text-muted-foreground">#{order.orderNumber}</span>
        <StatusPill status={order.status} />
      </div>

      <div className="flex items-center justify-between mt-3">
        <div>
          <p className="font-display text-2xl">{formatINR(order.total)}</p>
          <p className="text-xs text-muted-foreground">
            {order.itemCount} {order.itemCount === 1 ? "item" : "items"} ·{" "}
            {formatPlacedAt(order.placedAt)}
          </p>
        </div>
        <button
          onClick={onOpen}
          className="rounded-full border border-border px-3 h-8 text-xs text-muted-foreground hover:border-primary/50 hover:text-foreground transition"
        >
          Details
        </button>
      </div>

      <div className="mt-4 pt-4 border-t border-border">
        <OrderActions order={order} state={state} />
      </div>
    </motion.div>
  );
}

function OrderActions({
  order,
  state,
}: {
  order: { id: string; orderNumber: string; status: OrderStatus };
  state: ActionState;
}) {
  const actions = restaurantActions(order.status);
  if (actions.length === 0) {
    return (
      <p className="text-xs text-muted-foreground">
        No kitchen action needed — {restaurantStatusLabel(order.status).toLowerCase()} is handled
        outside the restaurant.
      </p>
    );
  }

  const busy = state.busyOrderId === order.id;
  const cancelling = state.cancelFor === order.id;
  const canCancel = actions.some((action) => action.kind === "cancel");

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        {actions
          .filter((action) => action.kind === "advance")
          .map((action) => (
            <button
              key={action.next}
              onClick={() =>
                state.onAdvance({ id: order.id, orderNumber: order.orderNumber, next: action.next })
              }
              disabled={busy}
              className="inline-flex items-center gap-2 rounded-full bg-amber-gradient text-primary-foreground text-sm font-semibold h-10 px-5 shadow-glow hover:scale-[1.02] active:scale-95 transition disabled:opacity-60 disabled:hover:scale-100"
            >
              {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
              {action.label}
            </button>
          ))}
        {canCancel && !cancelling && (
          <button
            onClick={() => state.onStartCancel(order.id)}
            disabled={busy}
            className="inline-flex items-center gap-1.5 rounded-full border border-border h-10 px-4 text-sm text-muted-foreground hover:border-destructive/40 hover:text-destructive transition disabled:opacity-60"
          >
            <Ban className="h-4 w-4" aria-hidden />
            Cancel order
          </button>
        )}
      </div>

      {cancelling && (
        <div className="rounded-xl border border-destructive/30 bg-destructive/5 p-3">
          <label className="text-xs font-medium" htmlFor={`cancel-reason-${order.id}`}>
            Reason for cancelling
          </label>
          <p className="text-[11px] text-muted-foreground mt-0.5">
            Optional. Saved with the order&apos;s audit trail. Restaurant cancellations do not need
            a note.
          </p>
          <input
            id={`cancel-reason-${order.id}`}
            value={state.reason}
            onChange={(event) => state.onReasonChange(event.target.value)}
            maxLength={300}
            placeholder="e.g. Kitchen closed early"
            className="mt-2 w-full h-10 px-3 rounded-lg bg-secondary border border-border text-sm outline-none focus:border-primary/50"
          />
          {state.reasonError && (
            <p role="alert" className="text-xs text-destructive mt-1.5">
              {state.reasonError}
            </p>
          )}
          <div className="flex flex-wrap gap-2 mt-2.5">
            <button
              onClick={() =>
                state.onConfirmCancel({ id: order.id, orderNumber: order.orderNumber })
              }
              disabled={busy}
              className="inline-flex items-center gap-2 rounded-full bg-destructive text-destructive-foreground h-9 px-4 text-sm font-semibold disabled:opacity-60"
            >
              {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
              Confirm cancel
            </button>
            <button
              onClick={state.onAbortCancel}
              className="rounded-full border border-border h-9 px-4 text-sm text-muted-foreground hover:text-foreground"
            >
              Keep order
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function OrderDetailPanel({
  restaurantId,
  orderId,
  state,
  onClose,
}: {
  restaurantId: string;
  orderId: string;
  state: ActionState;
  onClose: () => void;
}) {
  const detail = useRestaurantOrder(restaurantId, orderId);

  return (
    <motion.section
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      className="mb-6 rounded-2xl bg-card border border-primary/30 p-5 shadow-card"
      aria-label="Order details"
    >
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="text-xs uppercase tracking-widest text-muted-foreground">Order details</p>
          <h2 className="font-display text-2xl mt-1">
            {detail.data ? `#${detail.data.orderNumber}` : "Loading order…"}
          </h2>
        </div>
        <button
          onClick={onClose}
          className="h-9 w-9 grid place-items-center rounded-full border border-border text-muted-foreground hover:text-foreground"
          aria-label="Close order details"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {detail.isPending && <div className="mt-5 h-40 rounded-xl bg-secondary animate-pulse" />}

      {detail.isError && (
        <p className="mt-5 text-sm text-destructive">
          We couldn&apos;t load this order. Close the panel and try again.
        </p>
      )}

      {detail.isSuccess && !detail.data && (
        <p className="mt-5 text-sm text-muted-foreground">
          This order is no longer available to your restaurant.
        </p>
      )}

      {detail.data && (
        <div className="mt-5 grid lg:grid-cols-2 gap-6">
          <div className="space-y-5">
            <div className="flex flex-wrap items-center gap-2">
              <StatusPill status={detail.data.status} />
              <span className="text-xs text-muted-foreground">
                {describePayment(detail.data.paymentMethod, detail.data.paymentStatus)}
              </span>
              <span className="text-xs text-muted-foreground">·</span>
              <span className="text-xs text-muted-foreground">
                placed {formatPlacedAt(detail.data.placedAt)}
              </span>
            </div>

            <div>
              <h3 className="text-xs uppercase tracking-widest text-muted-foreground mb-2 flex items-center gap-1.5">
                <Receipt className="h-3.5 w-3.5" /> Items
              </h3>
              <ul className="space-y-1.5 text-sm">
                {detail.data.items.map((line, index) => (
                  <li key={`${line.name}-${index}`} className="flex items-baseline gap-2">
                    <span
                      className={`h-2 w-2 rounded-full mt-1 shrink-0 ${
                        line.veg ? "bg-success" : "bg-destructive"
                      }`}
                      aria-hidden
                    />
                    <span className="flex-1">
                      {line.qty} × {line.name}
                    </span>
                    <span className="font-mono text-muted-foreground">
                      {formatINR(line.lineTotal)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="rounded-xl bg-secondary/60 p-3 text-sm space-y-1">
              <Row label="Subtotal" value={formatINR(detail.data.subtotal)} />
              {detail.data.itemDiscount > 0 && (
                <Row label="Item discount" value={`−${formatINR(detail.data.itemDiscount)}`} />
              )}
              <Row label="Delivery fee" value={formatINR(detail.data.deliveryFee)} />
              {detail.data.deliveryDiscount > 0 && (
                <Row
                  label="Delivery discount"
                  value={`−${formatINR(detail.data.deliveryDiscount)}`}
                />
              )}
              <Row label="Taxes" value={formatINR(detail.data.taxes)} />
              {detail.data.couponCode && <Row label="Coupon" value={detail.data.couponCode} />}
              <div className="flex items-center justify-between pt-1.5 border-t border-border font-semibold">
                <span>Total</span>
                <span className="font-mono">{formatINR(detail.data.total)}</span>
              </div>
            </div>
          </div>

          <div className="space-y-5">
            <div>
              <h3 className="text-xs uppercase tracking-widest text-muted-foreground mb-2 flex items-center gap-1.5">
                <MapPin className="h-3.5 w-3.5" /> Deliver to
              </h3>
              <p className="text-sm">
                {detail.data.address.line1}
                {detail.data.address.line2 ? `, ${detail.data.address.line2}` : ""}
              </p>
              <p className="text-sm text-muted-foreground">
                {[detail.data.address.city, detail.data.address.pincode]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
              {detail.data.address.label && (
                <p className="text-xs text-muted-foreground mt-1">
                  Label: {detail.data.address.label}
                </p>
              )}
              {detail.data.address.notes && (
                <p className="mt-2 rounded-lg bg-primary/10 px-3 py-2 text-xs">
                  Note: {detail.data.address.notes}
                </p>
              )}
            </div>

            <div>
              <h3 className="text-xs uppercase tracking-widest text-muted-foreground mb-2">
                Status history
              </h3>
              <ol className="space-y-2">
                {detail.data.history.map((entry, index) => (
                  <li key={`${entry.status}-${entry.at}-${index}`} className="text-sm">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium">{restaurantStatusLabel(entry.status)}</span>
                      <span className="text-xs text-muted-foreground font-mono">
                        {formatTimestamp(entry.at)}
                      </span>
                    </div>
                    {(entry.note || entry.actorRole) && (
                      <p className="text-xs text-muted-foreground">
                        {entry.actorRole
                          ? entry.actorRole.replace(/_/g, " ").toLowerCase()
                          : "system"}
                        {entry.note ? ` · ${entry.note}` : ""}
                      </p>
                    )}
                  </li>
                ))}
              </ol>
            </div>

            <div className="pt-1">
              <OrderActions order={detail.data} state={state} />
            </div>
          </div>
        </div>
      )}
    </motion.section>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between text-muted-foreground">
      <span>{label}</span>
      <span className="font-mono text-foreground">{value}</span>
    </div>
  );
}

function StatusPill({ status }: { status: OrderStatus }) {
  return (
    <span
      className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${statusPillClass(status)}`}
    >
      {restaurantStatusLabel(status)}
    </span>
  );
}

function statusPillClass(status: OrderStatus): string {
  if (status === "CANCELLED") return "bg-destructive/20 text-destructive";
  if (status === "DELIVERED") return "bg-success/20 text-success";
  if (status === "PLACED") return "bg-primary/20 text-primary";
  if (status === "READY_FOR_PICKUP") return "bg-emerald-500/15 text-emerald-400";
  return "bg-amber-500/15 text-amber-400";
}

function formatTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString("en-IN", {
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  });
}

function Kpi({
  label,
  value,
  icon: Icon,
  note,
}: {
  label: string;
  value: string;
  icon: React.ComponentType<{ className?: string }>;
  note: string;
}) {
  return (
    <div className="rounded-2xl bg-card border border-border p-5 shadow-card">
      <div className="flex items-center justify-between">
        <span className="text-xs uppercase tracking-wider text-muted-foreground">{label}</span>
        <div className="h-8 w-8 rounded-full bg-primary/15 grid place-items-center">
          <Icon className="h-4 w-4 text-primary" />
        </div>
      </div>
      <p className="font-display text-3xl mt-3">{value}</p>
      <p className="text-xs text-muted-foreground mt-1 font-mono">{note}</p>
    </div>
  );
}

function NoRestaurantAccess() {
  return (
    <div className="mx-auto max-w-2xl px-4 py-20 text-center">
      <div className="mx-auto h-16 w-16 rounded-full bg-primary/15 grid place-items-center">
        <Store className="h-7 w-7 text-primary" aria-hidden />
      </div>
      <h1 className="font-display text-3xl mt-5">No restaurant access</h1>
      <p className="text-sm text-muted-foreground mt-2">
        Your account is signed in, but it is not a member of any restaurant. Kitchen access is
        granted by the DoorDrop team and cannot be added from this page.
      </p>
      <div className="mt-6 flex flex-wrap justify-center gap-2">
        <Link
          to="/"
          className="inline-flex items-center rounded-full bg-amber-gradient text-primary-foreground text-sm font-semibold px-5 h-10 shadow-glow"
        >
          Back home
        </Link>
        <Link
          to="/profile"
          className="inline-flex items-center rounded-full border border-border px-5 h-10 text-sm font-medium hover:border-primary/50"
        >
          Your account
        </Link>
      </div>
    </div>
  );
}

function ConsoleNotice({ title, body }: { title: string; body: string }) {
  return (
    <div className="mx-auto max-w-2xl px-4 py-20 text-center">
      <div className="mx-auto h-16 w-16 rounded-full bg-destructive/10 grid place-items-center">
        <Utensils className="h-7 w-7 text-destructive" aria-hidden />
      </div>
      <h1 className="font-display text-3xl mt-5">{title}</h1>
      <p className="text-sm text-muted-foreground mt-2">{body}</p>
    </div>
  );
}
