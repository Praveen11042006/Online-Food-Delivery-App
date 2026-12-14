/**
 * Phase C — cart hydration tests.
 *
 * Covers the scoping rules (guest vs `user:<id>`), the persist migration, the
 * read-only server reconciliation, and the hydration races the store must survive:
 * a read landing after an account switch, and a local edit made while the read was
 * in flight.
 *
 * `src/lib/cart-store.ts` is imported dynamically, after an in-memory
 * `localStorage` is installed, so the persist middleware rehydrates into the test
 * storage instead of a real browser.
 */
import { beforeEach, describe, expect, test } from "bun:test";
import type { MenuItem } from "../src/lib/data";
import {
  CART_STORAGE_KEY,
  CART_STORAGE_VERSION,
  GUEST_SCOPE,
  buildServerCart,
  emptyCart,
  migratePersistedCart,
  sanitizeCartSnapshot,
  scopeForUser,
  type CartLine,
  type ServerMenuItemRow,
} from "../src/lib/cart-hydration";

function createMemoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (key: string) => data.get(key) ?? null,
    key: (index: number) => Array.from(data.keys())[index] ?? null,
    removeItem: (key: string) => {
      data.delete(key);
    },
    setItem: (key: string, value: string) => {
      data.set(key, String(value));
    },
  };
}

const cartStorage = createMemoryStorage();
Object.defineProperty(globalThis, "localStorage", {
  value: cartStorage,
  configurable: true,
  writable: true,
});
// zustand's persist middleware reads `window.localStorage` when the store is built.
Object.defineProperty(globalThis, "window", {
  value: { localStorage: cartStorage },
  configurable: true,
  writable: true,
});

const { useCart } = await import("../src/lib/cart-store");

const dish = (id: string, price = 100): MenuItem => ({
  id,
  name: `Dish ${id}`,
  description: "Test dish",
  price,
  image: "food-burger.jpg",
  veg: true,
  category: "Burgers",
});

const line = (id: string, qty = 1): CartLine => ({ ...dish(id), qty });

const resetStore = () => {
  useCart.setState({
    ...emptyCart(),
    scope: GUEST_SCOPE,
    hydration: "idle",
    hydrationError: null,
    unavailableCount: 0,
    dirty: false,
    snapshots: {},
    drawerOpen: false,
  });
  cartStorage.clear();
};

beforeEach(resetStore);

const storedCart = () => {
  const raw = cartStorage.getItem(CART_STORAGE_KEY);
  if (!raw) return null;
  return JSON.parse(raw) as {
    version: number;
    state: { snapshots: Record<string, { items: CartLine[]; couponCode: string | null }> };
  };
};

describe("cart scope helpers", () => {
  test("builds the per-user scope", () => {
    expect(scopeForUser("11111111-2222-3333-4444-555555555555")).toBe(
      "user:11111111-2222-3333-4444-555555555555",
    );
  });

  test("rejects corrupt lines and impossible quantities", () => {
    expect(sanitizeCartSnapshot(null)).toEqual(emptyCart());
    expect(sanitizeCartSnapshot({ items: "nope" })).toEqual(emptyCart());
    const cart = sanitizeCartSnapshot({
      restaurantId: " ember-co ",
      restaurantName: "Ember & Co.",
      couponCode: "welcome50",
      items: [
        { ...dish("a"), qty: 2 },
        { ...dish("a"), qty: 5 },
        { ...dish("b"), qty: 0 },
        { ...dish("c"), qty: 100 },
        { ...dish("d"), qty: 1.9 },
        { nope: true },
        null,
      ],
    });
    expect(cart.restaurantId).toBe("ember-co");
    expect(cart.couponCode).toBe("WELCOME50");
    expect(cart.items.map((item) => [item.id, item.qty])).toEqual([
      ["a", 2],
      ["d", 1],
    ]);
  });
});

