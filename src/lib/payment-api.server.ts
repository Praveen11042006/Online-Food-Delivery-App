/**
 * Server-only Razorpay payment service (Phase G4).
 *
 * This module owns every privileged step of the online payment flow:
 *  - reading the server-only Razorpay secrets;
 *  - calling the Razorpay Orders/Payments REST API;
 *  - calling the five service-role payment RPCs;
 *  - mapping the result to a safe browser payload or a safe error code.
 *
 * It is named `*.server.ts`, so TanStack Start strips it from the browser bundle.
 * No secret is ever returned to the caller and no raw provider payload is logged.
 *
 * The database is the source of truth for money: amounts come from
 * `payment_attempts.amount_paise` (derived from `orders.total` by the RPC), never
 * from a request body.
 */
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { authorizeRequest } from "@/lib/authz.server";
import { ROLES } from "@/lib/roles";
import { createRateLimiter } from "@/lib/sitemap-alert";
import {
  MAX_PAYMENT_BODY_BYTES,
  MAX_WEBHOOK_BODY_BYTES,
  RAZORPAY_ORDER_PATTERN,
  RAZORPAY_PAYMENT_PATTERN,
  paymentErrorBody,
  paymentErrorCodeFromMessage,
  paymentErrorHttpStatus,
  verifyCheckoutSignature,
} from "@/lib/payment-core";

const RAZORPAY_API_BASE = "https://api.razorpay.com/v1";
/** Razorpay calls are given up after this long; the caller then answers retryably. */
const PROVIDER_TIMEOUT_MS = 8_000;

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

export type PaymentConfig = { keyId: string; keySecret: string; webhookSecret: string };

type ConfigResult =
  | { ok: true; config: PaymentConfig }
  | { ok: false; missing: string[] };

/** Checkout needs the key pair; the webhook secret is not needed to create an order. */
function readConfig(): ConfigResult {
  const keyId = process.env.RAZORPAY_KEY_ID?.trim() ?? "";
  const keySecret = process.env.RAZORPAY_KEY_SECRET?.trim() ?? "";
  const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET?.trim() ?? "";

  const missing: string[] = [];
  if (!keyId) missing.push("RAZORPAY_KEY_ID");
  if (!keySecret) missing.push("RAZORPAY_KEY_SECRET");

  if (missing.length > 0) return { ok: false, missing };
  return { ok: true, config: { keyId, keySecret, webhookSecret } };
}

export const readPaymentConfig = readConfig;

/**
 * Webhook verification needs the webhook secret only. A missing checkout key pair
 * must not stop payment notifications from being applied.
 */
export function readWebhookConfig(): ConfigResult {
  const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET?.trim() ?? "";
  if (!webhookSecret) return { ok: false, missing: ["RAZORPAY_WEBHOOK_SECRET"] };

  return {
    ok: true,
    config: {
      keyId: process.env.RAZORPAY_KEY_ID?.trim() ?? "",
      keySecret: process.env.RAZORPAY_KEY_SECRET?.trim() ?? "",
      webhookSecret,
    },
  };
}

// ---------------------------------------------------------------------------
// HTTP helpers
// ---------------------------------------------------------------------------

export function paymentJson(body: unknown, status = 200): Response {
  return Response.json(body, {
    status,
    headers: {
      "cache-control": "no-store",
      "content-type": "application/json; charset=utf-8",
      "x-content-type-options": "nosniff",
    },
  });
}

export function paymentFailure(code: string, status?: number): Response {
  return paymentJson(paymentErrorBody(code), status ?? paymentErrorHttpStatus(code));
}

