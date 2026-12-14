import { motion } from "framer-motion";
import { fadeUp } from "@/lib/motion-presets";

export function SectionHeader({
  eyebrow,
  title,
  subtitle,
  action,
}: {
  eyebrow?: string;
  title: string;
  subtitle?: string;
  action?: React.ReactNode;
}) {
  return (
    <motion.div
      variants={fadeUp}
      initial="hidden"
      whileInView="show"
      viewport={{ once: true, margin: "-80px" }}
      className="flex items-end justify-between gap-4 mb-6"
    >
      <div>
        {eyebrow && (
          <p className="text-xs font-mono uppercase tracking-[0.18em] text-primary mb-2">{eyebrow}</p>
        )}
        <h2 className="font-display text-3xl md:text-4xl leading-tight">{title}</h2>
        {subtitle && <p className="text-sm text-muted-foreground mt-1.5 max-w-xl">{subtitle}</p>}
      </div>
      {action}
    </motion.div>
  );
}