describe("cart persistence", () => {
  test("migrates the old flat cart into the guest scope only", () => {
    const migrated = migratePersistedCart(
      {
        restaurantId: "ember-co",
        restaurantName: "Ember & Co.",
        items: [line("a", 2)],
        couponCode: "freeship",
        drawerOpen: true,
      },
      0,
    );
    expect(Object.keys(migrated.snapshots)).toEqual([GUEST_SCOPE]);
    expect(migrated.snapshots[GUEST_SCOPE].items[0].qty).toBe(2);
    expect(migrated.snapshots[GUEST_SCOPE].couponCode).toBe("FREESHIP");
  });

  test("keeps only the guest scope and discards any cached user cart", () => {
    const migrated = migratePersistedCart(
      {
        snapshots: {
          guest: { items: [line("a")] },
          [scopeForUser("user-1")]: { items: [line("b")] },
          someoneElse: { items: [line("c")] },
        },
      },
      CART_STORAGE_VERSION,
    );
    expect(Object.keys(migrated.snapshots)).toEqual([GUEST_SCOPE]);
    expect(migrated.snapshots[GUEST_SCOPE].items.map((item) => item.id)).toEqual(["a"]);
  });

  test("writes scoped snapshots and never persists drawerOpen", () => {
    useCart.getState().activateGuest();
    useCart.getState().setDrawer(true);
    useCart.getState().add(dish("a"), "ember-co", "Ember & Co.");

    const stored = storedCart();
    if (!stored) throw new Error("cart was not persisted");
    expect(stored.version).toBe(CART_STORAGE_VERSION);
    expect(Object.keys(stored.state.snapshots)).toEqual([GUEST_SCOPE]);
    expect(stored.state.snapshots[GUEST_SCOPE].items[0].id).toBe("a");
    expect(cartStorage.getItem(CART_STORAGE_KEY)).not.toContain("drawerOpen");
    // The flag is in memory, not on disk.
    expect(useCart.getState().drawerOpen).toBe(true);
  });

  test("restores the guest cart from its own snapshot", () => {
    useCart.getState().activateGuest();
    useCart.getState().add(dish("a"), "ember-co", "Ember & Co.");
    const stored = storedCart();
    if (!stored) throw new Error("cart was not persisted");

    // Simulate a reload: only the persisted snapshots survive.
    useCart.setState({
      ...emptyCart(),
      scope: GUEST_SCOPE,
      hydration: "idle",
      hydrationError: null,
      dirty: false,
      snapshots: stored.state.snapshots,
      drawerOpen: false,
    });
    useCart.getState().activateGuest();
    expect(useCart.getState().items.map((item) => item.id)).toEqual(["a"]);
    expect(useCart.getState().count()).toBe(1);
  });
});

describe("cart activation and isolation", () => {
  test("a signed-in cart starts empty and loading, hiding a cached snapshot", () => {
    useCart.setState({
      snapshots: {
        [scopeForUser("user-a")]: {
          ...emptyCart(),
          restaurantId: "ember-co",
          restaurantName: "Ember & Co.",
          items: [line("old")],
        },
      },
    });
    const scope = useCart.getState().activateUser("user-a");

    expect(scope).toBe("user:user-a");
    expect(useCart.getState().scope).toBe("user:user-a");
    expect(useCart.getState().hydration).toBe("loading");
    expect(useCart.getState().items).toEqual([]);
  });

  test("switching accounts clears the cart and persists nothing for either one", () => {
    useCart.getState().activateUser("user-a");
    useCart.getState().add(dish("a"), "ember-co", "Ember & Co.");
    expect(useCart.getState().items).toHaveLength(1);

    useCart.getState().activateUser("user-b");
    expect(useCart.getState().items).toEqual([]);
    expect(useCart.getState().snapshots[scopeForUser("user-a")]).toBeUndefined();
    expect(useCart.getState().snapshots[scopeForUser("user-b")]).toBeUndefined();
    expect(storedCart()?.state.snapshots).toEqual({});
  });

  test("a signed-in cart is never written to storage", () => {
    useCart.getState().activateUser("user-a");
    useCart.getState().add(dish("secret-dish"), "ember-co", "Ember & Co.");

    const stored = storedCart();
    if (!stored) throw new Error("cart storage should still exist");
    expect(Object.keys(stored.state.snapshots)).toEqual([]);
    expect(cartStorage.getItem(CART_STORAGE_KEY)).not.toContain("secret-dish");
  });

  test("sign-out clears the customer's cart and restores the guest cart", () => {
    useCart.getState().activateGuest();
    useCart.getState().add(dish("guest-dish"), "ember-co", "Ember & Co.");

    useCart.getState().activateUser("user-a");
    useCart.getState().add(dish("user-dish"), "sakura-bay", "Sakura Bay");
    expect(useCart.getState().restaurantId).toBe("sakura-bay");

    useCart.getState().activateGuest();
    expect(useCart.getState().scope).toBe(GUEST_SCOPE);
    expect(useCart.getState().items.map((item) => item.id)).toEqual(["guest-dish"]);
    expect(useCart.getState().snapshots[scopeForUser("user-a")]).toBeUndefined();
    expect(JSON.stringify(storedCart())).not.toContain("user-dish");
  });

  test("guest data never becomes an authenticated cart", () => {
    useCart.getState().activateGuest();
    useCart.getState().add(dish("guest-dish"), "ember-co", "Ember & Co.");

    useCart.getState().activateUser("user-a");
    expect(useCart.getState().items).toEqual([]);
    expect(useCart.getState().restaurantId).toBeNull();
  });
});

