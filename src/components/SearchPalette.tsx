import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { motion, AnimatePresence } from "framer-motion";
import { Search, Clock, Store, UtensilsCrossed, Tag, X } from "lucide-react";
import { restaurants } from "@/lib/data";
import { formatINR } from "@/lib/cart-store";

const RECENT_KEY = "doordrop-recent-searches";

function readRecents(): string[] {
  if (typeof window === "undefined") return [];
  try {
    return JSON.parse(window.localStorage.getItem(RECENT_KEY) || "[]");
  } catch {
    return [];
  }
}

function pushRecent(q: string) {
  if (typeof window === "undefined" || !q.trim()) return;
  const cur = readRecents();
  const next = [q, ...cur.filter((x) => x.toLowerCase() !== q.toLowerCase())].slice(0, 6);
  window.localStorage.setItem(RECENT_KEY, JSON.stringify(next));
}

export function SearchPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [q, setQ] = useState("");
  const [recents, setRecents] = useState<string[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);
  const navigate = useNavigate();

  useEffect(() => {
    if (open) {
      setRecents(readRecents());
      setQ("");
      setTimeout(() => inputRef.current?.focus(), 60);
    }
  }, [open]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    if (open) window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  const query = q.trim().toLowerCase();

  const results = useMemo(() => {
    if (!query) return { restaurants: [], dishes: [], cuisines: [] };
    const matchedRestaurants = restaurants
      .filter(
        (r) => r.name.toLowerCase().includes(query) || r.cuisine.some((c) => c.toLowerCase().includes(query)),
      )
      .slice(0, 4);
    const matchedDishes = restaurants
      .flatMap((r) => r.menu.map((m) => ({ ...m, restaurant: r })))
      .filter((d) => d.name.toLowerCase().includes(query) || d.description.toLowerCase().includes(query))
      .slice(0, 5);
    const cuisineSet = new Set<string>();
    restaurants.forEach((r) => r.cuisine.forEach((c) => c.toLowerCase().includes(query) && cuisineSet.add(c)));
    return {
      restaurants: matchedRestaurants,
      dishes: matchedDishes,
      cuisines: Array.from(cuisineSet).slice(0, 6),
    };
  }, [query]);

  const empty = query && !results.restaurants.length && !results.dishes.length && !results.cuisines.length;

  const go = (fn: () => void) => {
    pushRecent(q);
    onClose();
    fn();
  };

  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 z-[70] bg-black/70 backdrop-blur-sm"
          />
          <motion.div
            initial={{ opacity: 0, y: -20, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -20, scale: 0.98 }}
            transition={{ duration: 0.2 }}
            className="fixed left-1/2 top-[8vh] -translate-x-1/2 z-[71] w-[92vw] max-w-2xl rounded-2xl bg-card border border-border shadow-card overflow-hidden"
          >
            <div className="flex items-center gap-3 px-4 h-14 border-b border-border">
              <Search className="h-4 w-4 text-muted-foreground" />
              <input
                ref={inputRef}
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Search restaurants, dishes, cuisines…"
                className="flex-1 bg-transparent outline-none text-sm"
              />
              <kbd className="hidden sm:inline-flex text-[10px] font-mono px-1.5 py-0.5 rounded border border-border text-muted-foreground">
                ESC
              </kbd>
              <button onClick={onClose} className="sm:hidden h-8 w-8 grid place-items-center rounded-full hover:bg-secondary">
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="max-h-[60vh] overflow-y-auto p-2">
              {!query && recents.length > 0 && (
                <Group title="Recent searches" icon={<Clock className="h-3.5 w-3.5" />}>
                  {recents.map((r) => (
                    <button
                      key={r}
                      onClick={() => setQ(r)}
                      className="w-full text-left px-3 py-2 rounded-lg text-sm hover:bg-secondary flex items-center gap-2"
                    >
                      <Clock className="h-3.5 w-3.5 text-muted-foreground" />
                      {r}
                    </button>
                  ))}
                </Group>
              )}

              {!query && recents.length === 0 && (
                <div className="text-center py-10 text-sm text-muted-foreground">
                  Try "biryani", "pizza", or a restaurant name.
                </div>
              )}

              {results.cuisines.length > 0 && (
                <Group title="Cuisines" icon={<Tag className="h-3.5 w-3.5" />}>
                  <div className="flex flex-wrap gap-2 px-2 py-1">
                    {results.cuisines.map((c) => (
                      <button
                        key={c}
                        onClick={() => go(() => navigate({ to: "/" }))}
                        className="px-3 py-1 rounded-full bg-secondary text-xs hover:bg-primary/10"
                      >
                        {c}
                      </button>
                    ))}
                  </div>
                </Group>
              )}

              {results.restaurants.length > 0 && (
                <Group title="Restaurants" icon={<Store className="h-3.5 w-3.5" />}>
                  {results.restaurants.map((r) => (
                    <button
                      key={r.id}
                      onClick={() => go(() => navigate({ to: "/restaurant/$id", params: { id: r.id } }))}
                      className="w-full text-left px-2 py-2 rounded-lg hover:bg-secondary flex items-center gap-3"
                    >
                      <img src={r.image} alt="" className="h-10 w-10 rounded-lg object-cover" />
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium truncate">{r.name}</p>
                        <p className="text-xs text-muted-foreground truncate">{r.cuisine.join(" • ")}</p>
                      </div>
                      <span className="text-xs text-muted-foreground">★ {r.rating}</span>
                    </button>
                  ))}
                </Group>
              )}

              {results.dishes.length > 0 && (
                <Group title="Dishes" icon={<UtensilsCrossed className="h-3.5 w-3.5" />}>
                  {results.dishes.map((d) => (
                    <button
                      key={`${d.restaurant.id}-${d.id}`}
                      onClick={() =>
                        go(() => navigate({ to: "/restaurant/$id", params: { id: d.restaurant.id } }))
                      }
                      className="w-full text-left px-2 py-2 rounded-lg hover:bg-secondary flex items-center gap-3"
                    >
                      <img src={d.image} alt="" className="h-10 w-10 rounded-lg object-cover" />
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium truncate">{d.name}</p>
                        <p className="text-xs text-muted-foreground truncate">at {d.restaurant.name}</p>
                      </div>
                      <span className="text-xs font-mono text-primary">{formatINR(d.price)}</span>
                    </button>
                  ))}
                </Group>
              )}

              {empty && (
                <div className="text-center py-10">
                  <p className="font-display text-lg">No matches for "{q}"</p>
                  <p className="text-xs text-muted-foreground mt-1">Try a different keyword.</p>
                </div>
              )}
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}

function Group({ title, icon, children }: { title: string; icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="mb-2">
      <div className="flex items-center gap-1.5 px-2 py-1.5 text-[10px] font-mono uppercase tracking-widest text-muted-foreground">
        {icon}
        {title}
      </div>
      {children}
    </div>
  );
}
