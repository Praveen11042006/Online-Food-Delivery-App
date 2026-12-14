/**
 * Admin metrics (Phase 17B).
 *
 * Pure model of what the admin console shows. No React, no Supabase, no browser
 * APIs, so every rule is unit-testable and the page cannot invent a number.
 *
 * Money rules kept here, matching the deployed schema:
 *   * `orders.total` is an integer number of rupees;
 *   * gross order value = the sum of `total` for orders that are NOT cancelled;
 *   * only `payment_status = 'PAID'` means money was recorded as received. A COD
 *     order that is still PENDING is money the rider has not collected yet, and it
 *     is never labelled "revenue".
 *
 * Time rules: a day bucket is a UTC calendar day, taken from the stored
 * `placed_at` timestamp. That keeps the series stable between the server and the
 * browser, and it never shifts a row because of the viewer's local clock.
 */
import { ORDER_STATUSES, type OrderStatus } from "./order-status";

/* --------------------------------------------------------------- contract ---- */

/** The eight order fields the admin console is allowed to read. No PII. */
export type AdminOrderRow = {
  id: string;
  orderNumber: string;
  restaurantId: string;
  /** Raw database value; may be unknown if the enum gains a value. */
  status: string;
  total: number;
  paymentMethod: string;
  paymentStatus: string;
  /** ISO timestamp from `orders.placed_at`. */
  placedAt: string;
};

export type AdminRestaurantRow = {
  id: string;
  name: string;
  isActive: boolean;
};

/** Inclusive ISO range. Both ends belong to the range. */
export type AdminRange = { from: string; to: string };

/** Demo-scale cap on rows read in one request. */
export const ADMIN_ORDER_LIMIT = 500;
/**
 * The only order columns the dashboard may read. Kept here, in the pure module, so
 * the data-access module and the tests share one list and no test needs a client.
 */
export const ADMIN_ORDER_FIELDS =
  "id, order_number, restaurant_id, status, total, payment_method, payment_status, placed_at";
/** The only restaurant columns the dashboard may read. */
export const ADMIN_RESTAURANT_FIELDS = "id, name, is_active";
/** Ranges longer than this are clamped, so a chart cannot grow without bound. */
export const MAX_RANGE_DAYS = 90;
/** The dashboard's default window. */
export const DEFAULT_RANGE_DAYS = 14;
/** The windows the existing header control offers. */
export const RANGE_OPTIONS = [7, 14, 30] as const;
export type RangeOption = (typeof RANGE_OPTIONS)[number];

/* ----------------------------------------------------------------- helpers --- */

const DAY_MS = 24 * 60 * 60 * 1000;

function utcDayStart(ms: number): number {
  return Math.floor(ms / DAY_MS) * DAY_MS;
}

/** Epoch millis for an ISO timestamp, or null when it is missing or invalid. */
export function parseTimestamp(value: string | null | undefined): number | null {
  if (typeof value !== "string" || value.trim() === "") return null;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : null;
}

/** A finite, non-negative integer rupee amount. Anything else becomes 0. */
export function normalizeAmount(value: unknown): number {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.round(n);
}

export function isUnknownStatus(status: unknown): boolean {
  return !(typeof status === "string" && (ORDER_STATUSES as readonly string[]).includes(status));
}

export function isCancelledStatus(status: unknown): boolean {
  return status === "CANCELLED";
}

/**
 * Default inclusive range for a window of `days` days ending today (UTC).
 * A missing or silly `days` value falls back to the default window.
 */
export function defaultRange(
  days: number = DEFAULT_RANGE_DAYS,
  now: Date = new Date(),
): AdminRange {
  const safeDays = Math.min(
    Math.max(1, Number.isFinite(days) ? Math.trunc(days) : DEFAULT_RANGE_DAYS),
    MAX_RANGE_DAYS,
  );
  const todayStart = utcDayStart(now.getTime());
  const from = todayStart - (safeDays - 1) * DAY_MS;
  return {
    from: new Date(from).toISOString(),
    to: new Date(todayStart + DAY_MS - 1).toISOString(),
  };
}

