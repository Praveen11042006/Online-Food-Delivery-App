/**
 * Admin metrics reads (Phase 17B).
 *
 * Despite the `*-server` name (the project's convention for "talks to Supabase"), this
 * module runs in the browser with the signed-in session, exactly like
 * `partner-orders-server.ts`. The real boundary is RLS: `orders` and `restaurants`
 * both carry an "Admins read all …" policy that calls `public.is_admin()`. No
 * service-role key is used or available, and no client-side role bypass exists.
 *
 * Privacy rules:
 *   * explicit column lists only — never `select("*")`;
 *   * no `customer_id`, no address, no PIN code, no coordinates, no notes,
 *     no coupon code, no customer email or phone.
 *
 * Read-only: two SELECTs, no write of any kind.
 */
import { supabase } from "@/integrations/supabase/client";
import {
  ADMIN_ORDER_FIELDS,
  ADMIN_ORDER_LIMIT,
  ADMIN_RESTAURANT_FIELDS,
  normalizeAmount,
  type AdminOrderRow,
  type AdminRange,
  type AdminRestaurantRow,
} from "./admin-metrics";

export type AdminReadResult<T> =
  | {
      ok: true;
      rows: T[];
      /** True when the row cap was reached, so the totals are partial. */
      limited: boolean;
    }
  | { ok: false; message: string };

/** The field lists come from the pure module, so the tests can assert them. */

const ORDERS_FAILED = "Could not load orders. Check your connection and try again.";
const RESTAURANTS_FAILED = "Could not load kitchens. Check your connection and try again.";

type OrderRow = {
  id: string;
  order_number: string;
  restaurant_id: string;
  status: string;
  total: number;
  payment_method: string;
  payment_status: string;
  placed_at: string;
};

type RestaurantRow = { id: string; name: string; is_active: boolean };

function messageOf(error: unknown): string {
  if (error && typeof error === "object" && "message" in error) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === "string" && message.trim() !== "") return message;
  }
  return "Unknown error";
}

/**
 * The caller's own orders, inside an inclusive range, newest first.
 * A failed read is an error result, never an empty success.
 */
export async function readAdminOrders(range: AdminRange): Promise<AdminReadResult<AdminOrderRow>> {
  try {
    const { data, error } = await supabase
      .from("orders")
      .select(ADMIN_ORDER_FIELDS)
      .gte("placed_at", range.from)
      .lte("placed_at", range.to)
      .order("placed_at", { ascending: false })
      .limit(ADMIN_ORDER_LIMIT);

    if (error) return { ok: false, message: `${ORDERS_FAILED} (${messageOf(error)})` };

    const rows = (data ?? []) as OrderRow[];
    return {
      ok: true,
      limited: rows.length >= ADMIN_ORDER_LIMIT,
      rows: rows.map((row) => ({
        id: row.id,
        orderNumber: row.order_number,
        restaurantId: row.restaurant_id,
        status: row.status,
        total: normalizeAmount(row.total),
        paymentMethod: row.payment_method,
        paymentStatus: row.payment_status,
        placedAt: row.placed_at,
      })),
    };
  } catch (error) {
    return { ok: false, message: `${ORDERS_FAILED} (${messageOf(error)})` };
  }
}

/** The catalogue rows visible to the caller (public active rows, plus all for an admin). */
export async function readAdminRestaurants(): Promise<AdminReadResult<AdminRestaurantRow>> {
  try {
    const { data, error } = await supabase
      .from("restaurants")
      .select(ADMIN_RESTAURANT_FIELDS)
      .order("name", { ascending: true });

    if (error) return { ok: false, message: `${RESTAURANTS_FAILED} (${messageOf(error)})` };

    const rows = (data ?? []) as RestaurantRow[];
    return {
      ok: true,
      limited: false,
      rows: rows.map((row) => ({
        id: row.id,
        name: row.name,
        isActive: row.is_active === true,
      })),
    };
  } catch (error) {
    return { ok: false, message: `${RESTAURANTS_FAILED} (${messageOf(error)})` };
  }
}
