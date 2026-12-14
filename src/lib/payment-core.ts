/**
 * Payment core (Phase G4).
 *
 * Pure helpers shared by the Worker payment routes, the checkout UI and the tests.
 * Nothing here reads an environment variable, a secret or a database: signature
 * verification takes the secret as an argument, so this module is safe to import
 * anywhere and is fully unit testable.
 *
 * Evidence rules encoded here:
 *  - the checkout signature is HMAC-SHA256(key_secret, "<order_id>|<payment_id>");
 *  - the webhook signature is HMAC-SHA256(webhook_secret, raw request bytes);
 *  - both are compared in constant time, and an empty secret never verifies.
 *
 * The database is still the last word: `verify_payment_and_mark_paid()` and
 * `process_payment_webhook_event()` re-check the amount, the currency and the state.
 */

const encoder = new TextEncoder();

/** Razorpay order id, matching the `payment_attempts` CHECK. */
export const RAZORPAY_ORDER_PATTERN = /^order_[A-Za-z0-9]{6,64}$/;
/** Razorpay payment id, matching the `payment_attempts` CHECK. */
export const RAZORPAY_PAYMENT_PATTERN = /^pay_[A-Za-z0-9]{6,64}$/;
/** Lowercase or uppercase UUID; the database stores lowercase. */
export const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Razorpay signature: 64 hex characters. */
export const SIGNATURE_PATTERN = /^[0-9a-f]{64}$/i;
/** Provider event id, matching the `payment_webhook_events` CHECK. */
export const EVENT_ID_PATTERN = /^[A-Za-z0-9_-]{6,128}$/;
/** Event type, matching the `payment_webhook_events` CHECK. */
export const EVENT_TYPE_PATTERN = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/;

/** Largest accepted JSON body on the customer endpoints. */
export const MAX_PAYMENT_BODY_BYTES = 8_192;
/** Largest accepted raw webhook body. */
export const MAX_WEBHOOK_BODY_BYTES = 131_072;

/** Event types this phase applies. Any other type is recorded and ignored. */
export const CAPTURE_EVENTS = ["payment.captured", "order.paid"] as const;

function toHex(buffer: ArrayBuffer): string {
  let out = "";
  for (const byte of new Uint8Array(buffer)) out += byte.toString(16).padStart(2, "0");
  return out;
}

/** Lowercase hex SHA-256 of a UTF-8 string. */
export async function sha256Hex(input: string): Promise<string> {
  return toHex(await crypto.subtle.digest("SHA-256", encoder.encode(input)));
}

/** Lowercase hex HMAC-SHA256 of a UTF-8 message. */
export async function hmacSha256Hex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return toHex(await crypto.subtle.sign("HMAC", key, encoder.encode(message)));
}

/**
 * Compares two hex digests without an early exit, so the time taken does not
 * reveal how many characters matched. A different length is also unequal.
 */
export function constantTimeEquals(a: string, b: string): boolean {
  const left = a.toLowerCase();
  const right = b.toLowerCase();
  const length = Math.max(left.length, right.length);
  let diff = left.length ^ right.length;
  for (let index = 0; index < length; index += 1) {
    diff |= (left.charCodeAt(index) || 0) ^ (right.charCodeAt(index) || 0);
  }
  return diff === 0;
}

/**
 * Verifies the Razorpay Checkout handler response. The browser can replay these
 * three values, but it cannot produce a matching signature without the key secret.
 */
export async function verifyCheckoutSignature(input: {
  keySecret: string | null | undefined;
  providerOrderId: string;
  providerPaymentId: string;
  signature: string;
}): Promise<boolean> {
  if (!input.keySecret) return false;
  if (!RAZORPAY_ORDER_PATTERN.test(input.providerOrderId)) return false;
  if (!RAZORPAY_PAYMENT_PATTERN.test(input.providerPaymentId)) return false;
  if (!SIGNATURE_PATTERN.test(input.signature)) return false;

  const expected = await hmacSha256Hex(
    input.keySecret,
    `${input.providerOrderId}|${input.providerPaymentId}`,
  );
  return constantTimeEquals(expected, input.signature);
}

