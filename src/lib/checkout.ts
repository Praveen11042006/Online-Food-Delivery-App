/**
 * Checkout core (Phase F).
 *
 * Turns the existing checkout button into a real `place_order()` call without
 * changing the checkout UI. Everything here is injectable so the whole flow can be
 * unit tested with a fake RPC and a fake cart reader; `useCheckout()` supplies the
 * real Supabase ones.
 *
 * Rules enforced here:
 *   - only a signed-in customer whose cart scope is still `user:<uid>` may order;
 *   - the cart must be ready and non-empty, and the address must pass the server's
 *     own bounds before any RPC is sent;
 *   - one idempotency key per purchase intent, reused on retries and replaced when
 *     the cart or coupon changes — a retry can never create a second order;
 *   - the client never sends, and never trusts, a final amount: the locally computed
 *     total is passed only as `p_expected_total`, which the RPC uses to reject a
 *     price change (`PRICE_CHANGED`);
 *   - the cart is never cleared locally. `place_order()` deletes it inside its own
 *     transaction, and the empty cart reaches the UI through the normal server read.
 */
import { useAuth } from "../stores/auth-store";
import { scopeForUser, type ServerCartRead } from "./cart-hydration";
import { useCart } from "./cart-store";
import { computeTotals } from "./pricing";
import {
  PLACE_ORDER_FALLBACK_MESSAGE,
  buildPlaceOrderArgs,
  placeOrderErrorCode,
  cartSignature,
  createIdempotencyKey,
  isPaymentMethod,
  parsePlacedOrder,
  placeOrderMessage,
  validateDeliveryAddress,
  type DeliveryAddress,
  type PaymentMethod,
  type PlaceOrderArgs,
  type PlaceOrderRow,
  type PlacedOrder,
} from "./orders";

export type CheckoutDeps = {
  /** Runs `place_order()`; resolves with its row, or the machine error code. */
  placeOrder: (
    args: PlaceOrderArgs,
  ) => Promise<{ row: PlaceOrderRow | null; error: string | null }>;
  /** Re-reads the caller's authoritative cart after a successful order. */
  readCart: (userId: string) => Promise<ServerCartRead>;
};

export type CheckoutInput = {
  paymentMethod: PaymentMethod;
  address: Partial<DeliveryAddress>;
};

export type CheckoutResult =
  | { ok: true; order: PlacedOrder }
  | { ok: false; code: string; message: string };

const fail = (code: string): CheckoutResult => ({
  ok: false,
  code,
  message: placeOrderMessage(code),
});

export function createCheckout(deps: CheckoutDeps) {
  let key: string | null = null;
  let signature: string | null = null;
  let submitting: Promise<CheckoutResult> | null = null;

  /** Drops the current attempt so the next submit starts a fresh idempotency key. */
  function reset(): void {
    key = null;
    signature = null;
  }

  async function run(input: CheckoutInput): Promise<CheckoutResult> {
    const auth = useAuth.getState();
    const userId = auth.user?.id ?? null;
    if (auth.status !== "authenticated" || !userId) return fail("AUTH_REQUIRED");

    const cart = useCart.getState();
    const scope = scopeForUser(userId);
    if (cart.scope !== scope) return fail("CART_NOT_READY");
    if (cart.hydration !== "ready") return fail("CART_NOT_READY");
    if (cart.items.length === 0) return fail("CART_EMPTY");
    if (!isPaymentMethod(input.paymentMethod)) return fail("INVALID_PAYMENT_METHOD");

    const address = validateDeliveryAddress(input.address);
    if (!address.ok) {
      return { ok: false, code: "INVALID_ADDRESS", message: address.problem.message };
    }

    // One key per intent: the same cart and coupon may retry safely.
    const nextSignature = cartSignature({
      restaurantId: cart.restaurantId,
      items: cart.items,
      couponCode: cart.couponCode,
    });
    if (signature !== nextSignature) {
      signature = nextSignature;
      key = createIdempotencyKey();
    }

    const preview = computeTotals({ subtotal: cart.subtotal(), couponCode: cart.couponCode });
    // The preview total is a safeguard only; the RPC recomputes and may reject it.
    const expectedTotal = preview.total > 0 ? preview.total : null;

    const args = buildPlaceOrderArgs({
      key: key as string,
      paymentMethod: input.paymentMethod,
      couponCode: cart.couponCode,
      expectedTotal,
      address: address.address,
    });

    const { row, error } = await deps.placeOrder(args);
    if (error || !row) {
      const code = placeOrderErrorCode(error);
      if (code === "PRICE_CHANGED") {
        // The intent changed under the customer; the next attempt needs a new key.
        reset();
        await refreshCart(userId, scope);
      }
      if (code === "UNKNOWN") return { ok: false, code, message: PLACE_ORDER_FALLBACK_MESSAGE };
      return fail(code);
    }

    const order = parsePlacedOrder(row);
    if (!order) return { ok: false, code: "UNKNOWN", message: PLACE_ORDER_FALLBACK_MESSAGE };

    // `place_order()` already deleted the cart in its transaction: read it back
    // instead of clearing anything locally.
    await refreshCart(userId, scope);
    reset();
    return { ok: true, order };
  }

  async function refreshCart(userId: string, scope: string): Promise<void> {
    const epoch = useCart.getState().nextEpoch();
    try {
      const read = await deps.readCart(userId);
      if (useCart.getState().markServerConfirmed(scope, epoch)) {
        useCart.getState().applyServerCart(scope, read.cart, read.dropped.length, epoch);
      }
    } catch {
      // The order result is what matters; the next hydration read repairs the cart.
    }
  }

  async function submit(input: CheckoutInput): Promise<CheckoutResult> {
    // A double click (or a retry while the first call is running) joins that call.
    if (submitting) return submitting;
    submitting = run(input);
    try {
      return await submitting;
    } catch {
      return { ok: false, code: "UNKNOWN", message: PLACE_ORDER_FALLBACK_MESSAGE };
    } finally {
      submitting = null;
    }
  }

  return { submit, reset };
}
