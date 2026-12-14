/**
 * Query hooks for the restaurant console (Phase H).
 *
 * Every key is namespaced by the signed-in account id as well as the restaurant, so
 * switching accounts can never show one restaurant's cached orders to another. The
 * live queue polls gently; the detail panel refetches when a transition succeeds.
 */
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/stores/auth-store";
import { readMyRestaurantMemberships } from "./partner-memberships-server";
import { readRestaurantOrder, readRestaurantOrders } from "./partner-orders-server";

/** Root of every restaurant-console key, used for invalidation after a transition. */
export const PARTNER_QUERY_ROOT = "partner";

export const partnerQueryKeys = {
  all: () => [PARTNER_QUERY_ROOT] as const,
  memberships: (userId: string | null) => [PARTNER_QUERY_ROOT, userId, "memberships"] as const,
  orders: (userId: string | null, restaurantId: string) =>
    [PARTNER_QUERY_ROOT, userId, "orders", restaurantId] as const,
  order: (userId: string | null, restaurantId: string, orderId: string) =>
    [PARTNER_QUERY_ROOT, userId, "order", restaurantId, orderId] as const,
};

/** The caller's own restaurant memberships; empty when the account has none. */
export function usePartnerMemberships(enabled: boolean) {
  const userId = useAuth((state) => state.user?.id ?? null);
  return useQuery({
    queryKey: partnerQueryKeys.memberships(userId),
    queryFn: readMyRestaurantMemberships,
    enabled: enabled && Boolean(userId),
    staleTime: 60_000,
    retry: 1,
  });
}

/** The selected restaurant's recent orders, polled while the console is open. */
export function useRestaurantOrders(restaurantId: string | null) {
  const userId = useAuth((state) => state.user?.id ?? null);
  return useQuery({
    queryKey: partnerQueryKeys.orders(userId, restaurantId ?? ""),
    queryFn: () => readRestaurantOrders(restaurantId as string),
    enabled: Boolean(userId && restaurantId),
    refetchInterval: 20_000,
    staleTime: 10_000,
    retry: 1,
  });
}

/** One order with its items, address and audit history. */
export function useRestaurantOrder(restaurantId: string | null, orderId: string | null) {
  const userId = useAuth((state) => state.user?.id ?? null);
  return useQuery({
    queryKey: partnerQueryKeys.order(userId, restaurantId ?? "", orderId ?? ""),
    queryFn: () => readRestaurantOrder(restaurantId as string, orderId as string),
    enabled: Boolean(userId && restaurantId && orderId),
    staleTime: 10_000,
    retry: 1,
  });
}
