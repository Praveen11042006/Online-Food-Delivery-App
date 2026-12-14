/**
 * Restaurant memberships (Phase H).
 *
 * Pure parsing and shaping of `public.restaurant_members`. The table's only policy
 * is SELECT-your-own-rows, so a signed-in account can read exactly the restaurants
 * it belongs to and nothing else. This module never decides access: it only turns
 * the rows RLS already returned into the shape the console renders.
 *
 * No Supabase import, no React, no browser APIs, so it is unit-testable.
 */
import type { Database } from "@/integrations/supabase/types";

export type RestaurantMemberRole = Database["public"]["Enums"]["restaurant_member_role"];

export type RestaurantMembership = {
  restaurantId: string;
  restaurantName: string;
  role: RestaurantMemberRole;
};

export function isRestaurantMemberRole(value: unknown): value is RestaurantMemberRole {
  return value === "OWNER" || value === "STAFF";
}

/** Only for display; the database role is the authority. */
export function membershipRoleLabel(role: RestaurantMemberRole): string {
  return role === "OWNER" ? "Owner" : "Staff";
}

function joinedRestaurantName(value: unknown): string | null {
  const row = Array.isArray(value) ? value[0] : value;
  if (!row || typeof row !== "object") return null;
  const name = (row as Record<string, unknown>).name;
  return typeof name === "string" && name.trim() !== "" ? name : null;
}

/**
 * Normalises one membership row. Returns null for anything malformed, so a bad row
 * can never widen access or crash the console.
 */
export function parseMembershipRow(row: unknown): RestaurantMembership | null {
  if (!row || typeof row !== "object") return null;
  const record = row as Record<string, unknown>;
  const restaurantId = record.restaurant_id;
  if (typeof restaurantId !== "string" || restaurantId === "") return null;
  if (!isRestaurantMemberRole(record.member_role)) return null;
  return {
    restaurantId,
    restaurantName: joinedRestaurantName(record.restaurants) ?? "Restaurant",
    role: record.member_role,
  };
}

/**
 * Parses a membership list. A duplicate restaurant keeps the stronger row (OWNER
 * over STAFF), and the list is ordered by restaurant name for a stable selector.
 */
export function parseMembershipRows(rows: readonly unknown[]): RestaurantMembership[] {
  const byRestaurant = new Map<string, RestaurantMembership>();
  for (const row of rows) {
    const membership = parseMembershipRow(row);
    if (!membership) continue;
    const existing = byRestaurant.get(membership.restaurantId);
    if (!existing || (existing.role === "STAFF" && membership.role === "OWNER")) {
      byRestaurant.set(membership.restaurantId, membership);
    }
  }
  return Array.from(byRestaurant.values()).sort((a, b) =>
    a.restaurantName.localeCompare(b.restaurantName),
  );
}

export function membershipFor(
  memberships: readonly RestaurantMembership[],
  restaurantId: string | null | undefined,
): RestaurantMembership | null {
  if (!restaurantId) return null;
  return memberships.find((m) => m.restaurantId === restaurantId) ?? null;
}

/** The restaurant the console opens on when the account has several. */
export function defaultMembership(
  memberships: readonly RestaurantMembership[],
): RestaurantMembership | null {
  return memberships[0] ?? null;
}