export function methodNotAllowed(allow: string): Response {
  return new Response(JSON.stringify(paymentErrorBody("INVALID_REQUEST")), {
    status: 405,
    headers: { allow, "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}

/**
 * Same-origin only. Browsers always send `Origin` on a cross-site POST, so a value
 * outside the deployment origin is refused. `APP_ORIGIN` may add extra origins as a
 * comma-separated list. Server-to-server callers (webhooks) send no `Origin`.
 */
export function checkOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return true;
  const allowed = new Set<string>([new URL(request.url).origin]);
  for (const part of (process.env.APP_ORIGIN ?? "").split(",")) {
    const value = part.trim().replace(/\/$/, "");
    if (value) allowed.add(value);
  }
  return allowed.has(origin);
}

export function isJsonRequest(request: Request): boolean {
  return (request.headers.get("content-type") ?? "").toLowerCase().includes("application/json");
}

type BodyResult = { ok: true; value: unknown } | { ok: false; response: Response };

export async function readJsonBody(request: Request): Promise<BodyResult> {
  const declared = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(declared) && declared > MAX_PAYMENT_BODY_BYTES) {
    return { ok: false, response: paymentFailure("INVALID_REQUEST", 413) };
  }
  let text: string;
  try {
    text = await request.text();
  } catch {
    return { ok: false, response: paymentFailure("INVALID_REQUEST") };
  }
  if (text.length > MAX_PAYMENT_BODY_BYTES) {
    return { ok: false, response: paymentFailure("INVALID_REQUEST", 413) };
  }
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch {
    return { ok: false, response: paymentFailure("INVALID_REQUEST") };
  }
}

type RawBodyResult = { ok: true; text: string } | { ok: false; response: Response };

/** The webhook must hash the exact bytes it verifies, so the body is never re-parsed. */
export async function readRawWebhookBody(request: Request): Promise<RawBodyResult> {
  const declared = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(declared) && declared > MAX_WEBHOOK_BODY_BYTES) {
    return { ok: false, response: paymentFailure("WEBHOOK_REJECTED", 413) };
  }
  try {
    const text = await request.text();
    if (text.length > MAX_WEBHOOK_BODY_BYTES) {
      return { ok: false, response: paymentFailure("WEBHOOK_REJECTED", 413) };
    }
    return { ok: true, text };
  } catch {
    return { ok: false, response: paymentFailure("WEBHOOK_REJECTED") };
  }
}

type CallerResult = { ok: true; userId: string } | { ok: false; response: Response };

/** Verifies the Supabase session; the user id is taken from the signed claims only. */
export async function authenticateCaller(request: Request): Promise<CallerResult> {
  const auth = await authorizeRequest(request.headers.get("authorization"), ROLES);
  if (auth.ok) return { ok: true, userId: auth.caller.userId };

  if (auth.status === 503) return { ok: false, response: paymentFailure("PAYMENT_NOT_CONFIGURED", 503) };
  if (auth.status === 403) return { ok: false, response: paymentFailure("FORBIDDEN", 403) };
  return { ok: false, response: paymentFailure("AUTH_REQUIRED", 401) };
}

export const createPaymentLimiter = createRateLimiter({ max: 10, windowMs: 60_000 });
export const verifyPaymentLimiter = createRateLimiter({ max: 20, windowMs: 60_000 });
export const failPaymentLimiter = createRateLimiter({ max: 10, windowMs: 60_000 });

export function rateLimitResponse(
  limit: { allowed: boolean; retryAfterMs: number },
): Response | null {
  if (limit.allowed) return null;
  const response = paymentFailure("RATE_LIMITED", 429);
  response.headers.set("retry-after", String(Math.max(1, Math.ceil(limit.retryAfterMs / 1000))));
  return response;
}

// ---------------------------------------------------------------------------
// Razorpay REST
// ---------------------------------------------------------------------------

type ProviderResult<T> = { ok: true; data: T } | { ok: false; status: number };

function basicAuth(config: PaymentConfig): string {
  // Buffer-free so the same code runs in the Worker, Bun and Node.
  return `Basic ${btoa(`${config.keyId}:${config.keySecret}`)}`;
}

async function razorpayRequest<T>(
  path: string,
  config: PaymentConfig,
  init?: { method?: string; body?: unknown },
): Promise<ProviderResult<T>> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PROVIDER_TIMEOUT_MS);
  try {
    const response = await fetch(`${RAZORPAY_API_BASE}${path}`, {
      method: init?.method ?? "GET",
      headers: {
        authorization: basicAuth(config),
        "content-type": "application/json",
        accept: "application/json",
      },
      body: init?.body === undefined ? undefined : JSON.stringify(init.body),
      signal: controller.signal,
    });
    if (!response.ok) return { ok: false, status: response.status };
    return { ok: true, data: (await response.json()) as T };
  } catch {
    // Timeout, DNS problem or a dropped connection: the order may still exist.
    return { ok: false, status: 0 };
  } finally {
    clearTimeout(timer);
  }
}

