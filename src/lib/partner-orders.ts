/**
 * Restaurant order operations (Phase H).
 *
 * Pure model of what a restaurant member may do with an order. The transition
 * matrix is copied from the verified `public.transition_order_status()` surface, not
 * invented here:
 *
 *   restaurant member: PLACED → CONFIRMED → PREPARING → READY_FOR_PICKUP, and
 *   CANCELLED from any of those four states.
 *
 * PICKED_UP, OUT_FOR_DELIVERY and DELIVERED are admin-only (note ≥ 3 chars), so the
 * kitchen console never offers them. The RPC re-checks every rule; everything here
 * is UI guidance and unit-testable labelling.
 */
import { isOrderStatus, type OrderStatus } from "./order-status";

export type RestaurantOrderLine = {
  name: string;
  qty: number;
  unitPrice: number;
  lineTotal: number;
  veg: boolean;
};

export type RestaurantOrderHistoryEntry = {
  status: OrderStatus;
  at: string;
  note: string | null;
  actorRole: string | null;
};

export type RestaurantOrderAddress = {
  label: string | null;
  line1: string;
  line2: string | null;
  city: string | null;
  pincode: string | null;
  notes: string | null;
};

export type RestaurantOrder = {
  id: string;
  orderNumber: string;
  status: OrderStatus;
  paymentMethod: string;
  paymentStatus: string;
  subtotal: number;
  deliveryFee: number;
  deliveryDiscount: number;
  itemDiscount: number;
  taxes: number;
  total: number;
  couponCode: string | null;
  placedAt: string;
  address: RestaurantOrderAddress;
  items: RestaurantOrderLine[];
  history: RestaurantOrderHistoryEntry[];
};

export type RestaurantOrderSummary = {
  id: string;
  orderNumber: string;
  status: OrderStatus;
  total: number;
  placedAt: string;
  itemCount: number;
};

/** The minimum an order needs for queue sorting and the day's numbers. */
export type RestaurantOrderActivity = {
  status: OrderStatus | string | null | undefined;
  total: number;
  placedAt: string;
};

/* ---------------------------------------------------------------- labels ---- */

export const RESTAURANT_STATUS_LABELS: Readonly<Record<OrderStatus, string>> = Object.freeze({
  PLACED: "New",
  CONFIRMED: "Accepted",
  PREPARING: "Preparing",
  READY_FOR_PICKUP: "Ready for pickup",
  PICKED_UP: "Picked up",
  OUT_FOR_DELIVERY: "Out for delivery",
  DELIVERED: "Delivered",
  CANCELLED: "Cancelled",
});

export function restaurantStatusLabel(status: OrderStatus | string | null | undefined): string {
  return isOrderStatus(status) ? RESTAURANT_STATUS_LABELS[status] : "Unknown";
}

const PAYMENT_METHOD_LABELS: Readonly<Record<string, string>> = Object.freeze({
  CARD: "Card",
  UPI: "UPI",
  COD: "Cash on delivery",
  WALLET: "Wallet",
});

const PAYMENT_STATUS_LABELS: Readonly<Record<string, string>> = Object.freeze({
  PENDING: "payment pending",
  PAID: "paid",
  FAILED: "payment failed",
  REFUNDED: "refunded",
});

/** e.g. "Cash on delivery · payment pending". Unknown values are shown verbatim. */
export function describePayment(method: string, status: string): string {
  const methodLabel = PAYMENT_METHOD_LABELS[method] ?? method;
  const statusLabel = PAYMENT_STATUS_LABELS[status] ?? status.toLowerCase();
  return `${methodLabel} · ${statusLabel}`;
}

/* ------------------------------------------------------------- transitions --- */

const ADVANCE_LABELS: Readonly<Partial<Record<OrderStatus, string>>> = Object.freeze({
  CONFIRMED: "Accept order",
  PREPARING: "Start preparing",
  READY_FOR_PICKUP: "Mark ready for pickup",
});

/** Restaurant-side advance moves. Anything absent is not a restaurant transition. */
export const RESTAURANT_ADVANCE_TARGETS: Readonly<Partial<Record<OrderStatus, OrderStatus>>> =
  Object.freeze({
    PLACED: "CONFIRMED",
    CONFIRMED: "PREPARING",
    PREPARING: "READY_FOR_PICKUP",
  });

export const RESTAURANT_CANCELLABLE_STATUSES: readonly OrderStatus[] = Object.freeze([
  "PLACED",
  "CONFIRMED",
  "PREPARING",
  "READY_FOR_PICKUP",
]);

