/**
 * Catalogue adapter.
 *
 * Maps the deployed Migration 02 tables (`restaurants`, `restaurant_cuisines`,
 * `menu_items`, `food_categories`) onto the shapes the existing UI already renders
 * (`Restaurant` and `MenuItem` from `./data`). Pure: no React, no Supabase client,
 * no browser APIs, and the input rows are never mutated.
 *
 * Two identity rules matter for the cart:
 *   - `Restaurant.id` stays the **slug**, so `/restaurant/$id` keeps working.
 *   - `MenuItem.id` is the **menu_items UUID**, because `cart_change_item()` takes
 *     `p_menu_item_id uuid`. The old derived slugs cannot be sent to the RPC.
 *
 * The row types below mirror the column definitions in
 * `supabase/migrations/20261206100000_restaurant_catalogue.sql` exactly. They are
 * structural rather than imported from the generated `Database` type so this module
 * stays testable before type generation; Phase A's generated types are asserted
 * against them separately.
 */
import type { Database } from "@/integrations/supabase/types";
import type { MenuItem, Restaurant } from "./data";

export type RestaurantRow = {
  id: string;
  slug: string;
  name: string;
  tagline: string | null;
  image_url: string | null;
  rating: number;
  rating_count: number;
  delivery_mins: number;
  price_for_two: number;
  offer_label: string | null;
  is_active: boolean;
};

export type CuisineRow = {
  restaurant_id: string;
  cuisine: string;
};

export type FoodCategoryRow = {
  id: string;
  slug: string;
  name: string;
  sort_order: number;
  is_active: boolean;
};

export type MenuItemRow = {
  id: string;
  restaurant_id: string;
  category_id: string;
  name: string;
  description: string | null;
  price: number;
  image_url: string | null;
  is_veg: boolean;
  is_available: boolean;
  sort_order: number;
};

export type CatalogueRows = {
  restaurants: readonly RestaurantRow[];
  cuisines: readonly CuisineRow[];
  menuItems: readonly MenuItemRow[];
  categories: readonly FoodCategoryRow[];
};

/** Used only when a database row has no image of its own. */
export type CatalogueImageFallbacks = {
  restaurantImage?: (slug: string) => string | undefined;
  menuItemImage?: (categoryName: string) => string | undefined;
};

/** Category shown when a menu row references a category that was not returned. */
export const UNKNOWN_CATEGORY = "Menu";

