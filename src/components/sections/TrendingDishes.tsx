import { Link } from "@tanstack/react-router";
import { motion } from "framer-motion";
import { Flame } from "lucide-react";
import { trendingDishes } from "@/lib/mock-extras";
import { formatINR } from "@/lib/cart-store";
import { SectionHeader } from "./SectionHeader";

export function TrendingDishes() {
  return (
    <section className="mx-auto max-w-7xl px-4 sm:px-6 py-12">
      <SectionHeader
        eyebrow="Trending now"
        title="What everyone's ordering"
        subtitle="Popular picks from kitchens near you."
      />
      <div className="flex gap-4 overflow-x-auto scrollbar-hide -mx-4 px-4 pb-2">
        {trendingDishes.map((d, i) => (
          <motion.div
            key={d.id}
            initial={{ opacity: 0, y: 20 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, margin: "-50px" }}
            transition={{ duration: 0.7, delay: i * 0.05, ease: [0.22, 1, 0.36, 1] }}
            className="shrink-0 w-[260px]"
          >
            <Link
              to="/restaurant/$id"
              params={{ id: d.restaurantId }}
              className="group block rounded-2xl bg-card border border-border overflow-hidden hover-lift card-sheen"
            >
              <div className="relative aspect-[5/4] overflow-hidden">
                <img
                  src={d.image}
                  alt={d.name}
                  loading="lazy"
                  className="h-full w-full object-cover transition-transform duration-[2000ms] ease-out group-hover:scale-110"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-transparent to-transparent" />
                {d.badge && (
                  <span className="absolute top-3 left-3 inline-flex items-center gap-1 rounded-full bg-amber-gradient text-primary-foreground text-[11px] font-semibold px-2.5 py-1 shadow-glow">
                    <Flame className="h-3 w-3" />
                    {d.badge}
                  </span>
                )}
              </div>
              <div className="p-4">
                <h3 className="font-display text-lg leading-tight truncate">{d.name}</h3>
                <p className="text-xs text-muted-foreground mt-0.5 truncate">{d.restaurant}</p>
                <div className="mt-3 flex items-center justify-between">
                  <span className="font-mono text-sm">{formatINR(d.price)}</span>
                  <span className="text-xs text-primary group-hover:translate-x-0.5 transition-transform duration-500">
                    Order →
                  </span>
                </div>
              </div>
            </Link>
          </motion.div>
        ))}
      </div>
    </section>
  );
}
