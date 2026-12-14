import { useState, useEffect, useCallback } from "react";
import { ArrowUp } from "lucide-react";

export function BackToTop() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const onScroll = () => {
      setVisible(window.scrollY > 400);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  const scrollToTop = useCallback(() => {
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, []);

  return (
    <button
      onClick={scrollToTop}
      aria-label="Back to top"
      className={`
        fixed bottom-8 right-8 z-50
        h-12 w-12 rounded-2xl
        bg-amber-gradient text-primary-foreground
        shadow-glow grid place-items-center
        transition-all duration-700 ease-[cubic-bezier(0.22,1,0.36,1)]
        hover:scale-110 hover:shadow-[0_0_32px_8px_oklch(0.78_0.16_70/0.35)]
        active:scale-95
        ${visible ? "translate-y-0 opacity-100" : "translate-y-12 opacity-0 pointer-events-none"}
      `}
    >
      <ArrowUp className="h-5 w-5" strokeWidth={2.5} />
    </button>
  );
}
