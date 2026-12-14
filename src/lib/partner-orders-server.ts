/**
 * Restaurant order reads and the one status mutation (Phase H).
 *
 * Reads are PostgREST selects scoped to the selected restaurant id; RLS on
 * `orders` / `order_items` / `order_status_history` is what actually authorises a
 * restaurant member, and the explicit `restaurant_id` filter keeps a stale or
 * tampered selection from returning anything else.
 *
 * The only mutation is `transition_order_status()`, which re-verifies the caller's
 * membership, the transition matrix and the audit-note rules server-side. No order
 * is created, no amount is written and no role can be changed here.
 */
import { supabase } from "@/integrations/supabase/client";
import { isOrderStatus, type OrderStatus } from "./order-status";
import {
  RESTAURANT_ORDER_ID_PATTERN,
  createTransitionOrder,
  type TransitionRpc,
} from "./partner-orders";
import type {
  RestaurantOrder,
  RestaurantOrderHistoryEntry,
  RestaurantOrderLine,
  RestaurantOrderSummary,
} from "./partner-orders";

export class RestaurantOrderReadError extends Error {}

const toInt = (value: unknown) => Math.max(0, Math.round(Number(value) || 0));

function boundedLimit(limit: number): number {
  return Math.min(Math.max(1, Math.trunc(limit)), 100);
}

/** The selected restaurant's orders, newest first. */
export async function readRestaurantOrders(
  restaurantId: string,
  limit = 50,
): Promise<RestaurantOrderSummary[]> {
  if (!RESTAURANT_ORDER_ID_PATTERN.test(restaurantId)) return [];

  const { data, error } = await supabase
    .from("orders")
    .select("id, order_number, status, total, placed_at")
    .eq("restaurant_id", restaurantId)
    .order("placed_at", { ascending: false })
    .limit(boundedLimit(limit));
  if (error) throw new RestaurantOrderReadError(error.message);

  const rows = data ?? [];
  if (rows.length === 0) return [];

  const { data: items, error: itemsError } = await supabase
    .from("order_items")
    .select("order_id, qty")
    .in(
      "order_id",
      rows.map((row) => row.id),
    );
  if (itemsError) throw new RestaurantOrderReadError(itemsError.message);

  const counts = new Map<string, number>();
  for (const line of items ?? []) {
    counts.set(line.order_id, (counts.get(line.order_id) ?? 0) + toInt(line.qty));
  }

  return rows.map((row) => ({
    id: row.id,
    orderNumber: row.order_number,
    status: isOrderStatus(row.status) ? row.status : "PLACED",
    total: toInt(row.total),
    placedAt: row.placed_at,
    itemCount: counts.get(row.id) ?? 0,
  }));
}

/**
 * One order of the selected restaurant with items, address and status history.
 * Returns null for an unknown id, a foreign restaurant's order, or a malformed id.
 */
export async function readRestaurantOrder(
  restaurantId: string,
  orderId: string,
): Promise<RestaurantOrder | null> {
  if (!RESTAURANT_ORDER_ID_PATTERN.test(restaurantId)) return null;
  if (!RESTAURANT_ORDER_ID_PATTERN.test(orderId)) return null;

  const { data: order, error } = await supabase
    .from("orders")
    .select("*")
    .eq("id", orderId)
    .eq("restaurant_id", restaurantId)
    .maybeSingle();
  if (error) throw new RestaurantOrderReadError(error.message);
  if (!order) return null;

  const [itemsResult, historyResult] = await Promise.all([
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
  ]);
  if (itemsResult.error) throw new RestaurantOrderReadError(itemsResult.error.message);
  if (historyResult.error) throw new RestaurantOrderReadError(historyResult.error.message);

  const items: RestaurantOrderLine[] = (itemsResult.data ?? []).map((line) => ({
    name: line.name_snapshot,
    qty: toInt(line.qty),
    unitPrice: toInt(line.unit_price),
    lineTotal: toInt(line.line_total),
    veg: line.is_veg_snapshot === true,
  }));

  const history: RestaurantOrderHistoryEntry[] = (historyResult.data ?? [])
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
    address: {
      label: order.address_label,
      line1: order.address_line1,
      line2: order.address_line2,
      city: order.address_city,
      pincode: order.address_pincode,
      notes: order.delivery_notes,
    },
    items,
    history,
  };
}

const supabaseTransitionRpc: TransitionRpc = async (args) => {
  const { data, error } = await supabase.rpc("transition_order_status", args);
  return { data, error: error ? { message: error.message } : null };
};

/**
 * Calls the audited transition RPC. The server owns every rule: membership, the
 * allowed next status, and whether a note is required. `createTransitionOrder`
 * converts a rejected transport promise into a safe failure, so this never throws.
 */
export const transitionRestaurantOrder = createTransitionOrder(supabaseTransitionRpc);
