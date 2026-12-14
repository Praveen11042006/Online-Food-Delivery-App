import { useEffect } from "react";
import { useLocation } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";

const FLAG = "doordrop:visit-recorded";

function classify(referrer: string): { source: string; host: string | null } {
  if (!referrer) return { source: "direct", host: null };
  let host = "";
  try {
    host = new URL(referrer).hostname.replace(/^www\./, "");
  } catch {
    return { source: "direct", host: null };
  }
  if (typeof window !== "undefined" && host === window.location.hostname) {
    return { source: "internal", host };
  }
  if (/(^|\.)google\./.test(host)) return { source: "google", host };
  if (/(bing|duckduckgo|yahoo|ecosia|brave)\./.test(host)) return { source: "search", host };
  if (/(facebook|instagram|twitter|x\.com|linkedin|reddit|t\.co|pinterest|whatsapp)/.test(host))
    return { source: "social", host };
  return { source: "referral", host };
}

/** Records the first page of each browsing session, with where the visitor came from. */
export function VisitTracker() {
  const location = useLocation();

  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      if (window.sessionStorage.getItem(FLAG)) return;
      window.sessionStorage.setItem(FLAG, "1");
    } catch {
      return;
    }

    const { source, host } = classify(document.referrer);
    if (source === "internal") return;

    void supabase
      .from("page_views")
      .insert({ path: location.pathname, source, referrer_host: host })
      .then(() => undefined);
    // Only the landing page of the session is recorded.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return null;
}