/** PostgREST can serialise `numeric` as a string; never trust the wire shape. */
function toNumber(value: unknown, fallback = 0): number {
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function toText(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

function toRating(value: unknown): number {
  return Math.round(toNumber(value) * 10) / 10;
}

function compareText(a: string, b: string): number {
  return a.localeCompare(b);
}

/**
 * Builds the storefront catalogue from database rows.
 *
 * - Inactive restaurants and unavailable dishes are dropped, matching what the
 *   public storefront is allowed to show (RLS already hides them for `anon`; this
 *   keeps the rendered list correct for a signed-in member too).
 * - Restaurant order follows the caller's query order, so Phase B controls it.
 * - Dishes are ordered by `sort_order`, then name.
 * - `menu` may be empty; a restaurant is kept so its page still renders.
 */
export function buildCatalogue(
  rows: CatalogueRows,
  fallbacks: CatalogueImageFallbacks = {},
): Restaurant[] {
  const categoriesById = new Map<string, FoodCategoryRow>();
  for (const category of rows.categories) categoriesById.set(category.id, category);

  const cuisinesByRestaurant = new Map<string, string[]>();
  for (const row of rows.cuisines) {
    const name = toText(row.cuisine).trim();
    if (!name) continue;
    const list = cuisinesByRestaurant.get(row.restaurant_id) ?? [];
    if (!list.includes(name)) list.push(name);
    cuisinesByRestaurant.set(row.restaurant_id, list);
  }

  const menuByRestaurant = new Map<string, MenuItemRow[]>();
  for (const item of rows.menuItems) {
    if (item.is_available === false) continue;
    const list = menuByRestaurant.get(item.restaurant_id) ?? [];
    list.push(item);
    menuByRestaurant.set(item.restaurant_id, list);
  }

  const catalogue: Restaurant[] = [];

  for (const row of rows.restaurants) {
    if (row.is_active === false) continue;

    const slug = toText(row.slug);
    const name = toText(row.name).trim();
    if (!slug || !name) continue;

    const menuRows = [...(menuByRestaurant.get(row.id) ?? [])].sort((a, b) => {
      const bySort = toNumber(a.sort_order) - toNumber(b.sort_order);
      return bySort !== 0 ? bySort : compareText(toText(a.name), toText(b.name));
    });

    const menu: MenuItem[] = menuRows.map((item) => {
      const category = categoriesById.get(item.category_id);
      const categoryName = toText(category?.name).trim() || UNKNOWN_CATEGORY;
      const image = toText(item.image_url) || (fallbacks.menuItemImage?.(categoryName) ?? "");

      return {
        id: item.id,
        name: toText(item.name).trim(),
        description: toText(item.description),
        price: toNumber(item.price),
        image,
        veg: item.is_veg === true,
        category: categoryName,
      };
    });

    const cuisines = cuisinesByRestaurant.get(row.id) ?? [];
    const ownImage = toText(row.image_url) || (fallbacks.restaurantImage?.(slug) ?? "");
    const tagline = toText(row.tagline).trim();
    const offer = toText(row.offer_label).trim();

    catalogue.push({
      id: slug,
      name,
      cuisine: cuisines.length > 0 ? cuisines : [UNKNOWN_CATEGORY],
      image: ownImage,
      rating: toRating(row.rating),
      deliveryMins: toNumber(row.delivery_mins),
      priceForTwo: toNumber(row.price_for_two),
      tagline,
      ...(offer ? { offer } : {}),
      menu,
    });
  }

  return catalogue;
}

/**
 * Resolves a stored `image_url` into something an `<img src>` can use.
 *
 * The deployed catalogue stores the logical asset key of `src/assets`
 * (for example "food-burger.jpg"), not a URL, because no storage bucket exists
 * yet. A known key is mapped through the supplied asset table, an absolute URL or
 * root-relative path is passed through unchanged (so a future bucket needs no code
 * change), and an unknown key returns null so the caller's fallback applies.
 */
export function resolveImageKey(
  key: string | null | undefined,
  assets: Readonly<Record<string, string>>,
): string | null {
  const value = toText(key).trim();
  if (!value) return null;
  if (/^(?:https?:)?\/\//i.test(value) || value.startsWith("/") || value.startsWith("data:")) {
    return value;
  }
  return assets[value] ?? null;
}

/**
 * Preserves the storefront's existing display order while tolerating new rows.
 * Known ids keep their configured rank; unknown ids follow, ordered by id, so a
 * newly published restaurant still appears without jumping ahead of the six
 * curated ones.
 */
export function prioritiseBySlug<T extends { id: string }>(
  items: readonly T[],
  priority: readonly string[],
): T[] {
  const rank = new Map(priority.map((id, index) => [id, index]));
  return [...items].sort((a, b) => {
    const rankA = rank.get(a.id);
    const rankB = rank.get(b.id);
    if (rankA === undefined && rankB === undefined) return compareText(a.id, b.id);
    if (rankA === undefined) return 1;
    if (rankB === undefined) return -1;
    return rankA - rankB;
  });
}

/**
 * Restores the per-restaurant cuisine display order.
 *
 * `restaurant_cuisines` has no ordering column, so a plain select can return
 * "Biryani • Indian" where the design shows "Indian • Biryani". Rows are ordered by
 * the supplied `rank` (keyed `slug::cuisine`), unknown cuisines last, alphabetically.
 */
export function orderCuisines(
  rows: readonly CuisineRow[],
  slugById: ReadonlyMap<string, string>,
  rank: ReadonlyMap<string, number>,
): CuisineRow[] {
  const rankOf = (row: CuisineRow): number => {
    const slug = slugById.get(row.restaurant_id) ?? "";
    return rank.get(`${slug}::${row.cuisine.toLowerCase()}`) ?? Number.MAX_SAFE_INTEGER;
  };

  return [...rows].sort((a, b) => {
    const slugA = slugById.get(a.restaurant_id) ?? "";
    const slugB = slugById.get(b.restaurant_id) ?? "";
    if (slugA !== slugB) return slugA.localeCompare(slugB);
    const rankA = rankOf(a);
    const rankB = rankOf(b);
    if (rankA !== rankB) return rankA - rankB;
    return a.cuisine.localeCompare(b.cuisine);
  });
}

/** Convenience for the restaurant page: find by the slug in the URL. */
export function findCatalogueRestaurant(
  catalogue: readonly Restaurant[],
  idOrSlug: string | null | undefined,
): Restaurant | undefined {
  if (!idOrSlug) return undefined;
  return catalogue.find((restaurant) => restaurant.id === idOrSlug);
}

/** Every dish across the catalogue, keyed by its UUID, for cart line rehydration. */
export function indexMenuItems(catalogue: readonly Restaurant[]): Map<string, MenuItem> {
  const index = new Map<string, MenuItem>();
  for (const restaurant of catalogue) {
    for (const item of restaurant.menu) index.set(item.id, item);
  }
  return index;
}

/** Restaurant slug that owns a dish UUID, if the catalogue contains it. */
export function restaurantIdForMenuItem(
  catalogue: readonly Restaurant[],
  menuItemId: string,
): string | undefined {
  for (const restaurant of catalogue) {
    if (restaurant.menu.some((item) => item.id === menuItemId)) return restaurant.id;
  }
  return undefined;
}

/* ---------------------------------------------------------------------------
 * Compile-time conformance with the generated schema.
 *
 * `src/integrations/supabase/types.ts` is generated by the Supabase CLI from the
 * deployed project (public schema only). The assertions below make
 * `bun run typecheck` fail if a catalogue column is renamed, dropped, or changes
 * type/nullability in a way this adapter would mishandle — at build time instead
 * of at runtime in the storefront.
 * ------------------------------------------------------------------------- */

type GeneratedRow<TableName extends keyof Database["public"]["Tables"]> =
  Database["public"]["Tables"][TableName]["Row"];

/** `Assert<false>` is a type error, so drift fails the build. */
type Assert<T extends true> = T;

/** The generated row must satisfy every field the adapter reads. */
type GeneratedSatisfiesAdapter<Generated, Adapter> = Generated extends Adapter ? true : false;

/** Every field the adapter declares must exist as a real column. */
type AdapterKeysExist<Adapter, Generated> =
  Exclude<keyof Adapter, keyof Generated> extends never ? true : false;

/** Shared fields must agree in both directions, which catches nullability drift. */
type SharedFieldTypesMatch<Adapter, Generated> = {
  [K in keyof Adapter & keyof Generated]: [Adapter[K]] extends [Generated[K]]
    ? [Generated[K]] extends [Adapter[K]]
      ? true
      : false
    : false;
}[keyof Adapter & keyof Generated];

type AllSharedFieldsMatch<Adapter, Generated> =
  false extends SharedFieldTypesMatch<Adapter, Generated> ? false : true;

export type CatalogueSchemaConformance = {
  restaurants: [
    Assert<GeneratedSatisfiesAdapter<GeneratedRow<"restaurants">, RestaurantRow>>,
    Assert<AdapterKeysExist<RestaurantRow, GeneratedRow<"restaurants">>>,
    Assert<AllSharedFieldsMatch<RestaurantRow, GeneratedRow<"restaurants">>>,
  ];
  menu_items: [
    Assert<GeneratedSatisfiesAdapter<GeneratedRow<"menu_items">, MenuItemRow>>,
    Assert<AdapterKeysExist<MenuItemRow, GeneratedRow<"menu_items">>>,
    Assert<AllSharedFieldsMatch<MenuItemRow, GeneratedRow<"menu_items">>>,
  ];
  food_categories: [
    Assert<GeneratedSatisfiesAdapter<GeneratedRow<"food_categories">, FoodCategoryRow>>,
    Assert<AdapterKeysExist<FoodCategoryRow, GeneratedRow<"food_categories">>>,
    Assert<AllSharedFieldsMatch<FoodCategoryRow, GeneratedRow<"food_categories">>>,
  ];
  restaurant_cuisines: [
    Assert<GeneratedSatisfiesAdapter<GeneratedRow<"restaurant_cuisines">, CuisineRow>>,
    Assert<AdapterKeysExist<CuisineRow, GeneratedRow<"restaurant_cuisines">>>,
    Assert<AllSharedFieldsMatch<CuisineRow, GeneratedRow<"restaurant_cuisines">>>,
  ];
};

/** The four RPCs this integration depends on must exist in the deployed schema. */
export type CatalogueRpcConformance = [
  Assert<"cart_change_item" extends keyof Database["public"]["Functions"] ? true : false>,
  Assert<"cart_clear" extends keyof Database["public"]["Functions"] ? true : false>,
  Assert<"place_order" extends keyof Database["public"]["Functions"] ? true : false>,
  Assert<"transition_order_status" extends keyof Database["public"]["Functions"] ? true : false>,
];
