/**
 * Phase G4/G5 — payment helpers and online payment flow.
 *
 * Everything is injected or pure: no network, no session, no database, no Razorpay
 * account. The tests prove the rules the server relies on: signature evidence,
 * input shape, event extraction, error mapping and the order of the payment steps.
 */
import { describe, expect, test } from "bun:test";

const {
  MAX_PAYMENT_BODY_BYTES,
  constantTimeEquals,
  extractWebhookEvent,
  hmacSha256Hex,
  normalizeFailureCode,
  parseCreatePaymentRequest,
  parseFailureRequest,
  parseVerifyPaymentRequest,
  paymentErrorBody,
  paymentErrorCodeFromMessage,
  paymentErrorCodeFromResponse,
  paymentErrorHttpStatus,
  paymentErrorMessage,
  resolveEventId,
  sha256Hex,
  verifyCheckoutSignature,
  verifyWebhookSignature,
  webhookResponseStatus,
} = await import("../src/lib/payment-core");

const { runOnlinePayment, onlinePaymentsEnabled, ONLINE_PAYMENTS_ENABLED } = await import(
  "../src/lib/online-payment-core"
);
const { startOnlinePayment } = await import("../src/lib/online-payment");
const {
  authenticateCaller,
  checkOrigin,
  createPaymentLimiter,
  isJsonRequest,
  methodNotAllowed,
  rateLimitResponse,
  readJsonBody,
} = await import("../src/lib/payment-api.server");
const { placeOrderErrorCode } = await import("../src/lib/orders");

const SECRET = "test_key_secret_placeholder";
const WEBHOOK_SECRET = "test_webhook_secret_placeholder";
const ORDER_ID = "11111111-1111-4111-8111-111111111111";
const ATTEMPT_ID = "22222222-2222-4222-8222-222222222222";
const PROVIDER_ORDER = "order_MgT1aBcDeFgHi2";
const PROVIDER_PAYMENT = "pay_MgT1aBcDeFgHi2";

const session = {
  attemptId: ATTEMPT_ID,
  providerOrderId: PROVIDER_ORDER,
  amountPaise: 34200,
  currency: "INR",
  keyId: "rzp_test_placeholder",
  orderNumber: "DD-20261210-000123",
};

const paidOutcome = {
  kind: "paid" as const,
  providerOrderId: PROVIDER_ORDER,
  providerPaymentId: PROVIDER_PAYMENT,
  signature: "a".repeat(64),
};

function makeDeps(overrides: {
  session?: { ok: true; session: typeof session } | { ok: false; code: string; message: string };
  outcome?: { kind: string; [key: string]: unknown };
  verify?: { ok: boolean; [key: string]: unknown };
} = {}) {
  const calls: string[] = [];
  const failures: { orderId: string; attemptId: string; code: string }[] = [];
  const verifications: { providerPaymentId: string; signature: string }[] = [];

  const deps = {
    createSession: async () => {
      calls.push("create");
      return overrides.session ?? { ok: true as const, session };
    },
    openCheckout: async () => {
      calls.push("openCheckout");
      return (overrides.outcome ?? paidOutcome) as never;
    },
    verify: async (input: {
      orderId: string;
      providerOrderId: string;
      providerPaymentId: string;
      signature: string;
    }) => {
      calls.push("verify");
      verifications.push({ providerPaymentId: input.providerPaymentId, signature: input.signature });
      return (
        overrides.verify ?? { ok: true, paymentStatus: "PAID", attemptStatus: "CAPTURED" }
      ) as never;
    },
    reportFailure: async (input: { orderId: string; attemptId: string; code: string }) => {
      calls.push(`failure:${input.code}`);
      failures.push(input);
    },
  };

  return { deps, calls, failures, verifications };
}

