/**
 * Checkout entry point for the UI (Phase F).
 *
 * Supplies the real `place_order()` RPC and the Phase C reader to the injectable
 * core in `checkout.ts`, and exposes the pending/error state the checkout page
 * needs. No secret, no amount and no customer id is ever chosen here: the RPC
 * derives the customer from the session and computes the totals itself.
 */
import { useCallback, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { readServerCart } from "./cart-server";
import { createCheckout, type CheckoutInput, type CheckoutResult } from "./checkout";
import type { PlaceOrderRow } from "./orders";

const checkout = createCheckout({
  placeOrder: async (args) => {
    const { data, error } = await supabase.rpc("place_order", args);
    const rows = Array.isArray(data) ? data : [];
    return {
      row: (rows[0] as PlaceOrderRow | undefined) ?? null,
      error: error ? error.message : null,
    };
  },
  readCart: readServerCart,
});

export type CheckoutHandle = {
  /** True while the order RPC or the follow-up cart read is running. */
  pending: boolean;
  /** Safe message from the last failed attempt, cleared by the next one. */
  error: string | null;
  clearError: () => void;
  submit: (input: CheckoutInput) => Promise<CheckoutResult>;
};

export function useCheckout(): CheckoutHandle {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = useCallback(async (input: CheckoutInput) => {
    setPending(true);
    setError(null);
    const result = await checkout.submit(input);
    if (!result.ok) setError(result.message);
    setPending(false);
    return result;
  }, []);

  return { pending, error, clearError: () => setError(null), submit };
}
