import { motion } from "framer-motion";
import { Copy, Check, Ticket } from "lucide-react";
import { useState } from "react";
import { offers } from "@/lib/mock-extras";
import { SectionHeader } from "./SectionHeader";

export function OffersStrip() {
  const [copied, setCopied] = useState<string | null>(null);
  const copy = (code: string) => {
    navigator.clipboard?.writeText(code).catch(() => {});
    setCopied(code);
    setTimeout(() => setCopied((c) => (c === code ? null : c)), 1500);
  };

  return (
    <section className="mx-auto max-w-7xl px-4 sm:px-6 py-12">
      <SectionHeader eyebrow="Today's offers" title="Save more on every craving" />
      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {offers.map((o, i) => (
          <motion.button
            key={o.id}
            onClick={() => copy(o.code)}
            initial={{ opacity: 0, y: 24 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, margin: "-40px" }}
            transition={{ duration: 0.7, delay: i * 0.06, ease: [0.22, 1, 0.36, 1] }}
            className={`relative text-left rounded-2xl border border-border bg-gradient-to-br ${o.tint} p-5 overflow-hidden card-sheen hover-lift`}
          >
            <Ticket className="absolute right-3 top-3 h-10 w-10 text-foreground/10 rotate-12" />
            <p className="text-[11px] font-mono uppercase tracking-[0.16em] text-foreground/70">Use code</p>
            <p className="font-display text-2xl mt-1.5">{o.title}</p>
            <p className="text-xs text-foreground/70 mt-1">{o.subtitle}</p>
            <div className="mt-4 inline-flex items-center gap-2 rounded-full bg-background/60 backdrop-blur px-3 py-1.5 border border-border">
              <span className="font-mono text-xs">{o.code}</span>
              {copied === o.code ? (
                <Check className="h-3.5 w-3.5 text-emerald-400" />
              ) : (
                <Copy className="h-3.5 w-3.5 text-muted-foreground" />
              )}
            </div>
          </motion.button>
        ))}
      </div>
    </section>
  );
}