/** Verifies `X-Razorpay-Signature` over the exact raw body bytes. */
export async function verifyWebhookSignature(input: {
  webhookSecret: string | null | undefined;
  rawBody: string;
  signature: string | null | undefined;
}): Promise<boolean> {
  if (!input.webhookSecret || !input.signature) return false;
  if (!SIGNATURE_PATTERN.test(input.signature)) return false;
  const expected = await hmacSha256Hex(input.webhookSecret, input.rawBody);
  return constantTimeEquals(expected, input.signature);
}

// ---------------------------------------------------------------------------
// Request bodies
// ---------------------------------------------------------------------------

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export type ParsedCreateRequest =
  | { ok: true; orderId: string; idempotencyKey: string | null }
  | { ok: false; error: string };

/** `{ orderId, idempotencyKey? }` — the customer and the amount are never accepted. */
export function parseCreatePaymentRequest(raw: unknown): ParsedCreateRequest {
  if (!isRecord(raw)) return { ok: false, error: "Invalid JSON body" };
  const orderId = typeof raw.orderId === "string" ? raw.orderId.trim() : "";
  if (!UUID_PATTERN.test(orderId)) return { ok: false, error: "Invalid order id" };

  if (raw.idempotencyKey === undefined || raw.idempotencyKey === null) {
    return { ok: true, orderId: orderId.toLowerCase(), idempotencyKey: null };
  }
  const key = typeof raw.idempotencyKey === "string" ? raw.idempotencyKey.trim() : "";
  if (!UUID_PATTERN.test(key)) return { ok: false, error: "Invalid idempotency key" };
  return { ok: true, orderId: orderId.toLowerCase(), idempotencyKey: key.toLowerCase() };
}

export type ParsedVerifyRequest =
  | {
      ok: true;
      orderId: string;
      providerOrderId: string;
      providerPaymentId: string;
      signature: string;
    }
  | { ok: false; error: string };

/**
 * `{ orderId, razorpay_order_id, razorpay_payment_id, razorpay_signature }`.
 * The amount is never accepted from the browser; the server reads it back.
 */
export function parseVerifyPaymentRequest(raw: unknown): ParsedVerifyRequest {
  if (!isRecord(raw)) return { ok: false, error: "Invalid JSON body" };

  const orderId = typeof raw.orderId === "string" ? raw.orderId.trim() : "";
  if (!UUID_PATTERN.test(orderId)) return { ok: false, error: "Invalid order id" };

  const providerOrderId =
    typeof raw.razorpay_order_id === "string" ? raw.razorpay_order_id.trim() : "";
  if (!RAZORPAY_ORDER_PATTERN.test(providerOrderId)) {
    return { ok: false, error: "Invalid payment order reference" };
  }

  const providerPaymentId =
    typeof raw.razorpay_payment_id === "string" ? raw.razorpay_payment_id.trim() : "";
  if (!RAZORPAY_PAYMENT_PATTERN.test(providerPaymentId)) {
    return { ok: false, error: "Invalid payment reference" };
  }

  const signature = typeof raw.razorpay_signature === "string" ? raw.razorpay_signature.trim() : "";
  if (!SIGNATURE_PATTERN.test(signature)) return { ok: false, error: "Invalid payment signature" };

  return {
    ok: true,
    orderId: orderId.toLowerCase(),
    providerOrderId,
    providerPaymentId,
    signature: signature.toLowerCase(),
  };
}

/** Failure codes the database accepts (`^[A-Z0-9_]{3,64}$`), mapped from the client. */
export const FAILURE_CODES = [
  "CHECKOUT_DISMISSED",
  "CHECKOUT_FAILED",
  "PROVIDER_TIMEOUT",
  "NETWORK_ERROR",
] as const;

export type FailureCode = (typeof FAILURE_CODES)[number];

/**
 * The browser may only choose from a fixed list, so it can never write an arbitrary
 * failure code or a description into the audit table.
 */
export function normalizeFailureCode(raw: unknown): FailureCode {
  const value = typeof raw === "string" ? raw.trim().toUpperCase() : "";
  return (FAILURE_CODES as readonly string[]).includes(value)
    ? (value as FailureCode)
    : "CHECKOUT_FAILED";
}

