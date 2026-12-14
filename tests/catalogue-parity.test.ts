import { describe, expect, test } from "bun:test";
import { CATALOGUE_ASSETS } from "../src/lib/catalogue-assets";
import {
  buildCatalogue,
  orderCuisines,
  prioritiseBySlug,
  resolveImageKey,
  type CuisineRow,
  type FoodCategoryRow,
  type MenuItemRow,
  type RestaurantRow,
} from "../src/lib/catalog";
import { restaurants as staticRestaurants } from "../src/lib/data";

/**
 * Phase B verification against the **deployed seed**.
 *
 * These rows are the exact tuples from
 * `supabase/migrations/20261206100000_restaurant_catalogue.sql` (6 restaurants,
 * 12 cuisines, 11 categories, 20 dishes). Mapping them and comparing the result to
 * the bundled catalogue proves that every seeded restaurant and dish reaches the
 * UI unchanged, and that dish ids are the real menu_items UUIDs.
 */

const EMBER = "a0000000-0000-4000-8000-000000000001";
const SAKURA = "a0000000-0000-4000-8000-000000000002";
const FORNELLO = "a0000000-0000-4000-8000-000000000003";
const SAFFRON = "a0000000-0000-4000-8000-000000000004";
const CASA = "a0000000-0000-4000-8000-000000000005";
const NOODLE = "a0000000-0000-4000-8000-000000000006";

const SEED_RESTAURANTS: RestaurantRow[] = [
  {
    id: EMBER,
    slug: "ember-co",
    name: "Ember & Co.",
    tagline: "Wood-fired smash burgers",
    image_url: "food-burger.jpg",
    rating: 4.7,
    rating_count: 1240,
    delivery_mins: 22,
    price_for_two: 420,
    offer_label: "50% OFF up to ₹120",
    is_active: true,
  },
  {
    id: SAKURA,
    slug: "sakura-bay",
    name: "Sakura Bay",
    tagline: "Omakase, delivered.",
    image_url: "food-sushi.jpg",
    rating: 4.8,
    rating_count: 1240,
    delivery_mins: 28,
    price_for_two: 780,
    offer_label: "Free miso with orders ₹500+",
    is_active: true,
  },
  {
    id: FORNELLO,
    slug: "fornello",
    name: "Fornello",
    tagline: "Napoli-style sourdough pizza",
    image_url: "food-pizza.jpg",
    rating: 4.6,
    rating_count: 1240,
    delivery_mins: 30,
    price_for_two: 560,
    offer_label: null,
    is_active: true,
  },
  {
    id: SAFFRON,
    slug: "saffron-house",
    name: "Saffron House",
    tagline: "Heritage biryanis, dum-cooked.",
    image_url: "food-biryani.jpg",
    rating: 4.5,
    rating_count: 1240,
    delivery_mins: 35,
    price_for_two: 480,
    offer_label: "20% OFF your order",
    is_active: true,
  },
  {
    id: CASA,
    slug: "casa-lima",
    name: "Casa Lima",
    tagline: "Street tacos from Mexico City",
    image_url: "food-tacos.jpg",
    rating: 4.4,
    rating_count: 1240,
    delivery_mins: 25,
    price_for_two: 450,
    offer_label: null,
    is_active: true,
  },
  {
    id: NOODLE,
    slug: "noodle-house",
    name: "Noodle House",
    tagline: "Slow-simmered broths, fresh noodles.",
    image_url: "food-ramen.jpg",
    rating: 4.6,
    rating_count: 1240,
    delivery_mins: 32,
    price_for_two: 520,
    offer_label: null,
    is_active: true,
  },
];

const SEED_CATEGORIES: FoodCategoryRow[] = [
  {
    id: "c0000000-0000-4000-8000-000000000001",
    slug: "burgers",
    name: "Burgers",
    sort_order: 1,
    is_active: true,
  },
  {
    id: "c0000000-0000-4000-8000-000000000002",
    slug: "sides",
    name: "Sides",
    sort_order: 2,
    is_active: true,
  },
  {
    id: "c0000000-0000-4000-8000-000000000003",
    slug: "sushi",
    name: "Sushi",
    sort_order: 3,
    is_active: true,
  },
  {
    id: "c0000000-0000-4000-8000-000000000004",
    slug: "rolls",
    name: "Rolls",
    sort_order: 4,
    is_active: true,
  },
  {
    id: "c0000000-0000-4000-8000-000000000005",
    slug: "hot",
    name: "Hot",
    sort_order: 5,
    is_active: true,
  },
  {
    id: "c0000000-0000-4000-8000-000000000006",
    slug: "pizza",
    name: "Pizza",
    sort_order: 6,
    is_active: true,
  },
  {
    id: "c0000000-0000-4000-8000-000000000007",
    slug: "dolci",
    name: "Dolci",
    sort_order: 7,
    is_active: true,
  },
  {
    id: "c0000000-0000-4000-8000-000000000008",
    slug: "biryani",
    name: "Biryani",
    sort_order: 8,
    is_active: true,
  },
  {
    id: "c0000000-0000-4000-8000-000000000009",
    slug: "dessert",
    name: "Dessert",
    sort_order: 9,
    is_active: true,
  },
  {
    id: "c0000000-0000-4000-8000-00000000000a",
    slug: "tacos",
    name: "Tacos",
    sort_order: 10,
    is_active: true,
  },
  {
    id: "c0000000-0000-4000-8000-00000000000b",
    slug: "ramen",
    name: "Ramen",
    sort_order: 11,
    is_active: true,
  },
];

