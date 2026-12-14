/**
 * Server-backed membership reads (Phase H).
 *
 * RLS on `restaurant_members` only exposes the caller's own rows, and this query
 * additionally filters on the signed-in user id. A browser therefore cannot ask for
 * another account's memberships, and an account with no membership simply gets [].
 */
import { supabase } from "@/integrations/supabase/client";
import { parseMembershipRows, type RestaurantMembership } from "./partner-memberships";

export class MembershipReadError extends Error {}

export async function readMyRestaurantMemberships(): Promise<RestaurantMembership[]> {
  const auth = await supabase.auth.getUser();
  const userId = auth.data.user?.id ?? null;
  if (!userId) return [];

  const { data, error } = await supabase
    .from("restaurant_members")
    .select("restaurant_id, member_role, restaurants(name)")
    .eq("user_id", userId);
  if (error) throw new MembershipReadError(error.message);

  return parseMembershipRows((data ?? []) as unknown as readonly unknown[]);
}