describe("cart hydration races", () => {
  test("a read started for the previous account cannot land in the new one", () => {
    const scopeA = useCart.getState().activateUser("user-a");
    useCart.getState().activateUser("user-b");

    const applied = useCart.getState().applyServerCart(scopeA, {
      ...emptyCart(),
      restaurantId: "ember-co",
      restaurantName: "Ember & Co.",
      items: [line("server-dish")],
    });
    expect(applied).toBe(false);
    expect(useCart.getState().scope).toBe("user:user-b");
    expect(useCart.getState().items).toEqual([]);
    expect(useCart.getState().hydration).toBe("loading");
  });

  test("a local edit during hydration is not overwritten", () => {
    const scope = useCart.getState().activateUser("user-a");
    useCart.getState().add(dish("local-dish"), "ember-co", "Ember & Co.");

    const applied = useCart.getState().applyServerCart(scope, {
      ...emptyCart(),
      restaurantId: "sakura-bay",
      restaurantName: "Sakura Bay",
      items: [line("server-dish")],
    });
    expect(applied).toBe(false);
    expect(useCart.getState().items.map((item) => item.id)).toEqual(["local-dish"]);
    expect(useCart.getState().hydration).toBe("ready");
  });

  test("applies the server cart for the matching scope without caching it", () => {
    const scope = useCart.getState().activateUser("user-a");
    const applied = useCart.getState().applyServerCart(scope, {
      ...emptyCart(),
      restaurantId: "ember-co",
      restaurantName: "Ember & Co.",
      items: [line("server-dish", 3)],
    });

    expect(applied).toBe(true);
    expect(useCart.getState().hydration).toBe("ready");
    expect(useCart.getState().subtotal()).toBe(300);
    expect(useCart.getState().snapshots[scope]).toBeUndefined();
    expect(storedCart()?.state.snapshots).toEqual({});
    expect(useCart.getState().drawerOpen).toBe(false);
  });

  test("a failed read clears the cart and reports a safe message", () => {
    const scope = useCart.getState().activateUser("user-a");

    const failed = useCart.getState().failServerCart(scope, "We couldn't load your saved cart.");
    expect(failed).toBe(true);
    expect(useCart.getState().hydration).toBe("error");
    expect(useCart.getState().hydrationError).toBe("We couldn't load your saved cart.");
    // Nothing local is presented as the server cart.
    expect(useCart.getState().items).toEqual([]);
    expect(storedCart()?.state.snapshots).toEqual({});
  });

  test("a failure from a stale scope is ignored", () => {
    useCart.getState().activateUser("user-a");
    const scopeA = useCart.getState().scope;
    useCart.getState().activateUser("user-b");
    expect(useCart.getState().failServerCart(scopeA, "nope")).toBe(false);
    expect(useCart.getState().hydrationError).toBeNull();
  });
});

