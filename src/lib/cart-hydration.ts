/**
 * Cart scoping and server reconciliation (Phase C).
 *
 * The cart store owns the UI state. Only the guest cart is persisted (under
 * `guest`); a signed-in cart lives in memory under the `user:<auth uid>` scope and
 * is always re-read from the server, so no account's lines are ever stored on the
 * device for another visitor to inherit.
 *
 * Nothing in this module touches React, Zustand, Supabase or the DOM, so the
 * scoping, the version-1 -> version-2 migration and the server-row mapping can all
 * be unit tested without a browser or a network.
 *
 * A server cart row has no coupon column (Migration 03 R4: the coupon is an
 * argument to `place_order()`), so a cart read from the server never carries a
 * coupon code. The local coupon belongs to the local/guest cart only.
 */
import type { MenuItem } from "./data";
import { normalizeCouponCode } from "./pricing";

export type CartLine = MenuItem & { qty: number };

export type CartSnapshot = {
  restaurantId: string | null;
  restaurantName: string | null;
  items: CartLine[];
  couponCode: string | null;
};

/** The local-only cart used by signed-out visitors. The only scope persisted. */
export const GUEST_SCOPE = "guest";
/** Prefix of the in-memory per-customer scope: `user:<auth uid>`. */
export const USER_SCOPE_PREFIX = "user:";
/** Unchanged storage key, so an existing guest cart survives the upgrade. */
export const CART_STORAGE_KEY = "swiftbite-cart";
/** Version 1 was one flat cart plus a persisted `drawerOpen` flag. */
export const CART_STORAGE_VERSION = 2;
/** Mirrors `cart_items_qty_chk check (qty between 1 and 99)` in Migration 03. */
export const MAX_CART_QTY = 99;
/** Category shown when a cart dish's category row was not returned. */
export const FALLBACK_CATEGORY = "Menu";

export function emptyCart(): CartSnapshot {
  return { restaurantId: null, restaurantName: null, items: [], couponCode: null };
}