async function findProviderOrderByReceipt(
  config: PaymentConfig,
  receipt: string,
): Promise<string | null> {
  const result = await razorpayRequest<{ items?: { id?: unknown }[] }>(
    `/orders?receipt=${encodeURIComponent(receipt)}&count=1`,
    config,
  );
  if (!result.ok) return null;
  const id = result.data.items?.[0]?.id;
  return typeof id === "string" && RAZORPAY_ORDER_PATTERN.test(id) ? id : null;
}

export type ProviderOrder =
  | { ok: true; providerOrderId: string; recovered: boolean }
  | { ok: false };

/**
 * Creates the provider order exactly once per attempt. The receipt is the
 * idempotency key, so a crash between "provider created" and "database attached"
 * is repaired by looking the receipt up instead of creating a second order.
 */
async function ensureProviderOrder(
  config: PaymentConfig,
  input: { receipt: string; amountPaise: number; currency: string; attemptId: string },
): Promise<ProviderOrder> {
  const existing = await findProviderOrderByReceipt(config, input.receipt);
  if (existing) return { ok: true, providerOrderId: existing, recovered: true };

  const created = await razorpayRequest<{ id?: unknown }>("/orders", config, {
    method: "POST",
    body: {
      amount: input.amountPaise,
      currency: input.currency,
      receipt: input.receipt,
      // Auto-capture: the intent recorded in G1. The attempt is still marked PAID
      // only after a verified signature or a verified webhook.
      payment_capture: 1,
      notes: { attempt_id: input.attemptId, source: "doordrop" },
    },
  });

  const id = created.ok && typeof created.data.id === "string" ? created.data.id : null;
  if (id && RAZORPAY_ORDER_PATTERN.test(id)) {
    return { ok: true, providerOrderId: id, recovered: false };
  }

  // An uncertain response (timeout, 5xx) may still have created the order.
  const recovered = await findProviderOrderByReceipt(config, input.receipt);
  if (recovered) return { ok: true, providerOrderId: recovered, recovered: true };

  return { ok: false };
}

export type ProviderPaymentEvidence = {
  providerOrderId: string | null;
  amountPaise: number | null;
  currency: string | null;
  status: string | null;
};

/** Reads the payment from Razorpay. `null` means "could not read", not "not paid". */
async function readProviderPayment(
  config: PaymentConfig,
  providerPaymentId: string,
): Promise<ProviderPaymentEvidence | null> {
  if (!RAZORPAY_PAYMENT_PATTERN.test(providerPaymentId)) return null;
  const result = await razorpayRequest<Record<string, unknown>>(
    `/payments/${encodeURIComponent(providerPaymentId)}`,
    config,
  );
  if (!result.ok) return null;
  const body = result.data;
  return {
    providerOrderId: typeof body.order_id === "string" ? body.order_id : null,
    amountPaise: typeof body.amount === "number" ? Math.trunc(body.amount) : null,
    currency: typeof body.currency === "string" ? body.currency : null,
    status: typeof body.status === "string" ? body.status : null,
  };
}

// ---------------------------------------------------------------------------
// Database access (untyped until G3 regenerates the Supabase types)
// ---------------------------------------------------------------------------

type DbRow = Record<string, unknown>;

type DbQuery = {
  select(columns?: string): DbQuery;
  eq(column: string, value: unknown): DbQuery;
  maybeSingle(): Promise<{ data: DbRow | null; error: { message: string } | null }>;
};

const db = supabaseAdmin as unknown as { from(table: string): DbQuery };

type RpcCall = (
  name: string,
  args: Record<string, unknown>,
) => Promise<{ data: unknown; error: { message: string } | null }>;

