/**
 * Authenticated cart mutations (Phase D2) and clear (Phase D3).
 *
 * The only place that talks to `public.cart_change_item()` and `public.cart_clear()`
 * (Migration 03). The change actions match the deployed SQL exactly: `add`,
 * `increment`, `decrement`, `set`, `remove`, with `p_menu_item_id uuid`,
 * `p_action text` and an optional `p_qty`. `cart_clear()` takes no arguments and
 * deletes the caller's own cart, cascading to its lines.
 *
 * Nothing is applied before the server confirms. The RPC returns ids and totals but
 * no names or per-line prices, so a confirmed change is reconciled with the Phase C
 * reader (`readServerCart`) and only then written to the store. Every request takes
 * an epoch from the store and is discarded if the epoch, the scope or the signed-in
 * user changed while it was in flight.
 *
 * Supabase is injected rather than imported so this module can be unit tested with a
 * fake RPC and a fake reader. `useCartMutations()` supplies the real ones.
 */
import { useAuth } from "../stores/auth-store";
import { scopeForUser, type ServerCartRead } from "./cart-hydration";
import { useCart } from "./cart-store";

/** The action values `cart_change_item` accepts. */
export type CartItemAction = "add" | "increment" | "decrement" | "set" | "remove";

export type CartChangeItemArgs = {
  p_menu_item_id: string;
  p_action: CartItemAction;
  p_qty?: number;
};

export type CartMutationDeps = {
  /** Runs the RPC and resolves with the error message, or null when it succeeded. */
  changeItem: (args: CartChangeItemArgs) => Promise<string | null>;
  /** Runs `cart_clear()` and resolves with the error message, or null when it succeeded. */
  clearCart: () => Promise<string | null>;
  /** Re-reads the caller's authoritative cart. */
  readCart: (userId: string) => Promise<ServerCartRead>;
};

export type CartMutationResult = { ok: true } | { ok: false; message: string };

/** `menu_items.id` is a uuid; a bundled-catalogue slug must never be sent. */
export const MENU_ITEM_ID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const CART_MUTATION_FALLBACK_MESSAGE = "We couldn't update your cart. Please try again.";

/** Machine codes raised by the RPC, mapped to short customer-facing copy. */
const ERROR_MESSAGES: Record<string, string> = {
  AUTH_REQUIRED: "Please sign in again to update your cart.",
  INVALID_QTY: "That quantity isn't available for this dish.",
  INVALID_ACTION: "That cart action isn't supported.",
  ITEM_NOT_FOUND: "That dish is no longer on the menu.",
  ITEM_UNAVAILABLE: "That dish is no longer available.",
  ITEM_WRONG_RESTAURANT: "That dish belongs to a different kitchen.",
  CART_NOT_FOUND: "Your cart was emptied. Please add the dish again.",
  CART_EMPTY: "Your cart is empty.",
  AMOUNT_TOO_LARGE: "This cart is too large to update.",
  INVALID_MENU_ITEM: "That dish can't be added from the saved menu.",
  CART_NOT_READY: "Your cart is still loading. Please try again.",
};

export function cartMutationMessage(code: string): string {
  return ERROR_MESSAGES[code] ?? CART_MUTATION_FALLBACK_MESSAGE;
}

export type CartMutationInput = {
  menuItemId: string;
  action: CartItemAction;
  /** Required for `set` only; the SQL rejects 0 for add/increment. */
  qty?: number;
};

/**
 * Builds the mutation API around the supplied RPC and reader so tests can drive it
 * without a network. Every call is a no-op for a guest or an unresolved session.
 */
export function createCartMutations(deps: CartMutationDeps) {
  /** One clear at a time: a repeated call joins the request already in flight. */
  let clearing: Promise<CartMutationResult> | null = null;

  const fail = (code: string): CartMutationResult => {
    const message = cartMutationMessage(code);
    useCart.getState().setActionError(message);
    return { ok: false, message };
  };

  async function changeItem(input: CartMutationInput): Promise<CartMutationResult> {
    const auth = useAuth.getState();
    const userId = auth.user?.id ?? null;
    if (auth.status !== "authenticated" || !userId) return fail("AUTH_REQUIRED");

    const scope = scopeForUser(userId);
    if (useCart.getState().scope !== scope) return fail("CART_NOT_READY");
    if (!MENU_ITEM_ID_PATTERN.test(input.menuItemId)) return fail("INVALID_MENU_ITEM");
    if (
      input.action === "set" &&
      (input.qty === undefined || !Number.isInteger(input.qty) || input.qty < 0 || input.qty > 99)
    ) {
      return fail("INVALID_QTY");
    }

    const token = useCart.getState().startMutation();
    try {
      const error = await deps.changeItem({
        p_menu_item_id: input.menuItemId,
        p_action: input.action,
        ...(input.action === "set" ? { p_qty: input.qty } : {}),
      });
      if (error) return fail(error);

      const read = await deps.readCart(userId);
      // A coupon-only local change must not block the confirmed cart; the guarded
      // reconciler refuses when the epoch or scope moved on (sign-out, switch, newer
      // request), in which case nothing is applied.
      if (useCart.getState().markServerConfirmed(scope, token)) {
        useCart.getState().applyServerCart(scope, read.cart, read.dropped.length, token);
      }
      return { ok: true };
    } catch {
      return fail(CART_MUTATION_FALLBACK_MESSAGE);
    } finally {
      useCart.getState().endMutation();
    }
  }

  /**
   * Deletes the signed-in customer's own cart through `cart_clear()` and applies the
   * empty cart only when the server confirms and the epoch/scope are still current.
   * Guests and unresolved sessions are refused before any RPC. `cart_clear()` is
   * idempotent server-side, so a repeated call simply joins the in-flight request.
   */
  async function clear(): Promise<CartMutationResult> {
    const auth = useAuth.getState();
    const userId = auth.user?.id ?? null;
    if (auth.status !== "authenticated" || !userId) return fail("AUTH_REQUIRED");

    const scope = scopeForUser(userId);
    if (useCart.getState().scope !== scope) return fail("CART_NOT_READY");
    if (clearing) return clearing;

    const run = (async (): Promise<CartMutationResult> => {
      const token = useCart.getState().startMutation();
      try {
        const error = await deps.clearCart();
        if (error) return fail(error);

        const read = await deps.readCart(userId);
        // The server has confirmed this scope's cart; a locally applied coupon must not
        // block the empty cart from landing. The reconciler is refused when the epoch
        // or scope moved on (sign-out, switch, newer request).
        if (useCart.getState().markServerConfirmed(scope, token)) {
          useCart.getState().applyServerCart(scope, read.cart, read.dropped.length, token);
        }
        return { ok: true };
      } catch {
        return fail(CART_MUTATION_FALLBACK_MESSAGE);
      } finally {
        useCart.getState().endMutation();
      }
    })();

    clearing = run;
    try {
      return await run;
    } finally {
      if (clearing === run) clearing = null;
    }
  }

  return { changeItem, clear };
}
