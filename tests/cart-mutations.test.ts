/**
 * Phase D2 — authenticated cart mutation tests.
 *
 * The Supabase RPC and the Phase C reader are injected, so nothing here touches the
 * network, a real session or a live cart. The store is imported dynamically after an
 * in-memory `localStorage` is installed, exactly like `cart-hydration.test.ts`.
 */
import { beforeEach, describe, expect, test } from "bun:test";
import type { User } from "@supabase/supabase-js";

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
Object.defineProperty(globalThis, "window", {
  value: { localStorage: cartStorage },
  configurable: true,
  writable: true,
});

const { useCart } = await import("../src/lib/cart-store");
const { useAuth } = await import("../src/stores/auth-store");
const { createCartMutations, cartMutationMessage, CART_MUTATION_FALLBACK_MESSAGE } =
  await import("../src/lib/cart-mutations");
const { CART_STORAGE_KEY, GUEST_SCOPE, emptyCart } = await import("../src/lib/cart-hydration");
type CartChangeItemArgs = import("../src/lib/cart-mutations").CartChangeItemArgs;
type ServerCartRead = import("../src/lib/cart-hydration").ServerCartRead;

const USER_A = "11111111-1111-4111-8111-111111111111";
const USER_B = "22222222-2222-4222-8222-222222222222";
const DISH = "b0000000-0000-4000-8000-000000000001";
const DISH_TWO = "b0000000-0000-4000-8000-000000000002";
const FALLBACK_ID = "classic-smash-0";

const line = (id: string, qty = 1) => ({
  id,
  name: "Classic Smash",
  description: "Beef, cheese",
  price: 289,
  image: "food-burger.jpg",
  veg: false,
  category: "Burgers",
  qty,
});

const serverCart = (items = [line(DISH)]) => ({
  restaurantId: "ember-co",
  restaurantName: "Ember & Co.",
  items,
  couponCode: null,
});

const signIn = (id: string) =>
  useAuth.getState().setSessionUser({
    id,
    email: "customer@example.com",
    user_metadata: {},
    app_metadata: {},
  } as unknown as User);

/** Activates the user scope the way the hydration hook does. */
const readyCart = (userId: string) => {
  const scope = useCart.getState().activateUser(userId);
  useCart.getState().nextEpoch();
  return scope;
};

const makeDeps = (
  options: {
    error?: string | null;
    clearError?: string | null;
    read?: () => Promise<ServerCartRead>;
  } = {},
) => {
  const calls: CartChangeItemArgs[] = [];
  let clearCalls = 0;
  const deps = {
    changeItem: async (args: CartChangeItemArgs) => {
      calls.push(args);
      return options.error ?? null;
    },
    clearCart: async () => {
      clearCalls += 1;
      return options.clearError ?? null;
    },
    readCart: async (): Promise<ServerCartRead> =>
      options.read ? options.read() : { cart: serverCart(), dropped: [] },
  };
  return { calls, deps, clearCalls: () => clearCalls };
};

beforeEach(() => {
  useCart.setState({
    ...emptyCart(),
    scope: GUEST_SCOPE,
    hydration: "idle",
    hydrationError: null,
    actionError: null,
    epoch: 0,
    pending: 0,
    unavailableCount: 0,
    dirty: false,
    snapshots: {},
    drawerOpen: false,
  });
  useAuth.getState().setSessionUser(null);
  cartStorage.clear();
});