export type ParsedFailureRequest =
  | { ok: true; orderId: string; attemptId: string; code: FailureCode }
  | { ok: false; error: string };

export function parseFailureRequest(raw: unknown): ParsedFailureRequest {
  if (!isRecord(raw)) return { ok: false, error: "Invalid JSON body" };
  const orderId = typeof raw.orderId === "string" ? raw.orderId.trim() : "";
  const attemptId = typeof raw.attemptId === "string" ? raw.attemptId.trim() : "";
  if (!UUID_PATTERN.test(orderId)) return { ok: false, error: "Invalid order id" };
  if (!UUID_PATTERN.test(attemptId)) return { ok: false, error: "Invalid attempt id" };
  return {
    ok: true,
    orderId: orderId.toLowerCase(),
    attemptId: attemptId.toLowerCase(),
    code: normalizeFailureCode(raw.code),
  };
}

// ---------------------------------------------------------------------------
// Webhook events
// ---------------------------------------------------------------------------

export type WebhookIdentity = {
  providerOrderId: string | null;
  providerPaymentId: string | null;
  amountPaise: number | null;
  currency: string | null;
};

/** Razorpay refund id (G7.4). */
export const RAZORPAY_REFUND_PATTERN = /^rfnd_[A-Za-z0-9]{6,64}$/;
/** The request reference DoorDrop sends as `receipt`: `ddrefund_<32 hex>` or `..._r<n>`. */
export const REFUND_RECEIPT_REFERENCE_PATTERN = /^ddrefund_[0-9a-f]{32}(_r[1-9][0-9]{0,2})?$/;

/** Refund event types this project maps. Any other type stays an event to ignore. */
export const REFUND_EVENTS = ["refund.created", "refund.processed", "refund.failed"] as const;

export function isRefundEventType(eventType: string): boolean {
  return (REFUND_EVENTS as readonly string[]).includes(eventType);
}

/**
 * The `refund` entity of a verified webhook (G7.4). Read only after the signature
 * check. Every field is optional in the provider payload, so an absent or malformed
 * value is `null` and the caller refuses the evidence instead of guessing.
 */
export type RefundWebhookEntity = {
  providerRefundId: string | null;
  providerPaymentId: string | null;
  amountPaise: number | null;
  currency: string | null;
  status: string | null;
  receiptReference: string | null;
};

export type WebhookEvent = {
  eventId: string;
  eventType: string;
  identity: WebhookIdentity;
  /** Present only for a `refund.*` event that carries a refund entity. */
  refund: RefundWebhookEntity | null;
};

const textOrNull = (value: unknown, pattern?: RegExp): string | null => {
  if (typeof value !== "string" || value.length === 0) return null;
  if (pattern && !pattern.test(value)) return null;
  return value;
};

const positiveIntOrNull = (value: unknown): number | null => {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  const rounded = Math.trunc(value);
  return rounded > 0 ? rounded : null;
};

/**
 * Stable event identity. Razorpay sends `X-Razorpay-Event-Id`; when a body has none,
 * the digest of the exact bytes is used, so a provider retry of the same delivery
 * still deduplicates instead of creating a second row.
 */
export function resolveEventId(headerEventId: string | null, payloadSha256: string): string {
  const header = headerEventId?.trim() ?? "";
  if (EVENT_ID_PATTERN.test(header)) return header;
  return `sha256_${payloadSha256.slice(0, 48)}`;
}

type Entity = Record<string, unknown>;

function entityFrom(payload: unknown, key: string): Entity | null {
  if (!isRecord(payload)) return null;
  const bucket = payload[key];
  if (!isRecord(bucket)) return null;
  const entity = bucket.entity;
  return isRecord(entity) ? entity : null;
}

/**
 * Reads only after the signature has been verified. Unknown shapes yield nulls and
 * the database records the event as incomplete instead of guessing.
 */
