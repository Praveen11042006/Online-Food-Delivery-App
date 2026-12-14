import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { AlertCircle, ArrowRight, CheckCircle2, Flame, Lock } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { describeAuthError, passwordProblem } from "@/lib/auth-validation";

export const Route = createFileRoute("/reset-password")({
  head: () => ({
    meta: [{ title: "Choose a new password — DoorDrop" }, { name: "robots", content: "noindex" }],
  }),
  component: ResetPasswordPage,
});

type State = "checking" | "ready" | "invalid" | "done";

function ResetPasswordPage() {
  const navigate = useNavigate();
  const [state, setState] = useState<State>("checking");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    // A failed/expired recovery link is reported in the URL fragment by Supabase.
    if (/#(?:.*&)?error=/.test(window.location.hash)) {
      setState("invalid");
      return;
    }

    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      if (cancelled) return;
      if (event === "PASSWORD_RECOVERY" && session) setState("ready");
    });

    // The recovery fragment is exchanged for a session on load; if that worked the
    // user is temporarily authenticated and may set a new password.
    supabase.auth
      .getSession()
      .then(({ data: { session } }) => {
        if (!cancelled)
          setState((current) => (current === "ready" ? current : session ? "ready" : "invalid"));
      })
      .catch(() => {
        if (!cancelled) setState("invalid");
      });

    return () => {
      cancelled = true;
      data.subscription.unsubscribe();
    };
  }, []);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);

    const problem = passwordProblem(password);
    if (problem) {
      setError(problem);
      return;
    }
    if (password !== confirm) {
      setError("Passwords do not match.");
      return;
    }

    setLoading(true);
    try {
      const { error: updateError } = await supabase.auth.updateUser({ password });
      if (updateError) {
        setError(describeAuthError(updateError.message, updateError.status));
      } else {
        setState("done");
        // The recovery session should not stay signed in after the password change.
        await supabase.auth.signOut();
      }
    } catch {
      setError("Network problem. Check your connection and try again.");
    } finally {
      setLoading(false);
    }
  };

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

        <h1 className="font-display text-3xl mt-6">Choose a new password</h1>

        {state === "checking" && (
          <p className="text-sm text-muted-foreground mt-2">Checking your reset link…</p>
        )}

        {state === "invalid" && (
          <>
            <p className="text-sm text-muted-foreground mt-2">
              This password reset link is invalid or has expired. Request a fresh one and open it
              from the newest email.
            </p>
            <Link
              to="/auth"
              className="mt-6 w-full h-11 rounded-xl bg-amber-gradient text-primary-foreground font-semibold shadow-glow inline-flex items-center justify-center gap-2"
            >
              Request a new link <ArrowRight className="h-4 w-4" />
            </Link>
          </>
        )}

        {state === "done" && (
          <>
            <div
              role="status"
              className="mt-5 flex items-start gap-2 rounded-xl border border-primary/40 bg-primary/10 p-3 text-sm text-foreground"
            >
              <CheckCircle2 className="h-4 w-4 mt-0.5 shrink-0 text-primary" aria-hidden />
              <span>Password updated. Sign in with your new password.</span>
            </div>
            <button
              onClick={() => navigate({ to: "/auth" })}
              className="mt-6 w-full h-11 rounded-xl bg-amber-gradient text-primary-foreground font-semibold shadow-glow inline-flex items-center justify-center gap-2"
            >
              Go to sign in <ArrowRight className="h-4 w-4" />
            </button>
          </>
        )}

        {state === "ready" && (
          <>
            <p className="text-sm text-muted-foreground mt-1">
              Pick a new password for your account.
            </p>
            {error && (
              <div
                role="alert"
                className="mt-5 flex items-start gap-2 rounded-xl border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive"
              >
                <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" aria-hidden />
                <span>{error}</span>
              </div>
            )}
            <form onSubmit={submit} className="mt-6 space-y-3" noValidate>
              <Field
                label="New password"
                placeholder="New password"
                type="password"
                autoComplete="new-password"
                value={password}
                onChange={setPassword}
              />
              <Field
                label="Confirm new password"
                placeholder="Confirm new password"
                type="password"
                autoComplete="new-password"
                value={confirm}
                onChange={setConfirm}
              />
              <p className="text-[11px] text-muted-foreground">
                Use at least 8 characters, including a letter and a number.
              </p>
              <button
                type="submit"
                disabled={loading}
                className="w-full h-11 rounded-xl bg-amber-gradient text-primary-foreground font-semibold shadow-glow inline-flex items-center justify-center gap-2 hover:scale-[1.02] active:scale-[0.98] transition disabled:opacity-70"
              >
                {loading ? "Updating…" : "Update password"}
              </button>
            </form>
          </>
        )}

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
  placeholder,
  label,
  value,
  onChange,
  type = "text",
  autoComplete,
}: {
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
      <span className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground">
        <Lock className="h-4 w-4" />
      </span>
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
