/**
 * Central role model.
 *
 * Roles are read ONLY from Supabase's signed JWT `app_metadata.role` claim.
 * `app_metadata` cannot be written by a signed-in user (only the service role / Supabase
 * admin API may set it), so a customer cannot grant themselves a privileged role by
 * editing localStorage, Zustand state or `user_metadata`.
 *
 * This module is pure so it can be unit tested and reused on client and server.
 */

export const ROLES = [
  "CUSTOMER",
  "ADMIN",
  "RESTAURANT_OWNER",
  "RESTAURANT_STAFF",
  "DELIVERY_PARTNER",
] as const;

export type Role = (typeof ROLES)[number];

export const DEFAULT_ROLE: Role = "CUSTOMER";

export function isRole(value: unknown): value is Role {
  return typeof value === "string" && (ROLES as readonly string[]).includes(value);
}

type ClaimsLike =
  | {
      app_metadata?: unknown;
      user_metadata?: unknown;
    }
  | null
  | undefined;

/**
 * Derives the caller's role from verified claims. Unknown/missing values fall back to
 * CUSTOMER, never to a privileged role.
 */
export function roleFromClaims(claims: ClaimsLike): Role {
  if (!claims || typeof claims !== "object") return DEFAULT_ROLE;
  const appMeta = claims.app_metadata;
  if (appMeta && typeof appMeta === "object") {
    const role = (appMeta as Record<string, unknown>).role;
    if (isRole(role)) return role;
  }
  return DEFAULT_ROLE;
}

export function hasRole(actual: Role, allowed: readonly Role[]): boolean {
  return allowed.includes(actual);
}

/** Roles allowed to view platform-wide analytics and operations consoles. */
export const ADMIN_ROLES: readonly Role[] = ["ADMIN"];
/** Roles allowed to manage a restaurant's menu and orders. */
export const RESTAURANT_ROLES: readonly Role[] = ["ADMIN", "RESTAURANT_OWNER", "RESTAURANT_STAFF"];
/** Roles allowed to accept and update deliveries. */
export const DELIVERY_ROLES: readonly Role[] = ["ADMIN", "DELIVERY_PARTNER"];
