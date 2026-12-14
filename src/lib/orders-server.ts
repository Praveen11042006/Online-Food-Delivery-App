/**
 * Server-backed order reads (Phase F).
 *
 * Read-only PostgREST queries against the deployed Migration 03 tables. Ownership
 * is enforced twice: RLS on `orders`, `order_items` and `order_status_history`, and
 * an explicit `customer_id` filter derived from the signed-in user. Another
 * customer's id can therefore never be requested from the browser, and a foreign
 * order id returns nothing.
 *
 * Nothing here creates or mutates an order: placement happens only inside
 * `place_order()`.
 */
import { supabase } from "@/integrations/supabase/client";
import { isOrderStatus, type OrderStatus } from "./order-status";

export const ORDER_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export class OrderReadError extends Error {}

export type OrderLine = {
  name: string;
  qty: number;
  unitPrice: number;
  lineTotal: number;
  veg: boolean;
};

export type OrderHistoryEntry = {
  status: OrderStatus;
  at: string;
  note: string | null;
  actorRole: string | null;
};

export type CustomerOrder = {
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
  restaurantName: string;
  items: OrderLine[];
  history: OrderHistoryEntry[];
};

export type CustomerOrderSummary = {
  id: string;
  orderNumber: string;
  status: OrderStatus;
  total: number;
  placedAt: string;
  restaurantName: string;
  itemCount: number;
};

const toInt = (value: unknown) => Math.max(0, Math.round(Number(value) || 0));

async function restaurantNames(ids: readonly string[]): Promise<Map<string, string>> {
  const unique = Array.from(new Set(ids.filter(Boolean)));
  if (unique.length === 0) return new Map();
  const { data, error } = await supabase.from("restaurants").select("id, name").in("id", unique);
  if (error) throw new OrderReadError(error.message);
  return new Map((data ?? []).map((row) => [row.id, row.name]));
}

/** The signed-in customer's own orders, newest first. */
export async function readCustomerOrders(limit = 25): Promise<CustomerOrderSummary[]> {
  const auth = await supabase.auth.getUser();
  const userId = auth.data.user?.id ?? null;
  if (!userId) return [];

  const { data, error } = await supabase
    .from("orders")
    .select("id, order_number, status, total, placed_at, restaurant_id")
    .eq("customer_id", userId)
    .order("placed_at", { ascending: false })
    .limit(Math.min(Math.max(1, Math.trunc(limit)), 100));
  if (error) throw new OrderReadError(error.message);

  const rows = data ?? [];
  if (rows.length === 0) return [];

  const ids = rows.map((row) => row.id);
  const [names, itemsResult] = await Promise.all([
    restaurantNames(rows.map((row) => row.restaurant_id)),
    supabase.from("order_items").select("order_id, qty").in("order_id", ids),
  ]);
  if (itemsResult.error) throw new OrderReadError(itemsResult.error.message);

  const counts = new Map<string, number>();
  for (const line of itemsResult.data ?? []) {
    counts.set(line.order_id, (counts.get(line.order_id) ?? 0) + toInt(line.qty));
  }

  return rows.map((row) => ({
    id: row.id,
    orderNumber: row.order_number,
    status: isOrderStatus(row.status) ? row.status : "PLACED",
    total: toInt(row.total),
    placedAt: row.placed_at,
    restaurantName: names.get(row.restaurant_id) ?? "Restaurant",
    itemCount: counts.get(row.id) ?? 0,
  }));
}

/**
 * One of the signed-in customer's orders with its items and status history.
 * Returns null for an unknown id, a foreign order, or a malformed id.
 */
export async function readCustomerOrder(orderId: string): Promise<CustomerOrder | null> {
  if (!ORDER_ID_PATTERN.test(orderId)) return null;

  const auth = await supabase.auth.getUser();
  const userId = auth.data.user?.id ?? null;
  if (!userId) return null;

  const { data: order, error } = await supabase
    .from("orders")
    .select("*")
    .eq("id", orderId)
    .eq("customer_id", userId)
    .maybeSingle();
  if (error) throw new OrderReadError(error.message);
  if (!order) return null;

  const [itemsResult, historyResult, names] = await Promise.all([
    supabase
      .from("order_items")
      .select("name_snapshot, qty, unit_price, line_total, is_veg_snapshot")
      .eq("order_id", order.id)
      .order("sort_order", { ascending: true }),
    supabase
      .from("order_status_history")
      .select("to_status, created_at, note, actor_role")
      .eq("order_id", order.id)
      .order("created_at", { ascending: true }),
    restaurantNames([order.restaurant_id]),
  ]);
  if (itemsResult.error) throw new OrderReadError(itemsResult.error.message);
  if (historyResult.error) throw new OrderReadError(historyResult.error.message);

  const items: OrderLine[] = (itemsResult.data ?? []).map((line) => ({
    name: line.name_snapshot,
    qty: toInt(line.qty),
    unitPrice: toInt(line.unit_price),
    lineTotal: toInt(line.line_total),
    veg: line.is_veg_snapshot === true,
  }));

  const history: OrderHistoryEntry[] = (historyResult.data ?? [])
    .filter((entry) => isOrderStatus(entry.to_status))
    .map((entry) => ({
      status: entry.to_status as OrderStatus,
      at: entry.created_at,
      note: entry.note,
      actorRole: entry.actor_role,
    }));

  return {
    id: order.id,
    orderNumber: order.order_number,
    status: isOrderStatus(order.status) ? order.status : "PLACED",
    paymentMethod: order.payment_method,
    paymentStatus: order.payment_status,
    subtotal: toInt(order.subtotal),
    deliveryFee: toInt(order.delivery_fee),
    deliveryDiscount: toInt(order.delivery_discount),
    itemDiscount: toInt(order.item_discount),
    taxes: toInt(order.tax_amount),
    total: toInt(order.total),
    couponCode: order.coupon_code,
    placedAt: order.placed_at,
    restaurantName: names.get(order.restaurant_id) ?? "Restaurant",
    items,
    history,
  };
}