export function extractWebhookEvent(input: {
  raw: unknown;
  headerEventId: string | null;
  payloadSha256: string;
}): WebhookEvent | null {
  const { raw } = input;
  if (!isRecord(raw)) return null;
  const eventType = typeof raw.event === "string" ? raw.event.trim() : "";
  if (!EVENT_TYPE_PATTERN.test(eventType) || eventType.length > 120) return null;

  const payment = entityFrom(raw.payload, "payment");
  const order = entityFrom(raw.payload, "order");
  const refund = entityFrom(raw.payload, "refund");

  const providerPaymentId = payment ? textOrNull(payment.id, RAZORPAY_PAYMENT_PATTERN) : null;
  const providerOrderId =
    (payment ? textOrNull(payment.order_id, RAZORPAY_ORDER_PATTERN) : null) ??
    (order ? textOrNull(order.id, RAZORPAY_ORDER_PATTERN) : null);
  const amountPaise =
    (payment ? positiveIntOrNull(payment.amount) : null) ??
    (order ? (positiveIntOrNull(order.amount_paid) ?? positiveIntOrNull(order.amount)) : null);
  const currency =
    (payment ? textOrNull(payment.currency) : null) ?? (order ? textOrNull(order.currency) : null);

  const refundEntity: RefundWebhookEntity | null = refund
    ? {
        providerRefundId: textOrNull(refund.id, RAZORPAY_REFUND_PATTERN),
        providerPaymentId: textOrNull(refund.payment_id, RAZORPAY_PAYMENT_PATTERN),
        amountPaise: positiveIntOrNull(refund.amount),
        currency: textOrNull(refund.currency),
        status: textOrNull(refund.status),
        receiptReference: textOrNull(refund.receipt, REFUND_RECEIPT_REFERENCE_PATTERN),
      }
    : null;

  return {
    eventId: resolveEventId(input.headerEventId, input.payloadSha256),
    eventType,
    identity: { providerOrderId, providerPaymentId, amountPaise, currency },
    refund: refundEntity,
  };
}

/**
 * The database outcome decides the HTTP answer: a permanent ignore or a duplicate is
 * a success for the provider, a processing failure must be retried.
 */
export function webhookResponseStatus(outcome: string): 200 | 500 {
  return outcome === "PROCESSING_FAILED" ? 500 : 200;
}

// ---------------------------------------------------------------------------
// Error codes
// ---------------------------------------------------------------------------

export const PAYMENT_ERROR_MESSAGES: Readonly<Record<string, string>> = Object.freeze({
  AUTH_REQUIRED: "Please sign in again to continue.",
  FORBIDDEN: "This order does not belong to your account.",
  RATE_LIMITED: "Too many payment attempts. Please wait a moment.",
  PAYMENT_NOT_CONFIGURED: "Online payment is not available right now.",
  PAYMENT_PROVIDER_UNAVAILABLE: "The payment provider is not responding. Please try again.",
  INVALID_SIGNATURE: "We could not verify this payment. No money has been taken by DoorDrop.",
  INVALID_PAYMENT_METHOD: "This payment method is not available for this order.",
  PAYMENT_METHOD_UNSUPPORTED: "This payment method is not available. Choose cash on delivery.",
  ORDER_NOT_FOUND: "We could not find this order.",
  ORDER_NOT_PAYABLE: "This order can no longer be paid online.",
  PAYMENT_ATTEMPT_LIMIT:
    "You already have three online payments waiting. Complete or cancel one first.",
  ONLINE_PAYMENT_AMOUNT_MUST_BE_POSITIVE:
    "This order total is too small for an online payment. Choose cash on delivery.",
  ONLINE_PAYMENT_AMOUNT_TOO_LARGE: "This order total is too large for an online payment.",
  AMOUNT_TOO_SMALL: "This order total is too small for an online payment.",
  AMOUNT_TOO_LARGE: "This order total is too large for an online payment.",
  AMOUNT_MISMATCH: "The paid amount does not match this order. Please contact support.",
  CURRENCY_MISMATCH: "This payment used an unsupported currency.",
  PAYMENT_CONFLICT: "This payment is already recorded. Please check your orders.",
  PROVIDER_ORDER_CONFLICT: "This payment session is already in use. Please try again.",
  ATTEMPT_STATE_INVALID: "This payment session has already ended. Start a new payment.",
  // Raised by the capture helper. Mapped so a permanent state never looks like a 500.
  ATTEMPT_NOT_FOUND: "This payment session could not be found. Start a new payment.",
  PAYMENT_STATE_AMBIGUOUS: "This payment needs a manual review. Please contact support.",
  INVALID_PROVIDER_PAYMENT_ID: "The payment reference was not valid.",
  INVALID_PAYMENT_EVIDENCE: "The payment evidence was incomplete.",
  PAYMENT_REQUIRED: "This order is not paid yet, so the kitchen cannot accept it.",
  PAYMENT_CANCELLED: "Payment was cancelled. Your order is saved and still unpaid.",
  PAYMENT_FAILED: "The payment did not complete. You can try again.",
  NETWORK_ERROR: "We lost the connection during payment. Please check your orders before retrying.",
  INVALID_REQUEST: "The payment request was not valid.",
  CROSS_ORIGIN_FORBIDDEN: "This request did not come from the DoorDrop app.",
  WEBHOOK_REJECTED: "The payment notification was rejected.",
});