describe("unavailable cart line notice", () => {
  const serverCart = {
    ...emptyCart(),
    restaurantId: "ember-co",
    restaurantName: "Ember & Co.",
    items: [line("server-dish", 2)],
  };

  test("no dropped lines means no notice", () => {
    const scope = useCart.getState().activateUser("user-a");
    useCart.getState().applyServerCart(scope, serverCart, 0);

    expect(useCart.getState().hydration).toBe("ready");
    expect(useCart.getState().items).toHaveLength(1);
    expect(useCart.getState().unavailableCount).toBe(0);
  });

  test("one dropped line makes the notice available", () => {
    const scope = useCart.getState().activateUser("user-a");
    useCart.getState().applyServerCart(scope, serverCart, 1);

    expect(useCart.getState().items).toHaveLength(1);
    expect(useCart.getState().unavailableCount).toBe(1);
  });

  test("several dropped lines produce a single count, not repeated notices", () => {
    const scope = useCart.getState().activateUser("user-a");
    useCart.getState().applyServerCart(scope, serverCart, 3);

    // The drawer renders one notice from this one number.
    expect(useCart.getState().unavailableCount).toBe(3);
  });

  test("a cart whose lines were all dropped differs from an empty server cart", () => {
    const scope = useCart.getState().activateUser("user-a");
    useCart.getState().applyServerCart(scope, serverCart, 2);
    expect(useCart.getState().items).toHaveLength(1);

    useCart.getState().applyServerCart(scope, emptyCart(), 2);
    expect(useCart.getState().items).toEqual([]);
    expect(useCart.getState().unavailableCount).toBe(2);

    useCart.getState().applyServerCart(scope, emptyCart(), 0);
    expect(useCart.getState().items).toEqual([]);
    expect(useCart.getState().unavailableCount).toBe(0);
  });

  test("a new successful hydration clears an old notice", () => {
    const scope = useCart.getState().activateUser("user-a");
    useCart.getState().applyServerCart(scope, serverCart, 2);
    expect(useCart.getState().unavailableCount).toBe(2);

    useCart.getState().applyServerCart(scope, serverCart, 0);
    expect(useCart.getState().unavailableCount).toBe(0);
  });

  test("a failed hydration shows no unavailable-item notice", () => {
    const scope = useCart.getState().activateUser("user-a");
    useCart.getState().applyServerCart(scope, serverCart, 2);

    useCart.getState().failServerCart(scope, "We couldn't load your saved cart.");
    expect(useCart.getState().hydration).toBe("error");
    expect(useCart.getState().hydrationError).toBe("We couldn't load your saved cart.");
    expect(useCart.getState().unavailableCount).toBe(0);
  });

  test("switching accounts or signing out clears the previous notice", () => {
    const scopeA = useCart.getState().activateUser("user-a");
    useCart.getState().applyServerCart(scopeA, serverCart, 2);
    expect(useCart.getState().unavailableCount).toBe(2);

    useCart.getState().activateUser("user-b");
    expect(useCart.getState().unavailableCount).toBe(0);

    useCart.getState().activateGuest();
    expect(useCart.getState().unavailableCount).toBe(0);
  });

  test("emptying the cart locally retires the notice", () => {
    const scope = useCart.getState().activateUser("user-a");
    useCart.getState().applyServerCart(scope, serverCart, 1);
    expect(useCart.getState().unavailableCount).toBe(1);

    useCart.getState().clear();
    expect(useCart.getState().items).toEqual([]);
    expect(useCart.getState().unavailableCount).toBe(0);
  });

  test("a stale read cannot move a notice into the current account", () => {
    const scopeA = useCart.getState().activateUser("user-a");
    useCart.getState().activateUser("user-b");

    expect(useCart.getState().applyServerCart(scopeA, emptyCart(), 4)).toBe(false);
    expect(useCart.getState().unavailableCount).toBe(0);
  });

  test("the notice is never persisted and guest carts keep working", () => {
    const scope = useCart.getState().activateUser("user-a");
    useCart.getState().applyServerCart(scope, serverCart, 2);
    expect(cartStorage.getItem(CART_STORAGE_KEY)).not.toContain("unavailableCount");

    useCart.getState().activateGuest();
    useCart.getState().add(dish("a"), "ember-co", "Ember & Co.");
    expect(useCart.getState().items.map((item) => item.id)).toEqual(["a"]);
    expect(useCart.getState().unavailableCount).toBe(0);
    expect(storedCart()?.state.snapshots[GUEST_SCOPE].items[0].id).toBe("a");
  });
});

