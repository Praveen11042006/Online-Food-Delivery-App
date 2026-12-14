import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Flame,
  Lock,
  Mail,
  User as UserIcon,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/stores/auth-store";
import {
  describeAuthError,
  normalizeEmail,
  passwordProblem,
  safeRedirectPath,
  validateEmail,
  validateSignUp,
} from "@/lib/auth-validation";

type Mode = "signin" | "signup" | "forgot";

export const Route = createFileRoute("/auth")({
  head: () => ({
    meta: [
      { title: "Sign in — DoorDrop" },
      { name: "description", content: "Sign in or create an account on DoorDrop." },
    ],
  }),
  validateSearch: (raw: Record<string, unknown>) => {
    const redirect = safeRedirectPath(raw.redirect);
    return redirect ? { redirect } : {};
  },
  component: AuthPage,
});

function AuthPage() {
  const { redirect } = Route.useSearch();
  const status = useAuth((state) => state.status);
  const navigate = useNavigate();

  const [mode, setMode] = useState<Mode>("signin");
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  // Already signed in (including a restored session): honour a safe internal return
  // path, otherwise go to the account page.
  useEffect(() => {
    if (status !== "authenticated") return;
    if (redirect) window.location.replace(redirect);
    else navigate({ to: "/profile" });
  }, [status, redirect, navigate]);

  const switchMode = (next: Mode) => {
    setMode(next);
    setError(null);
    setInfo(null);
    setPassword("");
    setConfirm("");
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    setInfo(null);

    const emailValue = normalizeEmail(email);

    if (mode === "forgot") {
      const emailIssue = validateEmail(emailValue);
      if (emailIssue) {
        setError(emailIssue);
        return;
      }
      setLoading(true);
      try {
        const { error: resetError } = await supabase.auth.resetPasswordForEmail(emailValue, {
          redirectTo: `${window.location.origin}/reset-password`,
        });
        if (resetError) setError(describeAuthError(resetError.message, resetError.status));
        else
          setInfo(
            "If an account exists for that address, a password reset link is on its way. Check your inbox and spam folder.",
          );
      } catch {
        setError("Network problem. Check your connection and try again.");
      } finally {
        setLoading(false);
      }
      return;
    }

    if (mode === "signup") {
      const problem = validateSignUp({ name, email: emailValue, password, confirm });
      if (problem) {
        setError(problem);
        return;
      }
      setLoading(true);
      try {
        // Only a non-privileged display name goes into user metadata. Roles are
        // never accepted from this form; they can only be set server-side.
        const { data, error: signUpError } = await supabase.auth.signUp({
          email: emailValue,
          password,
          options: { data: { full_name: name.trim() } },
        });
        if (signUpError) {
          setError(describeAuthError(signUpError.message, signUpError.status));
        } else if (data.session) {
          if (redirect) window.location.replace(redirect);
          else navigate({ to: "/profile" });
        } else {
          setInfo(
            "Account created. Confirm your email address from the message we sent, then sign in.",
          );
          switchMode("signin");
          setEmail(emailValue);
        }
      } catch {
        setError("Network problem. Check your connection and try again.");
      } finally {
        setLoading(false);
      }
      return;
    }

    // signin
    const emailIssue = validateEmail(emailValue);
    if (emailIssue) {
      setError(emailIssue);
      return;
    }
    if (!password) {
      setError("Enter your password.");
      return;
    }
    setLoading(true);
    try {
      const { error: signInError } = await supabase.auth.signInWithPassword({
        email: emailValue,
        password,
      });
      if (signInError) {
        // Never echo raw provider text; map it to a safe sentence.
        setError(describeAuthError(signInError.message, signInError.status));
      } else if (redirect) {
        window.location.replace(redirect);
      } else {
        navigate({ to: "/profile" });
      }
    } catch {
      setError("Network problem. Check your connection and try again.");
    } finally {
      setLoading(false);
    }
  };

  const heading =
    mode === "signin"
      ? "Welcome back"
      : mode === "signup"
        ? "Create your account"
        : "Reset your password";
  const subheading =
    mode === "signin"
      ? "Sign in to track orders and save favorites."
      : mode === "signup"
        ? "Just a few details to get you started."
        : "We'll email you a secure link to choose a new password.";

  return (
    <div className="min-h-[80vh] grid place-items-center px-4 py-12">
      <motion.div
        initial={{ opacity: 0, y: 14 }}
        animate={{ opacity: 1, y: 0 }}
        className="w-full max-w-md rounded-3xl bg-card border border-border p-8 shadow-card"
      >
        <div className="flex items-center gap-2">
          <div className="h-10 w-10 rounded-xl bg-amber-gradient grid place-items-center shadow-glow">
            <Flame className="h-5 w-5 text-primary-foreground" strokeWidth={2.5} />
          </div>
          <span className="font-display text-2xl">DoorDrop</span>
        </div>
        <h1 className="font-display text-3xl mt-6">{heading}</h1>
        <p className="text-sm text-muted-foreground mt-1">{subheading}</p>

        {error && (
          <div
            role="alert"
            className="mt-5 flex items-start gap-2 rounded-xl border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive"
          >
            <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" aria-hidden />
            <span>{error}</span>
          </div>
        )}
        {info && (
          <div
            role="status"
            className="mt-5 flex items-start gap-2 rounded-xl border border-primary/40 bg-primary/10 p-3 text-sm text-foreground"
          >
            <CheckCircle2 className="h-4 w-4 mt-0.5 shrink-0 text-primary" aria-hidden />
            <span>{info}</span>
          </div>
        )}

        <form onSubmit={submit} className="mt-6 space-y-3" noValidate>
          {mode === "signup" && (
            <Field
              icon={<UserIcon className="h-4 w-4" />}
              label="Full name"
              placeholder="Full name"
              autoComplete="name"
              value={name}
              onChange={setName}
            />
          )}
          <Field
            icon={<Mail className="h-4 w-4" />}
            label="Email address"
            placeholder="Email address"
            type="email"
            autoComplete="email"
            value={email}
            onChange={setEmail}
          />
          {mode !== "forgot" && (
            <Field
              icon={<Lock className="h-4 w-4" />}
              label="Password"
              placeholder="Password"
              type="password"
              autoComplete={mode === "signup" ? "new-password" : "current-password"}
              value={password}
              onChange={setPassword}
            />
          )}
          {mode === "signup" && (
            <Field
              icon={<Lock className="h-4 w-4" />}
              label="Confirm password"
              placeholder="Confirm password"
              type="password"
              autoComplete="new-password"
              value={confirm}
              onChange={setConfirm}
            />
          )}
          {mode === "signup" && (
            <p className="text-[11px] text-muted-foreground">
              Use at least 8 characters, including a letter and a number.
            </p>
          )}
          <button
            type="submit"
            disabled={loading}
            className="w-full h-11 rounded-xl bg-amber-gradient text-primary-foreground font-semibold shadow-glow inline-flex items-center justify-center gap-2 hover:scale-[1.02] active:scale-[0.98] transition disabled:opacity-70"
          >
            {loading
              ? mode === "forgot"
                ? "Sending…"
                : "One sec…"
              : mode === "signin"
                ? "Sign in"
                : mode === "signup"
                  ? "Create account"
                  : "Send reset link"}
            {!loading && mode !== "forgot" && <ArrowRight className="h-4 w-4" />}
          </button>
        </form>

        {mode === "signin" && (
          <p className="text-sm text-center text-muted-foreground mt-4">
            <button
              onClick={() => switchMode("forgot")}
              className="text-primary font-semibold hover:underline"
            >
              Forgot your password?
            </button>
          </p>
        )}

        <div className="my-6 flex items-center gap-3 text-[10px] font-mono uppercase tracking-widest text-muted-foreground">
          <div className="h-px flex-1 bg-border" />
          or continue with
          <div className="h-px flex-1 bg-border" />
        </div>

        {/* Not configured for this Supabase project yet. Visible but disabled so
            nobody is shown a fake sign-in success. */}
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            disabled
            aria-disabled="true"
            title="Google sign-in is not configured for this project yet."
            className="h-10 rounded-xl border border-border bg-card text-sm text-muted-foreground opacity-60 cursor-not-allowed"
          >
            Google
          </button>
          <button
            type="button"
            disabled
            aria-disabled="true"
            title="Apple sign-in is not configured for this project yet."
            className="h-10 rounded-xl border border-border bg-card text-sm text-muted-foreground opacity-60 cursor-not-allowed"
          >
            Apple
          </button>
        </div>
        <p className="text-[11px] text-center text-muted-foreground mt-2">
          Google and Apple sign-in are not configured for this project yet.
        </p>

        <p className="text-sm text-center text-muted-foreground mt-6">
          {mode === "signin"
            ? "New here?"
            : mode === "signup"
              ? "Already have an account?"
              : "Remembered it?"}{" "}
          <button
            onClick={() => switchMode(mode === "signin" ? "signup" : "signin")}
            className="text-primary font-semibold hover:underline"
          >
            {mode === "signin" ? "Create account" : "Sign in"}
          </button>
        </p>

        <p className="text-[11px] text-center text-muted-foreground mt-4">
          <Link to="/" className="hover:text-foreground">
            ← Back home
          </Link>
        </p>
      </motion.div>
    </div>
  );
}

function Field({
  icon,
  placeholder,
  label,
  value,
  onChange,
  type = "text",
  autoComplete,
}: {
  icon: React.ReactNode;
  placeholder: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  type?: string;
  autoComplete?: string;
}) {
  return (
    <label className="relative block">
      <span className="sr-only">{label}</span>
      <span className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground">{icon}</span>
      <input
        type={type}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        autoComplete={autoComplete}
        className="w-full h-11 pl-10 pr-3 rounded-xl bg-secondary border border-border text-sm outline-none focus:border-primary/50"
      />
    </label>
  );
}