const SEED_CUISINES: CuisineRow[] = [
  { restaurant_id: EMBER, cuisine: "American" },
  { restaurant_id: EMBER, cuisine: "Burgers" },
  { restaurant_id: SAKURA, cuisine: "Japanese" },
  { restaurant_id: SAKURA, cuisine: "Sushi" },
  { restaurant_id: FORNELLO, cuisine: "Italian" },
  { restaurant_id: FORNELLO, cuisine: "Pizza" },
  { restaurant_id: SAFFRON, cuisine: "Indian" },
  { restaurant_id: SAFFRON, cuisine: "Biryani" },
  { restaurant_id: CASA, cuisine: "Mexican" },
  { restaurant_id: CASA, cuisine: "Tacos" },
  { restaurant_id: NOODLE, cuisine: "Asian" },
  { restaurant_id: NOODLE, cuisine: "Ramen" },
];

const item = (
  id: string,
  restaurant_id: string,
  category_id: string,
  name: string,
  description: string,
  price: number,
  image: string,
  is_veg: boolean,
  sort_order: number,
): MenuItemRow => ({
  id,
  restaurant_id,
  category_id,
  name,
  description,
  price,
  image_url: image,
  is_veg,
  is_available: true,
  sort_order,
});

const BURGERS = "c0000000-0000-4000-8000-000000000001";
const SIDES = "c0000000-0000-4000-8000-000000000002";
const SUSHI = "c0000000-0000-4000-8000-000000000003";
const ROLLS = "c0000000-0000-4000-8000-000000000004";
const HOT = "c0000000-0000-4000-8000-000000000005";
const PIZZA = "c0000000-0000-4000-8000-000000000006";
const DOLCI = "c0000000-0000-4000-8000-000000000007";
const BIRYANI = "c0000000-0000-4000-8000-000000000008";
const DESSERT = "c0000000-0000-4000-8000-000000000009";
const TACOS = "c0000000-0000-4000-8000-00000000000a";
const RAMEN = "c0000000-0000-4000-8000-00000000000b";