/* ---------------------------------------------------------------- filters ---- */

/**
 * Rows whose `placed_at` falls inside the inclusive range.
 * A row with a missing or invalid timestamp is dropped, never guessed.
 */
export function filterOrdersByRange(
  rows: readonly AdminOrderRow[],
  range: AdminRange,
): AdminOrderRow[] {
  const from = parseTimestamp(range.from);
  const to = parseTimestamp(range.to);
  if (from === null || to === null || to < from) return [];
  return rows.filter((row) => {
    const at = parseTimestamp(row.placedAt);
    return at !== null && at >= from && at <= to;
  });
}

/* --------------------------------------------------------------- summaries --- */

export type OrderStatusCounts = Record<OrderStatus | "UNKNOWN", number>;

function emptyStatusCounts(): OrderStatusCounts {
  const counts = {} as OrderStatusCounts;
  for (const status of ORDER_STATUSES) counts[status] = 0;
  counts.UNKNOWN = 0;
  return counts;
}

/** Counts for every deployed status, plus a safe bucket for unknown values. */
export function summarizeOrderStatuses(rows: readonly AdminOrderRow[]): OrderStatusCounts {
  const counts = emptyStatusCounts();
  for (const row of rows) {
    if (isUnknownStatus(row.status)) counts.UNKNOWN += 1;
    else counts[row.status as OrderStatus] += 1;
  }
  return counts;
}

export type AdminOrderSummary = {
  /** Orders inside the range, cancelled included. */
  orderCount: number;
  cancelledCount: number;
  /** Orders that contribute to gross order value (all but cancelled). */
  countedOrderCount: number;
  /** Sum of `total` over non-cancelled orders. Never called revenue. */
  grossOrderValue: number;
  /** Gross value divided by counted orders; 0 when there are none. */
  averageOrderValue: number;
  statusCounts: OrderStatusCounts;
};

/**
 * Totals for one range. Cancelled orders stay visible in `statusCounts` and in
 * `orderCount`, but they never add money, because a cancelled order is not income.
 */
export function summarizeOrders(rows: readonly AdminOrderRow[]): AdminOrderSummary {
  const statusCounts = summarizeOrderStatuses(rows);
  let grossOrderValue = 0;
  let countedOrderCount = 0;
  for (const row of rows) {
    if (isCancelledStatus(row.status)) continue;
    countedOrderCount += 1;
    grossOrderValue += normalizeAmount(row.total);
  }
  return {
    orderCount: rows.length,
    cancelledCount: statusCounts.CANCELLED,
    countedOrderCount,
    grossOrderValue,
    averageOrderValue:
      countedOrderCount === 0 ? 0 : Math.round(grossOrderValue / countedOrderCount),
    statusCounts,
  };
}

/* ---------------------------------------------------------------- payments --- */

export type PaymentBucket = {
  key: string;
  /** Plain wording that never implies collected money for a pending COD order. */
  label: string;
  count: number;
  value: number;
  /** True only when payment_status is PAID. */
  collected: boolean;
};

const METHOD_LABELS: Readonly<Record<string, string>> = Object.freeze({
  COD: "Cash on delivery",
  CARD: "Card",
  UPI: "UPI",
  WALLET: "Wallet",
});

const STATUS_LABELS: Readonly<Record<string, string>> = Object.freeze({
  PENDING: "payment pending",
  PAID: "paid",
  FAILED: "payment failed",
  REFUNDED: "refunded",
});

/**
 * One bucket per (method, status) pair that actually occurs, plus a bucket for
 * pairs the UI does not name. `collected` is true only for `payment_status = 'PAID'`.
 */