export function scopeForUser(userId: string): string {
  return `${USER_SCOPE_PREFIX}${userId}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function toText(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

function toNumber(value: unknown, fallback = 0): number {
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

/**
 * Rebuilds one cart line from untrusted data (localStorage or PostgREST).
 * Returns null unless every field the drawer renders is present and sane.
 */
export function sanitizeCartLine(value: unknown): CartLine | null {
  if (!isRecord(value)) return null;
  const id = toText(value.id).trim();
  const name = toText(value.name).trim();
  const qty = Math.trunc(toNumber(value.qty));
  if (!id || !name) return null;
  if (qty < 1 || qty > MAX_CART_QTY) return null;
  return {
    id,
    name,
    description: toText(value.description),
    price: Math.max(0, Math.round(toNumber(value.price))),
    image: toText(value.image),
    veg: value.veg === true,
    category: toText(value.category).trim() || FALLBACK_CATEGORY,
    qty,
  };
}

/** Validates a whole cart snapshot so corrupted storage cannot reach the drawer. */
export function sanitizeCartSnapshot(value: unknown): CartSnapshot {
  if (!isRecord(value)) return emptyCart();
  const seen = new Set<string>();
  const items: CartLine[] = [];
  for (const raw of Array.isArray(value.items) ? value.items : []) {
    const line = sanitizeCartLine(raw);
    if (!line || seen.has(line.id)) continue;
    seen.add(line.id);
    items.push(line);
  }
  if (items.length === 0) return emptyCart();
  return {
    restaurantId: toText(value.restaurantId).trim() || null,
    restaurantName: toText(value.restaurantName).trim() || null,
    items,
    couponCode: normalizeCouponCode(toText(value.couponCode)),
  };
}

export type PersistedCart = { snapshots: Record<string, CartSnapshot> };

/**
 * Keeps the guest snapshot and nothing else. Older builds also wrote a cached
 * `user:<uid>` cart; it is discarded here because a signed-in cart is server-owned
 * and is re-read on every load.
 */
export function sanitizePersistedSnapshots(value: unknown): Record<string, CartSnapshot> {
  if (!isRecord(value)) return {};
  const guest = sanitizeCartSnapshot(value[GUEST_SCOPE]);
  if (guest.items.length === 0 && guest.couponCode === null) return {};
  return { [GUEST_SCOPE]: guest };
}

/**
 * Zustand persist migration.
 *
 * Version 0/1 stored a single unscoped cart. That cart was always local, so it is
 * migrated into the **guest** scope — never into a signed-in customer's scope.
 */
export function migratePersistedCart(persisted: unknown, version: number): PersistedCart {
  const record = isRecord(persisted) ? persisted : {};
  if (version >= CART_STORAGE_VERSION && isRecord(record.snapshots)) {
    return { snapshots: sanitizePersistedSnapshots(record.snapshots) };
  }
  const legacy = sanitizeCartSnapshot(record);
  const snapshots: Record<string, CartSnapshot> = {};
  if (legacy.items.length > 0) snapshots[GUEST_SCOPE] = legacy;
  return { snapshots };
}

/* ---------------------------------------------------------------------------
 * Server cart rows (Migration 03: public.carts / public.cart_items / menu_items)
 * ------------------------------------------------------------------------- */

export type ServerCartRow = {
  id: string;
  restaurant_id: string;
};

export type ServerCartItemRow = {
  menu_item_id: string;
  qty: number;
};

export type ServerMenuItemRow = {
  id: string;
  name: string;
  description: string | null;
  price: number;
  image_url: string | null;
  is_veg: boolean;
  is_available: boolean;
  category_id: string;
  restaurant_id: string;
};

export type ServerCategoryRow = { id: string; name: string };

export type ServerRestaurantRow = { id: string; slug: string; name: string };

export type DroppedCartLine = {
  menuItemId: string;
  reason: "missing" | "unavailable" | "wrong-restaurant" | "invalid-qty" | "restaurant-missing";
};

export type ServerCartRead = {
  cart: CartSnapshot;
  /** Lines the server cart held that cannot be shown; surfaced, never silent. */
  dropped: DroppedCartLine[];
};

export type BuildServerCartInput = {
  cart: ServerCartRow | null;
  items: readonly ServerCartItemRow[];
  menuItems: readonly ServerMenuItemRow[];
  categories: readonly ServerCategoryRow[];
  restaurant: ServerRestaurantRow | null;
  /** Injected so this module stays free of bundled image imports. */
  resolveImage: (imageUrl: string | null, categoryName: string) => string;
};

/**
 * Maps the caller's own server cart onto the exact shape the drawer renders.
 *
 * The server is authoritative for *which* dish and *how many*; the returned prices,
 * names and images come from the joined menu rows. A line whose dish was deleted,
 * delisted, moved to another kitchen, or whose quantity is invalid is dropped and
 * reported instead of being rendered as a phantom item.
 */
export function buildServerCart(input: BuildServerCartInput): ServerCartRead {
  const { cart, restaurant } = input;
  if (!cart) return { cart: emptyCart(), dropped: [] };

  if (!restaurant) {
    return {
      cart: emptyCart(),
      dropped: input.items.map((row) => ({
        menuItemId: toText(row.menu_item_id),
        reason: "restaurant-missing" as const,
      })),
    };
  }

  const restaurantId = toText(restaurant.slug).trim();
  const restaurantName = toText(restaurant.name).trim();
  if (!restaurantId) return { cart: emptyCart(), dropped: [] };

  const menuById = new Map(input.menuItems.map((row) => [row.id, row]));
  const categoryById = new Map(input.categories.map((row) => [row.id, toText(row.name)]));
  const seen = new Set<string>();
  const dropped: DroppedCartLine[] = [];
  const items: CartLine[] = [];

  for (const row of input.items) {
    const menuItemId = toText(row.menu_item_id);
    const qty = Math.trunc(toNumber(row.qty));
    if (!menuItemId || seen.has(menuItemId)) continue;
    seen.add(menuItemId);

    if (qty < 1 || qty > MAX_CART_QTY) {
      dropped.push({ menuItemId, reason: "invalid-qty" });
      continue;
    }

    const menuItem = menuById.get(menuItemId);
    if (!menuItem) {
      dropped.push({ menuItemId, reason: "missing" });
      continue;
    }
    if (menuItem.is_available === false) {
      dropped.push({ menuItemId, reason: "unavailable" });
      continue;
    }
    if (menuItem.restaurant_id !== cart.restaurant_id) {
      dropped.push({ menuItemId, reason: "wrong-restaurant" });
      continue;
    }

    const category = toText(categoryById.get(menuItem.category_id)).trim() || FALLBACK_CATEGORY;
    items.push({
      id: menuItemId,
      name: toText(menuItem.name).trim(),
      description: toText(menuItem.description),
      price: Math.max(0, Math.round(toNumber(menuItem.price))),
      image: input.resolveImage(menuItem.image_url, category),
      veg: menuItem.is_veg === true,
      category,
      qty,
    });
  }

  if (items.length === 0) return { cart: emptyCart(), dropped };

  return {
    cart: {
      restaurantId,
      restaurantName: restaurantName || restaurantId,
      items,
      // public.carts has no coupon column; the coupon is supplied at placement.
      couponCode: null,
    },
    dropped,
  };
}
