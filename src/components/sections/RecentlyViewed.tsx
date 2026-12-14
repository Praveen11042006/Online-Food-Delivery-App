import { Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useWishlist } from "@/stores/wishlist-store";
import { restaurants } from "@/lib/data";
import { SectionHeader } from "./SectionHeader";

export function RecentlyViewed() {
  const recent = useWishlist((s) => s.recent);
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  if (!mounted || recent.length === 0) return null;
  const items = recent.map((id) => restaurants.find((r) => r.id === id)).filter(Boolean);
  if (items.length === 0) return null;

  return (
    <section className="mx-auto max-w-7xl px-4 sm:px-6 py-12">
      <SectionHeader eyebrow="For you" title="Recently viewed" subtitle="Pick up where you left off." />
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        {items.map((r) => (
          <Link
            key={r!.id}
            to="/restaurant/$id"
            params={{ id: r!.id }}
            className="group rounded-2xl overflow-hidden bg-card border border-border hover:border-primary/40 transition"
          >
            <div className="aspect-[4/3] overflow-hidden">
              <img src={r!.image} alt={r!.name} loading="lazy" className="h-full w-full object-cover group-hover:scale-105 transition-transform duration-700" />
            </div>
            <div className="p-3">
              <p className="font-display text-lg leading-tight truncate">{r!.name}</p>
              <p className="text-[11px] text-muted-foreground truncate">{r!.cuisine.join(" • ")}</p>
            </div>
          </Link>
        ))}
      </div>
    </section>
  );
}