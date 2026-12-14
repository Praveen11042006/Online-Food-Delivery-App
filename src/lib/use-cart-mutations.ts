/**
 * Cart mutation entry point for the UI (Phase D2) and the clear wrapper (Phase D3).
 *
 * Routes every cart edit to one of two paths:
 *   - guest scope  -> the existing local store actions, unchanged, no network;
 *   - signed in    -> `cart_change_item()` / `cart_clear()` through `cart-mutations.ts`,
 *                     applied only after the server confirms and the cart is re-read.
 *
 * The exposed names match what the components already do (`add`, `inc`, `dec`,
 * `remove` behaviour), so the menus and drawer keep their markup and interactions.
 */
import { useMemo } from "react";
import { supabase } from "@/integrations/supabase/client";
import { createCartMutations, type CartMutationResult } from "./cart-mutations";
import { readServerCart } from "./cart-server";
import { GUEST_SCOPE } from "./cart-hydration";
import { useCart } from "./cart-store";
import type { MenuItem } from "./data";

const cartMutations = createCartMutations({
  changeItem: async (args) => {
    const { error } = await supabase.rpc("cart_change_item", args);
    return error ? error.message : null;
  },
  clearCart: async () => {
    const { error } = await supabase.rpc("cart_clear");
    return error ? error.message : null;
  },
  readCart: readServerCart,
});

const done: CartMutationResult = { ok: true };

export type CartMutations = {
  /** Mutations currently in flight; controls are disabled while above zero. */
  pending: number;
  add: (
    item: MenuItem,
    restaurantId: string,
    restaurantName: string,
  ) => Promise<CartMutationResult>;
  increment: (menuItemId: string) => Promise<CartMutationResult>;
  decrement: (menuItemId: string) => Promise<CartMutationResult>;
  /** `set` is supported by the RPC and wired here, but no UI exposes it yet. */
  setQuantity: (menuItemId: string, qty: number) => Promise<CartMutationResult>;
  removeItem: (menuItemId: string) => Promise<CartMutationResult>;
  /**
   * Empties the cart. Signed in this runs `cart_clear()` and applies the server's
   * confirmed empty cart; a guest clears only its local cart and never calls an RPC.
   * No UI exposes this yet; it exists for a future approved cart/checkout flow.
   */
  clearCart: () => Promise<CartMutationResult>;
};

export function useCartMutations(): CartMutations {
  const pending = useCart((state) => state.pending);

  return useMemo(() => {
    const isGuest = () => useCart.getState().scope === GUEST_SCOPE;

    const local = (menuItemId: string, action: "increment" | "decrement" | "remove") => {
      const cart = useCart.getState();
      if (action === "increment") cart.inc(menuItemId);
      else if (action === "decrement") cart.dec(menuItemId);
      else cart.remove(menuItemId);
      return Promise.resolve(done);
    };

    return {
      pending,
      add: (item, restaurantId, restaurantName) => {
        if (isGuest()) {
          useCart.getState().add(item, restaurantId, restaurantName);
          return Promise.resolve(done);
        }
        return cartMutations.changeItem({ menuItemId: item.id, action: "add" });
      },
      increment: (menuItemId) =>
        isGuest()
          ? local(menuItemId, "increment")
          : cartMutations.changeItem({ menuItemId, action: "increment" }),
      decrement: (menuItemId) =>
        isGuest()
          ? local(menuItemId, "decrement")
          : cartMutations.changeItem({ menuItemId, action: "decrement" }),
      setQuantity: (menuItemId, qty) =>
        cartMutations.changeItem({ menuItemId, action: "set", qty }),
      removeItem: (menuItemId) =>
        isGuest()
          ? local(menuItemId, "remove")
          : cartMutations.changeItem({ menuItemId, action: "remove" }),
      clearCart: () => {
        if (isGuest()) {
          useCart.getState().clear();
          return Promise.resolve(done);
        }
        return cartMutations.clear();
      },
    };
  }, [pending]);
}
