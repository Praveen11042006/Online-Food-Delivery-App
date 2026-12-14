import { create } from "zustand";
import { persist } from "zustand/middleware";
import {
  CART_STORAGE_KEY,
  CART_STORAGE_VERSION,
  GUEST_SCOPE,
  emptyCart,
  migratePersistedCart,
  sanitizeCartSnapshot,
  scopeForUser,
  type CartLine,
  type CartSnapshot,
} from "./cart-hydration";
import type { MenuItem } from "./data";
import { findCoupon } from "./pricing";

export type { CartLine, CartSnapshot } from "./cart-hydration";

/** `loading` means a signed-in cart is being read from the server. */
export type CartHydrationStatus = "idle" | "loading" | "ready" | "error";

type CartState = CartSnapshot & {
  /** `guest` (local only) or `user:<auth uid>`. */
  scope: string;
  hydration: CartHydrationStatus;
  hydrationError: string | null;
  /** Safe message from the last failed cart mutation, cleared by the next one. */
  actionError: string | null;
  /**
   * Epoch of the newest cart request. Every hydration read and every mutation takes
   * a fresh epoch, and a response whose epoch is no longer current is discarded, so
   * a slow read can never overwrite newer confirmed cart state.
   */
  epoch: number;
  /** Cart mutations currently in flight; drives the disabled controls. */
  pending: number;
  /**
   * Lines the last server hydration could not display (delisted dish, inactive
   * kitchen, bad quantity). In memory only and never persisted; it belongs to the
   * current hydration result and is cleared by the next activation or failure.
   */
  unavailableCount: number;
  /** True when this scope was written locally after activation (hydration race). */
  dirty: boolean;
  /**
   * Persisted carts. By construction this holds the guest cart only: a signed-in
   * cart is server-owned and lives in the fields above, never on disk.
   */
  snapshots: Record<string, CartSnapshot>;
  drawerOpen: boolean;
  setDrawer: (v: boolean) => void;
  applyCoupon: (code: string) => { ok: true } | { ok: false; error: string };
  removeCoupon: () => void;
  add: (item: MenuItem, restaurantId: string, restaurantName: string) => { switched: boolean };
  remove: (id: string) => void;
  inc: (id: string) => void;
  dec: (id: string) => void;
  clear: () => void;
  subtotal: () => number;
  count: () => number;
  /**
   * Switches to the guest cart. Signing out cannot leave a customer's lines on
   * this device because only the guest cart is ever persisted.
   */
  activateGuest: () => void;
  /**
   * Switches to `user:<id>` in a loading state. The active cart is emptied first:
   * nothing cached is ever shown as if it were the server cart. Returns the scope
   * so an in-flight read can prove it still owns the current scope.
   */
  activateUser: (userId: string) => string;
  /**
   * Applies a server read; refused for a stale scope or a superseded epoch. The
   * dropped-line count is carried separately so the drawer can explain a partial or
   * fully hidden cart.
   */
  applyServerCart: (
    scope: string,
    cart: CartSnapshot,
    unavailableCount?: number,
    epoch?: number,
  ) => boolean;
  /** Clears the cart and records a safe message instead of showing stale data. */
  failServerCart: (scope: string, message: string, epoch?: number) => boolean;
  /** Takes the next request epoch without starting a mutation (hydration reads). */
  nextEpoch: () => number;
  /** Takes the next epoch and marks one mutation in flight; returns its epoch. */
  startMutation: () => number;
  /** Marks one in-flight mutation finished. */
  endMutation: () => void;
  setActionError: (message: string | null) => void;
  /**
   * Clears this scope's local-write flag for a server-confirmed response, so a
   * coupon-only local change cannot leave the confirmed cart unapplied. Refused for
   * a stale scope or epoch: a late response must not reconcile — or clear the flag
   * of — a newer cart or another account's scope. Returns true when the caller may
   * apply the confirmed cart.
   */
  markServerConfirmed: (scope: string, epoch?: number) => boolean;
};

function snapshotOf(cart: CartSnapshot): CartSnapshot {
  return {
    restaurantId: cart.restaurantId,
    restaurantName: cart.restaurantName,
    items: cart.items,
    couponCode: cart.couponCode,
  };
}