describe("hash and signature evidence", () => {
  test("sha256Hex matches the published vector", async () => {
    expect(await sha256Hex("abc")).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
  });

  test("hmacSha256Hex matches the published vector", async () => {
    expect(await hmacSha256Hex("key", "The quick brown fox jumps over the lazy dog")).toBe(
      "f7bc83f430538424b13298e6aa6fb143ef4d59a14946175997479dbc2d1a3cd8",
    );
  });

  test("constantTimeEquals compares without an early exit", () => {
    expect(constantTimeEquals("abcd", "abcd")).toBe(true);
    expect(constantTimeEquals("ABCD", "abcd")).toBe(true);
    expect(constantTimeEquals("abcde", "abcd")).toBe(false);
    expect(constantTimeEquals("", "a")).toBe(false);
    expect(constantTimeEquals("", "")).toBe(true);
  });

  test("a valid checkout signature verifies and a wrong one does not", async () => {
    const signature = await hmacSha256Hex(SECRET, `${PROVIDER_ORDER}|${PROVIDER_PAYMENT}`);

    expect(
      await verifyCheckoutSignature({
        keySecret: SECRET,
        providerOrderId: PROVIDER_ORDER,
        providerPaymentId: PROVIDER_PAYMENT,
        signature,
      }),
    ).toBe(true);

    expect(
      await verifyCheckoutSignature({
        keySecret: SECRET,
        providerOrderId: PROVIDER_ORDER,
        providerPaymentId: PROVIDER_PAYMENT,
        signature: "b".repeat(64),
      }),
    ).toBe(false);
  });

  test("a signature made for another payment or another secret is rejected", async () => {
    const otherPayment = await hmacSha256Hex(SECRET, `${PROVIDER_ORDER}|pay_ZZZZZZZZZZZZ`);
    expect(
      await verifyCheckoutSignature({
        keySecret: SECRET,
        providerOrderId: PROVIDER_ORDER,
        providerPaymentId: PROVIDER_PAYMENT,
        signature: otherPayment,
      }),
    ).toBe(false);

    const otherSecret = await hmacSha256Hex("different_secret", `${PROVIDER_ORDER}|${PROVIDER_PAYMENT}`);
    expect(
      await verifyCheckoutSignature({
        keySecret: SECRET,
        providerOrderId: PROVIDER_ORDER,
        providerPaymentId: PROVIDER_PAYMENT,
        signature: otherSecret,
      }),
    ).toBe(false);
  });

  test("no secret, malformed ids or a malformed signature never verify", async () => {
    const signature = await hmacSha256Hex(SECRET, `${PROVIDER_ORDER}|${PROVIDER_PAYMENT}`);
    const base = {
      keySecret: SECRET,
      providerOrderId: PROVIDER_ORDER,
      providerPaymentId: PROVIDER_PAYMENT,
      signature,
    };

    expect(await verifyCheckoutSignature({ ...base, keySecret: "" })).toBe(false);
    expect(await verifyCheckoutSignature({ ...base, keySecret: null })).toBe(false);
    expect(await verifyCheckoutSignature({ ...base, providerOrderId: "order_bad" })).toBe(false);
    expect(await verifyCheckoutSignature({ ...base, providerPaymentId: "order_x1" })).toBe(false);
    expect(await verifyCheckoutSignature({ ...base, signature: "not-a-signature" })).toBe(false);
  });

  test("the webhook signature covers the exact raw bytes", async () => {
    const raw = JSON.stringify({ event: "payment.captured", payload: {} });
    const signature = await hmacSha256Hex(WEBHOOK_SECRET, raw);

    expect(await verifyWebhookSignature({ webhookSecret: WEBHOOK_SECRET, rawBody: raw, signature })).toBe(
      true,
    );
    expect(
      await verifyWebhookSignature({
        webhookSecret: WEBHOOK_SECRET,
        rawBody: raw.replace("captured", "captured "),
        signature,
      }),
    ).toBe(false);
    expect(await verifyWebhookSignature({ webhookSecret: WEBHOOK_SECRET, rawBody: raw, signature: null })).toBe(
      false,
    );
    expect(await verifyWebhookSignature({ webhookSecret: "", rawBody: raw, signature })).toBe(false);
  });
});

