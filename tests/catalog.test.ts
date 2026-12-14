import { describe, expect, test } from "bun:test";
import {
  UNKNOWN_CATEGORY,
  buildCatalogue,
  findCatalogueRestaurant,
  indexMenuItems,
  restaurantIdForMenuItem,
  type CatalogueRows,
} from "../src/lib/catalog";
import { computeTotals } from "../src/lib/pricing";

const EMBER = "a0000000-0000-0000-0000-000000000001";
const SAKURA = "a0000000-0000-0000-0000-000000000002";
const BURGERS = "c0000000-0000-0000-0000-000000000001";
const SIDES = "c0000000-0000-0000-0000-000000000002";
const SUSHI = "c0000000-0000-0000-0000-000000000003";

const rows: CatalogueRows = {
  restaurants: [
    {
      id: EMBER,
      slug: "ember-co",
      name: "Ember & Co.",
      tagline: "Wood-fired smash burgers",
      image_url: null,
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
      tagline: null,
      image_url: "https://cdn.example/sakura.jpg",
      rating: 4.849,
      rating_count: 900,
      delivery_mins: 28,
      price_for_two: 780,
      offer_label: null,
      is_active: true,
    },
  ],
  cuisines: [
    { restaurant_id: EMBER, cuisine: "American" },
    { restaurant_id: EMBER, cuisine: "Burgers" },
    { restaurant_id: SAKURA, cuisine: "Japanese" },
    { restaurant_id: SAKURA, cuisine: "Sushi" },
  ],
  categories: [
    { id: BURGERS, slug: "burgers", name: "Burgers", sort_order: 2, is_active: true },
    { id: SIDES, slug: "sides", name: "Sides", sort_order: 3, is_active: true },
    { id: SUSHI, slug: "sushi", name: "Sushi", sort_order: 0, is_active: true },
  ],
  menuItems: [
    {
      id: "b0000000-0000-0000-0000-000000000001",
      restaurant_id: EMBER,
      category_id: BURGERS,
      name: "Classic Smash",
      description: "Double patty, american cheese, house sauce",
      price: 289,
      image_url: "https://cdn.example/smash.jpg",
      is_veg: false,
      is_available: true,
      sort_order: 0,
    },
    {
      id: "b0000000-0000-0000-0000-000000000002",
      restaurant_id: EMBER,
      category_id: BURGERS,
      name: "Garden Smash",
      description: null,
      price: 269,
      image_url: null,
      is_veg: true,
      is_available: true,
      sort_order: 1,
    },
    {
      id: "b0000000-0000-0000-0000-000000000003",
      restaurant_id: EMBER,
      category_id: SIDES,
      name: "Salted Fries",
      description: "Hand-cut, double fried, sea salt",
      price: 149,
      image_url: null,
      is_veg: true,
      is_available: true,
      sort_order: 0,
    },
    {
      id: "b0000000-0000-0000-0000-000000000004",
      restaurant_id: EMBER,
      category_id: BURGERS,
      name: "Sold Out Burger",
      description: "Not today",
      price: 199,
      image_url: null,
      is_veg: false,
      is_available: false,
      sort_order: 5,
    },
    {
      id: "b0000000-0000-0000-0000-000000000005",
      restaurant_id: SAKURA,
      category_id: SUSHI,
      name: "Salmon Nigiri (6pc)",
      description: "Hand-pressed sushi rice, fresh salmon",
      price: 449,
      image_url: null,
      is_veg: false,
      is_available: true,
      sort_order: 0,
    },
    {
      id: "b0000000-0000-0000-0000-000000000006",
      restaurant_id: SAKURA,
      category_id: "c0000000-0000-0000-0000-999999999999",
      name: "Mystery Roll",
      description: "Category row was not returned",
      price: 329,
      image_url: null,
      is_veg: true,
      is_available: true,
      sort_order: 1,
    },
  ],
};

const catalogue = buildCatalogue(rows, {
  restaurantImage: (slug) => `/fallback/restaurant-${slug}.jpg`,
  menuItemImage: (category) => `/fallback/dish-${category.toLowerCase()}.jpg`,
});

describe("identity mapping", () => {
  test("restaurants are identified by slug so /restaurant/$id keeps working", () => {
    expect(catalogue.map((restaurant) => restaurant.id)).toEqual(["ember-co", "sakura-bay"]);
  });

  test("menu items are identified by the menu_items UUID, never a derived slug", () => {
    const ember = catalogue[0];
    expect(ember.menu[0].id).toBe("b0000000-0000-0000-0000-000000000001");
    for (const item of ember.menu) {
      expect(item.id).toMatch(/^b0{7}-0000-0000-0000-00000000000[1-6]$/);
    }
  });
});

