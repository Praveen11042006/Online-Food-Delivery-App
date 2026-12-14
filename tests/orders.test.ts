/**
 * Phase F — order placement and checkout tests.
 *
 * Everything is injected: no network, no session, no order is created. The store is
 * imported dynamically after an in-memory `localStorage` is installed, exactly like
 * the cart tests.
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

const storage = createMemoryStorage();
Object.defineProperty(globalThis, "localStorage", {
  value: storage,
  configurable: true,
  writable: true,
});
Object.defineProperty(globalThis, "window", {
  value: { localStorage: storage },
  configurable: true,
  writable: true,
});

const { useCart } = await import("../src/lib/cart-store");
const { useAuth } = await import("../src/stores/auth-store");
const { createCheckout } = await import("../src/lib/checkout");
const {
  CHECKOUT_ADDRESS_INITIAL,
  buildPlaceOrderArgs,
  cartSignature,
  checkoutAddressGate,
  formatPlacedAt,
  parsePlacedOrder,
  paymentOptionView,
  placeOrderErrorCode,
  placeOrderMessage,
  savedAddressLine1,
  validateDeliveryAddress,
} = await import("../src/lib/orders");
const { emptyCart, GUEST_SCOPE, scopeForUser, CART_STORAGE_KEY } =
  await import("../src/lib/cart-hydration");
type ServerCartRead = import("../src/lib/cart-hydration").ServerCartRead;
type PlaceOrderArgs = import("../src/lib/orders").PlaceOrderArgs;
type PlaceOrderRow = import("../src/lib/orders").PlaceOrderRow;
type CheckoutInput = import("../src/lib/checkout").CheckoutInput;

const USER_A = "11111111-1111-4111-8111-111111111111";
const USER_B = "22222222-2222-4222-8222-222222222222";
const DISH = "b0000000-0000-4000-8000-000000000001";

const line = (qty = 1) => ({
  id: DISH,
  name: "Classic Smash",
  description: "Beef, cheese",
  price: 289,
  image: "food-burger.jpg",
  veg: false,
  category: "Burgers",
  qty,
});

const serverCart = (qty = 1) => ({
  restaurantId: "ember-co",
  restaurantName: "Ember & Co.",
  items: [line(qty)],
  couponCode: null,
});

const signIn = (id: string) =>
  useAuth.getState().setSessionUser({
    id,
    email: "customer@example.com",
    user_metadata: {},
    app_metadata: {},
  } as unknown as User);

const readyCart = (userId: string, qty = 1) => {
  const scope = useCart.getState().activateUser(userId);
  const epoch = useCart.getState().nextEpoch();
  useCart.getState().applyServerCart(scope, serverCart(qty), 0, epoch);
  return scope;
};

const row: PlaceOrderRow = {
  order_id: "33333333-3333-4333-8333-333333333333",
  order_number: "DD-20261208-000123",
  status: "PLACED",
  total: 342,
  placed_at: "2026-12-08T12:00:00.000Z",
  replayed: false,
};

const input: CheckoutInput = {
  paymentMethod: "COD",
  address: { label: "Home", line1: "Flat 402, 12th Main", city: "Bengaluru", pincode: "560038" },
};

const makeDeps = (options: { error?: string | null; cart?: ServerCartRead } = {}) => {
  const calls: PlaceOrderArgs[] = [];
  let reads = 0;
  const deps = {
    placeOrder: async (args: PlaceOrderArgs) => {
      calls.push(args);
      return { row: options.error ? null : row, error: options.error ?? null };
    },
    readCart: async (): Promise<ServerCartRead> => {
      reads += 1;
      return options.cart ?? { cart: emptyCart(), dropped: [] };
    },
  };
  return { calls, deps, reads: () => reads };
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
  storage.clear();
});

describe("delivery address validation (mirrors place_order)", () => {
  test("accepts a normal address and trims it", () => {
    const result = validateDeliveryAddress({ line1: "  12 MG Road  ", city: " Bengaluru " });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.address.line1).toBe("12 MG Road");
      expect(result.address.city).toBe("Bengaluru");
    }
  });

  test("rejects a missing or too-short street line", () => {
    const result = validateDeliveryAddress({ line1: "ab" });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.problem.field).toBe("line1");
  });

  test("rejects an overlong street line and an overlong label", () => {
    expect(validateDeliveryAddress({ line1: "x".repeat(201) }).ok).toBe(false);
    expect(validateDeliveryAddress({ line1: "12 MG Road", label: "y".repeat(41) }).ok).toBe(false);
  });

  test("rejects a malformed PIN code but allows an empty one", () => {
    const bad = validateDeliveryAddress({ line1: "12 MG Road", pincode: "012345" });
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.problem.message).toContain("PIN");
    expect(validateDeliveryAddress({ line1: "12 MG Road", pincode: "" }).ok).toBe(true);
    expect(validateDeliveryAddress({ line1: "12 MG Road", pincode: "560038" }).ok).toBe(true);
  });

  test("rejects half a coordinate pair", () => {
    const result = validateDeliveryAddress({ line1: "12 MG Road", lat: 12.97 });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.problem.field).toBe("coordinates");
  });
});

describe("place_order arguments", () => {
  test("omits empty optional fields and keeps the supplied ones", () => {
    const args = buildPlaceOrderArgs({
      key: "44444444-4444-4444-8444-444444444444",
      paymentMethod: "COD",
      couponCode: "WELCOME50",
      expectedTotal: 216,
      address: {
        label: "Home",
        line1: "12 MG Road",
        line2: "",
        city: "",
        pincode: "560038",
        lat: 12.9719,
        lng: 77.6412,
        notes: "",
      },
    });
    expect(args).toEqual({
      p_idempotency_key: "44444444-4444-4444-8444-444444444444",
      p_payment_method: "COD",
      p_coupon_code: "WELCOME50",
      p_expected_total: 216,
      p_address_label: "Home",
      p_address_line1: "12 MG Road",
      p_address_pincode: "560038",
      p_delivery_lat: 12.9719,
      p_delivery_lng: 77.6412,
    });
  });

  test("maps RPC error messages to known codes and copy", () => {
    expect(placeOrderErrorCode("P0001: PRICE_CHANGED")).toBe("PRICE_CHANGED");
    expect(placeOrderErrorCode("invalid coupon")).toBe("INVALID_COUPON");
    expect(placeOrderErrorCode("boom")).toBe("UNKNOWN");
    expect(placeOrderMessage("PRICE_CHANGED")).toContain("Prices changed");
  });

  test("parses the returned row and formats the placed-at label", () => {
    const parsed = parsePlacedOrder(row);
    expect(parsed?.orderNumber).toBe("DD-20261208-000123");
    expect(parsed?.total).toBe(342);
    expect(parsePlacedOrder(null)).toBeNull();
    expect(formatPlacedAt("2026-12-08T11:59:30.000Z", new Date("2026-12-08T12:00:00.000Z"))).toBe(
      "Just now",
    );
  });

  test("the purchase intent signature changes with the cart or coupon", () => {
    const base = cartSignature({ restaurantId: "ember-co", items: [line(1)], couponCode: null });
    expect(cartSignature({ restaurantId: "ember-co", items: [line(1)], couponCode: null })).toBe(
      base,
    );
    expect(
      cartSignature({ restaurantId: "ember-co", items: [line(2)], couponCode: null }),
    ).not.toBe(base);
    expect(
      cartSignature({ restaurantId: "ember-co", items: [line(1)], couponCode: "WELCOME50" }),
    ).not.toBe(base);
  });
});

describe("checkout flow", () => {
  test("places the order and reflects the server-cleared cart", async () => {
    signIn(USER_A);
    readyCart(USER_A);
    const { calls, deps, reads } = makeDeps();
    const checkout = createCheckout(deps);

    const result = await checkout.submit(input);

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.order.orderNumber).toBe("DD-20261208-000123");
      expect(result.order.total).toBe(342);
    }
    expect(calls).toHaveLength(1);
    expect(calls[0].p_payment_method).toBe("COD");
    expect(calls[0].p_address_line1).toBe("Flat 402, 12th Main");
    // 289 + 39 delivery + 14 tax, the same preview the checkout page shows.
    expect(calls[0].p_expected_total).toBe(342);
    expect(reads()).toBe(1);
    expect(useCart.getState().items).toEqual([]);
    expect(storage.getItem(CART_STORAGE_KEY) ?? "").not.toContain("Classic Smash");
  });

  test("a double submit issues one RPC", async () => {
    signIn(USER_A);
    readyCart(USER_A);
    const { calls, deps } = makeDeps();
    const checkout = createCheckout(deps);

    const [first, second] = await Promise.all([checkout.submit(input), checkout.submit(input)]);

    expect(calls).toHaveLength(1);
    expect(first.ok).toBe(true);
    expect(second.ok).toBe(true);
  });

  test("a failed attempt retries with the same idempotency key", async () => {
    signIn(USER_A);
    readyCart(USER_A);
    const { calls, deps } = makeDeps({ error: "ITEM_UNAVAILABLE" });
    const checkout = createCheckout(deps);

    const first = await checkout.submit(input);
    const second = await checkout.submit(input);

    expect(first.ok).toBe(false);
    expect(second.ok).toBe(false);
    expect(calls).toHaveLength(2);
    expect(calls[0].p_idempotency_key).toBe(calls[1].p_idempotency_key);
  });

  test("a price change is reported, the cart is refreshed and nothing pretends to succeed", async () => {
    signIn(USER_A);
    readyCart(USER_A);
    const { calls, deps, reads } = makeDeps({
      error: "PRICE_CHANGED",
      cart: { cart: serverCart(1), dropped: [] },
    });
    const checkout = createCheckout(deps);

    const result = await checkout.submit(input);

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("PRICE_CHANGED");
    expect(reads()).toBe(1);
    expect(calls).toHaveLength(1);

    // The intent changed under the customer: the retry must not reuse the key.
    const retry = await checkout.submit(input);
    expect(retry.ok).toBe(false);
    expect(calls).toHaveLength(2);
    expect(calls[1].p_idempotency_key).not.toBe(calls[0].p_idempotency_key);
  });

  test("an empty cart never reaches the RPC", async () => {
    signIn(USER_A);
    const scope = useCart.getState().activateUser(USER_A);
    const epoch = useCart.getState().nextEpoch();
    useCart.getState().applyServerCart(scope, emptyCart(), 0, epoch);
    expect(useCart.getState().hydration).toBe("ready");
    const { calls, deps } = makeDeps();

    const result = await createCheckout(deps).submit(input);

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("CART_EMPTY");
    expect(calls).toHaveLength(0);
  });

  test("a guest or an unresolved session never reaches the RPC", async () => {
    const { calls, deps } = makeDeps();

    const result = await createCheckout(deps).submit(input);

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("AUTH_REQUIRED");
    expect(calls).toHaveLength(0);
  });

  test("a cart scoped to another account is refused", async () => {
    signIn(USER_A);
    useCart.getState().activateUser(USER_B);
    const { calls, deps } = makeDeps();

    const result = await createCheckout(deps).submit(input);

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("CART_NOT_READY");
    expect(calls).toHaveLength(0);
  });

  test("an invalid address is rejected before the RPC", async () => {
    signIn(USER_A);
    readyCart(USER_A);
    const { calls, deps } = makeDeps();

    const result = await createCheckout(deps).submit({
      paymentMethod: "COD",
      address: { line1: "ab" },
    });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.message).toContain("street");
    expect(calls).toHaveLength(0);
  });

  test("the coupon is sent, and a rejected coupon is surfaced", async () => {
    signIn(USER_A);
    readyCart(USER_A);
    useCart.getState().applyCoupon("WELCOME50");
    const ok = makeDeps();
    await createCheckout(ok.deps).submit(input);
    expect(ok.calls[0].p_coupon_code).toBe("WELCOME50");
    expect(ok.calls[0].p_expected_total).toBe(216);

    // The successful attempt above emptied the cart; restore it for the rejected one.
    readyCart(USER_A);
    useCart.getState().applyCoupon("WELCOME50");
    const rejected = makeDeps({ error: "INVALID_COUPON" });
    const result = await createCheckout(rejected.deps).submit(input);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.message).toContain("coupon");
  });

  test("a server cart read failure does not fake a cleared cart", async () => {
    signIn(USER_A);
    const scope = readyCart(USER_A);
    const deps = {
      placeOrder: async () => ({ row, error: null }),
      readCart: async (): Promise<ServerCartRead> => {
        throw new Error("offline");
      },
    };

    const result = await createCheckout(deps).submit(input);

    // The order truly exists, so it is reported; the cart is left for the next
    // hydration read instead of being cleared locally.
    expect(result.ok).toBe(true);
    expect(useCart.getState().scope).toBe(scope);
    expect(useCart.getState().items).toHaveLength(1);
  });
});

describe("checkout payment rows", () => {
  test("card and UPI are disabled, and say so, while online payments are off", () => {
    for (const value of ["CARD", "UPI"] as const) {
      const view = paymentOptionView({
        value,
        onlinePaymentsEnabled: false,
        selected: "COD",
        hasPlacedOrder: false,
      });
      expect(view.online).toBe(true);
      expect(view.disabled).toBe(true);
      expect(view.unavailableHint).toBe(true);
    }
  });

  test("cash on delivery stays selectable and keeps its normal sub-text", () => {
    const view = paymentOptionView({
      value: "COD",
      onlinePaymentsEnabled: false,
      selected: "COD",
      hasPlacedOrder: false,
    });
    expect(view.online).toBe(false);
    expect(view.disabled).toBe(false);
    expect(view.unavailableHint).toBe(false);
  });

  test("card is selectable only when online payments are switched on", () => {
    const view = paymentOptionView({
      value: "CARD",
      onlinePaymentsEnabled: true,
      selected: "COD",
      hasPlacedOrder: false,
    });
    expect(view.disabled).toBe(false);
    expect(view.unavailableHint).toBe(false);
  });

  test("a saved unpaid order locks the other methods but not its own", () => {
    const ownMethod = paymentOptionView({
      value: "CARD",
      onlinePaymentsEnabled: true,
      selected: "CARD",
      hasPlacedOrder: true,
    });
    expect(ownMethod.disabled).toBe(false);

    const otherMethod = paymentOptionView({
      value: "COD",
      onlinePaymentsEnabled: true,
      selected: "CARD",
      hasPlacedOrder: true,
    });
    expect(otherMethod.disabled).toBe(true);
  });
});

describe("checkout address gate", () => {
  test("the field starts empty, with no sample address", () => {
    expect(CHECKOUT_ADDRESS_INITIAL).toBe("");
    expect(CHECKOUT_ADDRESS_INITIAL).not.toContain("Flat 402");
    expect(CHECKOUT_ADDRESS_INITIAL).not.toContain("Indiranagar");
  });

  test("an empty address is refused even when it is confirmed", () => {
    for (const confirmed of [false, true]) {
      const gate = checkoutAddressGate({ line1: "   ", confirmed });
      expect(gate.ready).toBe(false);
      expect(gate.problem).toBe("EMPTY");
    }
  });

  test("a typed address needs an explicit confirmation", () => {
    const unconfirmed = checkoutAddressGate({
      line1: "12 MG Road, Indiranagar",
      confirmed: false,
    });
    expect(unconfirmed.ready).toBe(false);
    expect(unconfirmed.problem).toBe("NOT_CONFIRMED");

    const confirmed = checkoutAddressGate({ line1: "12 MG Road, Indiranagar", confirmed: true });
    expect(confirmed.ready).toBe(true);
    expect(confirmed.problem).toBeNull();
  });

  test("a sample address is never ready without confirmation", () => {
    const gate = checkoutAddressGate({
      line1: "Flat 402, 12th Main, Indiranagar",
      confirmed: false,
    });
    expect(gate.ready).toBe(false);
    expect(gate.problem).toBe("NOT_CONFIRMED");
  });

  test("a malformed address stays refused even when it is confirmed", () => {
    const short = checkoutAddressGate({ line1: " ab ", confirmed: true });
    expect(short.ready).toBe(false);
    expect(short.problem).toBe("INVALID");

    const long = checkoutAddressGate({ line1: "x".repeat(201), confirmed: true });
    expect(long.ready).toBe(false);
    expect(long.problem).toBe("INVALID");
  });

  test("a saved address becomes one readable line and a selected one is ready", () => {
    expect(savedAddressLine1({ line1: " 12 MG Road ", city: " Bengaluru " })).toBe(
      "12 MG Road, Bengaluru",
    );
    expect(savedAddressLine1({ line1: "12 MG Road", city: "" })).toBe("12 MG Road");

    const selected = checkoutAddressGate({
      line1: savedAddressLine1({ line1: "12 MG Road", city: "Bengaluru" }),
      confirmed: true,
    });
    expect(selected.ready).toBe(true);
  });

  test("a blocked address never reaches the RPC", async () => {
    signIn(USER_A);
    readyCart(USER_A);
    const { calls, deps } = makeDeps();

    // The same reachable state the checkout button guards against: nothing typed.
    const gate = checkoutAddressGate({ line1: CHECKOUT_ADDRESS_INITIAL, confirmed: false });
    expect(gate.ready).toBe(false);

    const result = await createCheckout(deps).submit({
      paymentMethod: "COD",
      address: { label: "", line1: CHECKOUT_ADDRESS_INITIAL },
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("INVALID_ADDRESS");
    expect(calls).toHaveLength(0);
  });
});

describe("checkout map picker", () => {
  test("geolocation is requested only by the button, never on mount", async () => {
    const file = new URL("../src/components/DeliveryMap.tsx", import.meta.url);
    const source = await Bun.file(file).text();

    expect(source).toContain("onClick={locate}");
    // A bare locate() call is what the mount effect used to do. With no call sites,
    // the only way to ask for the device location is the button.
    expect((source.match(/locate\(\)/g) ?? []).length).toBe(0);
  });
});
