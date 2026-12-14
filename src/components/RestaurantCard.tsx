import { Link } from "@tanstack/react-router";
import { motion } from "framer-motion";
import { Star, Clock } from "lucide-react";
import type { Restaurant } from "@/lib/data";
import { formatINR } from "@/lib/cart-store";

export function RestaurantCard({ r, i }: { r: Restaurant; i: number }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 24 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: "-50px" }}
      transition={{ duration: 0.9, delay: (i % 6) * 0.1, ease: [0.22, 1, 0.36, 1] }}
    >
      <Link
        to="/restaurant/$id"
        params={{ id: r.id }}
        className="group card-sheen hover-lift block overflow-hidden rounded-2xl bg-card border border-border hover:border-primary/50"
      >
        <div className="relative aspect-[5/4] overflow-hidden">
          <img
            src={r.image}
            alt={r.name}
            loading="lazy"
            className="h-full w-full object-cover transition-transform duration-[2200ms] ease-out group-hover:scale-[1.15] group-hover:rotate-[0.5deg]"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/10 to-transparent" />
          <div className="absolute inset-0 opacity-0 group-hover:opacity-100 transition-opacity duration-900 bg-gradient-to-t from-primary/30 via-transparent to-transparent" />
          {r.offer && (
            <span className="absolute top-3 left-3 rounded-full bg-amber-gradient text-primary-foreground text-[11px] font-semibold px-2.5 py-1 shadow-glow animate-glow">
              {r.offer}
            </span>
          )}
          <div className="absolute bottom-3 left-3 right-3 flex items-center justify-between">
            <div className="inline-flex items-center gap-1 rounded-full bg-success/90 text-white text-xs font-semibold px-2 py-0.5">
              <Star className="h-3 w-3 fill-white" />
              {r.rating}
            </div>
            <div className="inline-flex items-center gap-1 rounded-full glass text-xs font-medium px-2 py-0.5">
              <Clock className="h-3 w-3" />
              {r.deliveryMins} min
            </div>
          </div>
        </div>
        <div className="p-4">
          <h3 className="font-display text-xl leading-tight truncate group-hover:text-amber-gradient transition-colors">
            {r.name}
          </h3>
          <p className="text-xs text-muted-foreground mt-0.5">{r.cuisine.join(" • ")}</p>
          <div className="mt-3 flex items-center justify-between text-xs">
            <span className="text-muted-foreground italic">{r.tagline}</span>
            <span className="font-mono text-foreground">{formatINR(r.priceForTwo)} for two</span>
          </div>
        </div>
      </Link>
    </motion.div>
  );
}