describe("authenticated cart mutations", () => {
  test("add calls the RPC with the uuid and applies the confirmed cart", async () => {
    signIn(USER_A);
    readyCart(USER_A);
    const { calls, deps } = makeDeps();

    const result = await createCartMutations(deps).changeItem({ menuItemId: DISH, action: "add" });

    expect(result).toEqual({ ok: true });
    expect(calls).toEqual([{ p_menu_item_id: DISH, p_action: "add" }]);
    expect(useCart.getState().items.map((item) => item.id)).toEqual([DISH]);
    expect(useCart.getState().pending).toBe(0);
    expect(useCart.getState().actionError).toBeNull();
  });

  test("increment, decrement and remove map to the SQL action values", async () => {
    signIn(USER_A);
    readyCart(USER_A);
    const { calls, deps } = makeDeps();
    const mutations = createCartMutations(deps);

    await mutations.changeItem({ menuItemId: DISH, action: "increment" });
    await mutations.changeItem({ menuItemId: DISH, action: "decrement" });
    await mutations.changeItem({ menuItemId: DISH, action: "remove" });

    expect(calls.map((call) => call.p_action)).toEqual(["increment", "decrement", "remove"]);
    expect(calls.every((call) => call.p_menu_item_id === DISH)).toBe(true);
    expect(calls.every((call) => call.p_qty === undefined)).toBe(true);
  });

  test("set quantity sends p_qty and rejects an out-of-range value locally", async () => {
    signIn(USER_A);
    readyCart(USER_A);
    const { calls, deps } = makeDeps();
    const mutations = createCartMutations(deps);

    const applied = await mutations.changeItem({ menuItemId: DISH, action: "set", qty: 3 });
    expect(applied).toEqual({ ok: true });
    expect(calls).toEqual([{ p_menu_item_id: DISH, p_action: "set", p_qty: 3 }]);

    const rejected = await mutations.changeItem({ menuItemId: DISH, action: "set", qty: 100 });
    expect(rejected.ok).toBe(false);
    expect(calls).toHaveLength(1);
    expect(useCart.getState().actionError).toBe(cartMutationMessage("INVALID_QTY"));
  });

  test("an RPC error leaves the confirmed cart intact", async () => {
    signIn(USER_A);
    const scope = readyCart(USER_A);
    useCart.getState().applyServerCart(scope, serverCart(), 0);
    const { deps } = makeDeps({ error: "ITEM_UNAVAILABLE" });

    const result = await createCartMutations(deps).changeItem({
      menuItemId: DISH,
      action: "increment",
    });

    expect(result).toEqual({ ok: false, message: cartMutationMessage("ITEM_UNAVAILABLE") });
    expect(useCart.getState().items.map((item) => item.id)).toEqual([DISH]);
    expect(useCart.getState().pending).toBe(0);
  });

  test("a successful mutation preserves the in-memory coupon", async () => {
    signIn(USER_A);
    const scope = readyCart(USER_A);
    useCart.getState().applyServerCart(scope, serverCart(), 0);
    useCart.getState().applyCoupon("WELCOME50");
    expect(useCart.getState().couponCode).toBe("WELCOME50");

    await createCartMutations(makeDeps().deps).changeItem({
      menuItemId: DISH,
      action: "increment",
    });

    // The server cart carries no coupon; the customer's choice survives the re-read.
    expect(useCart.getState().couponCode).toBe("WELCOME50");
  });

  test("the confirmed cart is never written to localStorage", async () => {
    signIn(USER_A);
    readyCart(USER_A);

    await createCartMutations(makeDeps().deps).changeItem({ menuItemId: DISH, action: "add" });

    expect(useCart.getState().items).toHaveLength(1);
    expect(cartStorage.getItem(CART_STORAGE_KEY) ?? "").not.toContain("Classic Smash");
  });

  test("a guest or unresolved session never calls the RPC", async () => {
    const { calls, deps } = makeDeps();

    const result = await createCartMutations(deps).changeItem({ menuItemId: DISH, action: "add" });

    expect(result.ok).toBe(false);
    expect(calls).toEqual([]);
    expect(useCart.getState().items).toEqual([]);
  });

  test("a bundled-catalogue slug id is never sent to the RPC", async () => {
    signIn(USER_A);
    readyCart(USER_A);
    const { calls, deps } = makeDeps();

    const result = await createCartMutations(deps).changeItem({
      menuItemId: FALLBACK_ID,
      action: "add",
    });

    expect(result.ok).toBe(false);
    expect(calls).toEqual([]);
    expect(useCart.getState().actionError).toBe(cartMutationMessage("INVALID_MENU_ITEM"));
  });

  test("pending counts in-flight mutations around success and failure", async () => {
    signIn(USER_A);
    readyCart(USER_A);
    let resolveRpc: (value: string | null) => void = () => {};
    const gates = new Promise<string | null>((resolve) => {
      resolveRpc = resolve;
    });
    const deps = {
      changeItem: () => gates,
      clearCart: async () => null,
      readCart: async (): Promise<ServerCartRead> => ({ cart: serverCart(), dropped: [] }),
    };

    const running = createCartMutations(deps).changeItem({ menuItemId: DISH, action: "add" });
    expect(useCart.getState().pending).toBe(1);
    resolveRpc(null);
    await running;
    expect(useCart.getState().pending).toBe(0);
  });
});