describe("server cart reconciliation", () => {
  const restaurant = { id: "r-ember", slug: "ember-co", name: "Ember & Co." };
  const cart = { id: "cart-1", user_id: "user-a", restaurant_id: "r-ember" };

  const menuItem = (overrides: Partial<ServerMenuItemRow>): ServerMenuItemRow => ({
    id: "m-1",
    name: "Classic Smash",
    description: "Beef, cheese",
    price: 289,
    image_url: "food-burger.jpg",
    is_veg: false,
    is_available: true,
    category_id: "c-burgers",
    restaurant_id: "r-ember",
    ...overrides,
  });

  const resolveImage = (imageUrl: string | null, category: string) =>
    imageUrl ? `asset:${imageUrl}` : `fallback:${category}`;

  test("returns an empty cart when the customer has no cart row", () => {
    const read = buildServerCart({
      cart: null,
      items: [],
      menuItems: [],
      categories: [],
      restaurant,
      resolveImage,
    });
    expect(read.cart).toEqual(emptyCart());
    expect(read.dropped).toEqual([]);
  });

  test("maps rows, keeps server quantities and drops unusable lines", () => {
    const read = buildServerCart({
      cart,
      items: [
        { menu_item_id: "m-1", qty: 2 },
        { menu_item_id: "m-2", qty: 1 },
        { menu_item_id: "m-3", qty: 1 },
        { menu_item_id: "m-4", qty: 1 },
        { menu_item_id: "m-5", qty: 0 },
        { menu_item_id: "m-6", qty: 1 },
      ],
      menuItems: [
        menuItem({ id: "m-1" }),
        menuItem({ id: "m-2", is_available: false }),
        menuItem({ id: "m-3", restaurant_id: "r-sakura" }),
        menuItem({ id: "m-5", name: "Salted Fries", price: 149 }),
      ],
      categories: [{ id: "c-burgers", name: "Burgers" }],
      restaurant,
      resolveImage,
    });

    expect(read.cart.restaurantId).toBe("ember-co");
    expect(read.cart.restaurantName).toBe("Ember & Co.");
    // public.carts has no coupon column.
    expect(read.cart.couponCode).toBeNull();
    expect(read.cart.items).toHaveLength(1);
    expect(read.cart.items[0]).toEqual({
      id: "m-1",
      name: "Classic Smash",
      description: "Beef, cheese",
      price: 289,
      image: "asset:food-burger.jpg",
      veg: false,
      category: "Burgers",
      qty: 2,
    });
    expect(read.dropped).toEqual([
      { menuItemId: "m-2", reason: "unavailable" },
      { menuItemId: "m-3", reason: "wrong-restaurant" },
      { menuItemId: "m-4", reason: "missing" },
      { menuItemId: "m-5", reason: "invalid-qty" },
      { menuItemId: "m-6", reason: "missing" },
    ]);
  });

  test("uses the category image fallback and never trusts a negative price", () => {
    const read = buildServerCart({
      cart,
      items: [{ menu_item_id: "m-1", qty: 1 }],
      menuItems: [menuItem({ image_url: null, price: -50 })],
      categories: [],
      restaurant,
      resolveImage,
    });
    expect(read.cart.items[0].image).toBe("fallback:Menu");
    expect(read.cart.items[0].category).toBe("Menu");
    expect(read.cart.items[0].price).toBe(0);
  });

  test("reports every line when the restaurant row is gone", () => {
    const read = buildServerCart({
      cart,
      items: [{ menu_item_id: "m-1", qty: 1 }],
      menuItems: [menuItem({})],
      categories: [],
      restaurant: null,
      resolveImage,
    });
    expect(read.cart).toEqual(emptyCart());
    expect(read.dropped).toEqual([{ menuItemId: "m-1", reason: "restaurant-missing" }]);
  });
});

describe("read-only guarantee", () => {
  test("cart hydration code contains no mutation or RPC call", async () => {
    const files = [
      new URL("../src/lib/cart-server.ts", import.meta.url),
      new URL("../src/lib/use-cart-hydration.ts", import.meta.url),
      new URL("../src/lib/cart-hydration.ts", import.meta.url),
      new URL("../src/lib/cart-store.ts", import.meta.url),
    ];
    const forbidden = [
      ".rpc(",
      "cart_change_item",
      "cart_clear",
      "place_order",
      ".insert(",
      ".update(",
      ".delete(",
      ".upsert(",
    ];
    for (const file of files) {
      const source = await Bun.file(file).text();
      // Comments describe the Phase D RPCs; only executable code is scanned.
      const code = source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
      for (const needle of forbidden) {
        expect({ file: file.pathname, needle, found: code.includes(needle) }).toEqual({
          file: file.pathname,
          needle,
          found: false,
        });
      }
    }
  });
});