const SEED_MENU: MenuItemRow[] = [
  item(
    "b0000000-0000-4000-8000-000000000001",
    EMBER,
    BURGERS,
    "Classic Smash",
    "Double patty, american cheese, house sauce",
    289,
    "food-burger.jpg",
    false,
    0,
  ),
  item(
    "b0000000-0000-4000-8000-000000000002",
    EMBER,
    BURGERS,
    "Truffle Bacon",
    "Smoked bacon, truffle aioli, caramelized onion",
    379,
    "food-burger.jpg",
    false,
    1,
  ),
  item(
    "b0000000-0000-4000-8000-000000000003",
    EMBER,
    BURGERS,
    "Garden Smash",
    "Beet patty, smoked gouda, pickled onions",
    269,
    "food-burger.jpg",
    true,
    2,
  ),
  item(
    "b0000000-0000-4000-8000-000000000004",
    EMBER,
    SIDES,
    "Salted Fries",
    "Hand-cut, double fried, sea salt",
    149,
    "food-burger.jpg",
    true,
    3,
  ),
  item(
    "b0000000-0000-4000-8000-000000000005",
    SAKURA,
    SUSHI,
    "Salmon Nigiri (6pc)",
    "Hand-pressed sushi rice, fresh salmon",
    449,
    "food-sushi.jpg",
    false,
    0,
  ),
  item(
    "b0000000-0000-4000-8000-000000000006",
    SAKURA,
    ROLLS,
    "Dragon Roll",
    "Eel, avocado, cucumber, sweet glaze",
    549,
    "food-sushi.jpg",
    false,
    1,
  ),
  item(
    "b0000000-0000-4000-8000-000000000007",
    SAKURA,
    ROLLS,
    "Avocado Roll",
    "Hass avocado, sesame, nori",
    329,
    "food-sushi.jpg",
    true,
    2,
  ),
  item(
    "b0000000-0000-4000-8000-000000000008",
    SAKURA,
    HOT,
    "Tonkotsu Ramen",
    "12-hour pork broth, chashu, ajitama",
    469,
    "food-ramen.jpg",
    false,
    3,
  ),
  item(
    "b0000000-0000-4000-8000-000000000009",
    FORNELLO,
    PIZZA,
    "Margherita D.O.P.",
    "San marzano, fior di latte, basil",
    449,
    "food-pizza.jpg",
    true,
    0,
  ),
  item(
    "b0000000-0000-4000-8000-00000000000a",
    FORNELLO,
    PIZZA,
    "Diavola",
    "Spicy soppressata, chili oil, mozzarella",
    549,
    "food-pizza.jpg",
    false,
    1,
  ),
  item(
    "b0000000-0000-4000-8000-00000000000b",
    FORNELLO,
    PIZZA,
    "Tartufo",
    "Truffle cream, mushrooms, fontina",
    689,
    "food-pizza.jpg",
    true,
    2,
  ),
  item(
    "b0000000-0000-4000-8000-00000000000c",
    FORNELLO,
    DOLCI,
    "Tiramisu",
    "Mascarpone, espresso, cocoa",
    249,
    "food-dessert.jpg",
    true,
    3,
  ),
  item(
    "b0000000-0000-4000-8000-00000000000d",
    SAFFRON,
    BIRYANI,
    "Hyderabadi Dum Biryani",
    "Aged basmati, slow-cooked chicken, saffron",
    389,
    "food-biryani.jpg",
    false,
    0,
  ),
  item(
    "b0000000-0000-4000-8000-00000000000e",
    SAFFRON,
    BIRYANI,
    "Veg Dum Biryani",
    "Garden vegetables, fried onions, mint",
    289,
    "food-biryani.jpg",
    true,
    1,
  ),
  item(
    "b0000000-0000-4000-8000-00000000000f",
    SAFFRON,
    DESSERT,
    "Lava Cake",
    "Molten chocolate, vanilla bean ice cream",
    219,
    "food-dessert.jpg",
    true,
    2,
  ),
  item(
    "b0000000-0000-4000-8000-000000000010",
    CASA,
    TACOS,
    "Al Pastor Tacos (3)",
    "Pineapple-marinated pork, onion, cilantro",
    329,
    "food-tacos.jpg",
    false,
    0,
  ),
  item(
    "b0000000-0000-4000-8000-000000000011",
    CASA,
    TACOS,
    "Carnitas Tacos (3)",
    "Slow-braised pork, salsa verde",
    349,
    "food-tacos.jpg",
    false,
    1,
  ),
  item(
    "b0000000-0000-4000-8000-000000000012",
    CASA,
    TACOS,
    "Hongos Tacos (3)",
    "Charred mushrooms, queso fresco",
    289,
    "food-tacos.jpg",
    true,
    2,
  ),
  item(
    "b0000000-0000-4000-8000-000000000013",
    NOODLE,
    RAMEN,
    "Miso Ramen",
    "Fermented miso, corn, scallion, butter",
    429,
    "food-ramen.jpg",
    true,
    0,
  ),
  item(
    "b0000000-0000-4000-8000-000000000014",
    NOODLE,
    RAMEN,
    "Shoyu Chicken Ramen",
    "Soy-based broth, grilled chicken, egg",
    469,
    "food-ramen.jpg",
    false,
    1,
  ),
];

/** What the query layer does with a database row before handing it to the adapter. */
const withResolvedImages = {
  restaurants: SEED_RESTAURANTS.map((row) => ({
    ...row,
    image_url: resolveImageKey(row.image_url, CATALOGUE_ASSETS),
  })),
  menuItems: SEED_MENU.map((row) => ({
    ...row,
    image_url: resolveImageKey(row.image_url, CATALOGUE_ASSETS),
  })),
  cuisines: orderCuisines(
    SEED_CUISINES,
    new Map(SEED_RESTAURANTS.map((row) => [row.id, row.slug])),
    new Map(
      staticRestaurants.flatMap((restaurant) =>
        restaurant.cuisine.map(
          (cuisine, index) =>
            [`${restaurant.id}::${cuisine.toLowerCase()}`, index] as [string, number],
        ),
      ),
    ),
  ),
  categories: SEED_CATEGORIES,
};

const catalogue = prioritiseBySlug(
  buildCatalogue(withResolvedImages),
  staticRestaurants.map((restaurant) => restaurant.id),
);