type RpcResult<T> = { ok: true; row: T } | { ok: false; error: string };

async function callPaymentRpc<T>(name: string, args: Record<string, unknown>): Promise<RpcResult<T>> {
  // Resolved per call: touching the admin proxy at import time would throw before
  // the route can answer with a safe 503 when the service key is absent.
  const rpc = (supabaseAdmin as unknown as { rpc: RpcCall }).rpc.bind(supabaseAdmin);
  const { data, error } = await rpc(name, args);
  if (error) return { ok: false, error: error.message };
  const rows = Array.isArray(data) ? data : data === null ? [] : [data];
  const row = rows[0];
  if (!row || typeof row !== "object") return { ok: false, error: `${name}: empty result` };
  return { ok: true, row: row as T };
}

export type PaymentOrderRow = {
  id: string;
  orderNumber: string;
  customerId: string;
  paymentMethod: string;
  paymentStatus: string;
  status: string;
  total: number;
};

const asString = (value: unknown): string => (typeof value === "string" ? value : "");

export async function readOrderForPayment(orderId: string): Promise<PaymentOrderRow | null> {
  const { data, error } = await db
    .from("orders")
    .select("id, order_number, customer_id, payment_method, payment_status, status, total")
    .eq("id", orderId)
    .maybeSingle();
  if (error || !data) return null;
  return {
    id: asString(data.id),
    orderNumber: asString(data.order_number),
    customerId: asString(data.customer_id),
    paymentMethod: asString(data.payment_method),
    paymentStatus: asString(data.payment_status),
    status: asString(data.status),
    total: typeof data.total === "number" ? data.total : Number(data.total) || 0,
  };
}

export type PaymentAttemptRow = {
  id: string;
  orderId: string;
  customerId: string;
  providerOrderId: string | null;
  providerPaymentId: string | null;
  providerReceipt: string;
  amountPaise: number;
  currency: string;
  status: string;
};

function toAttempt(row: DbRow | null): PaymentAttemptRow | null {
  if (!row) return null;
  const id = asString(row.id);
  const amountPaise = typeof row.amount_paise === "number" ? row.amount_paise : Number(row.amount_paise);
  if (!id || !Number.isFinite(amountPaise)) return null;
  return {
    id,
    orderId: asString(row.order_id),
    customerId: asString(row.customer_id),
    providerOrderId: typeof row.provider_order_id === "string" ? row.provider_order_id : null,
    providerPaymentId:
      typeof row.provider_payment_id === "string" ? row.provider_payment_id : null,
    providerReceipt: asString(row.provider_receipt),
    amountPaise: Math.trunc(amountPaise),
    currency: asString(row.currency) || "INR",
    status: asString(row.status),
  };
}

const ATTEMPT_COLUMNS =
  "id, order_id, customer_id, provider_order_id, provider_payment_id, provider_receipt, amount_paise, currency, status";

export async function readAttemptById(attemptId: string): Promise<PaymentAttemptRow | null> {
  const { data, error } = await db
    .from("payment_attempts")
    .select(ATTEMPT_COLUMNS)
    .eq("id", attemptId)
    .maybeSingle();
  if (error) return null;
  return toAttempt(data);
}

export async function readAttemptByProviderOrder(
  providerOrderId: string,
): Promise<PaymentAttemptRow | null> {
  const { data, error } = await db
    .from("payment_attempts")
    .select(ATTEMPT_COLUMNS)
    .eq("provider_order_id", providerOrderId)
    .maybeSingle();
  if (error) return null;
  return toAttempt(data);
}

// ---------------------------------------------------------------------------
// Session flow
// ---------------------------------------------------------------------------

export type PaymentSession = {
  attemptId: string;
  providerOrderId: string;
  amountPaise: number;
  currency: string;
  orderNumber: string;
  receipt: string;
};

export type StartSessionResult =
  | { ok: true; session: PaymentSession }
  | { ok: false; code: string; status?: number };

type CreateAttemptRow = {
  attempt_id: string;
  provider_receipt: string;
  amount_paise: number;
  currency: string;
  status: string;
};

