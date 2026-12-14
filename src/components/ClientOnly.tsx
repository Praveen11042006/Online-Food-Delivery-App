import { useEffect, useState, type ReactNode } from "react";

/**
 * Renders children only after hydration.
 *
 * Leaflet touches `window`/`document` at module-evaluation time, so its module must not
 * be imported while rendering on the server. Wrapping a `React.lazy` map component in
 * this boundary means the dynamic import is never evaluated during SSR.
 */
export function ClientOnly({
  children,
  fallback = null,
}: {
  children: ReactNode;
  fallback?: ReactNode;
}) {
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  return mounted ? <>{children}</> : <>{fallback}</>;
}
