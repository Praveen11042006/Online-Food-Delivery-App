/**
 * Pure authentication helpers.
 *
 * Kept free of React, Supabase and DOM access so the rules can be unit tested and
 * reused on both the client and the server.
 */

export const MIN_PASSWORD_LENGTH = 8;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function normalizeEmail(value: string): string {
  return value.trim().toLowerCase();
}

export function validateEmail(value: string): string | null {
  const email = normalizeEmail(value);
  if (!email) return "Enter your email address.";
  if (email.length > 254) return "That email address is too long.";
  if (!EMAIL_RE.test(email)) return "Enter a valid email address, like you@example.com.";
  return null;
}

/** Returns a human readable problem, or null when the password is acceptable. */
export function passwordProblem(value: string): string | null {
  if (!value) return "Choose a password.";
  if (value.length < MIN_PASSWORD_LENGTH) {
    return `Use at least ${MIN_PASSWORD_LENGTH} characters.`;
  }
  if (value.length > 72) {
    // bcrypt (used by Supabase Auth) only reads the first 72 bytes.
    return "Use 72 characters or fewer.";
  }
  if (!/[A-Za-z]/.test(value)) return "Include at least one letter.";
  if (!/[0-9]/.test(value)) return "Include at least one number.";
  return null;
}

export type SignUpInput = {
  name: string;
  email: string;
  password: string;
  confirm: string;
};

export function validateSignUp(input: SignUpInput): string | null {
  if (!input.name.trim()) return "Enter your full name.";
  if (input.name.trim().length > 80) return "That name is too long.";
  const email = validateEmail(input.email);
  if (email) return email;
  const password = passwordProblem(input.password);
  if (password) return password;
  if (input.password !== input.confirm) return "Passwords do not match.";
  return null;
}

/**
 * Only ever returns an internal application path, so a crafted `?redirect=` value
 * cannot turn sign-in into an open redirect.
 */
export function safeRedirectPath(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const value = raw.trim();
  if (!value || value.length > 512) return null;
  if (!value.startsWith("/")) return null;
  // Protocol-relative ("//evil.com"), backslash tricks and absolute URLs are rejected.
  if (value.startsWith("//") || value.startsWith("/\\")) return null;
  if (value.includes("://") || value.includes("\\")) return null;
  // Control characters are never part of a valid in-app path.
  for (const character of value) {
    const code = character.codePointAt(0) ?? 0;
    if (code < 0x20 || code === 0x7f) return null;
  }
  return value;
}

const DEVICE_ONLY_MESSAGES = [
  { match: /invalid login credentials/i, message: "Email or password is incorrect." },
  { match: /email not confirmed/i, message: "Confirm your email address before signing in." },
  {
    match: /user already registered|already been registered/i,
    message: "An account with this email already exists. Sign in instead.",
  },
  {
    match: /password should be at least/i,
    message: `Use at least ${MIN_PASSWORD_LENGTH} characters.`,
  },
  { match: /unable to validate email|invalid format/i, message: "Enter a valid email address." },
  {
    // Supabase returns `email_address_invalid` for a domain that cannot receive
    // mail. Without this, the customer only sees a generic failure sentence.
    match: /email_address_invalid|email address .{0,160}?is invalid/i,
    message: "Enter a valid email address that can receive mail.",
  },
  {
    match: /only request this after|too many requests|rate limit/i,
    message: "Too many attempts. Wait a moment and try again.",
  },
  {
    match: /signups not allowed|signup is disabled/i,
    message: "New sign-ups are disabled for this project.",
  },
  {
    match: /failed to fetch|networkerror|network request failed/i,
    message: "Network problem. Check your connection and try again.",
  },
];

/**
 * Maps a Supabase error to a short, user-facing sentence. Never returns the raw
 * provider payload, which can leak provider details into the UI.
 */
export function describeAuthError(message: string | undefined | null, status?: number): string {
  if (status === 429) return "Too many attempts. Wait a moment and try again.";
  const raw = (message ?? "").trim();
  if (!raw) return "Something went wrong. Please try again.";
  const known = DEVICE_ONLY_MESSAGES.find((entry) => entry.match.test(raw));
  if (known) return known.message;
  return "We could not complete that request. Please try again.";
}
