import { create } from "zustand";
import type { User } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { DEFAULT_ROLE, roleFromClaims, type Role } from "@/lib/roles";

/**
 * Real authentication state for the browser.
 *
 * `status`, `user` and `role` are written ONLY from Supabase's own session
 * (`supabase.auth.getSession()` / `onAuthStateChange`) by `useAuthBootstrap()`.
 * Nothing else may call `setSessionUser`, so a component cannot "sign in" by
 * flipping a local flag.
 *
 * Saved addresses stay client-local in this store, keyed by the authenticated user
 * id, so one account never sees another account's entries, and they are dropped from
 * memory on sign-out.
 *
 * Real orders are NOT stored here. They live in the `orders` table created by
 * `supabase/migrations/20261206110000_cart_and_orders.sql`, and the profile,
 * confirmation and tracking pages read them from the database. The `orders` field
 * and `addOrder` below are a legacy local path that no route calls.
 */

export type AuthUser = {
  id: string;
  name: string;
  email: string;
  phone: string;
};

export type LocalOrder = {
  id: string;
  restaurant: string;
  items: number;
  total: number;
  status: "Delivered" | "In progress" | "Cancelled";
  placedAt: string;
};

export type SavedAddress = {
  id: string;
  label: string;
  line1: string;
  city: string;
};

export type AuthStatus = "loading" | "authenticated" | "anonymous";

type StoredProfileData = { orders: LocalOrder[]; addresses: SavedAddress[] };

type AuthState = {
  status: AuthStatus;
  user: AuthUser | null;
  role: Role;
  orders: LocalOrder[];
  addresses: SavedAddress[];
  /** Internal: only the Supabase session bootstrap should call this. */
  setSessionUser: (user: User | null) => void;
  signOut: () => Promise<string | null>;
  addAddress: (address: Omit<SavedAddress, "id">) => void;
  removeAddress: (id: string) => void;
  addOrder: (order: Omit<LocalOrder, "id" | "placedAt">) => string;
};

const storageKey = (userId: string) => `doordrop:profile-data:${userId}`;

function emptyProfileData(): StoredProfileData {
  return { orders: [], addresses: [] };
}

function readProfileData(userId: string): StoredProfileData {
  if (typeof window === "undefined") return emptyProfileData();
  try {
    const raw = window.localStorage.getItem(storageKey(userId));
    if (!raw) return emptyProfileData();
    const parsed = JSON.parse(raw) as Partial<StoredProfileData>;
    return {
      orders: Array.isArray(parsed.orders) ? parsed.orders : [],
      addresses: Array.isArray(parsed.addresses) ? parsed.addresses : [],
    };
  } catch {
    return emptyProfileData();
  }
}

function writeProfileData(userId: string, data: StoredProfileData): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(storageKey(userId), JSON.stringify(data));
  } catch {
    // Storage can be full or blocked (private mode); the in-memory state still works.
  }
}

function stringMeta(metadata: Record<string, unknown> | undefined, key: string): string | null {
  const value = metadata?.[key];
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

/** Maps a Supabase user to the shape the existing UI renders. */
export function toAuthUser(user: User | null): AuthUser | null {
  if (!user) return null;
  const metadata = (user.user_metadata ?? {}) as Record<string, unknown>;
  const email = user.email ?? "";
  const fullName = stringMeta(metadata, "full_name");
  const fallback = email.split("@")[0]?.replace(/[._-]+/g, " ") ?? "DoorDrop customer";
  return {
    id: user.id,
    name: fullName ?? fallback,
    email,
    phone: stringMeta(metadata, "phone") ?? "",
  };
}

export const useAuth = create<AuthState>()((set, get) => ({
  status: "loading",
  user: null,
  role: DEFAULT_ROLE,
  orders: [],
  addresses: [],

  setSessionUser: (user) => {
    if (!user) {
      // Sign-out / expired session: drop the previous account's data from memory.
      set({
        status: "anonymous",
        user: null,
        role: DEFAULT_ROLE,
        orders: [],
        addresses: [],
      });
      return;
    }

    const existing = get().user;
    const role = roleFromClaims({ app_metadata: user.app_metadata });
    if (existing && existing.id === user.id) {
      // Token refresh / metadata update: keep the tab's local data, refresh identity.
      set({ status: "authenticated", user: toAuthUser(user), role });
      return;
    }

    const data = readProfileData(user.id);
    set({
      status: "authenticated",
      user: toAuthUser(user),
      role,
      orders: data.orders,
      addresses: data.addresses,
    });
  },

  signOut: async () => {
    try {
      const { error } = await supabase.auth.signOut();
      // Clear local state even when the provider call fails, so a stale token can
      // never keep the previous account's screen populated.
      useAuth.getState().setSessionUser(null);
      return error
        ? "You were signed out on this device, but the session could not be ended on the server."
        : null;
    } catch {
      useAuth.getState().setSessionUser(null);
      return "You were signed out on this device, but the session could not be ended on the server.";
    }
  },

  addAddress: (address) => {
    const { user, addresses } = get();
    if (!user) return;
    const next = [...addresses, { ...address, id: crypto.randomUUID?.() ?? String(Date.now()) }];
    set({ addresses: next });
    writeProfileData(user.id, { orders: get().orders, addresses: next });
  },

  removeAddress: (id) => {
    const { user, addresses } = get();
    if (!user) return;
    const next = addresses.filter((address) => address.id !== id);
    set({ addresses: next });
    writeProfileData(user.id, { orders: get().orders, addresses: next });
  },

  addOrder: (order) => {
    const id = `DD-${Math.floor(10000 + Math.random() * 90000)}`;
    const { user, orders } = get();
    const next: LocalOrder[] = [{ id, placedAt: "Just now", ...order }, ...orders];
    set({ orders: next });
    if (user) writeProfileData(user.id, { orders: next, addresses: get().addresses });
    return id;
  },
}));