describe("row to frontend field mapping", () => {
  test("maps the name, price, veg flag and category name", () => {
    const smash = catalogue[0].menu[0];
    expect(smash.name).toBe("Classic Smash");
    expect(smash.price).toBe(289);
    expect(smash.veg).toBe(false);
    expect(smash.category).toBe("Burgers");
    expect(catalogue[0].menu[1].veg).toBe(true);
  });

  test("maps restaurant fields onto the existing Restaurant shape", () => {
    const ember = catalogue[0];
    expect(ember.name).toBe("Ember & Co.");
    expect(ember.cuisine).toEqual(["American", "Burgers"]);
    expect(ember.rating).toBe(4.7);
    expect(ember.deliveryMins).toBe(22);
    expect(ember.priceForTwo).toBe(420);
    expect(ember.tagline).toBe("Wood-fired smash burgers");
    expect(ember.offer).toBe("50% OFF up to ₹120");
  });

  test("rounds the numeric rating to one decimal place", () => {
    expect(catalogue[1].rating).toBe(4.8);
  });

  test("omits the optional offer when the row has none", () => {
    expect("offer" in catalogue[1]).toBe(false);
  });
});

describe("null and missing optional fields", () => {
  test("a null description becomes an empty string, not 'null'", () => {
    const garden = catalogue[0].menu.find((item) => item.name === "Garden Smash");
    expect(garden?.description).toBe("");
  });

  test("a null restaurant tagline becomes an empty string", () => {
    expect(catalogue[1].tagline).toBe("");
  });

  test("image_url wins when present and the fallback is used when absent", () => {
    const byName = (name: string) => catalogue[0].menu.find((item) => item.name === name);
    expect(byName("Classic Smash")?.image).toBe("https://cdn.example/smash.jpg");
    expect(byName("Garden Smash")?.image).toBe("/fallback/dish-burgers.jpg");
    expect(byName("Salted Fries")?.image).toBe("/fallback/dish-sides.jpg");
    expect(catalogue[1].image).toBe("https://cdn.example/sakura.jpg");
    expect(catalogue[0].image).toBe("/fallback/restaurant-ember-co.jpg");
  });

  test("missing image fallbacks degrade to an empty string, never undefined", () => {
    const bare = buildCatalogue(rows);
    const byName = (name: string) => bare[0].menu.find((item) => item.name === name);
    expect(bare[0].image).toBe("");
    expect(byName("Garden Smash")?.image).toBe("");
    expect(byName("Salted Fries")?.image).toBe("");
    // A dish that has its own image_url keeps it even without fallbacks.
    expect(byName("Classic Smash")?.image).toBe("https://cdn.example/smash.jpg");
  });

  test("a menu row whose category row is missing is kept under a generic label", () => {
    const mystery = catalogue[1].menu.find((item) => item.name === "Mystery Roll");
    expect(mystery?.category).toBe(UNKNOWN_CATEGORY);
    expect(mystery?.image).toBe(`/fallback/dish-${UNKNOWN_CATEGORY.toLowerCase()}.jpg`);
  });

  test("a restaurant with no cuisine rows still renders a non-empty cuisine list", () => {
    const noCuisines = buildCatalogue({
      ...rows,
      cuisines: rows.cuisines.filter((row) => row.restaurant_id !== SAKURA),
    });
    expect(noCuisines[1].cuisine).toEqual([UNKNOWN_CATEGORY]);
  });
});

describe("filtering and ordering", () => {
  test("drops unavailable dishes", () => {
    const names = catalogue[0].menu.map((item) => item.name);
    expect(names).not.toContain("Sold Out Burger");
    expect(catalogue[0].menu).toHaveLength(3);
  });

  test("drops inactive restaurants", () => {
    const hidden = buildCatalogue({
      ...rows,
      restaurants: rows.restaurants.map((row) =>
        row.slug === "sakura-bay" ? { ...row, is_active: false } : row,
      ),
    });
    expect(hidden.map((restaurant) => restaurant.id)).toEqual(["ember-co"]);
  });

  test("orders dishes by sort_order, then by name", () => {
    // Classic Smash and Salted Fries both use sort_order 0, so the name breaks the tie;
    // Garden Smash carries sort_order 1 and therefore comes last.
    expect(catalogue[0].menu.map((item) => item.name)).toEqual([
      "Classic Smash",
      "Salted Fries",
      "Garden Smash",
    ]);
  });

  test("preserves the caller's restaurant order", () => {
    const reversed = buildCatalogue({
      ...rows,
      restaurants: [...rows.restaurants].reverse(),
    });
    expect(reversed.map((restaurant) => restaurant.id)).toEqual(["sakura-bay", "ember-co"]);
  });
});

