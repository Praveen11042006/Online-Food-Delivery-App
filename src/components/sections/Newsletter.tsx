import { motion } from "framer-motion";
import { Mail, Sparkles } from "lucide-react";
import { useState } from "react";

export function Newsletter() {
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.includes("@")) return;
    setSent(true);
    setTimeout(() => setSent(false), 4000);
    setEmail("");
  };

  return (
    <section className="mx-auto max-w-7xl px-4 sm:px-6 py-16">
      <motion.div
        initial={{ opacity: 0, y: 24 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={{ once: true, margin: "-60px" }}
        transition={{ duration: 0.9, ease: [0.22, 1, 0.36, 1] }}
        className="relative overflow-hidden rounded-3xl border border-border bg-card p-8 md:p-12"
      >
        <div className="absolute -right-20 -top-20 h-64 w-64 rounded-full bg-amber-gradient opacity-15 blur-3xl animate-blob" />
        <div className="absolute -left-20 -bottom-20 h-64 w-64 rounded-full bg-amber-gradient opacity-10 blur-3xl animate-blob animation-delay-2" />
        <div className="relative grid md:grid-cols-2 gap-8 items-center">
          <div>
            <span className="inline-flex items-center gap-2 rounded-full glass border border-border px-3 py-1 text-xs text-muted-foreground">
              <Sparkles className="h-3.5 w-3.5 text-primary" /> Weekly drop
            </span>
            <h2 className="font-display text-3xl md:text-4xl mt-4 leading-tight">
              The best cravings, <span className="text-amber-gradient italic">in your inbox</span>.
            </h2>
            <p className="text-sm text-muted-foreground mt-3 max-w-md">
              New restaurants, secret menus, and codes you won't see anywhere else. One email a week. Unsubscribe anytime.
            </p>
          </div>
          <form onSubmit={submit} className="flex flex-col sm:flex-row items-stretch gap-2">
            <label className="flex-1 flex items-center gap-2 rounded-full bg-background border border-border pl-4 pr-1 focus-within:border-primary/50 transition">
              <Mail className="h-4 w-4 text-muted-foreground shrink-0" />
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@yourdomain.com"
                className="flex-1 bg-transparent outline-none text-sm h-11 placeholder:text-muted-foreground"
                aria-label="Email address"
              />
            </label>
            <button
              type="submit"
              className="rounded-full bg-amber-gradient text-primary-foreground text-sm font-semibold h-11 px-6 hover:scale-[1.03] active:scale-95 transition-transform shadow-glow"
            >
              {sent ? "You're in!" : "Subscribe"}
            </button>
          </form>
        </div>
      </motion.div>
    </section>
  );
}