/**
 * Reserves the attempt, creates the provider order once and returns only what the
 * browser needs. A retry with the same order returns the same provider order.
 */
export async function startPaymentSession(input: {
  customerId: string;
  orderId: string;
  idempotencyKey: string | null;
}): Promise<StartSessionResult> {
  const order = await readOrderForPayment(input.orderId);
  if (!order || order.customerId !== input.customerId) {
    return { ok: false, code: "ORDER_NOT_FOUND", status: 404 };
  }

  const config = readPaymentConfig();
  if (!config.ok) return { ok: false, code: "PAYMENT_NOT_CONFIGURED", status: 503 };

  const created = await callPaymentRpc<CreateAttemptRow>("create_payment_attempt", {
    p_order_id: input.orderId,
    p_customer_id: input.customerId,
    p_idempotency_key: input.idempotencyKey ?? crypto.randomUUID(),
  });
  if (!created.ok) {
    return { ok: false, code: paymentErrorCodeFromMessage(created.error) };
  }

  const attempt = await readAttemptById(created.row.attempt_id);
  if (!attempt) return { ok: false, code: "ATTEMPT_STATE_INVALID", status: 409 };

  let providerOrderId = attempt.providerOrderId;
  if (!providerOrderId) {
    const provider = await ensureProviderOrder(config.config, {
      receipt: attempt.providerReceipt,
      amountPaise: attempt.amountPaise,
      currency: attempt.currency,
      attemptId: attempt.id,
    });
    if (!provider.ok) {
      return { ok: false, code: "PAYMENT_PROVIDER_UNAVAILABLE", status: 503 };
    }

    const attached = await callPaymentRpc<{ attached: boolean }>("attach_payment_provider_order", {
      p_attempt_id: attempt.id,
      p_customer_id: input.customerId,
      p_provider_order_id: provider.providerOrderId,
    });
    if (attached.ok) {
      providerOrderId = provider.providerOrderId;
    } else {
      // A concurrent request may have attached the same id first.
      const reread = await readAttemptById(attempt.id);
      providerOrderId = reread?.providerOrderId ?? null;
      if (!providerOrderId) {
        return { ok: false, code: paymentErrorCodeFromMessage(attached.error) };
      }
    }
  }

  if (!RAZORPAY_ORDER_PATTERN.test(providerOrderId)) {
    return { ok: false, code: "PROVIDER_ORDER_CONFLICT", status: 409 };
  }

  return {
    ok: true,
    session: {
      attemptId: attempt.id,
      providerOrderId,
      amountPaise: attempt.amountPaise,
      currency: attempt.currency,
      orderNumber: order.orderNumber,
      receipt: attempt.providerReceipt,
    },
  };
}

export type CompleteSessionResult =
  | { ok: true; paymentStatus: string; attemptStatus: string; outcome: string; evidence: string }
  | { ok: false; code: string; status?: number };

type VerifiedRow = { payment_status: string; attempt_status: string; outcome: string };

/**
 * Verifies the Checkout handler response and applies it. The browser supplies only
 * the three provider values; the signature, the amount and the order binding are all
 * checked here or in the database.
 */