describe("cart mutation race protection", () => {
  test("a stale hydration result cannot overwrite a confirmed mutation", async () => {
    signIn(USER_A);
    const scope = readyCart(USER_A);
    const staleHydration = useCart.getState().nextEpoch();

    await createCartMutations(makeDeps().deps).changeItem({ menuItemId: DISH, action: "add" });
    expect(useCart.getState().items.map((item) => item.id)).toEqual([DISH]);

    const applied = useCart
      .getState()
      .applyServerCart(scope, serverCart([line(DISH_TWO)]), 0, staleHydration);

    expect(applied).toBe(false);
    expect(useCart.getState().items.map((item) => item.id)).toEqual([DISH]);
  });

  test("a response for user A cannot land after switching to user B", async () => {
    signIn(USER_A);
    const scopeA = readyCart(USER_A);
    const userAEpoch = useCart.getState().nextEpoch();

    signIn(USER_B);
    readyCart(USER_B);

    const applied = useCart.getState().applyServerCart(scopeA, serverCart(), 0, userAEpoch);
    expect(applied).toBe(false);
    expect(useCart.getState().scope).not.toBe(scopeA);
    expect(useCart.getState().items).toEqual([]);
  });

  test("signing out while a mutation is pending leaves the guest cart untouched", async () => {
    signIn(USER_A);
    readyCart(USER_A);
    let resolveRpc: (value: string | null) => void = () => {};
    const gates = new Promise<string | null>((resolve) => {
      resolveRpc = resolve;
    });
    const deps = {
      changeItem: () => gates,
      clearCart: async () => null,
      readCart: async (): Promise<ServerCartRead> => ({ cart: serverCart(), dropped: [] }),
    };

    const running = createCartMutations(deps).changeItem({ menuItemId: DISH, action: "add" });
    useAuth.getState().setSessionUser(null);
    useCart.getState().activateGuest();
    resolveRpc(null);
    await running;

    expect(useCart.getState().scope).toBe(GUEST_SCOPE);
    expect(useCart.getState().items).toEqual([]);
    expect(useCart.getState().pending).toBe(0);
  });

  test("out-of-order mutation responses keep the newest cart", async () => {
    signIn(USER_A);
    readyCart(USER_A);

    let resolveFirst: (value: string | null) => void = () => {};
    let resolveSecond: (value: string | null) => void = () => {};
    const firstGate = new Promise<string | null>((resolve) => {
      resolveFirst = resolve;
    });
    const secondGate = new Promise<string | null>((resolve) => {
      resolveSecond = resolve;
    });
    let reads = 0;
    const deps = {
      changeItem: (args: CartChangeItemArgs) => (args.p_action === "add" ? firstGate : secondGate),
      clearCart: async () => null,
      readCart: async (): Promise<ServerCartRead> => {
        reads += 1;
        return { cart: serverCart([line(reads === 1 ? DISH : DISH_TWO)]), dropped: [] };
      },
    };
    const mutations = createCartMutations(deps);

    const first = mutations.changeItem({ menuItemId: DISH, action: "add" });
    const second = mutations.changeItem({ menuItemId: DISH, action: "increment" });

    resolveSecond(null);
    await second;
    expect(useCart.getState().items.map((item) => item.id)).toEqual([DISH]);

    resolveFirst(null);
    await first;
    // The older response was superseded and is discarded.
    expect(useCart.getState().items.map((item) => item.id)).toEqual([DISH]);
    expect(useCart.getState().pending).toBe(0);
  });

  test("a stale failure cannot clear a newer cart", async () => {
    signIn(USER_A);
    const scope = readyCart(USER_A);
    const staleEpoch = useCart.getState().nextEpoch();
    useCart.getState().applyServerCart(scope, serverCart(), 0);
    useCart.getState().nextEpoch();

    const failed = useCart.getState().failServerCart(scope, "stale", staleEpoch);

    expect(failed).toBe(false);
    expect(useCart.getState().items.map((item) => item.id)).toEqual([DISH]);
    expect(useCart.getState().hydration).toBe("ready");
  });
});