describe("request bodies", () => {
  test("accepts an order id, lowercases it and keeps an optional key", () => {
    const upper = ORDER_ID.toUpperCase();
    expect(parseCreatePaymentRequest({ orderId: upper })).toEqual({
      ok: true,
      orderId: ORDER_ID,
      idempotencyKey: null,
    });
    expect(parseCreatePaymentRequest({ orderId: ORDER_ID, idempotencyKey: ATTEMPT_ID })).toEqual({
      ok: true,
      orderId: ORDER_ID,
      idempotencyKey: ATTEMPT_ID,
    });
  });

  test("rejects a missing, malformed or oversized identity", () => {
    expect(parseCreatePaymentRequest(null).ok).toBe(false);
    expect(parseCreatePaymentRequest({}).ok).toBe(false);
    expect(parseCreatePaymentRequest({ orderId: "drop table" }).ok).toBe(false);
    expect(parseCreatePaymentRequest({ orderId: ORDER_ID, idempotencyKey: "nope" }).ok).toBe(false);
    expect(MAX_PAYMENT_BODY_BYTES).toBeGreaterThan(1024);
  });

  test("a verify body needs all three provider values", () => {
    const valid = {
      orderId: ORDER_ID,
      razorpay_order_id: PROVIDER_ORDER,
      razorpay_payment_id: PROVIDER_PAYMENT,
      razorpay_signature: "A".repeat(64),
    };
    const parsed = parseVerifyPaymentRequest(valid);
    expect(parsed.ok).toBe(true);
    // The signature is normalised for a constant-time hex comparison.
    if (parsed.ok) expect(parsed.signature).toBe("a".repeat(64));

    expect(parseVerifyPaymentRequest({ ...valid, razorpay_payment_id: "pay_x" }).ok).toBe(false);
    expect(parseVerifyPaymentRequest({ ...valid, razorpay_signature: "xyz" }).ok).toBe(false);
    expect(parseVerifyPaymentRequest({ ...valid, razorpay_order_id: undefined }).ok).toBe(false);
  });

  test("a failure report can only use a fixed code", () => {
    expect(normalizeFailureCode("checkout_dismissed")).toBe("CHECKOUT_DISMISSED");
    expect(normalizeFailureCode("SQL_INJECTION")).toBe("CHECKOUT_FAILED");
    expect(normalizeFailureCode(undefined)).toBe("CHECKOUT_FAILED");

    const parsed = parseFailureRequest({ orderId: ORDER_ID, attemptId: ATTEMPT_ID });
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(parsed.code).toBe("CHECKOUT_FAILED");

    expect(parseFailureRequest({ orderId: ORDER_ID, attemptId: "x" }).ok).toBe(false);
    expect(parseFailureRequest({ orderId: ORDER_ID, attemptId: ATTEMPT_ID, code: "PAID" })).toEqual({
      ok: true,
      orderId: ORDER_ID,
      attemptId: ATTEMPT_ID,
      code: "CHECKOUT_FAILED",
    });
  });
});

