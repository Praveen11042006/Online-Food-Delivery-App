import { useEffect, useMemo, useRef, useState } from "react";
import { createFileRoute, notFound, Link } from "@tanstack/react-router";
import { motion, AnimatePresence } from "framer-motion";
import {
  ArrowLeft,
  Star,
  Clock,
  Plus,
  Minus,
  Leaf,
  Drumstick,
  MapPin,
  Bike,
  ShieldCheck,
  Heart,
  Share2,
  Search,
  ShoppingBag,
} from "lucide-react";
import { getRestaurant, type Restaurant } from "@/lib/data";
import { useCatalogue } from "@/lib/catalogue-query";
import { useCart, formatINR } from "@/lib/cart-store";
import { useCartMutations } from "@/lib/use-cart-mutations";
import { useAuth } from "@/stores/auth-store";
import { reviewsFor, ratingDistribution } from "@/lib/mock-extras";
import { RestaurantCard } from "@/components/RestaurantCard";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { useWishlist } from "@/stores/wishlist-store";

export const Route = createFileRoute("/restaurant/$id")({
  component: RestaurantPage,
  loader: ({ params }) => {
    const r = getRestaurant(params.id);
    if (!r) throw notFound();
    return r as Restaurant;
  },
  head: ({ loaderData, params }) => {
    const r = loaderData as Restaurant | undefined;
    if (!r) return {};
    const title = `${r.name} — ${r.cuisine.join(", ")} delivery · DoorDrop`.slice(0, 60);
    const description = `Order from ${r.name}. ${r.tagline}. ${r.deliveryMins}-min delivery on DoorDrop.`.slice(0, 160);
    const url = `https://yum-delivery-vue.lovable.app/restaurant/${params.id}`;
    return {
      meta: [
        { title },
        { name: "description", content: description },
        { property: "og:title", content: title },
        { property: "og:description", content: description },
        { property: "og:type", content: "website" },
        { property: "og:url", content: url },
        { property: "og:image", content: r.image },
        { name: "twitter:image", content: r.image },
      ],
      links: [{ rel: "canonical", href: url }],
      scripts: [
        {
          type: "application/ld+json",
          children: JSON.stringify({
            "@context": "https://schema.org",
            "@type": "Restaurant",
            name: r.name,
            image: r.image,
            description: r.tagline,
            servesCuisine: r.cuisine,
            url,
            aggregateRating: {
              "@type": "AggregateRating",
              ratingValue: r.rating,
              reviewCount: 1240,
            },
          }),
        },
      ],
    };
  },
  notFoundComponent: () => (
    <div className="p-20 text-center">
      <h1 className="font-display text-4xl">Restaurant not found</h1>
      <Link to="/" className="text-primary mt-4 inline-block">← Back home</Link>
    </div>
  ),
  errorComponent: ({ reset }) => (
    <div className="p-20 text-center">
      <h1 className="font-display text-4xl">Something went wrong</h1>
      <button onClick={reset} className="text-primary mt-4">Try again</button>
    </div>
  ),
});

