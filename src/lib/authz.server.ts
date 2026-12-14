/**
 * Server-only authorization helpers.
 *
 * Never import this module from a route or component that ships to the browser:
 * TanStack Start strips `*.server.ts` modules from client bundles, and the file reads
 * server environment variables.
 *
 * The guard is fail-closed: anything it cannot verify is treated as unauthorized.
 */
import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { roleFromClaims, type Role } from "./roles";

export type AuthorizedCaller = {
  userId: string;
  role: Role;
  email: string | null;
};

export type AuthzFailure = {
  ok: false;
  /** HTTP status to return to the caller */
  status: 401 | 403 | 503;
  message: string;
};

export type AuthzSuccess = {
  ok: true;
  caller: AuthorizedCaller;
  /** Authorization header value to forward to Supabase so RLS applies */
  accessToken: string;
};

export type AuthzResult = AuthzSuccess | AuthzFailure;

function bearerToken(authorization: string | null | undefined): string | null {
  if (!authorization) return null;
  const match = /^Bearer\s+(.+)$/i.exec(authorization.trim());
  const token = match?.[1]?.trim();
  if (!token) return null;
  // A JWT has exactly three dot-separated segments; anything else cannot be a session.
  if (token.split(".").length !== 3) return null;
  return token;
}

/**
 * Verifies the caller's Supabase session and role, then checks the role against the
 * allowed list. Role values are read from signed claims only.
 */
export async function authorizeRequest(
  authorization: string | null | undefined,
  allowed: readonly Role[],
): Promise<AuthzResult> {
  const token = bearerToken(authorization);
  if (!token) {
    return { ok: false, status: 401, message: "Authentication required" };
  }

  const url = process.env.SUPABASE_URL;
  const publishableKey = process.env.SUPABASE_PUBLISHABLE_KEY;
  if (!url || !publishableKey) {
    // Fail closed: without a verifiable identity provider nothing is authorized.
    return {
      ok: false,
      status: 503,
      message: "Authorization is not configured on this deployment",
    };
  }

  const supabase = createClient<Database>(url, publishableKey, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { storage: undefined, persistSession: false, autoRefreshToken: false },
  });

  try {
    const { data, error } = await supabase.auth.getClaims(token);
    if (error || !data?.claims) {
      return { ok: false, status: 401, message: "Invalid or expired session" };
    }

    const claims = data.claims as Record<string, unknown> & { sub?: unknown; email?: unknown };
    if (typeof claims.sub !== "string" || claims.sub.length === 0) {
      return { ok: false, status: 401, message: "Invalid or expired session" };
    }

    // roleFromClaims only ever returns a known Role, defaulting to CUSTOMER.
    const role = roleFromClaims(claims as { app_metadata?: unknown });
    if (!allowed.includes(role)) {
      return { ok: false, status: 403, message: "You do not have access to this resource" };
    }

    return {
      ok: true,
      caller: {
        userId: claims.sub,
        role,
        email: typeof claims.email === "string" ? claims.email : null,
      },
      accessToken: token,
    };
  } catch {
    // A malformed token can make the JWT decoder throw; treat it as unauthenticated
    // rather than surfacing a 500.
    return { ok: false, status: 401, message: "Invalid or expired session" };
  }
}

/**
 * Convenience guard for admin-only server operations.
 */
export function authorizeAdmin(authorization: string | null | undefined): Promise<AuthzResult> {
  return authorizeRequest(authorization, ["ADMIN"]);
}