describe("webhook event extraction", () => {
  const hash = "c".repeat(64);

  test("reads the payment entity of a capture event", () => {
    const event = extractWebhookEvent({
      raw: {
        event: "payment.captured",
        payload: {
          payment: {
            entity: {
              id: PROVIDER_PAYMENT,
              order_id: PROVIDER_ORDER,
              amount: 34200,
              currency: "INR",
            },
          },
        },
      },
      headerEventId: "evt_ABC123xyz",
      payloadSha256: hash,
    });

    expect(event).not.toBeNull();
    expect(event?.eventId).toBe("evt_ABC123xyz");
    expect(event?.eventType).toBe("payment.captured");
    expect(event?.identity).toEqual({
      providerOrderId: PROVIDER_ORDER,
      providerPaymentId: PROVIDER_PAYMENT,
      amountPaise: 34200,
      currency: "INR",
    });
  });

  test("order.paid falls back to the order entity for the amount", () => {
    const event = extractWebhookEvent({
      raw: {
        event: "order.paid",
        payload: {
          order: { entity: { id: PROVIDER_ORDER, amount_paid: 34200, currency: "INR" } },
          payment: { entity: { id: PROVIDER_PAYMENT, order_id: PROVIDER_ORDER } },
        },
      },
      headerEventId: null,
      payloadSha256: hash,
    });

    expect(event?.identity.providerOrderId).toBe(PROVIDER_ORDER);
    expect(event?.identity.providerPaymentId).toBe(PROVIDER_PAYMENT);
    expect(event?.identity.amountPaise).toBe(34200);
    // No header id: the digest becomes a stable identity for provider retries.
    expect(event?.eventId).toBe(`sha256_${hash.slice(0, 48)}`);
  });

  test("an unknown shape keeps nulls and an unknown event type is refused", () => {
    const partial = extractWebhookEvent({
      raw: { event: "payment.failed", payload: {} },
      headerEventId: "evt_ABC123xyz",
      payloadSha256: hash,
    });
    expect(partial?.identity).toEqual({
      providerOrderId: null,
      providerPaymentId: null,
      amountPaise: null,
      currency: null,
    });

    expect(
      extractWebhookEvent({ raw: { event: "NOT-AN-EVENT" }, headerEventId: null, payloadSha256: hash }),
    ).toBeNull();
    expect(extractWebhookEvent({ raw: [], headerEventId: null, payloadSha256: hash })).toBeNull();
    expect(extractWebhookEvent({ raw: { event: "payment" }, headerEventId: null, payloadSha256: hash })).toBeNull();
  });

  test("a bad header id falls back to the digest", () => {
    expect(resolveEventId("bad id!", hash)).toBe(`sha256_${hash.slice(0, 48)}`);
    expect(resolveEventId("evt_ABC123xyz", hash)).toBe("evt_ABC123xyz");
  });

  test("only a processing failure asks the provider to retry", () => {
    expect(webhookResponseStatus("PROCESSED")).toBe(200);
    expect(webhookResponseStatus("IGNORED")).toBe(200);
    expect(webhookResponseStatus("DUPLICATE")).toBe(200);
    expect(webhookResponseStatus("PROCESSING_FAILED")).toBe(500);
  });
});

