import { motion } from "framer-motion";
import { ChefHat, Bike, ArrowRight } from "lucide-react";

const cards = [
  {
    Icon: ChefHat,
    title: "Run a kitchen?",
    body: "Bring your restaurant to DoorDrop and manage incoming orders in your own restaurant console.",
    cta: "Partner with us",
  },
  {
    Icon: Bike,
    title: "Deliver with us",
    body: "Delivery opportunities are not open yet. The rider view in this demo shows sample data only.",
    cta: "Become a rider",
  },
];

export function PartnerCTA() {
  return (
    <section className="mx-auto max-w-7xl px-4 sm:px-6 py-12">
      <div className="grid md:grid-cols-2 gap-4">
        {cards.map((c, i) => (
          <motion.div
            key={c.title}
            initial={{ opacity: 0, y: 24 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, margin: "-50px" }}
            transition={{ duration: 0.8, delay: i * 0.1, ease: [0.22, 1, 0.36, 1] }}
            className="relative overflow-hidden rounded-3xl border border-border bg-card p-8 md:p-10 hover-lift group"
          >
            <div className="absolute -right-10 -top-10 h-40 w-40 rounded-full bg-amber-gradient opacity-10 blur-3xl group-hover:opacity-20 transition-opacity duration-700" />
            <div className="h-12 w-12 rounded-2xl bg-amber-gradient grid place-items-center shadow-glow">
              <c.Icon className="h-6 w-6 text-primary-foreground" strokeWidth={2.2} />
            </div>
            <h3 className="font-display text-2xl mt-5">{c.title}</h3>
            <p className="text-sm text-muted-foreground mt-2 max-w-md">{c.body}</p>
            <button className="mt-6 inline-flex items-center gap-2 rounded-full border border-border bg-background/60 px-4 py-2 text-sm font-medium hover:border-primary/50 hover:shadow-glow transition-all duration-500">
              {c.cta}
              <ArrowRight className="h-4 w-4 group-hover:translate-x-0.5 transition-transform duration-500" />
            </button>
          </motion.div>
        ))}
      </div>
    </section>
  );
}