function RestaurantPage() {
  const loaderRestaurant = Route.useLoaderData() as Restaurant;
  // Live menu from Supabase (real menu_items UUIDs for the cart); the bundled
  // catalogue covers the first paint and any recoverable read error.
  const {
    restaurants: catalogue,
    isLoading: catalogueLoading,
    error: catalogueError,
    isFromDatabase,
  } = useCatalogue();
  const r = catalogue.find((entry) => entry.id === loaderRestaurant.id) ?? loaderRestaurant;
  const { items, setDrawer, subtotal, count } = useCart();
  const { add: addToCart, increment, decrement, pending: cartPending } = useCartMutations();
  const authStatus = useAuth((state) => state.status);
  // Authenticated cart writes need real menu_items UUIDs, which only the live
  // catalogue has; the bundled fallback uses slug ids and must not reach the RPC.
  const addDisabled = authStatus === "authenticated" && !isFromDatabase;

  const categories = useMemo(() => Array.from(new Set(r.menu.map((m) => m.category))), [r]);
  const [filter, setFilter] = useState<"all" | "veg" | "nonveg">("all");
  const [query, setQuery] = useState("");
  const [activeCat, setActiveCat] = useState(categories[0]);
  const [lightbox, setLightbox] = useState<string | null>(null);
  const wishHas = useWishlist((s) => s.has);
  const wishToggle = useWishlist((s) => s.toggle);
  const pushRecent = useWishlist((s) => s.pushRecent);
  const favorite = wishHas(r.id);
  useEffect(() => {
    pushRecent(r.id);
  }, [r.id, pushRecent]);
  const sectionRefs = useRef<Record<string, HTMLElement | null>>({});
  const stickyRef = useRef<HTMLDivElement>(null);
  const [showSticky, setShowSticky] = useState(false);

  const distribution = useMemo(() => ratingDistribution(r.rating), [r.rating]);
  const reviews = useMemo(() => reviewsFor(r.id), [r.id]);
  const similar = useMemo(
    () =>
      catalogue
        .filter((x) => x.id !== r.id && x.cuisine.some((c) => r.cuisine.includes(c)))
        .slice(0, 3),
    [r, catalogue],
  );
  const galleryImages = useMemo(() => {
    const set = new Set<string>([r.image, ...r.menu.map((m) => m.image)]);
    return Array.from(set).slice(0, 6);
  }, [r]);

  const filteredMenu = useMemo(() => {
    return r.menu.filter((m) => {
      if (filter === "veg" && !m.veg) return false;
      if (filter === "nonveg" && m.veg) return false;
      if (query && !`${m.name} ${m.description}`.toLowerCase().includes(query.toLowerCase())) return false;
      return true;
    });
  }, [r.menu, filter, query]);

  const visibleCategories = useMemo(
    () => categories.filter((c) => filteredMenu.some((m) => m.category === c)),
    [categories, filteredMenu],
  );

  // Scroll spy + sticky header trigger.
  useEffect(() => {
    const onScroll = () => setShowSticky(window.scrollY > 340);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    const obs = new IntersectionObserver(
      (entries) => {
        const hit = entries.filter((e) => e.isIntersecting).sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0];
        if (hit) setActiveCat(hit.target.getAttribute("data-cat") || "");
      },
      { rootMargin: "-40% 0px -50% 0px", threshold: [0, 0.25, 0.5, 1] },
    );
    visibleCategories.forEach((c) => {
      const el = sectionRefs.current[c];
      if (el) obs.observe(el);
    });
    return () => obs.disconnect();
  }, [visibleCategories]);

  const scrollToCat = (cat: string) => {
    const el = sectionRefs.current[cat];
    if (!el) return;
    const top = el.getBoundingClientRect().top + window.scrollY - 120;
    window.scrollTo({ top, behavior: "smooth" });
  };

  const cartCount = count();
  const cartTotal = subtotal();

  return (
    <div>
      {/* Sticky mini-header */}
      <AnimatePresence>
        {showSticky && (
          <motion.div
            initial={{ y: -60, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: -60, opacity: 0 }}
            transition={{ duration: 0.25 }}
            className="fixed top-0 inset-x-0 z-40 glass border-b border-border"
          >
            <div className="mx-auto max-w-7xl px-4 sm:px-6 h-14 flex items-center gap-3">
              <Link to="/" aria-label="Back to home" className="h-9 w-9 grid place-items-center rounded-full hover:bg-card transition">
                <ArrowLeft className="h-4 w-4" />
              </Link>
              <img src={r.image} alt="" className="h-9 w-9 rounded-full object-cover" />
              <div className="min-w-0 flex-1">
                <p className="font-display text-base leading-none truncate">{r.name}</p>
                <p className="text-[11px] text-muted-foreground truncate">
                  {r.cuisine.join(" • ")} · {r.deliveryMins} min
                </p>
              </div>
              <span className="hidden sm:inline-flex items-center gap-1 rounded-full bg-success/20 text-success text-xs font-semibold px-2 py-1">
                <Star className="h-3 w-3 fill-current" /> {r.rating}
              </span>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Hero */}
      <div className="relative h-72 md:h-[420px] overflow-hidden">
        <img src={r.image} alt={r.name} className="absolute inset-0 h-full w-full object-cover scale-110" />
        <div className="absolute inset-0 bg-gradient-to-t from-background via-background/60 to-background/30" />
        <Link
          to="/"
          aria-label="Back to home"
          className="absolute top-5 left-5 h-10 w-10 grid place-items-center rounded-full glass border border-border hover:bg-card transition"
        >
          <ArrowLeft className="h-5 w-5" />
        </Link>
        <div className="absolute top-5 right-5 flex items-center gap-2">
          <button
            onClick={() => wishToggle(r.id)}
            aria-label="Add to wishlist"
            className="h-10 w-10 grid place-items-center rounded-full glass border border-border hover:bg-card transition"
          >
            <Heart className={`h-5 w-5 ${favorite ? "fill-primary text-primary" : ""}`} />
          </button>
          <button
            onClick={() => {
              if (typeof navigator !== "undefined" && "share" in navigator) {
                void navigator.share({ title: r.name, url: window.location.href }).catch(() => {});
              }
            }}
            aria-label="Share"
            className="h-10 w-10 grid place-items-center rounded-full glass border border-border hover:bg-card transition"
          >
            <Share2 className="h-5 w-5" />
          </button>
        </div>
        <div className="absolute bottom-6 left-0 right-0 mx-auto max-w-7xl px-4 sm:px-6">
          <p className="text-xs text-primary font-mono uppercase tracking-widest">{r.cuisine.join(" • ")}</p>
          <h1 className="font-display text-5xl md:text-6xl mt-1">{r.name}</h1>
          <p className="text-muted-foreground mt-1 italic">{r.tagline}</p>
          <div className="mt-4 flex flex-wrap gap-2">
            <Badge icon={<Star className="h-3.5 w-3.5 fill-current" />}>{r.rating} rating</Badge>
            <Badge icon={<Clock className="h-3.5 w-3.5" />}>{r.deliveryMins} min delivery</Badge>
            <Badge>{formatINR(r.priceForTwo)} for two</Badge>
            {r.offer && (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-gradient text-primary-foreground text-xs font-semibold px-3 py-1 shadow-glow">
                {r.offer}
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Info + gallery */}
      <div className="mx-auto max-w-7xl px-4 sm:px-6 mt-8 grid lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 rounded-2xl bg-card border border-border p-5 grid sm:grid-cols-3 gap-4">
          <InfoCell icon={<Bike className="h-4 w-4" />} label="Delivery" value={`${r.deliveryMins} min · Free above ₹299`} />
          <InfoCell icon={<MapPin className="h-4 w-4" />} label="Distance" value="2.4 km from you" />
          <InfoCell icon={<ShieldCheck className="h-4 w-4" />} label="Safety" value="Contactless delivery" />
        </div>
        <div className="rounded-2xl bg-card border border-border p-4">
          <div className="flex items-center justify-between mb-3">
            <p className="font-mono text-xs uppercase tracking-widest text-muted-foreground">Gallery</p>
            <span className="text-xs text-muted-foreground">{galleryImages.length} photos</span>
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            {galleryImages.map((src) => (
              <button
                key={src}
                onClick={() => setLightbox(src)}
                className="relative aspect-square overflow-hidden rounded-lg group"
              >
                <img src={src} alt="" loading="lazy" className="h-full w-full object-cover transition-transform duration-700 group-hover:scale-110" />
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Sticky category chips + search / veg filter */}
      <div ref={stickyRef} className={`sticky ${showSticky ? "top-14" : "top-0"} z-30 mt-8 bg-background/85 backdrop-blur border-y border-border`}>
        <div className="mx-auto max-w-7xl px-4 sm:px-6 py-3 flex items-center gap-3 overflow-x-auto no-scrollbar">
          <div className="flex items-center gap-2 shrink-0">
            {(["all", "veg", "nonveg"] as const).map((f) => (
              <button
                key={f}
                onClick={() => setFilter(f)}
                className={`px-3 py-1.5 rounded-full text-xs font-semibold border transition ${
                  filter === f
                    ? "bg-primary text-primary-foreground border-primary"
                    : "border-border text-muted-foreground hover:text-foreground"
                }`}
              >
                {f === "all" ? "All" : f === "veg" ? "Veg only" : "Non-veg"}
              </button>
            ))}
          </div>
          <div className="h-6 w-px bg-border shrink-0" />
          <div className="flex items-center gap-2 shrink-0">
            {visibleCategories.map((c) => (
              <button
                key={c}
                onClick={() => scrollToCat(c)}
                className={`px-3 py-1.5 rounded-full text-xs font-medium whitespace-nowrap transition ${
                  activeCat === c
                    ? "bg-foreground text-background"
                    : "bg-card border border-border text-muted-foreground hover:text-foreground"
                }`}
              >
                {c}
              </button>
            ))}
          </div>
          <div className="ml-auto shrink-0 relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search menu"
              aria-label="Search menu"
              className="h-9 pl-9 pr-3 rounded-full bg-card border border-border text-sm w-48 focus:outline-none focus:border-primary/50"
            />
          </div>
        </div>
      </div>

      {/* Menu */}
      <div className="mx-auto max-w-7xl px-4 sm:px-6 py-10 pb-32 grid lg:grid-cols-3 gap-8">
        <div className="lg:col-span-2">
          {catalogueError && !catalogueLoading && (
            <p
              role="status"
              className="mb-4 rounded-xl border border-border bg-card px-3 py-2 text-xs text-muted-foreground"
            >
              Live menu is unavailable right now — showing the saved menu.
            </p>
          )}
          {catalogueLoading && <MenuSkeleton />}
          {!catalogueLoading && visibleCategories.length === 0 && (
            <div className="text-center py-20">
              <p className="font-display text-2xl">No dishes match your filters</p>
              <button
                onClick={() => {
                  setFilter("all");
                  setQuery("");
                }}
                className="text-primary mt-3 text-sm"
              >
                Clear filters
              </button>
            </div>
          )}
          {!catalogueLoading &&
            visibleCategories.map((cat) => (
            <section
              key={cat}
              data-cat={cat}
              ref={(el) => {
                sectionRefs.current[cat] = el;
              }}
              className="mb-10 scroll-mt-32"
            >
              <h2 className="font-display text-3xl mb-4">
                {cat} <span className="text-sm text-muted-foreground font-sans">· {filteredMenu.filter((m) => m.category === cat).length}</span>
              </h2>
              <div className="grid md:grid-cols-2 gap-4">
                {filteredMenu
                  .filter((m) => m.category === cat)
                  .map((m, i) => {
                  const line = items.find((it) => it.id === m.id);
                  return (
                    <motion.div
                      key={m.id}
                      initial={{ opacity: 0, y: 14 }}
                      whileInView={{ opacity: 1, y: 0 }}
                      viewport={{ once: true }}
                      transition={{ delay: i * 0.04 }}
                      className="flex gap-4 p-4 rounded-2xl bg-card border border-border hover:border-primary/30 transition"
                    >
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2">
                          {m.veg ? (
                            <span className="h-4 w-4 grid place-items-center rounded-sm border-2 border-success">
                              <Leaf className="h-2.5 w-2.5 text-success" strokeWidth={3} />
                            </span>
                          ) : (
                            <span className="h-4 w-4 grid place-items-center rounded-sm border-2 border-destructive">
                              <Drumstick className="h-2.5 w-2.5 text-destructive" strokeWidth={3} />
                            </span>
                          )}
                          <h3 className="font-display text-xl truncate">{m.name}</h3>
                        </div>
                        <p className="font-mono text-primary mt-1">{formatINR(m.price)}</p>
                        <p className="text-sm text-muted-foreground mt-1.5 line-clamp-2">{m.description}</p>
                      </div>
                      <div className="relative shrink-0">
                        <img src={m.image} alt={m.name} loading="lazy" className="h-28 w-28 rounded-xl object-cover" />
                        <div className="absolute -bottom-3 left-1/2 -translate-x-1/2">
                          {line ? (
                            <div className="inline-flex items-center bg-amber-gradient text-primary-foreground rounded-full shadow-glow font-semibold">
                              <button
                                onClick={() => void decrement(m.id)}
                                disabled={cartPending > 0}
                                aria-label={`Decrease quantity of ${m.name}`}
                                className="h-9 w-9 grid place-items-center disabled:opacity-60"
                              >
                                <Minus className="h-4 w-4" />
                              </button>
                              <span className="w-6 text-center font-mono">{line.qty}</span>
                              <button
                                onClick={() => void increment(m.id)}
                                disabled={cartPending > 0}
                                aria-label={`Increase quantity of ${m.name}`}
                                className="h-9 w-9 grid place-items-center disabled:opacity-60"
                              >
                                <Plus className="h-4 w-4" />
                              </button>
                            </div>
                          ) : (
                            <motion.button
                              whileTap={{ scale: 0.9 }}
                              onClick={() => {
                                void addToCart(m, r.id, r.name);
                                setDrawer(true);
                              }}
                              disabled={addDisabled || cartPending > 0}
                              title={
                                addDisabled
                                  ? "Adding needs the live menu — reconnect and try again."
                                  : undefined
                              }
                              className="inline-flex items-center gap-1 bg-amber-gradient text-primary-foreground rounded-full px-4 h-9 shadow-glow font-semibold text-sm disabled:opacity-60"
                            >
                              <Plus className="h-4 w-4" /> Add
                            </motion.button>
                          )}
                        </div>
                      </div>
                    </motion.div>
                  );
                })}
              </div>
            </section>
          ))}
        </div>

        {/* Rating + Reviews sidebar */}
        <aside className="space-y-6 lg:sticky lg:top-32 self-start">
          <div className="rounded-2xl bg-card border border-border p-5">
            <p className="font-mono text-xs uppercase tracking-widest text-muted-foreground mb-3">Ratings</p>
            <div className="flex items-baseline gap-3">
              <span className="font-display text-5xl">{r.rating}</span>
              <span className="text-sm text-muted-foreground">out of 5</span>
            </div>
            <p className="text-xs text-muted-foreground mt-1">Based on 1,240+ ratings</p>
            <div className="mt-4 space-y-1.5">
              {distribution.map((d) => (
                <div key={d.stars} className="flex items-center gap-2 text-xs">
                  <span className="w-3 text-muted-foreground">{d.stars}</span>
                  <Star className="h-3 w-3 fill-current text-muted-foreground" />
                  <div className="flex-1 h-1.5 bg-muted rounded-full overflow-hidden">
                    <motion.div
                      initial={{ width: 0 }}
                      whileInView={{ width: `${d.pct}%` }}
                      viewport={{ once: true }}
                      transition={{ duration: 0.9, ease: "easeOut" }}
                      className="h-full bg-amber-gradient"
                    />
                  </div>
                  <span className="w-8 text-right text-muted-foreground">{d.pct}%</span>
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-2xl bg-card border border-border p-5">
            <p className="font-mono text-xs uppercase tracking-widest text-muted-foreground mb-4">Recent reviews</p>
            <div className="space-y-4">
              {reviews.map((rv) => (
                <div key={rv.id} className="pb-4 border-b border-border last:border-0 last:pb-0">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <div className="h-8 w-8 rounded-full bg-amber-gradient text-primary-foreground grid place-items-center text-xs font-semibold">
                        {rv.name.split(" ").map((w) => w[0]).join("").slice(0, 2)}
                      </div>
                      <div>
                        <p className="text-sm font-semibold leading-none">{rv.name}</p>
                        <p className="text-[11px] text-muted-foreground mt-0.5">{rv.date}{rv.verified ? " · Verified" : ""}</p>
                      </div>
                    </div>
                    <span className="inline-flex items-center gap-1 rounded-md bg-success/20 text-success text-xs font-semibold px-1.5 py-0.5">
                      <Star className="h-3 w-3 fill-current" /> {rv.rating}
                    </span>
                  </div>
                  <p className="text-sm text-muted-foreground mt-2">{rv.text}</p>
                </div>
              ))}
            </div>
          </div>
        </aside>
      </div>

      {/* Similar restaurants */}
      {similar.length > 0 && (
        <div className="mx-auto max-w-7xl px-4 sm:px-6 pb-24">
          <h2 className="font-display text-3xl mb-6">Similar spots you'll love</h2>
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {similar.map((s, i) => (
              <RestaurantCard key={s.id} r={s} i={i} />
            ))}
          </div>
        </div>
      )}

      {/* Mobile sticky cart bar */}
      <AnimatePresence>
        {cartCount > 0 && (
          <motion.button
            initial={{ y: 80, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 80, opacity: 0 }}
            onClick={() => setDrawer(true)}
            className="fixed bottom-5 left-4 right-4 sm:left-auto sm:right-6 sm:w-80 z-40 bg-amber-gradient text-primary-foreground rounded-2xl shadow-glow px-4 py-3 flex items-center gap-3 font-semibold"
          >
            <ShoppingBag className="h-5 w-5" />
            <span className="text-sm">
              {cartCount} item{cartCount > 1 ? "s" : ""} · {formatINR(cartTotal)}
            </span>
            <span className="ml-auto text-sm underline-offset-2">View cart →</span>
          </motion.button>
        )}
      </AnimatePresence>

      {/* Lightbox */}
      <Dialog open={!!lightbox} onOpenChange={(o) => !o && setLightbox(null)}>
        <DialogContent className="max-w-3xl p-0 border-0 bg-transparent shadow-none">
          {lightbox && <img src={lightbox} alt="" className="w-full h-auto rounded-2xl" />}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function InfoCell({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
  return (
    <div className="flex items-start gap-3">
      <span className="h-9 w-9 grid place-items-center rounded-full bg-primary/10 text-primary shrink-0">{icon}</span>
      <div className="min-w-0">
        <p className="font-mono text-[11px] uppercase tracking-widest text-muted-foreground">{label}</p>
        <p className="text-sm mt-0.5 truncate">{value}</p>
      </div>
    </div>
  );
}

function Badge({ children, icon }: { children: React.ReactNode; icon?: React.ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full glass border border-border text-sm px-3 py-1">
      {icon}
      {children}
    </span>
  );
}

/** Placeholder for the menu grid while the live catalogue loads. */
function MenuSkeleton() {
  return (
    <div className="grid md:grid-cols-2 gap-4" aria-hidden="true">
      {[0, 1, 2, 3].map((index) => (
        <div
          key={index}
          className="flex gap-4 p-4 rounded-2xl bg-card border border-border"
        >
          <div className="flex-1 space-y-2">
            <div className="h-5 w-2/3 rounded bg-secondary animate-pulse" />
            <div className="h-4 w-20 rounded bg-secondary animate-pulse" />
            <div className="h-3 w-full rounded bg-secondary animate-pulse" />
            <div className="h-3 w-4/5 rounded bg-secondary animate-pulse" />
          </div>
          <div className="h-28 w-28 rounded-xl bg-secondary animate-pulse" />
        </div>
      ))}
    </div>
  );
}