describe("error mapping", () => {
  test("known database codes map to safe copy and HTTP status", () => {
    expect(paymentErrorMessage("PAYMENT_REQUIRED")).toContain("not paid");
    expect(paymentErrorMessage("NOT_A_REAL_CODE")).toBe(
      "We could not complete the payment. Please try again.",
    );
    expect(paymentErrorHttpStatus("PAYMENT_REQUIRED")).toBe(409);
    expect(paymentErrorHttpStatus("RATE_LIMITED")).toBe(429);
    expect(paymentErrorHttpStatus("PAYMENT_CONFLICT")).toBe(409);
    expect(paymentErrorHttpStatus("AUTH_REQUIRED")).toBe(401);
    expect(paymentErrorBody("INVALID_SIGNATURE")).toEqual({
      ok: false,
      code: "INVALID_SIGNATURE",
      message: paymentErrorMessage("INVALID_SIGNATURE"),
    });
  });

  test("an RPC message yields the longest matching code", () => {
    expect(paymentErrorCodeFromMessage("P0001: PAYMENT_ATTEMPT_LIMIT")).toBe("PAYMENT_ATTEMPT_LIMIT");
    expect(paymentErrorCodeFromMessage("online payment amount too large")).toBe(
      "ONLINE_PAYMENT_AMOUNT_TOO_LARGE",
    );
    expect(paymentErrorCodeFromMessage("something else")).toBe("UNKNOWN");
  });

  test("a response code is only trusted when it is known", () => {
    expect(paymentErrorCodeFromResponse({ code: "ORDER_NOT_PAYABLE" })).toBe("ORDER_NOT_PAYABLE");
    expect(paymentErrorCodeFromResponse({ code: "<script>" })).toBe("UNKNOWN");
    expect(paymentErrorCodeFromResponse(null)).toBe("UNKNOWN");
  });

  test("place_order surfaces the new trigger codes", () => {
    expect(placeOrderErrorCode("P0001: PAYMENT_METHOD_UNSUPPORTED")).toBe(
      "PAYMENT_METHOD_UNSUPPORTED",
    );
    expect(placeOrderErrorCode("ONLINE_PAYMENT_AMOUNT_TOO_LARGE")).toBe(
      "ONLINE_PAYMENT_AMOUNT_TOO_LARGE",
    );
    expect(placeOrderErrorCode("PAYMENT_REQUIRED")).toBe("PAYMENT_REQUIRED");
    // The original code still wins for its own message.
    expect(placeOrderErrorCode("AMOUNT_TOO_LARGE")).toBe("AMOUNT_TOO_LARGE");
  });
});

describe("online payment flow", () => {
  test("verifies on the server after a successful checkout", async () => {
    const { deps, calls, failures, verifications } = makeDeps();

    const result = await runOnlinePayment(deps, { orderId: ORDER_ID });

    expect(result).toEqual({ ok: true, paymentStatus: "PAID", attemptStatus: "CAPTURED" });
    expect(calls).toEqual(["create", "openCheckout", "verify"]);
    expect(failures).toHaveLength(0);
    expect(verifications[0].providerPaymentId).toBe(PROVIDER_PAYMENT);
  });

  test("a dismissed checkout records the attempt failure and keeps the order payable", async () => {
    const { deps, failures } = makeDeps({ outcome: { kind: "dismissed" } });

    const result = await runOnlinePayment(deps, { orderId: ORDER_ID });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("PAYMENT_CANCELLED");
    expect(failures).toEqual([
      { orderId: ORDER_ID, attemptId: ATTEMPT_ID, code: "CHECKOUT_DISMISSED" },
    ]);
  });

  test("a failed payment is reported and never treated as paid", async () => {
    const { deps, calls, failures } = makeDeps({ outcome: { kind: "failed" } });

    const result = await runOnlinePayment(deps, { orderId: ORDER_ID });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("PAYMENT_FAILED");
    expect(calls).not.toContain("verify");
    expect(failures[0].code).toBe("CHECKOUT_FAILED");
  });

  test("a missing checkout script leaves the attempt untouched for a retry", async () => {
    const { deps, failures } = makeDeps({ outcome: { kind: "unavailable" } });

    const result = await runOnlinePayment(deps, { orderId: ORDER_ID });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("PAYMENT_PROVIDER_UNAVAILABLE");
    expect(failures).toHaveLength(0);
  });

  test("a rejected session stops before any checkout", async () => {
    const { deps, calls } = makeDeps({
      session: { ok: false, code: "PAYMENT_ATTEMPT_LIMIT", message: paymentErrorMessage("PAYMENT_ATTEMPT_LIMIT") },
    });

    const result = await runOnlinePayment(deps, { orderId: ORDER_ID });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("PAYMENT_ATTEMPT_LIMIT");
    expect(calls).toEqual(["create"]);
  });

  test("a failed verification is never reported as an attempt failure", async () => {
    const { deps, failures } = makeDeps({
      verify: { ok: false, code: "NETWORK_ERROR", message: paymentErrorMessage("NETWORK_ERROR") },
    });

    const result = await runOnlinePayment(deps, { orderId: ORDER_ID });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("NETWORK_ERROR");
    // The money may have moved: only the webhook can settle it.
    expect(failures).toHaveLength(0);
  });
});

