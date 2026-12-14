import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { Search, ArrowRight, Star, Clock, SlidersHorizontal } from "lucide-react";
import { BLOG_POSTS } from "@/lib/blog";
import { restaurants } from "@/lib/data";

const URL = "https://yum-delivery-vue.lovable.app/blog/search";

export const Route = createFileRoute("/blog/search")({
  head: () => ({
    meta: [
      { title: "Search Bangalore food delivery guides · DoorDrop" },
      {
        name: "description",
        content:
          "Search DoorDrop's Bangalore food delivery guides and browse every listed kitchen by cuisine, neighborhood, rating and delivery time.",
      },
      { property: "og:title", content: "Search Bangalore food delivery guides · DoorDrop" },
      {
        property: "og:description",
        content:
          "Search DoorDrop's Bangalore delivery guides and listed kitchens by cuisine, rating and delivery time.",
      },
      { property: "og:type", content: "website" },
      { property: "og:url", content: URL },
      { name: "twitter:card", content: "summary_large_image" },
    ],
    links: [{ rel: "canonical", href: URL }],
    scripts: [
      {
        type: "application/ld+json",
        children: JSON.stringify({
          "@context": "https://schema.org",
          "@type": "CollectionPage",
          name: "Search Bangalore food delivery guides",
          url: URL,
          about: "Food delivery in Bangalore",
        }),
      },
    ],
  }),
  component: BlogSearch,
});

const SORTS = [
  { value: "relevance", label: "Best match" },
  { value: "rating", label: "Top rated" },
  { value: "delivery", label: "Fastest delivery" },
  { value: "price-asc", label: "Price: low to high" },
  { value: "price-desc", label: "Price: high to low" },
] as const;