export function summarizePaymentStatus(rows: readonly AdminOrderRow[]): PaymentBucket[] {
  const map = new Map<string, PaymentBucket>();
  for (const row of rows) {
    const method =
      typeof row.paymentMethod === "string" && row.paymentMethod ? row.paymentMethod : "UNKNOWN";
    const status =
      typeof row.paymentStatus === "string" && row.paymentStatus ? row.paymentStatus : "UNKNOWN";
    const key = `${method}:${status}`;
    const existing = map.get(key);
    const amount = normalizeAmount(row.total);
    if (existing) {
      existing.count += 1;
      existing.value += amount;
      continue;
    }
    const methodLabel = METHOD_LABELS[method] ?? method;
    const statusLabel = STATUS_LABELS[status] ?? status.toLowerCase();
    map.set(key, {
      key,
      label: `${methodLabel} · ${statusLabel}`,
      count: 1,
      value: amount,
      collected: status === "PAID",
    });
  }
  return [...map.values()].sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
}

/* ------------------------------------------------------------------- series --- */

export type DailyPoint = {
  /** UTC calendar day, `YYYY-MM-DD`. */
  date: string;
  /** All orders placed that day, cancelled included. */
  orders: number;
  /** Money for that day's non-cancelled orders. */
  grossOrderValue: number;
};

/**
 * One point per UTC day in the range, oldest first. Days with no orders are kept
 * with zeros so the axis is continuous; no value is invented.
 */
export function buildDailySeries(rows: readonly AdminOrderRow[], range: AdminRange): DailyPoint[] {
  const from = parseTimestamp(range.from);
  const to = parseTimestamp(range.to);
  if (from === null || to === null || to < from) return [];

  const first = utcDayStart(from);
  const last = utcDayStart(to);
  const dayCount = Math.min(Math.floor((last - first) / DAY_MS) + 1, MAX_RANGE_DAYS);
  const points: DailyPoint[] = [];
  const index = new Map<string, DailyPoint>();

  for (let i = 0; i < dayCount; i += 1) {
    const date = new Date(first + i * DAY_MS).toISOString().slice(0, 10);
    const point: DailyPoint = { date, orders: 0, grossOrderValue: 0 };
    points.push(point);
    index.set(date, point);
  }

  const dayCache = new Map<string, DailyPoint | null>();
  for (const row of rows) {
    const at = parseTimestamp(row.placedAt);
    if (at === null || at < first || at > first + dayCount * DAY_MS - 1) continue;
    const date = new Date(utcDayStart(at)).toISOString().slice(0, 10);
    const point = dayCache.has(date) ? dayCache.get(date) : (index.get(date) ?? null);
    if (!point) continue;
    dayCache.set(date, point);
    point.orders += 1;
    if (!isCancelledStatus(row.status)) point.grossOrderValue += normalizeAmount(row.total);
  }

  return points;
}

/* -------------------------------------------------------------- restaurants -- */

export type RestaurantMetric = {
  id: string;
  name: string;
  isActive: boolean;
  orderCount: number;
  grossOrderValue: number;
};

export type AdminRestaurantSummary = {
  total: number;
  active: number;
  inactive: number;
  rows: RestaurantMetric[];
};

/**
 * Totals per kitchen for the orders supplied (already range-filtered). Orders whose
 * restaurant has no catalogue row are ignored here, so the table never shows a
 * nameless row.
 */
export function summarizeRestaurants(
  restaurants: readonly AdminRestaurantRow[],
  orders: readonly AdminOrderRow[],
): AdminRestaurantSummary {
  const byId = new Map<string, RestaurantMetric>();
  for (const restaurant of restaurants) {
    byId.set(restaurant.id, {
      id: restaurant.id,
      name: typeof restaurant.name === "string" ? restaurant.name : "Unnamed kitchen",
      isActive: restaurant.isActive === true,
      orderCount: 0,
      grossOrderValue: 0,
    });
  }
  for (const order of orders) {
    const metric = byId.get(order.restaurantId);
    if (!metric) continue;
    metric.orderCount += 1;
    if (!isCancelledStatus(order.status)) {
      metric.grossOrderValue += normalizeAmount(order.total);
    }
  }
  const rows = [...byId.values()].sort(
    (a, b) => b.grossOrderValue - a.grossOrderValue || a.name.localeCompare(b.name),
  );
  return {
    total: rows.length,
    active: rows.filter((row) => row.isActive).length,
    inactive: rows.filter((row) => !row.isActive).length,
    rows,
  };
}