describe("online payment switch", () => {
  test("only an explicit true or 1 turns it on", () => {
    expect(onlinePaymentsEnabled("true")).toBe(true);
    expect(onlinePaymentsEnabled("1")).toBe(true);
    expect(onlinePaymentsEnabled("false")).toBe(false);
    expect(onlinePaymentsEnabled("TRUE")).toBe(false);
    expect(onlinePaymentsEnabled("yes")).toBe(false);
    expect(onlinePaymentsEnabled(undefined)).toBe(false);
    expect(onlinePaymentsEnabled(null)).toBe(false);
  });

  test("the shipped default is off", () => {
    // Skipped only if this machine sets the variable on purpose.
    if (process.env.VITE_ONLINE_PAYMENTS_ENABLED) return;
    expect(ONLINE_PAYMENTS_ENABLED).toBe(false);
  });
});

describe("request guards", () => {
  const post = (headers: Record<string, string>, body = "{}") =>
    new Request("https://app.example/api/payments/create", { method: "POST", headers, body });

  test("a foreign origin is refused, the app origin is allowed", () => {
    expect(checkOrigin(post({ origin: "https://evil.example" }))).toBe(false);
    expect(checkOrigin(post({ origin: "https://app.example" }))).toBe(true);
    // A server-to-server caller and a form post send no Origin.
    expect(checkOrigin(post({}))).toBe(true);
  });

  test("only a JSON body is accepted", () => {
    expect(isJsonRequest(post({ "content-type": "application/json" }))).toBe(true);
    expect(isJsonRequest(post({ "content-type": "application/json; charset=utf-8" }))).toBe(true);
    expect(isJsonRequest(post({ "content-type": "text/plain" }))).toBe(false);
    expect(isJsonRequest(post({}))).toBe(false);
  });

  test("malformed and oversized bodies are rejected", async () => {
    const malformed = await readJsonBody(post({ "content-type": "application/json" }, "not-json"));
    expect(malformed.ok).toBe(false);
    if (!malformed.ok) expect(malformed.response.status).toBe(400);

    const oversized = await readJsonBody(
      post({ "content-type": "application/json" }, "x".repeat(MAX_PAYMENT_BODY_BYTES + 1)),
    );
    expect(oversized.ok).toBe(false);
    if (!oversized.ok) expect(oversized.response.status).toBe(413);
  });

  test("a request without a session is refused with a safe body", async () => {
    const result = await authenticateCaller(post({ "content-type": "application/json" }));
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.response.status).toBe(401);
      const body = (await result.response.json()) as { ok: boolean; code: string; message: string };
      expect(body.ok).toBe(false);
      expect(body.code).toBe("AUTH_REQUIRED");
      expect(body.message).not.toContain("SUPABASE");
    }
  });

  test("the limiter blocks after ten calls and answers 429", () => {
    const key = `audit-${Date.now()}-${Math.random()}`;
    let blocked: Response | null = null;
    for (let index = 0; index < 11; index += 1) {
      blocked = rateLimitResponse(createPaymentLimiter(key));
    }
    expect(blocked).not.toBeNull();
    expect(blocked?.status).toBe(429);
    expect(blocked?.headers.get("retry-after")).toBeTruthy();
  });

  test("a non-POST method is refused", () => {
    const response = methodNotAllowed("POST");
    expect(response.status).toBe(405);
    expect(response.headers.get("allow")).toBe("POST");
  });
});

