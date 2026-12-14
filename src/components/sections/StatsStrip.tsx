import { motion } from "framer-motion";
import { stats } from "@/lib/mock-extras";

export function StatsStrip() {
  return (
    <section className="mx-auto max-w-7xl px-4 sm:px-6 py-12">
      <div className="rounded-3xl border border-border glass p-8 md:p-10 grid grid-cols-2 md:grid-cols-4 gap-6">
        {stats.map((s, i) => (
          <motion.div
            key={s.label}
            initial={{ opacity: 0, y: 14 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.7, delay: i * 0.08, ease: [0.22, 1, 0.36, 1] }}
            className="text-center"
          >
            <p className="font-display text-4xl md:text-5xl text-amber-gradient">{s.value}</p>
            <p className="text-xs uppercase tracking-[0.16em] text-muted-foreground mt-2">{s.label}</p>
          </motion.div>
        ))}
      </div>
    </section>
  );
}