describe("purity", () => {
  test("does not mutate the input rows or their arrays", () => {
    const snapshot = JSON.stringify(rows);
    buildCatalogue(rows, { menuItemImage: () => "x" });
    expect(JSON.stringify(rows)).toBe(snapshot);
  });

  test("returns fresh objects each call", () => {
    const first = buildCatalogue(rows);
    const second = buildCatalogue(rows);
    expect(first).not.toBe(second);
    expect(first[0]).not.toBe(second[0]);
    expect(first[0].menu[0]).not.toBe(second[0].menu[0]);
  });
});

describe("lookup helpers", () => {
  test("finds a restaurant by its slug and rejects unknown ids", () => {
    expect(findCatalogueRestaurant(catalogue, "ember-co")?.name).toBe("Ember & Co.");
    expect(findCatalogueRestaurant(catalogue, "nope")).toBeUndefined();
    expect(findCatalogueRestaurant(catalogue, null)).toBeUndefined();
  });

  test("indexes every visible dish by UUID", () => {
    const index = indexMenuItems(catalogue);
    expect(index.size).toBe(5);
    expect(index.get("b0000000-0000-0000-0000-000000000005")?.name).toBe("Salmon Nigiri (6pc)");
    expect(index.has("b0000000-0000-0000-0000-000000000004")).toBe(false);
  });

  test("resolves the owning restaurant for a dish UUID", () => {
    expect(restaurantIdForMenuItem(catalogue, "b0000000-0000-0000-0000-000000000005")).toBe(
      "sakura-bay",
    );
    expect(restaurantIdForMenuItem(catalogue, "b0000000-0000-0000-0000-000000000004")).toBe(
      undefined,
    );
  });
});

describe("pricing parity with the deployed place_order() arithmetic", () => {
  // Expected totals taken from the PostgreSQL validation run of Migration 03.
  const smash = 289;
  const fries = 149;
  const salmon = 449;

  test("catalogue prices match the verified server arithmetic", () => {
    expect(computeTotals({ subtotal: smash * 2 }).total).toBe(646);
    expect(computeTotals({ subtotal: smash, couponCode: "WELCOME50" }).total).toBe(216);
    expect(computeTotals({ subtotal: smash, couponCode: "BIRYANI20" }).total).toBe(282);
    expect(computeTotals({ subtotal: fries, couponCode: "LATE100" }).total).toBe(90);
    expect(computeTotals({ subtotal: smash, couponCode: "FREESHIP" }).total).toBe(303);
    expect(computeTotals({ subtotal: fries * 2 }).total).toBe(352);
    expect(computeTotals({ subtotal: salmon }).total).toBe(510);
  });

  test("prices read from database rows drive the same totals", () => {
    const ember = catalogue[0];
    const smashRow = ember.menu.find((item) => item.name === "Classic Smash");
    const friesRow = ember.menu.find((item) => item.name === "Salted Fries");
    expect(smashRow?.price).toBe(smash);
    expect(friesRow?.price).toBe(fries);

    const twoSmash = (smashRow?.price ?? 0) * 2;
    expect(computeTotals({ subtotal: twoSmash }).total).toBe(646);

    const twoFries = (friesRow?.price ?? 0) * 2;
    expect(computeTotals({ subtotal: twoFries }).total).toBe(352);
  });

  test("the split components the order table stores are the ones the UI shows", () => {
    const totals = computeTotals({ subtotal: smash, couponCode: "WELCOME50" });
    expect(totals.subtotal).toBe(289);
    expect(totals.itemDiscount).toBe(120);
    expect(totals.deliveryFee).toBe(39);
    expect(totals.deliveryDiscount).toBe(0);
    expect(totals.taxes).toBe(8);
    // total = subtotal - item_discount + delivery_fee - delivery_discount + tax
    expect(totals.total).toBe(
      totals.subtotal -
        totals.itemDiscount +
        totals.deliveryFee -
        totals.deliveryDiscount +
        totals.taxes,
    );
  });
});