function BlogSearch() {
  const [q, setQ] = useState("");
  const [maxPrice, setMaxPrice] = useState(1500);
  const [minRating, setMinRating] = useState(0);
  const [maxMins, setMaxMins] = useState(90);
  const [sort, setSort] = useState<(typeof SORTS)[number]["value"]>("relevance");
  const term = q.trim().toLowerCase();


  const posts = BLOG_POSTS.filter((p) =>
    term
      ? p.title.toLowerCase().includes(term) ||
        p.excerpt.toLowerCase().includes(term) ||
        p.tags.some((t) => t.toLowerCase().includes(term))
      : true,
  );

  const listings = restaurants
    .filter((r) =>
      term
        ? r.name.toLowerCase().includes(term) ||
          r.tagline.toLowerCase().includes(term) ||
          r.cuisine.some((c) => c.toLowerCase().includes(term))
        : true,
    )
    .filter(
      (r) => r.priceForTwo <= maxPrice && r.rating >= minRating && r.deliveryMins <= maxMins,
    )
    .sort((a, b) => {
      switch (sort) {
        case "rating":
          return b.rating - a.rating;
        case "delivery":
          return a.deliveryMins - b.deliveryMins;
        case "price-asc":
          return a.priceForTwo - b.priceForTwo;
        case "price-desc":
          return b.priceForTwo - a.priceForTwo;
        default:
          return 0;
      }
    });

  const filtersActive = maxPrice < 1500 || minRating > 0 || maxMins < 90 || sort !== "relevance";


  return (
    <main className="mx-auto max-w-4xl px-4 sm:px-6 py-12">
      <p className="text-xs uppercase tracking-widest text-primary font-mono">Bangalore blog</p>
      <h1 className="font-display text-4xl md:text-5xl mt-2">Search delivery guides</h1>
      <p className="text-muted-foreground mt-4 max-w-2xl">
        Find guides, neighborhoods and kitchens across Bangalore — search by cuisine, area or
        restaurant name.
      </p>

      <div className="mt-7 flex items-center gap-2 rounded-full bg-card border border-border p-1.5 pl-5 max-w-xl shadow-card focus-within:border-primary/50 transition">
        <Search className="h-5 w-5 text-muted-foreground" />
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          aria-label="Search Bangalore delivery guides"
          placeholder="Try 'Indiranagar', 'biryani' or 'sushi'…"
          className="flex-1 bg-transparent outline-none text-sm placeholder:text-muted-foreground py-2"
        />
      </div>

      <div className="mt-5 rounded-2xl border border-border bg-card p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="inline-flex items-center gap-2 text-sm font-semibold">
            <SlidersHorizontal className="h-4 w-4 text-primary" /> Filter listings
          </p>
          <label className="flex items-center gap-2 text-sm">
            <span className="text-muted-foreground">Sort by</span>
            <select
              value={sort}
              onChange={(e) => setSort(e.target.value as typeof sort)}
              className="rounded-lg border border-border bg-background px-3 py-1.5 text-sm outline-none focus:border-primary/60"
            >
              {SORTS.map((s) => (
                <option key={s.value} value={s.value}>
                  {s.label}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="mt-5 grid gap-5 sm:grid-cols-3">
          <label className="text-sm">
            <span className="flex justify-between text-muted-foreground">
              Price for two <span className="text-foreground font-medium">up to ₹{maxPrice}</span>
            </span>
            <input
              type="range"
              min={200}
              max={1500}
              step={50}
              value={maxPrice}
              onChange={(e) => setMaxPrice(Number(e.target.value))}
              className="mt-2 w-full accent-[hsl(var(--primary))]"
            />
          </label>
          <label className="text-sm">
            <span className="flex justify-between text-muted-foreground">
              Minimum rating{" "}
              <span className="text-foreground font-medium">
                {minRating === 0 ? "Any" : `${minRating.toFixed(1)}★`}
              </span>
            </span>
            <input
              type="range"
              min={0}
              max={5}
              step={0.5}
              value={minRating}
              onChange={(e) => setMinRating(Number(e.target.value))}
              className="mt-2 w-full accent-[hsl(var(--primary))]"
            />
          </label>
          <label className="text-sm">
            <span className="flex justify-between text-muted-foreground">
              Delivery time{" "}
              <span className="text-foreground font-medium">under {maxMins} min</span>
            </span>
            <input
              type="range"
              min={10}
              max={90}
              step={5}
              value={maxMins}
              onChange={(e) => setMaxMins(Number(e.target.value))}
              className="mt-2 w-full accent-[hsl(var(--primary))]"
            />
          </label>
        </div>

        {filtersActive && (
          <button
            onClick={() => {
              setMaxPrice(1500);
              setMinRating(0);
              setMaxMins(90);
              setSort("relevance");
            }}
            className="mt-4 text-sm text-primary font-medium hover:underline"
          >
            Reset filters
          </button>
        )}
      </div>


      <section className="mt-12">
        <h2 className="font-display text-2xl mb-4">Guides ({posts.length})</h2>
        {posts.length === 0 ? (
          <p className="text-muted-foreground text-sm">No guides match “{q}”.</p>
        ) : (
          <ul className="space-y-3">
            {posts.map((p) => (
              <li key={p.slug}>
                <Link
                  to="/blog/best-delivery-bangalore"
                  className="block rounded-2xl border border-border bg-card p-5 hover:border-primary/50 transition"
                >
                  <h3 className="font-display text-xl">{p.title}</h3>
                  <p className="text-sm text-muted-foreground mt-1">{p.excerpt}</p>
                  <span className="mt-3 inline-flex items-center gap-1.5 text-sm text-primary font-medium">
                    Read guide <ArrowRight className="h-4 w-4" />
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="mt-12">
        <h2 className="font-display text-2xl mb-4">Delivery listings ({listings.length})</h2>
        {listings.length === 0 ? (
          <p className="text-muted-foreground text-sm">No kitchens match “{q}”.</p>
        ) : (
          <ul className="grid sm:grid-cols-2 gap-4">
            {listings.map((r) => (
              <li key={r.id}>
                <Link
                  to="/restaurant/$id"
                  params={{ id: r.id }}
                  className="flex gap-3 rounded-2xl border border-border bg-card p-3 hover:border-primary/50 transition"
                >
                  <img
                    src={r.image}
                    alt={`${r.name} — ${r.cuisine.join(", ")} delivery in Bangalore`}
                    loading="lazy"
                    className="h-20 w-20 rounded-xl object-cover"
                  />
                  <div className="min-w-0">
                    <p className="font-semibold truncate">{r.name}</p>
                    <p className="text-xs text-muted-foreground truncate">{r.cuisine.join(" · ")}</p>
                    <p className="mt-1 flex items-center gap-3 text-xs text-muted-foreground">
                      <span className="inline-flex items-center gap-1">
                        <Star className="h-3.5 w-3.5 text-primary" /> {r.rating}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Clock className="h-3.5 w-3.5 text-primary" /> {r.deliveryMins} min
                      </span>
                    </p>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
