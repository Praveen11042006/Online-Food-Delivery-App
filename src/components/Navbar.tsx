import { Link, useNavigate } from "@tanstack/react-router";
import { ShoppingBag, Flame, Search, User, LogOut } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { useEffect, useState } from "react";
import { useCart } from "@/lib/cart-store";
import { ThemeToggle } from "@/components/ThemeToggle";
import { SearchPalette } from "@/components/SearchPalette";
import { useAuth } from "@/stores/auth-store";
import { useQueryClient } from "@tanstack/react-query";
import { ADMIN_ROLES, DELIVERY_ROLES, RESTAURANT_ROLES } from "@/lib/roles";

export function Navbar() {
  const count = useCart((s) => s.count());
  const setDrawer = useCart((s) => s.setDrawer);
  const [mounted, setMounted] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [userMenu, setUserMenu] = useState(false);
  const user = useAuth((s) => s.user);
  const role = useAuth((s) => s.role);
  const signOut = useAuth((s) => s.signOut);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const canSeeAdmin = ADMIN_ROLES.includes(role);
  const canSeePartner = DELIVERY_ROLES.includes(role);
  const canSeeRestaurant = RESTAURANT_ROLES.includes(role);
  useEffect(() => setMounted(true), []);

  const handleSignOut = async () => {
    setUserMenu(false);
    await signOut();
    // Drop any cached data belonging to the previous account.
    queryClient.clear();
    navigate({ to: "/" });
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearchOpen((v) => !v);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <header className="sticky top-0 z-40 glass border-b border-border">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 h-16 flex items-center justify-between">
        <Link to="/" className="flex items-center gap-2 group">
          <div className="h-9 w-9 rounded-xl bg-amber-gradient grid place-items-center shadow-glow group-hover:scale-105 transition-transform">
            <Flame className="h-5 w-5 text-primary-foreground" strokeWidth={2.5} />
          </div>
          <span className="font-display text-2xl tracking-tight">DoorDrop</span>
        </Link>

        <div className="flex items-center gap-2">
          <button
            onClick={() => setSearchOpen(true)}
            className="hidden sm:inline-flex items-center gap-2 rounded-full h-10 px-3 bg-card border border-border text-sm text-muted-foreground hover:border-primary/50 transition"
            aria-label="Search"
          >
            <Search className="h-4 w-4" />
            <span className="hidden md:inline">Search…</span>
            <kbd className="hidden md:inline text-[10px] font-mono px-1.5 py-0.5 rounded border border-border">
              ⌘K
            </kbd>
          </button>
          <button
            onClick={() => setSearchOpen(true)}
            className="sm:hidden h-10 w-10 grid place-items-center rounded-full bg-card border border-border"
            aria-label="Search"
          >
            <Search className="h-4 w-4" />
          </button>
          <ThemeToggle />
          {mounted && user ? (
            <div className="relative">
              <button
                onClick={() => setUserMenu((v) => !v)}
                onBlur={() => setTimeout(() => setUserMenu(false), 150)}
                className="h-10 w-10 grid place-items-center rounded-full bg-amber-gradient text-primary-foreground font-semibold text-sm shadow-glow"
                aria-label="Account"
              >
                {user.name
                  .split(" ")
                  .map((w) => w[0])
                  .join("")
                  .slice(0, 2)
                  .toUpperCase()}
              </button>
              <AnimatePresence>
                {userMenu && (
                  <motion.div
                    initial={{ opacity: 0, y: -6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -6 }}
                    className="absolute top-12 right-0 w-56 glass border border-border rounded-xl p-1.5 shadow-card z-50"
                  >
                    <div className="px-3 py-2 border-b border-border">
                      <p className="text-sm font-semibold truncate">{user.name}</p>
                      <p className="text-[11px] text-muted-foreground truncate">{user.email}</p>
                    </div>
                    <Link
                      to="/profile"
                      onMouseDown={(e) => e.preventDefault()}
                      className="flex items-center gap-2 px-3 py-2 rounded-lg text-sm hover:bg-card"
                    >
                      <User className="h-4 w-4" /> Profile & orders
                    </Link>
                    {canSeeAdmin && (
                      <Link
                        to="/admin"
                        onMouseDown={(e) => e.preventDefault()}
                        className="flex items-center gap-2 px-3 py-2 rounded-lg text-sm hover:bg-card"
                      >
                        <User className="h-4 w-4" /> Admin console
                      </Link>
                    )}
                    {canSeeRestaurant && (
                      <Link
                        to="/restaurant"
                        onMouseDown={(e) => e.preventDefault()}
                        className="flex items-center gap-2 px-3 py-2 rounded-lg text-sm hover:bg-card"
                      >
                        <User className="h-4 w-4" /> Restaurant console
                      </Link>
                    )}
                    {canSeePartner && (
                      <Link
                        to="/partner"
                        onMouseDown={(e) => e.preventDefault()}
                        className="flex items-center gap-2 px-3 py-2 rounded-lg text-sm hover:bg-card"
                      >
                        <User className="h-4 w-4" /> Rider console
                      </Link>
                    )}
                    <button
                      onMouseDown={(e) => {
                        e.preventDefault();
                        void handleSignOut();
                      }}
                      className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-sm text-destructive hover:bg-destructive/10"
                    >
                      <LogOut className="h-4 w-4" /> Sign out
                    </button>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          ) : mounted ? (
            <Link
              to="/auth"
              className="hidden sm:inline-flex items-center gap-2 rounded-full h-10 px-4 border border-border bg-card text-sm font-medium hover:border-primary/50 transition"
            >
              Sign in
            </Link>
          ) : null}
          <button
            onClick={() => setDrawer(true)}
            aria-label={
              mounted && count > 0 ? `Cart, ${count} item${count === 1 ? "" : "s"}` : "Cart"
            }
            className="relative inline-flex items-center gap-2 rounded-full bg-amber-gradient px-3 sm:px-4 h-10 text-sm font-semibold text-primary-foreground shadow-glow hover:scale-[1.03] active:scale-95 transition-transform"
          >
            <ShoppingBag className="h-4 w-4" />
            {/* The word is dropped under 480px so the header, the count badge and the
                page itself still fit on a 360–430px phone screen. */}
            <span className="max-[479px]:hidden">Cart</span>
            <AnimatePresence>
              {mounted && count > 0 && (
                <motion.span
                  key={count}
                  initial={{ scale: 0.4, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  exit={{ scale: 0.4, opacity: 0 }}
                  transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
                  className="ml-1 inline-grid place-items-center min-w-6 h-6 px-1.5 rounded-full bg-background text-foreground text-xs font-mono font-semibold"
                >
                  {count}
                </motion.span>
              )}
            </AnimatePresence>
          </button>
        </div>
      </div>
      <SearchPalette open={searchOpen} onClose={() => setSearchOpen(false)} />
    </header>
  );
}