export const PAYMENT_ERROR_FALLBACK_MESSAGE =
  "We could not complete the payment. Please try again.";

export function paymentErrorMessage(code: string): string {
  return PAYMENT_ERROR_MESSAGES[code] ?? PAYMENT_ERROR_FALLBACK_MESSAGE;
}

/** Longest first, so `ONLINE_PAYMENT_AMOUNT_TOO_LARGE` is not read as `AMOUNT_TOO_LARGE`. */
export const PAYMENT_ERROR_CODES: readonly string[] = Object.freeze(
  Object.keys(PAYMENT_ERROR_MESSAGES).sort((a, b) => b.length - a.length),
);

/** Finds a machine code inside an RPC error message (fails closed to `UNKNOWN`). */
export function paymentErrorCodeFromMessage(message: string | null | undefined): string {
  const text = (message ?? "").toUpperCase().replace(/[\s-]+/g, "_");
  for (const code of PAYMENT_ERROR_CODES) if (text.includes(code)) return code;
  return "UNKNOWN";
}

export function paymentErrorHttpStatus(code: string): number {
  switch (code) {
    case "AUTH_REQUIRED":
      return 401;
    case "FORBIDDEN":
      return 403;
    case "RATE_LIMITED":
      return 429;
    case "PAYMENT_NOT_CONFIGURED":
    case "PAYMENT_PROVIDER_UNAVAILABLE":
      return 503;
    case "PAYMENT_ATTEMPT_LIMIT":
    case "PAYMENT_REQUIRED":
    case "PAYMENT_CONFLICT":
    case "PROVIDER_ORDER_CONFLICT":
    case "ATTEMPT_STATE_INVALID":
    case "ATTEMPT_NOT_FOUND":
    case "PAYMENT_STATE_AMBIGUOUS":
    case "ORDER_NOT_PAYABLE":
      return 409;
    case "INVALID_REQUEST":
    case "INVALID_SIGNATURE":
    case "INVALID_PAYMENT_METHOD":
    case "INVALID_PROVIDER_PAYMENT_ID":
    case "INVALID_PAYMENT_EVIDENCE":
    case "PAYMENT_METHOD_UNSUPPORTED":
    case "AMOUNT_MISMATCH":
    case "CURRENCY_MISMATCH":
    case "ONLINE_PAYMENT_AMOUNT_MUST_BE_POSITIVE":
    case "ONLINE_PAYMENT_AMOUNT_TOO_LARGE":
      return 400;
    default:
      return 500;
  }
}

/** Body sent to the browser: a code and a safe sentence, never an internal detail. */
export function paymentErrorBody(code: string): { ok: false; code: string; message: string } {
  return { ok: false, code, message: paymentErrorMessage(code) };
}

/** Reads `code` from a JSON response without trusting its shape. */
export function paymentErrorCodeFromResponse(json: unknown): string {
  if (!isRecord(json)) return "UNKNOWN";
  const code = typeof json.code === "string" ? json.code : "";
  return code && PAYMENT_ERROR_MESSAGES[code] ? code : "UNKNOWN";
}