export type RestaurantAction = {
  kind: "advance" | "cancel";
  next: OrderStatus;
  label: string;
};

/**
 * The actions the console may offer for a status. Unknown or non-restaurant stages
 * return an empty list (fail closed): the server would refuse them anyway.
 */
export function restaurantActions(
  status: OrderStatus | string | null | undefined,
): RestaurantAction[] {
  if (!isOrderStatus(status)) return [];
  const actions: RestaurantAction[] = [];
  const next = RESTAURANT_ADVANCE_TARGETS[status];
  if (next) actions.push({ kind: "advance", next, label: ADVANCE_LABELS[next] ?? "Advance" });
  if (RESTAURANT_CANCELLABLE_STATUSES.includes(status)) {
    actions.push({ kind: "cancel", next: "CANCELLED", label: "Cancel order" });
  }
  return actions;
}

/** Live queue = everything the kitchen still has to act on or wait on. */
export function isRestaurantLiveStatus(status: OrderStatus | string | null | undefined): boolean {
  return isOrderStatus(status) && status !== "DELIVERED" && status !== "CANCELLED";
}

const timeOf = (iso: string): number => {
  const value = new Date(iso).getTime();
  return Number.isNaN(value) ? 0 : value;
};

/**
 * Splits the fetched orders into the live queue (oldest first, so the longest wait
 * is on top) and the finished history (newest first).
 */
export function splitRestaurantOrders<T extends RestaurantOrderActivity>(
  orders: readonly T[],
): { live: T[]; history: T[] } {
  const live: T[] = [];
  const history: T[] = [];
  for (const order of orders) {
    if (order.status === "DELIVERED" || order.status === "CANCELLED") history.push(order);
    else live.push(order);
  }
  live.sort((a, b) => timeOf(a.placedAt) - timeOf(b.placedAt));
  history.sort((a, b) => timeOf(b.placedAt) - timeOf(a.placedAt));
  return { live, history };
}

/* ---------------------------------------------------------------- metrics ---- */

export type RestaurantMetrics = {
  liveQueue: number;
  awaitingAcceptance: number;
  preparing: number;
  readyForPickup: number;
  ordersToday: number;
  valueToday: number;
};

function isSameLocalDay(iso: string, now: Date): boolean {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return false;
  return (
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate()
  );
}

/**
 * Numbers the kitchen can trust from the rows it can already see:
 * today's placed orders (cancelled ones included in the count, excluded from the
 * value) and the current live workload. No estimate, no extrapolation.
 */
export function summarizeRestaurantDay<T extends RestaurantOrderActivity>(
  orders: readonly T[],
  now: Date = new Date(),
): RestaurantMetrics {
  let liveQueue = 0;
  let awaitingAcceptance = 0;
  let preparing = 0;
  let readyForPickup = 0;
  let ordersToday = 0;
  let valueToday = 0;

  for (const order of orders) {
    if (isRestaurantLiveStatus(order.status)) liveQueue += 1;
    if (order.status === "PLACED") awaitingAcceptance += 1;
    if (order.status === "CONFIRMED" || order.status === "PREPARING") preparing += 1;
    if (order.status === "READY_FOR_PICKUP") readyForPickup += 1;

    if (isSameLocalDay(order.placedAt, now)) {
      ordersToday += 1;
      if (order.status !== "CANCELLED") valueToday += Math.max(0, Math.round(order.total));
    }
  }

  return { liveQueue, awaitingAcceptance, preparing, readyForPickup, ordersToday, valueToday };
}

/* ----------------------------------------------------------------- errors ---- */

/**
 * The deployed RPC rejects a longer note (`INVALID_NOTE`), and the
 * `order_status_history.note` / `orders.cancel_reason` CHECKs allow 1–300
 * characters. The client must not accept more than the server will store.
 */
export const TRANSITION_NOTE_MAX = 300;

export const TRANSITION_ERROR_MESSAGES: Readonly<Record<string, string>> = Object.freeze({
  AUTH_REQUIRED: "Your session expired. Sign in again to update orders.",
  FORBIDDEN: "This order belongs to another restaurant, or your membership does not allow it.",
  ORDER_NOT_FOUND: "That order no longer exists.",
  INVALID_TRANSITION:
    "Someone already changed this order. The queue has been refreshed — try again.",
  AUDIT_NOTE_REQUIRED: "Add a reason of at least 3 characters for this status change.",
  INVALID_NOTE: `That reason cannot be used. Keep it to ${TRANSITION_NOTE_MAX} characters or fewer.`,
});

