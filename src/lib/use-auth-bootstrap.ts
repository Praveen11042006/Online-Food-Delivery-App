import { useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/stores/auth-store";

/**
 * Subscribes the app once to Supabase's session lifecycle.
 *
 * - `onAuthStateChange` also emits `INITIAL_SESSION`, so a refresh restores the
 *   existing session (and a token refresh updates it) without a second listener.
 * - Every callback funnels through `setSessionUser`, which ignores duplicate users
 *   and clears local data when the user changes or signs out.
 * - Runs in an effect only, so no browser API is touched during SSR.
 */
export function useAuthBootstrap(): void {
  useEffect(() => {
    let cancelled = false;
    const apply = (user: Parameters<ReturnType<typeof useAuth.getState>["setSessionUser"]>[0]) => {
      if (!cancelled) useAuth.getState().setSessionUser(user);
    };

    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      apply(session?.user ?? null);
    });

    // Fallback for environments where the initial event is delayed; harmless when
    // the listener already delivered the same user (setSessionUser is idempotent).
    supabase.auth
      .getSession()
      .then(({ data: { session } }) => apply(session?.user ?? null))
      .catch(() => apply(null));

    return () => {
      cancelled = true;
      data.subscription.unsubscribe();
    };
  }, []);
}
