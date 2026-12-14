import { createFileRoute, Link } from "@tanstack/react-router";
import { restaurants } from "@/lib/data";
import { Star, Clock } from "lucide-react";

const URL = "https://yum-delivery-vue.lovable.app/blog/best-delivery-bangalore";

export const Route = createFileRoute("/blog/best-delivery-bangalore")({
  head: () => ({
    meta: [
      { title: "Best food delivery in Bangalore — 2026 guide · DoorDrop" },
      {
        name: "description",
        content:
          "The best restaurants for food delivery in Bangalore in 2026. Compare top-rated kitchens across Indiranagar, Koramangala, HSR, and Whitefield on DoorDrop.",
      },
      { property: "og:title", content: "Best food delivery in Bangalore — 2026 guide · DoorDrop" },
      {
        property: "og:description",
        content:
          "The best restaurants for food delivery in Bangalore in 2026. Compare top-rated kitchens on DoorDrop.",
      },
      { property: "og:type", content: "article" },
      { property: "og:url", content: URL },
    ],
    links: [{ rel: "canonical", href: URL }],
    scripts: [
      {
        type: "application/ld+json",
        children: JSON.stringify({
          "@context": "https://schema.org",
          "@type": "Article",
          headline: "Best food delivery in Bangalore — 2026 guide",
          author: { "@type": "Organization", name: "DoorDrop" },
          publisher: { "@type": "Organization", name: "DoorDrop" },
          url: URL,
        }),
      },
    ],
  }),
  component: BlogPost,
});

function BlogPost() {
  const top = [...restaurants].sort((a, b) => b.rating - a.rating).slice(0, 8);
  return (
    <article className="mx-auto max-w-3xl px-4 sm:px-6 py-12">
      <p className="text-xs uppercase tracking-widest text-primary font-mono">Bangalore guide</p>
      <h1 className="font-display text-4xl md:text-5xl mt-2">
        Best food delivery in Bangalore — 2026
      </h1>
      <p className="text-muted-foreground mt-4 text-lg">
        Bangalore's food scene is one of the deepest in India — biryani in Frazer Town, filter
        coffee on Brigade Road, ramen in Indiranagar, and everything between. We compared the
        top-rated kitchens for delivery across the city so you can order with confidence.
      </p>

      <h2 className="font-display text-2xl mt-10 mb-2">How we picked</h2>
      <p className="text-muted-foreground">
        Every restaurant on this list is available on DoorDrop and has a 4.5+ rating in our
        catalogue. Each one is listed for Indiranagar, Koramangala, HSR Layout, and Whitefield.
      </p>

      <h2 className="font-display text-2xl mt-10 mb-4">The best restaurants for delivery</h2>
      <ol className="space-y-4">
        {top.map((r, i) => (
          <li key={r.id} className="rounded-2xl bg-card border border-border p-5">
            <div className="flex items-start gap-4">
              <span className="font-display text-3xl text-primary w-8 shrink-0">{i + 1}</span>
              <div className="flex-1 min-w-0">
                <Link
                  to="/restaurant/$id"
                  params={{ id: r.id }}
                  className="font-display text-xl hover:text-primary transition"
                >
                  {r.name}
                </Link>
                <p className="text-xs text-muted-foreground mt-0.5">{r.cuisine.join(" · ")}</p>
                <p className="text-sm text-muted-foreground mt-2">{r.tagline}</p>
                <div className="mt-3 flex flex-wrap gap-3 text-xs">
                  <span className="inline-flex items-center gap-1 text-success">
                    <Star className="h-3 w-3 fill-current" /> {r.rating}
                  </span>
                  <span className="inline-flex items-center gap-1 text-muted-foreground">
                    <Clock className="h-3 w-3" /> {r.deliveryMins} min
                  </span>
                </div>
              </div>
            </div>
          </li>
        ))}
      </ol>

      <h2 className="font-display text-2xl mt-10 mb-2">Bangalore neighborhoods we cover</h2>
      <p className="text-muted-foreground">
        DoorDrop lists kitchens across central and south Bangalore — Indiranagar, Koramangala, HSR
        Layout, Jayanagar, BTM, MG Road, Whitefield, and Electronic City. Follow your order through
        its status updates, from kitchen confirmation to delivery.
      </p>

      <div className="mt-10 rounded-2xl bg-amber-gradient p-6 text-primary-foreground">
        <h3 className="font-display text-2xl">Hungry already?</h3>
        <p className="text-sm mt-1 opacity-90">
          Browse tonight's picks and order from a local kitchen.
        </p>
        <Link
          to="/"
          className="mt-4 inline-flex items-center justify-center rounded-full bg-background text-foreground font-semibold px-5 h-10 text-sm"
        >
          Browse restaurants →
        </Link>
      </div>
    </article>
  );
}
