import { Moon, Sun } from "lucide-react";
import { useEffect, useState } from "react";
import { useUI } from "@/stores/ui-store";

export function ThemeToggle() {
  const theme = useUI((s) => s.theme);
  const toggle = useUI((s) => s.toggleTheme);
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  const isLight = mounted && theme === "light";
  return (
    <button
      onClick={toggle}
      aria-label={isLight ? "Switch to dark theme" : "Switch to light theme"}
      className="relative inline-flex h-10 w-10 items-center justify-center rounded-full border border-border bg-card/60 text-foreground hover:border-primary/50 hover:shadow-glow transition-all duration-500"
    >
      <Sun
        className={`h-4 w-4 transition-all duration-500 ${isLight ? "rotate-0 scale-100 opacity-100" : "-rotate-90 scale-0 opacity-0"}`}
      />
      <Moon
        className={`absolute h-4 w-4 transition-all duration-500 ${isLight ? "rotate-90 scale-0 opacity-0" : "rotate-0 scale-100 opacity-100"}`}
      />
    </button>
  );
}