describe("authenticated cart clearing", () => {
  const emptyRead = async (): Promise<ServerCartRead> => ({ cart: emptyCart(), dropped: [] });

  test("clear calls cart_clear once and applies the confirmed empty cart", async () => {
    signIn(USER_A);
    const scope = readyCart(USER_A);
    useCart.getState().applyServerCart(scope, serverCart(), 0);
    useCart.getState().applyCoupon("WELCOME50");
    const { deps, clearCalls } = makeDeps({ read: emptyRead });

    const result = await createCartMutations(deps).clear();

    expect(result).toEqual({ ok: true });
    expect(clearCalls()).toBe(1);
    expect(useCart.getState().items).toEqual([]);
    // An emptied cart has nothing to discount, so the coupon is dropped too.
    expect(useCart.getState().couponCode).toBeNull();
    expect(useCart.getState().hydration).toBe("ready");
    expect(useCart.getState().pending).toBe(0);
    expect(useCart.getState().actionError).toBeNull();
  });

  test("a guest session never calls the RPC", async () => {
    const { deps, clearCalls } = makeDeps({ read: emptyRead });

    const result = await createCartMutations(deps).clear();

    expect(result).toEqual({ ok: false, message: cartMutationMessage("AUTH_REQUIRED") });
    expect(clearCalls()).toBe(0);
    expect(useCart.getState().actionError).toBe(cartMutationMessage("AUTH_REQUIRED"));
  });

  test("an unresolved authentication bootstrap never calls the RPC", async () => {
    useAuth.setState({ status: "loading", user: null });
    useCart.getState().activateGuest();
    expect(useCart.getState().scope).toBe(GUEST_SCOPE);
    const { deps, clearCalls } = makeDeps({ read: emptyRead });

    const result = await createCartMutations(deps).clear();

    expect(result.ok).toBe(false);
    expect(clearCalls()).toBe(0);
  });

  test("a cart scoped to another user is rejected without an RPC", async () => {
    signIn(USER_A);
    readyCart(USER_B);
    const { deps, clearCalls } = makeDeps({ read: emptyRead });

    const result = await createCartMutations(deps).clear();

    expect(result).toEqual({ ok: false, message: cartMutationMessage("CART_NOT_READY") });
    expect(clearCalls()).toBe(0);
  });

  test("an RPC error preserves the last confirmed cart", async () => {
    signIn(USER_A);
    const scope = readyCart(USER_A);
    useCart.getState().applyServerCart(scope, serverCart(), 0);
    const { deps } = makeDeps({ clearError: "AUTH_REQUIRED", read: emptyRead });

    const result = await createCartMutations(deps).clear();

    expect(result).toEqual({ ok: false, message: cartMutationMessage("AUTH_REQUIRED") });
    expect(useCart.getState().items.map((item) => item.id)).toEqual([DISH]);
    expect(useCart.getState().pending).toBe(0);
  });

  test("a successful clear re-reads the server cart before applying it", async () => {
    signIn(USER_A);
    const scope = readyCart(USER_A);
    useCart.getState().applyServerCart(scope, serverCart(), 0);
    let reads = 0;
    const deps = {
      changeItem: async () => null,
      clearCart: async () => null,
      readCart: async (): Promise<ServerCartRead> => {
        reads += 1;
        return { cart: emptyCart(), dropped: [] };
      },
    };

    await createCartMutations(deps).clear();

    expect(reads).toBe(1);
    expect(useCart.getState().items).toEqual([]);
  });

  test("repeated calls share one in-flight request and one pending slot", async () => {
    signIn(USER_A);
    readyCart(USER_A);
    let release: (value: string | null) => void = () => {};
    const gate = new Promise<string | null>((resolve) => {
      release = resolve;
    });
    let clearCalls = 0;
    const deps = {
      changeItem: async () => null,
      clearCart: () => {
        clearCalls += 1;
        return gate;
      },
      readCart: emptyRead,
    };
    const mutations = createCartMutations(deps);

    const first = mutations.clear();
    const second = mutations.clear();
    expect(clearCalls).toBe(1);
    expect(useCart.getState().pending).toBe(1);

    release(null);
    const results = await Promise.all([first, second]);

    expect(results).toEqual([{ ok: true }, { ok: true }]);
    expect(clearCalls).toBe(1);
    expect(useCart.getState().pending).toBe(0);

    // A later, separate clear is a new request.
    await mutations.clear();
    expect(clearCalls).toBe(2);
  });

  test("a clear started for user A cannot land after switching to user B", async () => {
    signIn(USER_A);
    readyCart(USER_A);
    let release: (value: string | null) => void = () => {};
    const gate = new Promise<string | null>((resolve) => {
      release = resolve;
    });
    const deps = {
      changeItem: async () => null,
      clearCart: () => gate,
      readCart: emptyRead,
    };

    const running = createCartMutations(deps).clear();
    signIn(USER_B);
    const scopeB = readyCart(USER_B);
    useCart.getState().applyServerCart(scopeB, serverCart([line(DISH_TWO)]), 0);

    release(null);
    await running;

    expect(useCart.getState().scope).toBe(scopeB);
    expect(useCart.getState().items.map((item) => item.id)).toEqual([DISH_TWO]);
    expect(useCart.getState().pending).toBe(0);
  });

  test("signing out during a clear leaves the guest cart untouched", async () => {
    signIn(USER_A);
    const scope = readyCart(USER_A);
    useCart.getState().applyServerCart(scope, serverCart(), 0);
    let release: (value: string | null) => void = () => {};
    const gate = new Promise<string | null>((resolve) => {
      release = resolve;
    });
    const deps = {
      changeItem: async () => null,
      clearCart: () => gate,
      readCart: emptyRead,
    };

    const running = createCartMutations(deps).clear();
    useAuth.getState().setSessionUser(null);
    useCart.getState().activateGuest();

    release(null);
    await running;

    expect(useCart.getState().scope).toBe(GUEST_SCOPE);
    expect(useCart.getState().items).toEqual([]);
    expect(useCart.getState().pending).toBe(0);
  });

  test("the authenticated cart is never persisted to localStorage", async () => {
    signIn(USER_A);
    const scope = readyCart(USER_A);
    useCart.getState().applyServerCart(scope, serverCart(), 0);
    expect(cartStorage.getItem(CART_STORAGE_KEY) ?? "").not.toContain("Classic Smash");

    await createCartMutations(makeDeps({ read: emptyRead }).deps).clear();

    expect(useCart.getState().items).toEqual([]);
    expect(cartStorage.getItem(CART_STORAGE_KEY) ?? "").not.toContain("Classic Smash");
  });
});

