/**
 * Live catalogue source (Phase B).
 *
 * Reads the deployed Migration 02 catalogue — `restaurants`, `restaurant_cuisines`,
 * `menu_items`, `food_categories` — and maps it through the pure adapter in
 * `catalog.ts` into the shapes the existing storefront already renders.
 *
 * `src/lib/data.ts` stays as the fallback for the first paint and for recoverable
 * read errors, so the pages never flash empty and a transient network problem
 * cannot blank the storefront. Nothing here writes to the database and no cart,
 * checkout or order code is involved.
 *
 * Stable ordering: the catalogue has no `sort_order` column on restaurants (adding
 * one would be a schema change), so the curated slug order and the per-restaurant
 * cuisine order are taken from the fallback catalogue. New rows still appear, after
 * the curated ones.
 */
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { CATALOGUE_ASSETS } from "./catalogue-assets";
import {
  buildCatalogue,
  orderCuisines,
  prioritiseBySlug,
  resolveImageKey,
  type CatalogueRows,
  type CuisineRow,
  type FoodCategoryRow,
  type MenuItemRow,
  type RestaurantRow,
} from "./catalog";
import { restaurants as staticRestaurants, type Restaurant } from "./data";

const STATIC_BY_SLUG = new Map(staticRestaurants.map((restaurant) => [restaurant.id, restaurant]));
const STATIC_SLUG_ORDER = staticRestaurants.map((restaurant) => restaurant.id);

/** Dish-level image fallback, keyed by slug + dish name, for rows with no image key. */
const STATIC_DISH_IMAGES = new Map<string, string>();
/** Last-resort image fallback, keyed by category name. */
const STATIC_CATEGORY_IMAGES = new Map<string, string>();
/** Cuisine display order per restaurant, so "Indian • Biryani" is not re-sorted. */
const STATIC_CUISINE_RANK = new Map<string, number>();

for (const restaurant of staticRestaurants) {
  restaurant.cuisine.forEach((cuisine, index) => {
    STATIC_CUISINE_RANK.set(`${restaurant.id}::${cuisine.toLowerCase()}`, index);
  });
  for (const item of restaurant.menu) {
    STATIC_DISH_IMAGES.set(`${restaurant.id}::${item.name.toLowerCase()}`, item.image);
    if (!STATIC_CATEGORY_IMAGES.has(item.category)) {
      STATIC_CATEGORY_IMAGES.set(item.category, item.image);
    }
  }
}

/** One round trip per table, in parallel; the first failing result fails the load. */
async function fetchCatalogue(): Promise<Restaurant[]> {
  const [restaurants, cuisines, menuItems, categories] = await Promise.all([
    supabase.from("restaurants").select("*"),
    supabase.from("restaurant_cuisines").select("*"),
    supabase.from("menu_items").select("*"),
    supabase.from("food_categories").select("*"),
  ]);

  const failure = restaurants.error ?? cuisines.error ?? menuItems.error ?? categories.error;
  if (failure) throw new Error(failure.message);

  const categoryRows: FoodCategoryRow[] = (categories.data ?? []).map((row) => ({
    id: row.id,
    slug: row.slug,
    name: row.name,
    sort_order: row.sort_order,
    is_active: row.is_active,
  }));
  const categoryNameById = new Map(categoryRows.map((row) => [row.id, row.name]));

  const restaurantRows: RestaurantRow[] = (restaurants.data ?? []).map((row) => ({
    id: row.id,
    slug: row.slug,
    name: row.name,
    tagline: row.tagline,
    image_url:
      resolveImageKey(row.image_url, CATALOGUE_ASSETS) ??
      STATIC_BY_SLUG.get(row.slug)?.image ??
      null,
    rating: row.rating,
    rating_count: row.rating_count,
    delivery_mins: row.delivery_mins,
    price_for_two: row.price_for_two,
    offer_label: row.offer_label,
    is_active: row.is_active,
  }));

  const slugById = new Map(restaurantRows.map((row) => [row.id, row.slug]));

  const menuItemRows: MenuItemRow[] = (menuItems.data ?? []).map((row) => {
    const slug = slugById.get(row.restaurant_id) ?? "";
    const category = categoryNameById.get(row.category_id) ?? "";
    const image =
      resolveImageKey(row.image_url, CATALOGUE_ASSETS) ??
      STATIC_DISH_IMAGES.get(`${slug}::${row.name.toLowerCase()}`) ??
      STATIC_CATEGORY_IMAGES.get(category) ??
      null;

    return {
      id: row.id,
      restaurant_id: row.restaurant_id,
      category_id: row.category_id,
      name: row.name,
      description: row.description,
      price: row.price,
      image_url: image,
      is_veg: row.is_veg,
      is_available: row.is_available,
      sort_order: row.sort_order,
    };
  });

  const cuisineRows: CuisineRow[] = (cuisines.data ?? []).map((row) => ({
    restaurant_id: row.restaurant_id,
    cuisine: row.cuisine,
  }));

  const rows: CatalogueRows = {
    restaurants: restaurantRows,
    cuisines: orderCuisines(cuisineRows, slugById, STATIC_CUISINE_RANK),
    menuItems: menuItemRows,
    categories: categoryRows,
  };

  return prioritiseBySlug(buildCatalogue(rows), STATIC_SLUG_ORDER);
}

const CATALOGUE_QUERY_KEY = ["catalogue"] as const;
/** The catalogue changes rarely; five minutes keeps navigation instant. */
const CATALOGUE_STALE_TIME = 5 * 60 * 1000;

export type CatalogueState = {
  /** Resolved catalogue: database rows when loaded, the bundled fallback otherwise. */
  restaurants: Restaurant[];
  /** True until the first read settles (success or failure). */
  isLoading: boolean;
  /** True once the rendered list actually came from the database. */
  isFromDatabase: boolean;
  /** Recoverable read error; the fallback catalogue is being shown. */
  error: Error | null;
  refetch: () => void;
};

/**
 * Reads the live catalogue once per session window. Errors are surfaced, never
 * swallowed, and the bundled catalogue keeps the page usable meanwhile.
 */
export function useCatalogue(): CatalogueState {
  const query = useQuery({
    queryKey: CATALOGUE_QUERY_KEY,
    queryFn: fetchCatalogue,
    staleTime: CATALOGUE_STALE_TIME,
    retry: 1,
  });

  return {
    restaurants: query.data ?? staticRestaurants,
    isLoading: query.isPending,
    isFromDatabase: query.data !== undefined,
    error: query.error ?? null,
    refetch: () => {
      void query.refetch();
    },
  };
}