export const TRANSITION_FALLBACK_MESSAGE =
  "We couldn't update this order. Check your connection and try again.";

const TRANSITION_CODES = [
  "ORDER_NOT_FOUND",
  "INVALID_TRANSITION",
  "AUDIT_NOTE_REQUIRED",
  "INVALID_NOTE",
  "FORBIDDEN",
  "AUTH_REQUIRED",
] as const;

/** Matches a machine code inside a PostgREST error message; fails closed. */
export function transitionErrorCode(message: string | null | undefined): string {
  const text = (message ?? "").toUpperCase().replace(/[\s-]+/g, "_");
  for (const code of TRANSITION_CODES) if (text.includes(code)) return code;
  return "UNKNOWN";
}

export function transitionErrorMessage(code: string): string {
  return TRANSITION_ERROR_MESSAGES[code] ?? TRANSITION_FALLBACK_MESSAGE;
}

export type CancellationNoteValidation =
  | { ok: true; note: string | null }
  | { ok: false; message: string };

/**
 * The server decides whether a note is required (AUDIT_NOTE_REQUIRED). The client
 * only refuses what it can already tell is invalid, and never invents a minimum.
 */
export function validateCancellationNote(note: string): CancellationNoteValidation {
  const trimmed = note.trim();
  if (trimmed.length > TRANSITION_NOTE_MAX) {
    return {
      ok: false,
      message: `Keep the reason to ${TRANSITION_NOTE_MAX} characters or fewer.`,
    };
  }
  return { ok: true, note: trimmed === "" ? null : trimmed };
}

export type TransitionResult = {
  orderId: string;
  status: OrderStatus;
  changedAt: string;
};

/** One row from `transition_order_status()`; malformed rows are ignored. */
export function parseTransitionResult(row: unknown): TransitionResult | null {
  if (!row || typeof row !== "object") return null;
  const record = row as Record<string, unknown>;
  if (typeof record.order_id !== "string" || typeof record.changed_at !== "string") return null;
  if (!isOrderStatus(record.status)) return null;
  return { orderId: record.order_id, status: record.status, changedAt: record.changed_at };
}

/* ------------------------------------------------------------------ RPC ---- */

export const RESTAURANT_ORDER_ID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type TransitionOutcome =
  | { ok: true; status: OrderStatus; changedAt: string }
  | { ok: false; code: string; message: string };

export type TransitionRpcArgs = {
  p_order_id: string;
  p_next: OrderStatus;
  p_note?: string;
};

export type TransitionRpcResponse = {
  data: unknown;
  error: { message: string } | null;
};

export type TransitionRpc = (args: TransitionRpcArgs) => Promise<TransitionRpcResponse>;

/**
 * Wraps the injected `transition_order_status` RPC so the UI always receives a
 * result. A rejected promise becomes a safe `UNKNOWN` failure instead of an
 * exception, and a note the server would refuse never leaves the browser.
 * Nothing here writes an order: the server owns every rule.
 */
export function createTransitionOrder(rpc: TransitionRpc) {
  return async function transitionOrder(input: {
    orderId: string;
    next: OrderStatus;
    note?: string | null;
  }): Promise<TransitionOutcome> {
    if (!RESTAURANT_ORDER_ID_PATTERN.test(input.orderId)) {
      return {
        ok: false,
        code: "ORDER_NOT_FOUND",
        message: transitionErrorMessage("ORDER_NOT_FOUND"),
      };
    }

    const note = input.note?.trim();
    if (note && note.length > TRANSITION_NOTE_MAX) {
      return { ok: false, code: "INVALID_NOTE", message: transitionErrorMessage("INVALID_NOTE") };
    }

    const args: TransitionRpcArgs = { p_order_id: input.orderId, p_next: input.next };
    if (note) args.p_note = note;

    let response: TransitionRpcResponse;
    try {
      response = await rpc(args);
    } catch {
      return { ok: false, code: "UNKNOWN", message: transitionErrorMessage("UNKNOWN") };
    }

    if (response.error) {
      const code = transitionErrorCode(response.error.message);
      return { ok: false, code, message: transitionErrorMessage(code) };
    }

    const row = Array.isArray(response.data) ? response.data[0] : response.data;
    const parsed = parseTransitionResult(row);
    if (!parsed) {
      return { ok: false, code: "UNKNOWN", message: transitionErrorMessage("UNKNOWN") };
    }
    return { ok: true, status: parsed.status, changedAt: parsed.changedAt };
  };
}
