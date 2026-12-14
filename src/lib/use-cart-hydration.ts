/**
 * Cart hydration (Phase C): ties the Supabase session to the cart store.
 *
 * Order of operations, deliberately:
 *   1. Wait until the auth bootstrap has resolved (never guess the identity).
 *   2. Signed out -> activate the local guest cart. A previous customer's snapshot
 *      is deleted at this point, so sign-out leaves no cart behind.
 *   3. Signed in -> activate that user's scope, which starts empty and `loading`.
 *      Cached local lines are never shown during this window, so nothing stale and
 *      no other account's cart can appear.
 *   4. Read the user's own cart (RLS + an explicit `user_id` filter) and apply it
 *      only if the scope and the request epoch still match (Phase D2: a mutation
 *      that started later wins). Lines the read could not resolve are counted so the
 *      drawer can say so; the reasons stay in `ServerCartRead.dropped` for the log.
 *   5. On failure, clear the cart and record a safe message; stale local data is
 *      never presented as the authenticated server cart.
 *
 * Read-only: no cart RPC and no cart mutation is issued in this phase.
 */
import { useEffect } from "react";
import { useAuth } from "@/stores/auth-store";
import { readServerCart } from "./cart-server";
import { useCart } from "./cart-store";

export const CART_LOAD_FAILED_MESSAGE =
  "We couldn't load your saved cart. Check your connection and reload the page.";

export function useCartHydration(): void {
  const status = useAuth((state) => state.status);
  const userId = useAuth((state) => state.user?.id ?? null);

  useEffect(() => {
    if (status === "loading") return;

    if (!userId) {
      useCart.getState().activateGuest();
      return;
    }

    const scope = useCart.getState().activateUser(userId);
    // This read's epoch: a mutation (or another read) that starts later supersedes
    // it, so a slow hydration response can never overwrite confirmed cart state.
    const epoch = useCart.getState().nextEpoch();
    let cancelled = false;

    readServerCart(userId)
      .then((read) => {
        if (cancelled) return;
        useCart.getState().applyServerCart(scope, read.cart, read.dropped.length, epoch);
        if (read.dropped.length > 0) {
          console.warn("[cart] dropped server cart lines", read.dropped);
        }
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        console.error("[cart] could not read the server cart", error);
        useCart.getState().failServerCart(scope, CART_LOAD_FAILED_MESSAGE, epoch);
      });

    return () => {
      cancelled = true;
    };
  }, [status, userId]);
}