export async function completePaymentSession(input: {
  customerId: string;
  orderId: string;
  providerOrderId: string;
  providerPaymentId: string;
  signature: string;
}): Promise<CompleteSessionResult> {
  const config = readPaymentConfig();
  if (!config.ok) return { ok: false, code: "PAYMENT_NOT_CONFIGURED", status: 503 };

  const attempt = await readAttemptByProviderOrder(input.providerOrderId);
  if (!attempt) return { ok: false, code: "PAYMENT_CONFLICT", status: 409 };
  if (attempt.customerId !== input.customerId || attempt.orderId !== input.orderId) {
    return { ok: false, code: "FORBIDDEN", status: 403 };
  }

  const signatureValid = await verifyCheckoutSignature({
    keySecret: config.config.keySecret,
    providerOrderId: input.providerOrderId,
    providerPaymentId: input.providerPaymentId,
    signature: input.signature,
  });
  if (!signatureValid) return { ok: false, code: "INVALID_SIGNATURE", status: 400 };

  // Provider evidence: when Razorpay answers, the amount, the currency and the order
  // binding must agree. A read failure is not treated as a payment failure; the
  // verified signature stands and the webhook re-checks everything.
  const evidence = await readProviderPayment(config.config, input.providerPaymentId);
  let evidenceKind = "signature_only";
  if (evidence) {
    evidenceKind = "provider_confirmed";
    if (evidence.providerOrderId !== null && evidence.providerOrderId !== input.providerOrderId) {
      return { ok: false, code: "PAYMENT_CONFLICT", status: 409 };
    }
    if (evidence.amountPaise !== null && evidence.amountPaise !== attempt.amountPaise) {
      return { ok: false, code: "AMOUNT_MISMATCH", status: 400 };
    }
    if (evidence.currency !== null && evidence.currency !== attempt.currency) {
      return { ok: false, code: "CURRENCY_MISMATCH", status: 400 };
    }
    if (evidence.status !== null && evidence.status !== "captured" && evidence.status !== "authorized") {
      return { ok: false, code: "PAYMENT_FAILED", status: 409 };
    }
  }

  const applied = await callPaymentRpc<VerifiedRow>("verify_payment_and_mark_paid", {
    p_customer_id: input.customerId,
    p_order_id: input.orderId,
    p_provider_order_id: input.providerOrderId,
    p_provider_payment_id: input.providerPaymentId,
    p_amount_paise: attempt.amountPaise,
    p_currency: attempt.currency,
  });
  if (!applied.ok) {
    return { ok: false, code: paymentErrorCodeFromMessage(applied.error) };
  }

  return {
    ok: true,
    paymentStatus: asString(applied.row.payment_status),
    attemptStatus: asString(applied.row.attempt_status),
    outcome: asString(applied.row.outcome),
    evidence: evidenceKind,
  };
}

type FailureRow = { attempt_id: string; status: string };

/**
 * Records a failed or abandoned attempt. The order keeps its PENDING payment status,
 * so the customer can start a new attempt; nothing is cancelled here.
 */
export async function recordPaymentFailure(input: {
  customerId: string;
  orderId: string;
  attemptId: string;
  code: string;
}): Promise<{ ok: true; status: string } | { ok: false; code: string }> {
  const attempt = await readAttemptById(input.attemptId);
  if (!attempt || attempt.orderId !== input.orderId || attempt.customerId !== input.customerId) {
    return { ok: false, code: "ATTEMPT_STATE_INVALID" };
  }

  const applied = await callPaymentRpc<FailureRow>("record_payment_failure", {
    p_customer_id: input.customerId,
    p_order_id: input.orderId,
    p_attempt_id: input.attemptId,
    p_code: input.code,
    // The browser never supplies free text: no customer data enters the audit row.
    p_description: null,
  });
  if (!applied.ok) return { ok: false, code: paymentErrorCodeFromMessage(applied.error) };
  return { ok: true, status: asString(applied.row.status) };
}

type WebhookRow = { duplicate: boolean; outcome: string };

/** Deduplicated, transactional application of a verified provider event. */
export async function processWebhookEvent(input: {
  eventId: string;
  eventType: string;
  providerOrderId: string | null;
  providerPaymentId: string | null;
  amountPaise: number | null;
  currency: string | null;
  payloadSha256: string;
}): Promise<{ ok: true; duplicate: boolean; outcome: string } | { ok: false; error: string }> {
  const applied = await callPaymentRpc<WebhookRow>("process_payment_webhook_event", {
    p_provider_event_id: input.eventId,
    p_event_type: input.eventType,
    p_provider_order_id: input.providerOrderId,
    p_provider_payment_id: input.providerPaymentId,
    p_amount_paise: input.amountPaise,
    p_currency: input.currency,
    p_payload_sha256: input.payloadSha256,
  });
  if (!applied.ok) return { ok: false, error: applied.error };
  return {
    ok: true,
    duplicate: applied.row.duplicate === true,
    outcome: asString(applied.row.outcome),
  };
}
