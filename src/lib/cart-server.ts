/**
 * Read-only server cart access (Phase C).
 *
 * One signed-in customer, reads only:
 *   public.carts (their own row, filtered by `user_id` on top of RLS)
 *     -> public.cart_items (the row's lines)
 *       -> public.menu_items + public.food_categories (display data)
 *     -> public.restaurants (slug + name)
 *
 * Deliberately absent: every write path. `cart_change_item()`, `cart_clear()`,
 * `place_order()` and direct INSERT/UPDATE/DELETE are Phase D work; nothing here
 * may call them, and `tests/cart-hydration.test.ts` asserts that this module and
 * the hydration hook contain no `.rpc(`, `.insert(`, `.update(`, `.delete(` or
 * `.upsert(` call. RLS already restricts carts and cart lines to their owner, and
 * the explicit `user_id` filter makes the intent local as well.
 *
 * Two RLS facts shape these reads: `menu_items` only exposes available dishes of
 * active restaurants, and `food_categories` only exposes active categories. A line
 * whose dish was delisted therefore does not come back at all and is reported as
 * `missing` rather than `unavailable`, and a dish whose category was retired falls
 * back to the generic category label.
 *
 * No service-role key and no elevated client is used anywhere in this file.
 */
import { supabase } from "@/integrations/supabase/client";
import { CATALOGUE_ASSETS } from "./catalogue-assets";
import {
  buildServerCart,
  emptyCart,
  type ServerCartItemRow,
  type ServerCartRead,
  type ServerCategoryRow,
  type ServerMenuItemRow,
} from "./cart-hydration";
import { resolveImageKey } from "./catalog";
import { restaurants as fallbackCatalogue } from "./data";

/** Raised for a failed read so the hook can log the cause and show safe text. */
export class CartReadError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CartReadError";
  }
}

/**
 * Category-level image fallback for a dish row with no resolvable image key,
 * mirroring the Phase B catalogue fallback so the drawer never shows a broken
 * image for a known category.
 */
const STATIC_IMAGE_BY_CATEGORY = new Map<string, string>();
for (const restaurant of fallbackCatalogue) {
  for (const item of restaurant.menu) {
    if (!STATIC_IMAGE_BY_CATEGORY.has(item.category)) {
      STATIC_IMAGE_BY_CATEGORY.set(item.category, item.image);
    }
  }
}

const resolveCartImage = (imageUrl: string | null, category: string): string =>
  resolveImageKey(imageUrl, CATALOGUE_ASSETS) ?? STATIC_IMAGE_BY_CATEGORY.get(category) ?? "";

export async function readServerCart(userId: string): Promise<ServerCartRead> {
  const cartResult = await supabase
    .from("carts")
    .select("id, restaurant_id")
    .eq("user_id", userId)
    .maybeSingle();
  if (cartResult.error) throw new CartReadError(cartResult.error.message);
  const cartRow = cartResult.data;
  if (!cartRow) return { cart: emptyCart(), dropped: [] };

  const [itemsResult, restaurantResult] = await Promise.all([
    supabase
      .from("cart_items")
      .select("menu_item_id, qty")
      .eq("cart_id", cartRow.id)
      .order("created_at", { ascending: true }),
    supabase
      .from("restaurants")
      .select("id, slug, name")
      .eq("id", cartRow.restaurant_id)
      .maybeSingle(),
  ]);
  if (itemsResult.error) throw new CartReadError(itemsResult.error.message);
  if (restaurantResult.error) throw new CartReadError(restaurantResult.error.message);

  const itemRows: ServerCartItemRow[] = itemsResult.data ?? [];
  const menuItemIds = Array.from(new Set(itemRows.map((row) => row.menu_item_id)));

  let menuRows: ServerMenuItemRow[] = [];
  let categoryRows: ServerCategoryRow[] = [];
  if (menuItemIds.length > 0) {
    const menuResult = await supabase
      .from("menu_items")
      .select(
        "id, name, description, price, image_url, is_veg, is_available, category_id, restaurant_id",
      )
      .in("id", menuItemIds);
    if (menuResult.error) throw new CartReadError(menuResult.error.message);
    menuRows = menuResult.data ?? [];

    // Only the categories the cart's dishes actually use, not the whole table.
    const categoryIds = Array.from(new Set(menuRows.map((row) => row.category_id)));
    if (categoryIds.length > 0) {
      const categoryResult = await supabase
        .from("food_categories")
        .select("id, name")
        .in("id", categoryIds);
      if (categoryResult.error) throw new CartReadError(categoryResult.error.message);
      categoryRows = categoryResult.data ?? [];
    }
  }

  return buildServerCart({
    cart: cartRow,
    items: itemRows,
    menuItems: menuRows,
    categories: categoryRows,
    restaurant: restaurantResult.data,
    resolveImage: resolveCartImage,
  });
}