describe("guarded server-confirmed reconciliation", () => {
  const emptyRead = async (): Promise<ServerCartRead> => ({ cart: emptyCart(), dropped: [] });

  /** Signs in, activates the user scope and applies one confirmed server cart. */
  const confirmedCart = (userId: string, items = [line(DISH)]) => {
    signIn(userId);
    const scope = readyCart(userId);
    useCart.getState().applyServerCart(scope, serverCart(items), 0);
    return scope;
  };

  const applyCoupon = () => {
    const result = useCart.getState().applyCoupon("WELCOME50");
    expect(result).toEqual({ ok: true });
    // The defect: a coupon-only local change marks the cart dirty.
    expect(useCart.getState().dirty).toBe(true);
  };

  test("a coupon applied before add no longer blocks the confirmed cart", async () => {
    const scope = confirmedCart(USER_A);
    applyCoupon();
    const { calls, deps } = makeDeps({
      read: async () => ({ cart: serverCart([line(DISH, 2)]), dropped: [] }),
    });

    const result = await createCartMutations(deps).changeItem({
      menuItemId: DISH,
      action: "add",
    });

    expect(result).toEqual({ ok: true });
    expect(calls.map((call) => call.p_action)).toEqual(["add"]);
    expect(useCart.getState().items.map((item) => item.qty)).toEqual([2]);
    expect(useCart.getState().scope).toBe(scope);
    expect(useCart.getState().dirty).toBe(false);
  });

  test("a coupon applied before increment is preserved and the qty applies", async () => {
    confirmedCart(USER_A);
    applyCoupon();
    const { deps } = makeDeps({
      read: async () => ({ cart: serverCart([line(DISH, 2)]), dropped: [] }),
    });

    await createCartMutations(deps).changeItem({ menuItemId: DISH, action: "increment" });

    expect(useCart.getState().items.map((item) => item.qty)).toEqual([2]);
    // `carts` has no coupon column; the customer's coupon survives the re-read.
    expect(useCart.getState().couponCode).toBe("WELCOME50");
  });

  test("a coupon applied before decrement is preserved and the qty applies", async () => {
    confirmedCart(USER_A, [line(DISH, 2)]);
    applyCoupon();
    const { deps } = makeDeps({
      read: async () => ({ cart: serverCart([line(DISH, 1)]), dropped: [] }),
    });

    await createCartMutations(deps).changeItem({ menuItemId: DISH, action: "decrement" });

    expect(useCart.getState().items.map((item) => item.qty)).toEqual([1]);
    expect(useCart.getState().couponCode).toBe("WELCOME50");
  });

  test("a coupon applied before remove applies the server cart and keeps the coupon", async () => {
    confirmedCart(USER_A, [line(DISH), line(DISH_TWO)]);
    applyCoupon();
    const { deps } = makeDeps({
      read: async () => ({ cart: serverCart([line(DISH_TWO)]), dropped: [] }),
    });

    await createCartMutations(deps).changeItem({ menuItemId: DISH, action: "remove" });

    expect(useCart.getState().items.map((item) => item.id)).toEqual([DISH_TWO]);
    expect(useCart.getState().couponCode).toBe("WELCOME50");
  });

  test("a coupon applied before clear is dropped with the emptied cart", async () => {
    confirmedCart(USER_A);
    applyCoupon();
    const { deps } = makeDeps({ read: emptyRead });

    const result = await createCartMutations(deps).clear();

    expect(result).toEqual({ ok: true });
    expect(useCart.getState().items).toEqual([]);
    expect(useCart.getState().couponCode).toBeNull();
    expect(useCart.getState().dirty).toBe(false);
    expect(useCart.getState().pending).toBe(0);
  });

  test("a stale epoch cannot reconcile a newer request away", async () => {
    confirmedCart(USER_A);
    applyCoupon();
    let release: (value: string | null) => void = () => {};
    const gate = new Promise<string | null>((resolve) => {
      release = resolve;
    });
    const deps = {
      changeItem: () => gate,
      clearCart: async () => null,
      readCart: async (): Promise<ServerCartRead> => ({
        cart: serverCart([line(DISH, 2)]),
        dropped: [],
      }),
    };

    const running = createCartMutations(deps).changeItem({ menuItemId: DISH, action: "add" });
    // A newer request (e.g. another read or mutation) supersedes this one.
    useCart.getState().nextEpoch();
    release(null);
    await running;

    expect(useCart.getState().items.map((item) => item.qty)).toEqual([1]);
    // The refused reconciler leaves the local-write flag untouched.
    expect(useCart.getState().dirty).toBe(true);
    expect(useCart.getState().pending).toBe(0);
  });

  test("the guard refuses another scope and never clears its local-write flag", () => {
    const scope = confirmedCart(USER_A);
    applyCoupon();
    const epoch = useCart.getState().epoch;

    expect(useCart.getState().markServerConfirmed("user:someone-else", epoch)).toBe(false);
    expect(useCart.getState().dirty).toBe(true);
    expect(useCart.getState().markServerConfirmed(scope, epoch + 1)).toBe(false);
    expect(useCart.getState().dirty).toBe(true);
    expect(useCart.getState().markServerConfirmed(scope, epoch)).toBe(true);
    expect(useCart.getState().dirty).toBe(false);
  });

  test("an account switch during a mutation keeps the new account's cart", async () => {
    confirmedCart(USER_A);
    applyCoupon();
    let release: (value: string | null) => void = () => {};
    const gate = new Promise<string | null>((resolve) => {
      release = resolve;
    });
    const deps = {
      changeItem: () => gate,
      clearCart: async () => null,
      readCart: async (): Promise<ServerCartRead> => ({
        cart: serverCart([line(DISH)]),
        dropped: [],
      }),
    };

    const running = createCartMutations(deps).changeItem({ menuItemId: DISH, action: "add" });
    const scopeB = confirmedCart(USER_B, [line(DISH_TWO)]);
    release(null);
    await running;

    expect(useCart.getState().scope).toBe(scopeB);
    expect(useCart.getState().items.map((item) => item.id)).toEqual([DISH_TWO]);
    expect(useCart.getState().pending).toBe(0);
  });

  test("signing out during a mutation cannot touch the guest cart", async () => {
    confirmedCart(USER_A);
    applyCoupon();
    let release: (value: string | null) => void = () => {};
    const gate = new Promise<string | null>((resolve) => {
      release = resolve;
    });
    const deps = {
      changeItem: () => gate,
      clearCart: async () => null,
      readCart: async (): Promise<ServerCartRead> => ({
        cart: serverCart([line(DISH, 2)]),
        dropped: [],
      }),
    };

    const running = createCartMutations(deps).changeItem({ menuItemId: DISH, action: "add" });
    useAuth.getState().setSessionUser(null);
    useCart.getState().activateGuest();
    release(null);
    await running;

    expect(useCart.getState().scope).toBe(GUEST_SCOPE);
    expect(useCart.getState().items).toEqual([]);
    expect(useCart.getState().pending).toBe(0);
    expect(cartStorage.getItem(CART_STORAGE_KEY) ?? "").not.toContain("Classic Smash");
  });

  test("an RPC failure after a coupon keeps the confirmed cart and coupon", async () => {
    confirmedCart(USER_A);
    applyCoupon();
    const { deps } = makeDeps({ error: "ITEM_UNAVAILABLE" });

    const result = await createCartMutations(deps).changeItem({
      menuItemId: DISH,
      action: "increment",
    });

    expect(result).toEqual({ ok: false, message: cartMutationMessage("ITEM_UNAVAILABLE") });
    expect(useCart.getState().items.map((item) => item.qty)).toEqual([1]);
    expect(useCart.getState().couponCode).toBe("WELCOME50");
    expect(useCart.getState().actionError).toBe(cartMutationMessage("ITEM_UNAVAILABLE"));
    expect(useCart.getState().pending).toBe(0);
  });

  test("a failed server re-read is not reported as a successful reconciliation", async () => {
    confirmedCart(USER_A);
    applyCoupon();
    const deps = {
      changeItem: async () => null,
      clearCart: async () => null,
      readCart: async (): Promise<ServerCartRead> => {
        throw new Error("network down");
      },
    };

    const result = await createCartMutations(deps).changeItem({
      menuItemId: DISH,
      action: "increment",
    });

    expect(result.ok).toBe(false);
    expect(useCart.getState().items.map((item) => item.qty)).toEqual([1]);
    expect(useCart.getState().couponCode).toBe("WELCOME50");
    expect(useCart.getState().actionError).toBe(CART_MUTATION_FALLBACK_MESSAGE);
    expect(useCart.getState().pending).toBe(0);
  });
});
