import { Navigate, Link, useLocation } from "@tanstack/react-router";
import { useEffect, useState, type ReactNode } from "react";
import { Loader2, ShieldAlert } from "lucide-react";
import { useAuth } from "@/stores/auth-store";
import type { Role } from "@/lib/roles";

/**
 * Client-side gate for private pages.
 *
 * This is defence in depth, not the authorization boundary: every server function
 * and server route that returns private data verifies the Supabase access token with
 * `authorizeRequest()` (`src/lib/authz.server.ts`) and checks the signed
 * `app_metadata.role`. A browser can therefore only *hide* a page here; it cannot
 * grant itself data or privileges by flipping local state.
 *
 * While the session is unresolved the page shows a loading panel instead of a flash
 * of protected content, which also avoids hydration mismatches.
 */
export function RequireAuth({
  children,
  roles,
}: {
  children: ReactNode;
  /** When provided, the caller's verified role must be in this list. */
  roles?: readonly Role[];
}) {
  const status = useAuth((state) => state.status);
  const role = useAuth((state) => state.role);
  const location = useLocation({ select: (state) => state.href });
  const [returnTo, setReturnTo] = useState<string | null>(null);

  // Capture the requested page exactly once. Without this, a render that happens
  // while the guard is still mounted during navigation would redirect to
  // /auth?redirect=/auth?redirect=… and nest forever.
  useEffect(() => {
    if (status === "anonymous") setReturnTo((current) => current ?? location);
  }, [status, location]);

  if (status === "loading") return <SessionLoading />;

  if (status === "anonymous") {
    if (!returnTo) return <SessionLoading />;
    return <Navigate to="/auth" search={{ redirect: returnTo }} replace />;
  }

  if (roles && !roles.includes(role)) return <AccessDenied />;

  return <>{children}</>;
}

export function SessionLoading() {
  return (
    <div className="min-h-[60vh] grid place-items-center px-4">
      <div className="flex items-center gap-3 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
        <span>Checking your session…</span>
      </div>
    </div>
  );
}

export function AccessDenied() {
  return (
    <div className="min-h-[60vh] grid place-items-center px-4">
      <div className="max-w-md text-center">
        <div className="mx-auto h-16 w-16 rounded-full bg-destructive/10 grid place-items-center">
          <ShieldAlert className="h-7 w-7 text-destructive" aria-hidden />
        </div>
        <h1 className="font-display text-3xl mt-5">Access restricted</h1>
        <p className="text-sm text-muted-foreground mt-2">
          Your account is signed in, but it does not have access to this area. Admin and partner
          access is granted by the DoorDrop team, not from your account settings.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <Link
            to="/profile"
            className="inline-flex items-center rounded-full bg-amber-gradient text-primary-foreground text-sm font-semibold px-5 h-10 shadow-glow"
          >
            Your account
          </Link>
          <Link
            to="/"
            className="inline-flex items-center rounded-full border border-border px-5 h-10 text-sm font-medium hover:border-primary/50"
          >
            Back home
          </Link>
        </div>
      </div>
    </div>
  );
}