export const useCart = create<CartState>()(
  persist(
    (set, get) => {
      /**
       * Writes the active cart. Only a guest edit touches the persisted snapshot; a
       * signed-in edit stays in memory so the server remains the only source of a
       * customer's cart.
       */
      const commit = (cart: CartSnapshot, extra: Partial<CartState> = {}) => {
        set((state) => {
          const snapshot = snapshotOf(cart);
          return {
            ...snapshot,
            snapshots: state.scope === GUEST_SCOPE ? { [GUEST_SCOPE]: snapshot } : state.snapshots,
            // Emptying the cart locally retires a notice about hidden server lines.
            unavailableCount: snapshot.items.length === 0 ? 0 : state.unavailableCount,
            dirty: true,
            ...extra,
          };
        });
      };

      return {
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

        setDrawer: (v) => set({ drawerOpen: v }),

        nextEpoch: () => {
          const epoch = get().epoch + 1;
          set({ epoch });
          return epoch;
        },

        startMutation: () => {
          const state = get();
          const epoch = state.epoch + 1;
          set({ epoch, pending: state.pending + 1, actionError: null });
          return epoch;
        },

        endMutation: () => set({ pending: Math.max(0, get().pending - 1) }),

        setActionError: (message) => set({ actionError: message }),

        markServerConfirmed: (scope, epoch) => {
          const state = get();
          // Same guards as `applyServerCart`: the response must still own the cart.
          if (state.scope !== scope) return false;
          if (epoch !== undefined && epoch !== state.epoch) return false;
          set({ dirty: false });
          return true;
        },

        applyCoupon: (code) => {
          const coupon = findCoupon(code);
          if (!coupon) return { ok: false, error: "Invalid or expired code" };
          const state = get();
          commit({ ...snapshotOf(state), couponCode: coupon.code });
          return { ok: true };
        },

        removeCoupon: () => {
          const state = get();
          commit({ ...snapshotOf(state), couponCode: null });
        },

        add: (item, rid, rname) => {
          const state = get();
          const switched = Boolean(state.restaurantId) && state.restaurantId !== rid;
          const base = switched ? [] : state.items;
          const existing = base.find((line) => line.id === item.id);
          const items = existing
            ? base.map((line) => (line.id === item.id ? { ...line, qty: line.qty + 1 } : line))
            : [...base, { ...item, qty: 1 }];
          commit({
            restaurantId: rid,
            restaurantName: rname,
            items,
            couponCode: state.couponCode,
          });
          return { switched };
        },

        remove: (id) => {
          const state = get();
          const items = state.items.filter((line) => line.id !== id);
          commit({
            restaurantId: items.length === 0 ? null : state.restaurantId,
            restaurantName: items.length === 0 ? null : state.restaurantName,
            items,
            couponCode: state.couponCode,
          });
        },

        inc: (id) => {
          const state = get();
          commit({
            ...snapshotOf(state),
            items: state.items.map((line) =>
              line.id === id ? { ...line, qty: line.qty + 1 } : line,
            ),
          });
        },

        dec: (id) => {
          const state = get();
          const items = state.items
            .map((line) => (line.id === id ? { ...line, qty: line.qty - 1 } : line))
            .filter((line) => line.qty > 0);
          commit({
            restaurantId: items.length === 0 ? null : state.restaurantId,
            restaurantName: items.length === 0 ? null : state.restaurantName,
            items,
            couponCode: state.couponCode,
          });
        },

        clear: () => {
          commit(emptyCart());
        },

        subtotal: () => get().items.reduce((sum, line) => sum + line.price * line.qty, 0),
        count: () => get().items.reduce((sum, line) => sum + line.qty, 0),

        activateGuest: () => {
          set((state) => ({
            ...sanitizeCartSnapshot(state.snapshots[GUEST_SCOPE]),
            scope: GUEST_SCOPE,
            hydration: "idle" as const,
            hydrationError: null,
            actionError: null,
            // A notice belongs to one hydration result; a scope change drops it.
            unavailableCount: 0,
            // Invalidate every request started for the account we just left.
            epoch: get().epoch + 1,
            pending: 0,
            dirty: false,
          }));
        },

        activateUser: (userId) => {
          const scope = scopeForUser(userId);
          set({
            ...emptyCart(),
            scope,
            hydration: "loading" as const,
            hydrationError: null,
            actionError: null,
            unavailableCount: 0,
            // A response started before this switch can never land in the new scope.
            epoch: get().epoch + 1,
            pending: 0,
            dirty: false,
          });
          return scope;
        },

        applyServerCart: (scope, cart, unavailableCount = 0, epoch) => {
          const state = get();
          // A read that started before an account switch must never land here.
          if (state.scope !== scope) return false;
          // Nor may a response that a newer cart request has already superseded.
          if (epoch !== undefined && epoch !== state.epoch) return false;
          const dropped = Math.max(0, Math.trunc(unavailableCount));
          // The customer touched the cart while the read was in flight; keep it.
          if (state.dirty) {
            set({ hydration: "ready", hydrationError: null, unavailableCount: dropped });
            return false;
          }
          const snapshot = sanitizeCartSnapshot(cart);
          set({
            ...snapshot,
            // `carts` has no coupon column: the applied coupon stays in memory.
            couponCode: snapshot.items.length > 0 ? state.couponCode : null,
            hydration: "ready",
            hydrationError: null,
            unavailableCount: dropped,
            dirty: false,
          });
          return true;
        },

        failServerCart: (scope, message, epoch) => {
          const state = get();
          if (state.scope !== scope) return false;
          if (epoch !== undefined && epoch !== state.epoch) return false;
          // Never present stale local data as the authenticated server cart.
          set({
            ...(state.dirty ? snapshotOf(state) : emptyCart()),
            hydration: "error",
            hydrationError: message,
            // A failed read says nothing about which lines are unavailable.
            unavailableCount: 0,
            dirty: state.dirty,
          });
          return true;
        },
      };
    },
    {
      name: CART_STORAGE_KEY,
      version: CART_STORAGE_VERSION,
      migrate: (persisted, version) => migratePersistedCart(persisted, version),
      // Only the guest snapshot reaches disk: `drawerOpen`, the active cart and the
      // hydration flags stay in memory, so a signed-in cart is never cached locally.
      partialize: (state) => ({ snapshots: state.snapshots }),
    },
  ),
);

export const formatINR = (n: number) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(n);
