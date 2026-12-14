import { createFileRoute } from "@tanstack/react-router";
import { useState, useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Search, Sparkles, Timer, MapPin } from "lucide-react";
import { cuisines } from "@/lib/data";
import { useCatalogue } from "@/lib/catalogue-query";
import { RestaurantCard } from "@/components/RestaurantCard";
import { TrendingDishes } from "@/components/sections/TrendingDishes";
import { OffersStrip } from "@/components/sections/OffersStrip";
import { TopRated } from "@/components/sections/TopRated";
import { StatsStrip } from "@/components/sections/StatsStrip";
import { Testimonials } from "@/components/sections/Testimonials";
import { PartnerCTA } from "@/components/sections/PartnerCTA";
import { Newsletter } from "@/components/sections/Newsletter";
import { RecentlyViewed } from "@/components/sections/RecentlyViewed";
import heroFood from "@/assets/hero-food.jpg";
import pizzaImg from "@/assets/food-pizza.jpg";
import biryaniImg from "@/assets/food-biryani.jpg";
import sushiImg from "@/assets/food-sushi.jpg";

const HERO_SLIDES = [
  { src: heroFood, label: "Burger", alt: "Juicy double cheeseburger with fries" },
  { src: pizzaImg, label: "Pizza", alt: "Freshly baked pepperoni pizza with melted mozzarella" },
  { src: biryaniImg, label: "Biryani", alt: "Steaming plate of Hyderabadi chicken biryani" },
  { src: sushiImg, label: "Sushi", alt: "Assorted sushi platter with salmon nigiri and rolls" },
];

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "DoorDrop — Neighborhood kitchens delivered to your door" },
      {
        name: "description",
        content:
          "Order from neighborhood kitchens on DoorDrop. Follow your order status from the kitchen to your door.",
      },
      { property: "og:title", content: "DoorDrop — Neighborhood kitchens delivered to your door" },
      {
        property: "og:description",
        content:
          "Order from neighborhood kitchens on DoorDrop. Follow your order status from the kitchen to your door.",
      },
      { property: "og:url", content: "https://yum-delivery-vue.lovable.app/" },
    ],
    links: [{ rel: "canonical", href: "https://yum-delivery-vue.lovable.app/" }],
  }),
  component: Index,
});