describe("amount tampering", () => {
  test("a client amount is ignored by both parsers", () => {
    const created = parseCreatePaymentRequest({ orderId: ORDER_ID, amountPaise: 1, total: 1 });
    expect(created).toEqual({ ok: true, orderId: ORDER_ID, idempotencyKey: null });

    const verified = parseVerifyPaymentRequest({
      orderId: ORDER_ID,
      razorpay_order_id: PROVIDER_ORDER,
      razorpay_payment_id: PROVIDER_PAYMENT,
      razorpay_signature: "a".repeat(64),
      amountPaise: 1,
      amount: 1,
    });
    expect(verified.ok).toBe(true);
    if (verified.ok) {
      expect(Object.keys(verified).sort()).toEqual([
        "ok",
        "orderId",
        "providerOrderId",
        "providerPaymentId",
        "signature",
      ]);
    }
  });
});

describe("duplicate webhook delivery", () => {
  const raw = {
    event: "payment.captured",
    payload: {
      payment: { entity: { id: PROVIDER_PAYMENT, order_id: PROVIDER_ORDER, amount: 34200, currency: "INR" } },
    },
  };

  test("a provider-supplied event id is used as the dedupe key", () => {
    expect(resolveEventId("evt_SAME123", "d".repeat(64))).toBe("evt_SAME123");
    const first = extractWebhookEvent({ raw, headerEventId: "evt_SAME123", payloadSha256: "d".repeat(64) });
    const second = extractWebhookEvent({ raw, headerEventId: "evt_SAME123", payloadSha256: "d".repeat(64) });
    expect(first?.eventId).toBe(second?.eventId);
  });

  test("without a header the digest is stable for the same bytes and different for others", () => {
    const hash = "d".repeat(64);
    const first = extractWebhookEvent({ raw, headerEventId: null, payloadSha256: hash });
    const second = extractWebhookEvent({ raw, headerEventId: null, payloadSha256: hash });
    const other = extractWebhookEvent({ raw, headerEventId: null, payloadSha256: "e".repeat(64) });
    expect(first?.eventId).toBe(second?.eventId);
    expect(first?.eventId).not.toBe(other?.eventId);
  });

  test("a duplicate is acknowledged and a failure asks for a retry", () => {
    expect(webhookResponseStatus("DUPLICATE")).toBe(200);
    expect(webhookResponseStatus("PROCESSED")).toBe(200);
    expect(webhookResponseStatus("PROCESSING_FAILED")).toBe(500);
  });
});

describe("transport duplicate-submit protection", () => {
  test("two clicks on one order open one session request", async () => {
    const originalFetch = globalThis.fetch;
    let calls = 0;
    globalThis.fetch = (async () => {
      calls += 1;
      return Response.json({
        ok: true,
        attemptId: ATTEMPT_ID,
        providerOrderId: PROVIDER_ORDER,
        amountPaise: 34200,
        currency: "INR",
        keyId: "rzp_test_placeholder",
        orderNumber: "DD-1",
      });
    }) as unknown as typeof fetch;

    try {
      const [first, second] = await Promise.all([
        startOnlinePayment({ orderId: ORDER_ID, orderNumber: "DD-1" }),
        startOnlinePayment({ orderId: ORDER_ID, orderNumber: "DD-1" }),
      ]);
      expect(calls).toBe(1);
      expect(first).toBe(second);
      // There is no browser or Razorpay script here, so nothing can be paid.
      expect(first.ok).toBe(false);
      if (!first.ok) expect(first.code).toBe("PAYMENT_PROVIDER_UNAVAILABLE");
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});

describe("capture helper error mapping", () => {
  test("a permanent helper state is a conflict, not a server error", () => {
    expect(paymentErrorCodeFromMessage("P0001: ATTEMPT_NOT_FOUND")).toBe("ATTEMPT_NOT_FOUND");
    expect(paymentErrorHttpStatus("ATTEMPT_NOT_FOUND")).toBe(409);
    expect(paymentErrorHttpStatus("PAYMENT_STATE_AMBIGUOUS")).toBe(409);
    expect(paymentErrorHttpStatus("INVALID_PAYMENT_EVIDENCE")).toBe(400);
  });
});