describe("seeded catalogue maps to the bundled storefront", () => {
  test("all six restaurants are present, in the storefront's order", () => {
    expect(catalogue).toHaveLength(6);
    expect(catalogue.map((restaurant) => restaurant.id)).toEqual(
      staticRestaurants.map((restaurant) => restaurant.id),
    );
  });

  test("every restaurant field renders exactly as before", () => {
    for (const [index, staticRestaurant] of staticRestaurants.entries()) {
      const live = catalogue[index];
      expect(live.id).toBe(staticRestaurant.id);
      expect(live.name).toBe(staticRestaurant.name);
      expect(live.tagline).toBe(staticRestaurant.tagline);
      expect(live.rating).toBe(staticRestaurant.rating);
      expect(live.deliveryMins).toBe(staticRestaurant.deliveryMins);
      expect(live.priceForTwo).toBe(staticRestaurant.priceForTwo);
      expect(live.offer).toBe(staticRestaurant.offer);
      expect(live.image).toBe(staticRestaurant.image);
      // "Indian • Biryani" must not become "Biryani • Indian".
      expect(live.cuisine).toEqual(staticRestaurant.cuisine);
    }
  });

  test("all twenty seeded dishes are present with identical presentation", () => {
    const liveDishes = catalogue.flatMap((restaurant) => restaurant.menu);
    const bundledDishes = staticRestaurants.flatMap((restaurant) => restaurant.menu);
    expect(liveDishes).toHaveLength(20);
    expect(liveDishes).toHaveLength(bundledDishes.length);

    for (const [index, bundled] of bundledDishes.entries()) {
      const live = liveDishes[index];
      expect(live.name).toBe(bundled.name);
      expect(live.description).toBe(bundled.description);
      expect(live.price).toBe(bundled.price);
      expect(live.veg).toBe(bundled.veg);
      expect(live.category).toBe(bundled.category);
      expect(live.image).toBe(bundled.image);
    }
  });

  test("per-restaurant dish counts and order match the seed", () => {
    expect(catalogue.map((restaurant) => restaurant.menu.length)).toEqual([4, 4, 4, 3, 3, 2]);
    for (const [index, staticRestaurant] of staticRestaurants.entries()) {
      expect(catalogue[index].menu.map((dish) => dish.name)).toEqual(
        staticRestaurant.menu.map((dish) => dish.name),
      );
    }
  });

  test("dish ids are the real menu_items UUIDs, not the old derived slugs", () => {
    const ids = catalogue.flatMap((restaurant) => restaurant.menu.map((dish) => dish.id));
    expect(new Set(ids).size).toBe(20);
    for (const id of ids) {
      expect(id).toMatch(/^b0000000-0000-4000-8000-0000000000(0[1-9a-f]|1[0-4])$/);
    }
    // Restaurant routes stay slug-based.
    for (const restaurant of catalogue) {
      expect(restaurant.id).toMatch(/^[a-z]+(-[a-z]+)*$/);
    }
  });
});

describe("phase B helpers", () => {
  test("resolveImageKey maps asset keys, passes URLs through, rejects unknown keys", () => {
    expect(resolveImageKey("food-burger.jpg", CATALOGUE_ASSETS)).toBe(
      CATALOGUE_ASSETS["food-burger.jpg"],
    );
    expect(resolveImageKey("  food-sushi.jpg  ", CATALOGUE_ASSETS)).toBe(
      CATALOGUE_ASSETS["food-sushi.jpg"],
    );
    expect(resolveImageKey("https://cdn.example/a.jpg", CATALOGUE_ASSETS)).toBe(
      "https://cdn.example/a.jpg",
    );
    expect(resolveImageKey("/uploads/a.jpg", CATALOGUE_ASSETS)).toBe("/uploads/a.jpg");
    expect(resolveImageKey("missing.jpg", CATALOGUE_ASSETS)).toBeNull();
    expect(resolveImageKey(null, CATALOGUE_ASSETS)).toBeNull();
    expect(resolveImageKey("", CATALOGUE_ASSETS)).toBeNull();
  });

  test("prioritiseBySlug keeps curated order and appends new slugs", () => {
    const items = [{ id: "zzz" }, { id: "ember-co" }, { id: "aaa" }, { id: "sakura-bay" }];
    expect(prioritiseBySlug(items, ["sakura-bay", "ember-co"]).map((item) => item.id)).toEqual([
      "sakura-bay",
      "ember-co",
      "aaa",
      "zzz",
    ]);
  });

  test("orderCuisines restores the designed order and appends unknown cuisines", () => {
    const rows: CuisineRow[] = [
      { restaurant_id: SAFFRON, cuisine: "Biryani" },
      { restaurant_id: SAFFRON, cuisine: "Indian" },
      { restaurant_id: SAFFRON, cuisine: "Mughlai" },
    ];
    const ordered = orderCuisines(
      rows,
      new Map([[SAFFRON, "saffron-house"]]),
      new Map([
        ["saffron-house::indian", 0],
        ["saffron-house::biryani", 1],
      ]),
    );
    expect(ordered.map((row) => row.cuisine)).toEqual(["Indian", "Biryani", "Mughlai"]);
  });
});