function Index() {
  const [query, setQuery] = useState("");
  const [active, setActive] = useState("All");
  const [slide, setSlide] = useState(0);
  // Live catalogue from Supabase, with the bundled catalogue as fallback.
  const { restaurants, error: catalogueError } = useCatalogue();

  useEffect(() => {
    const id = setInterval(() => setSlide((s) => (s + 1) % HERO_SLIDES.length), 5000);
    return () => clearInterval(id);
  }, []);

  const filtered = restaurants.filter((r) => {
    const matchQ = query
      ? r.name.toLowerCase().includes(query.toLowerCase()) ||
        r.cuisine.some((c) => c.toLowerCase().includes(query.toLowerCase()))
      : true;
    const matchC =
      active === "All"
        ? true
        : r.cuisine.some((c) => c.toLowerCase().includes(active.toLowerCase()));
    return matchQ && matchC;
  });

  return (
    <>
      {/* Hero */}
      <section className="relative overflow-hidden bg-hero-glow">
        {/* Animated background blobs */}
        <div className="pointer-events-none absolute inset-0 -z-0 overflow-hidden">
          <div className="absolute -top-24 -left-24 h-80 w-80 rounded-full bg-amber-gradient opacity-20 blur-3xl animate-blob" />
          <div className="absolute top-1/3 -right-32 h-96 w-96 rounded-full bg-amber-gradient opacity-15 blur-3xl animate-blob animation-delay-2" />
          <div className="absolute -bottom-24 left-1/3 h-72 w-72 rounded-full bg-amber-gradient opacity-10 blur-3xl animate-blob animation-delay-4" />
          <div className="absolute inset-0 bg-grid-fade opacity-[0.04]" />
        </div>
        <div className="mx-auto max-w-7xl px-4 sm:px-6 pt-12 pb-16 md:pt-20 md:pb-24 grid md:grid-cols-2 gap-10 items-center">
          <div>
            <motion.div
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.8, ease: [0.22, 1, 0.36, 1] }}
              className="inline-flex items-center gap-2 rounded-full glass border border-border px-3 py-1 text-xs text-muted-foreground"
            >
              <Sparkles className="h-3.5 w-3.5 text-primary" />
              Now delivering in your area
            </motion.div>
            <motion.h1
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.8, delay: 0.05, ease: [0.22, 1, 0.36, 1] }}
              className="mt-5 font-display text-5xl sm:text-6xl md:text-7xl leading-[0.95]"
            >
              DoorDrop — neighborhood <span className="text-amber-gradient italic">kitchens</span>{" "}
              delivered to your door
            </motion.h1>
            <motion.p
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.8, delay: 0.1, ease: [0.22, 1, 0.36, 1] }}
              className="mt-5 text-lg text-muted-foreground max-w-md"
            >
              The neighborhood's best kitchens, on your doorstep. Order status you can follow, every
              order.
            </motion.p>

            <motion.div
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.8, delay: 0.15, ease: [0.22, 1, 0.36, 1] }}
              className="mt-7 flex items-center gap-2 rounded-full bg-card border border-border p-1.5 pl-5 max-w-md shadow-card focus-within:border-primary/50 transition"
            >
              <Search className="h-5 w-5 text-muted-foreground" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search 'biryani', 'sushi', or 'pizza'…"
                className="flex-1 bg-transparent outline-none text-sm placeholder:text-muted-foreground"
              />
              <button
                type="button"
                onClick={() => {
                  // The list filters as you type; the button takes you to it.
                  document.getElementById("kitchens")?.scrollIntoView({ behavior: "smooth" });
                }}
                className="rounded-full bg-amber-gradient text-primary-foreground text-sm font-semibold h-10 px-5 hover:scale-105 active:scale-95 transition shadow-glow animate-glow"
              >
                Find Food
              </button>
            </motion.div>

            <div className="mt-8 flex flex-wrap gap-6 text-xs text-muted-foreground">
              <span className="inline-flex items-center gap-1.5">
                <Timer className="h-4 w-4 text-primary" /> Order status updates
              </span>
              <span className="inline-flex items-center gap-1.5">
                <MapPin className="h-4 w-4 text-primary" /> Neighbourhood kitchens
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Sparkles className="h-4 w-4 text-primary" /> Cash on delivery
              </span>
            </div>
          </div>

          <motion.div
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 1.1, ease: [0.22, 1, 0.36, 1] }}
            className="relative"
          >
            <div className="absolute -inset-8 bg-amber-gradient opacity-20 blur-3xl rounded-full animate-glow" />
            <div className="relative rounded-3xl overflow-hidden shadow-card aspect-square animate-float">
              <AnimatePresence mode="wait">
                <motion.img
                  key={HERO_SLIDES[slide].src}
                  src={HERO_SLIDES[slide].src}
                  alt={HERO_SLIDES[slide].alt}
                  width={1600}
                  height={1200}
                  fetchPriority="high"
                  initial={{ opacity: 0, scale: 1.08 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.96 }}
                  transition={{ duration: 1.2, ease: [0.22, 1, 0.36, 1] }}
                  className="absolute inset-0 w-full h-full object-cover"
                />
              </AnimatePresence>
              <div className="absolute bottom-3 left-1/2 -translate-x-1/2 flex gap-1.5">
                {HERO_SLIDES.map((s, i) => (
                  <button
                    key={s.label}
                    onClick={() => setSlide(i)}
                    aria-label={s.label}
                    className={`h-1.5 rounded-full transition-all ${i === slide ? "w-6 bg-primary" : "w-1.5 bg-white/50 hover:bg-white/80"}`}
                  />
                ))}
              </div>
            </div>
            <motion.div
              initial={{ opacity: 0, x: -20 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ duration: 0.8, delay: 0.4, ease: [0.22, 1, 0.36, 1] }}
              className="absolute -bottom-4 -left-4 glass border border-border rounded-2xl p-4 shadow-glow"
            >
              <p className="text-xs text-muted-foreground">Arriving</p>
              <p className="font-display text-2xl">22 min</p>
            </motion.div>
            <motion.div
              initial={{ opacity: 0, x: 20 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ duration: 0.8, delay: 0.5, ease: [0.22, 1, 0.36, 1] }}
              className="absolute -top-4 -right-4 glass border border-border rounded-2xl p-4 shadow-glow"
            >
              <p className="text-xs text-muted-foreground">Now serving</p>
              <p className="font-display text-2xl">{HERO_SLIDES[slide].label}</p>
            </motion.div>
          </motion.div>
        </div>
      </section>

      {/* Cuisine filter */}
      <section className="mx-auto max-w-7xl px-4 sm:px-6">
        <div className="flex gap-2 overflow-x-auto scrollbar-hide py-2 -mx-1">
          {cuisines.map((c) => (
            <button
              key={c}
              onClick={() => setActive(c)}
              className={`relative shrink-0 rounded-full px-4 h-10 text-sm font-medium transition-all duration-500 hover:scale-105 active:scale-95 ${
                active === c
                  ? "bg-amber-gradient text-primary-foreground shadow-glow"
                  : "bg-card border border-border text-muted-foreground hover:text-foreground hover:border-primary/50 hover:shadow-glow"
              }`}
            >
              {c}
            </button>
          ))}
        </div>
      </section>

      {/* Grid */}
      <section id="kitchens" className="mx-auto max-w-7xl px-4 sm:px-6 py-8 pb-24 scroll-mt-20">
        <div className="flex items-baseline justify-between mb-6">
          <h2 className="font-display text-3xl">Tonight's pick</h2>
          <span className="text-sm text-muted-foreground font-mono">
            {filtered.length} kitchens
          </span>
        </div>
        {catalogueError && (
          <p
            role="status"
            className="mb-4 rounded-xl border border-border bg-card px-3 py-2 text-xs text-muted-foreground"
          >
            Live kitchen list is unavailable right now — showing the saved catalogue.
          </p>
        )}
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {filtered.map((r, i) => (
            <RestaurantCard key={r.id} r={r} i={i} />
          ))}
        </div>
      </section>

      <OffersStrip />
      <TrendingDishes />
      <RecentlyViewed />
      <TopRated />
      <StatsStrip />
      <Testimonials />
      <PartnerCTA />
      <Newsletter />
    </>
  );
}
