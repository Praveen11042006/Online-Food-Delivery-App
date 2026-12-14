/**
 * Phase G7 / G7.1.1 — refund state machine and reconciliation tests (source only).
 *
 * Evidence class: PURE UNIT TESTS. They prove the rules in
 * `src/lib/payment-refund-core.ts` and guard the existing SQL source shape.
 *
 * They do NOT prove database behaviour. Row locks, the unique keys, the one-open-request
 * index and real concurrent RPC calls are database properties. Those need a disposable
 * PostgreSQL run, which has not happened.
 */
import { describe, expect, test } from "bun:test";

const core = await import("../src/lib/payment-refund-core");
const {
  DEFAULT_REFUND_LEASE_MS,
  MAX_REFUND_REQUEST_NUMBER,
  applyRequestOutcome,
  canCreateRefundObligation,
  decideRefundClaim,
  decideRequestAuthorization,
  isRetryEligible,
  isValidRefundProviderId,
  latestRequest,
  planRefundReconciliation,
  planRefundWebhook,
  operationStateFromRequests,
  partialRefundsSupported,
  reconcileProviderStatus,
  refundMutationAllowed,
  refundOperatorState,
  refundReceiptFor,
  requestReceiptFor,
} = core;
const { resolveEventId, extractWebhookEvent, webhookResponseStatus } =
  await import("../src/lib/payment-core");
const { customerRefundNotice } = await import("../src/lib/order-status");

const ATTEMPT_ID = "11111111-1111-4111-8111-111111111111";
const REFUND_ID = "33333333-3333-4333-8333-333333333333";
const REQUEST_1 = "44444444-4444-4444-8444-444444444444";
const REQUEST_2 = "55555555-5555-4555-8555-555555555555";
const CAPTURED_PAISE = 34200;
const NOW = 1_800_000_000_000;
const LEASE = DEFAULT_REFUND_LEASE_MS;
const PROVIDER_REFUND = "rfnd_MgT1aBcDeFgHi2";

type Obligation = import("../src/lib/payment-refund-core").RefundObligation;
type RefundRecord = import("../src/lib/payment-refund-core").RefundRecord;
type RefundRequestRecord = import("../src/lib/payment-refund-core").RefundRequestRecord;

const obligation = (overrides: Partial<Obligation> = {}): Obligation => ({
  attemptId: ATTEMPT_ID,
  attemptStatus: "REFUND_PENDING",
  orderStatus: "CANCELLED",
  capturedAmountPaise: CAPTURED_PAISE,
  currency: "INR",
  providerPaymentId: "pay_MgT1aBcDeFgHi2",
  ...overrides,
});

const operation = (overrides: Partial<RefundRecord> = {}): RefundRecord => ({
  id: REFUND_ID,
  attemptId: ATTEMPT_ID,
  state: "PROCESSING",
  amountPaise: CAPTURED_PAISE,
  currency: "INR",
  providerRefundId: null,
  receipt: refundReceiptFor(ATTEMPT_ID) as string,
  claimToken: "claim-a",
  claimedAtMs: NOW,
  confirmedAtMs: null,
  failureCode: null,
  ...overrides,
});

const request = (overrides: Partial<RefundRequestRecord> = {}): RefundRequestRecord => ({
  id: REQUEST_1,
  refundId: REFUND_ID,
  requestNumber: 1,
  receiptReference: requestReceiptFor(ATTEMPT_ID, 1) as string,
  state: "AUTHORIZED",
  authorizedAtMs: NOW,
  submittedAtMs: null,
  resolvedAtMs: null,
  providerRefundId: null,
  failureCode: null,
  ...overrides,
});

const succeeded = (overrides: Record<string, unknown> = {}) => ({
  kind: "succeeded" as const,
  providerRefundId: PROVIDER_REFUND,
  amountPaise: CAPTURED_PAISE,
  currency: "INR",
  ...overrides,
});

describe("identity: operation receipt and per-request receipt", () => {
  test("the operation receipt is stable and the request receipt adds the number", () => {
    const receipt = refundReceiptFor(ATTEMPT_ID);
    expect(receipt).toBe(`ddrefund_${ATTEMPT_ID.replace(/-/g, "")}`);
    expect(receipt).toBe(refundReceiptFor(ATTEMPT_ID.toUpperCase()) as string);
    expect(requestReceiptFor(ATTEMPT_ID, 1)).toBe(`${receipt}_r1`);
    expect(requestReceiptFor(ATTEMPT_ID, 2)).toBe(`${receipt}_r2`);
    expect(requestReceiptFor(ATTEMPT_ID, 0)).toBeNull();
    expect(refundReceiptFor("not-a-uuid")).toBeNull();
  });

  test("provider refund ids must match the Razorpay shape", () => {
    expect(isValidRefundProviderId(PROVIDER_REFUND)).toBe(true);
    expect(isValidRefundProviderId("rfnd_ab")).toBe(false);
    expect(isValidRefundProviderId(null)).toBe(false);
  });
});

describe("obligation rules", () => {
  test("a refund starts only from a cancelled, refund-pending attempt", () => {
    expect(canCreateRefundObligation(obligation())).toEqual({ ok: true });
    expect(canCreateRefundObligation(obligation({ attemptStatus: "CAPTURED" }))).toEqual({
      ok: false,
      code: "ATTEMPT_NOT_REFUND_PENDING",
    });
    expect(canCreateRefundObligation(obligation({ orderStatus: "PLACED" }))).toEqual({
      ok: false,
      code: "ORDER_NOT_CANCELLED",
    });
    expect(canCreateRefundObligation(obligation({ providerPaymentId: null }))).toEqual({
      ok: false,
      code: "MISSING_PROVIDER_PAYMENT_ID",
    });
    expect(canCreateRefundObligation(obligation({ capturedAmountPaise: 0 }))).toEqual({
      ok: false,
      code: "REFUND_AMOUNT_INVALID",
    });
  });

  test("the existing migration creates the obligation (source guard)", async () => {
    const sql = await Bun.file(
      new URL("../supabase/migrations/20261210000000_payments.sql", import.meta.url),
    ).text();
    expect(sql).toContain("create trigger orders_payment_refund_on_cancel");
    expect(sql).toContain("set status = 'REFUND_PENDING'");
    expect(sql).toContain("pa.status = 'CAPTURED'");
    expect(sql).toContain("ORDER_CANCELLED_REFUND_DUE");
    expect(sql).toContain("PAYMENT_STATE_AMBIGUOUS");
    expect(sql).not.toContain("payment_refunds");
    expect(sql).not.toContain("rfnd_");
  });
});

describe("case 1, 14 — one request identity, never reused", () => {
  test("request numbers only move forward and each gets its own receipt", () => {
    const first = decideRequestAuthorization({
      obligation: obligation(),
      operation: operation(),
      requests: [],
      claimToken: "claim-a",
      nowMs: NOW,
    });
    expect(first).toEqual({
      action: "AUTHORIZE",
      requestNumber: 1,
      receiptReference: requestReceiptFor(ATTEMPT_ID, 1) as string,
    });

    const second = decideRequestAuthorization({
      obligation: obligation(),
      operation: operation({ claimToken: "claim-b", claimedAtMs: NOW }),
      requests: [request({ state: "FAILED", failureCode: "CARD_DECLINED" })],
      claimToken: "claim-b",
      nowMs: NOW,
    });
    expect(second.action).toBe("AUTHORIZE");
    if (second.action === "AUTHORIZE") {
      expect(second.requestNumber).toBe(2);
      expect(second.receiptReference).not.toBe(requestReceiptFor(ATTEMPT_ID, 1) as string);
    }
  });

  test("a second open request is refused", () => {
    const decision = decideRequestAuthorization({
      obligation: obligation(),
      operation: operation(),
      requests: [request({ state: "SUBMITTED" })],
      claimToken: "claim-a",
      nowMs: NOW,
    });
    expect(decision).toEqual({ action: "REFUSE", code: "REFUND_REQUEST_OPEN" });
  });

  test("two workers racing to authorize: the stale one is refused", () => {
    const open = operation({ claimToken: "claim-b", claimedAtMs: NOW + 100 });
    const stale = decideRequestAuthorization({
      obligation: obligation(),
      operation: open,
      requests: [],
      claimToken: "claim-a",
      nowMs: NOW + 200,
    });
    expect(stale).toEqual({ action: "REFUSE", code: "CLAIM_STALE" });

    const fresh = decideRequestAuthorization({
      obligation: obligation(),
      operation: open,
      requests: [],
      claimToken: "claim-b",
      nowMs: NOW + 200,
    });
    expect(fresh.action).toBe("AUTHORIZE");
  });

  test("an expired lease cannot authorize a request", () => {
    const expired = operation({ claimedAtMs: NOW - LEASE - 1 });
    const decision = decideRequestAuthorization({
      obligation: obligation(),
      operation: expired,
      requests: [],
      claimToken: "claim-a",
      nowMs: NOW,
    });
    expect(decision).toEqual({ action: "REFUSE", code: "CLAIM_EXPIRED" });
  });
});

describe("cases 2, 9, 10 — outcomes are evidence-based, not claim-based", () => {
  test("a failure after the request boundary is accepted with the request identity alone", () => {
    const result = applyRequestOutcome({
      obligation: obligation(),
      operation: operation({ claimToken: null, claimedAtMs: null }),
      requests: [request({ state: "SUBMITTED" })],
      request: request({ state: "SUBMITTED" }),
      outcome: { kind: "failed_evidence", code: "CARD_DECLINED", providerRefundId: null },
      source: "api_verified",
      nowMs: NOW,
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.request?.state).toBe("FAILED");
    expect(result.operation?.state).toBe("FAILED");
    expect(result.audits[0].requestId).toBe(REQUEST_1);
  });

  test("a webhook failure needs no worker claim token", () => {
    const result = applyRequestOutcome({
      obligation: obligation(),
      operation: operation({ claimToken: null, claimedAtMs: null }),
      requests: [request({ state: "SUBMITTED" })],
      request: request({ state: "SUBMITTED" }),
      outcome: { kind: "failed_evidence", code: "PROVIDER_REFUND_FAILED", providerRefundId: null },
      source: "webhook_verified",
      nowMs: NOW,
    });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.audits[0].source).toBe("webhook_verified");
  });

  test("a webhook cannot fail an unrelated request: no matched request, no state change", () => {
    const result = applyRequestOutcome({
      obligation: obligation(),
      operation: operation(),
      requests: [request({ state: "SUBMITTED" })],
      request: null,
      outcome: { kind: "failed_evidence", code: "PROVIDER_REFUND_FAILED", providerRefundId: null },
      source: "webhook_verified",
      nowMs: NOW,
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.code).toBe("REFUND_REQUEST_NOT_FOUND");
    expect(result.request).toBeNull();
    expect(result.operation).toBeNull();
  });
});

describe("cases 4, 5, 13 — order of success and failure", () => {
  test("a late failure cannot overwrite a confirmed refund", () => {
    const confirmed = operation({
      state: "CONFIRMED",
      providerRefundId: PROVIDER_REFUND,
      confirmedAtMs: NOW,
      claimToken: null,
      claimedAtMs: null,
    });
    const result = applyRequestOutcome({
      obligation: obligation(),
      operation: confirmed,
      requests: [request({ state: "SUCCEEDED", providerRefundId: PROVIDER_REFUND })],
      request: request({ state: "SUCCEEDED", providerRefundId: PROVIDER_REFUND }),
      outcome: { kind: "failed_evidence", code: "LATE_FAILURE", providerRefundId: null },
      source: "webhook_verified",
      nowMs: NOW + 5000,
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.code).toBe("REFUND_ALREADY_COMPLETED");
  });

  test("a late valid success overrides an earlier stale failure", () => {
    const result = applyRequestOutcome({
      obligation: obligation(),
      operation: operation({
        state: "FAILED",
        failureCode: "CARD_DECLINED",
        claimToken: null,
        claimedAtMs: null,
      }),
      requests: [request({ state: "FAILED", failureCode: "CARD_DECLINED" })],
      request: request({ state: "FAILED", failureCode: "CARD_DECLINED" }),
      outcome: succeeded(),
      source: "webhook_verified",
      nowMs: NOW + 5000,
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.operation?.state).toBe("CONFIRMED");
    expect(result.operation?.failureCode).toBeNull();
    expect(result.orderPaymentStatus).toBe("REFUNDED");
    // The earlier failure stays visible in its own request row.
    expect(result.audits.map((entry) => entry.to)).toEqual(["SUCCEEDED", "CONFIRMED"]);
  });

  test("an unknown request blocks a later failure from settling the operation", () => {
    const requests = [
      request({
        id: REQUEST_1,
        requestNumber: 1,
        state: "UNKNOWN",
        failureCode: "PROVIDER_TIMEOUT",
      }),
    ];
    expect(operationStateFromRequests(requests)).toBe("UNKNOWN");

    const result = applyRequestOutcome({
      obligation: obligation(),
      operation: operation({ state: "UNKNOWN", failureCode: "PROVIDER_TIMEOUT" }),
      requests,
      request: requests[0],
      outcome: { kind: "timeout" },
      source: "worker_reported",
      nowMs: NOW + 100,
    });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.operation?.state).toBe("UNKNOWN");
  });

  test("an out-of-order success after an unknown request still confirms", () => {
    const requests = [request({ state: "UNKNOWN", failureCode: "PROVIDER_TIMEOUT" })];
    const result = applyRequestOutcome({
      obligation: obligation(),
      operation: operation({ state: "UNKNOWN", failureCode: "PROVIDER_TIMEOUT" }),
      requests,
      request: requests[0],
      outcome: succeeded(),
      source: "webhook_verified",
      nowMs: NOW + 1000,
    });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.operation?.state).toBe("CONFIRMED");
  });
});

describe("case 3 — stale claim cannot authorize another request", () => {
  test("a stale worker keeps its claim refusal even after a retry was claimed", () => {
    const takenOver = operation({ claimToken: "claim-b", claimedAtMs: NOW });
    const decision = decideRequestAuthorization({
      obligation: obligation(),
      operation: takenOver,
      requests: [request({ state: "FAILED", failureCode: "CARD_DECLINED" })],
      claimToken: "claim-a",
      nowMs: NOW + 1,
    });
    expect(decision).toEqual({ action: "REFUSE", code: "CLAIM_STALE" });
  });

  test("a stale worker cannot settle the operation with a fresh claim", () => {
    const decision = decideRefundClaim({
      obligation: obligation(),
      record: operation({ claimToken: "claim-b", claimedAtMs: NOW }),
      requests: [request({ state: "SUBMITTED" })],
      claimToken: "claim-a",
      nowMs: NOW + 1,
    });
    expect(decision).toEqual({ action: "IN_PROGRESS", retryAfterMs: 0 });
  });
});

describe("cases 6, 7, 8, 16 — retry and request history", () => {
  test("a timeout cannot trigger a blind retry", () => {
    const requests = [request({ state: "UNKNOWN", failureCode: "PROVIDER_TIMEOUT" })];
    const decision = decideRefundClaim({
      obligation: obligation(),
      record: operation({
        state: "UNKNOWN",
        failureCode: "PROVIDER_TIMEOUT",
        claimToken: null,
        claimedAtMs: null,
      }),
      requests,
      claimToken: "claim-b",
      nowMs: NOW + 1000,
    });
    expect(decision).toEqual({ action: "RECONCILE", reason: "UNKNOWN_PROVIDER_OUTCOME" });
  });

  test("a retry needs a new request identity and keeps the old history", () => {
    const failed = request({ state: "FAILED", failureCode: "CARD_DECLINED", resolvedAtMs: NOW });
    const before = [failed];
    const authorize = decideRequestAuthorization({
      obligation: obligation(),
      operation: operation({
        state: "FAILED",
        failureCode: "CARD_DECLINED",
        claimToken: "claim-b",
        claimedAtMs: NOW,
      }),
      requests: before,
      claimToken: "claim-b",
      nowMs: NOW + 10,
    });
    expect(authorize.action).toBe("AUTHORIZE");
    if (authorize.action !== "AUTHORIZE") return;
    expect(authorize.requestNumber).toBe(2);

    const newRequest = request({
      id: REQUEST_2,
      requestNumber: authorize.requestNumber,
      receiptReference: authorize.receiptReference,
      authorizedAtMs: NOW + 10,
    });
    const applied = applyRequestOutcome({
      obligation: obligation(),
      operation: operation({ state: "FAILED", failureCode: "CARD_DECLINED" }),
      requests: [failed, newRequest],
      request: newRequest,
      outcome: { kind: "failed_evidence", code: "NETWORK_ERROR", providerRefundId: null },
      source: "api_verified",
      nowMs: NOW + 20,
    });
    expect(applied.ok).toBe(true);
    if (!applied.ok) return;
    // The first attempt is still there, with its own identity and result.
    expect(before).toHaveLength(1);
    expect(before[0].failureCode).toBe("CARD_DECLINED");
    expect(applied.request?.id).toBe(REQUEST_2);
  });

  test("two workers cannot both retry a failed operation", () => {
    const failed = [request({ state: "FAILED", failureCode: "CARD_DECLINED" })];
    const record = operation({
      state: "FAILED",
      failureCode: "CARD_DECLINED",
      claimToken: "claim-b",
      claimedAtMs: NOW,
    });
    const first = decideRequestAuthorization({
      obligation: obligation(),
      operation: record,
      requests: failed,
      claimToken: "claim-b",
      nowMs: NOW + 1,
    });
    expect(first.action).toBe("AUTHORIZE");

    // The winner creates request 2; the other worker still holds the old token.
    const afterWin = [failed[0], request({ id: REQUEST_2, requestNumber: 2, state: "AUTHORIZED" })];
    const second = decideRequestAuthorization({
      obligation: obligation(),
      operation: record,
      requests: afterWin,
      claimToken: "claim-b",
      nowMs: NOW + 2,
    });
    expect(second).toEqual({ action: "REFUSE", code: "REFUND_REQUEST_OPEN" });
  });

  test("a retry is refused when the last request is ambiguous or the limit is reached", () => {
    expect(
      isRetryEligible(operation({ state: "UNKNOWN" }), [
        request({ state: "UNKNOWN", failureCode: "PROVIDER_TIMEOUT" }),
      ]),
    ).toEqual({ ok: false, code: "REFUND_OUTCOME_UNKNOWN" });

    expect(
      isRetryEligible(operation({ state: "FAILED", failureCode: "X" }), [
        request({ state: "FAILED", failureCode: "X", requestNumber: MAX_REFUND_REQUEST_NUMBER }),
      ]),
    ).toEqual({ ok: false, code: "REFUND_REQUEST_LIMIT" });

    expect(
      isRetryEligible(operation({ state: "CONFIRMED", providerRefundId: PROVIDER_REFUND }), [
        request({ state: "SUCCEEDED", providerRefundId: PROVIDER_REFUND }),
      ]),
    ).toEqual({ ok: false, code: "REFUND_ALREADY_COMPLETED" });
  });

  test("the operation state is derived from its requests", () => {
    expect(operationStateFromRequests([])).toBe("PROCESSING");
    expect(operationStateFromRequests([request({ state: "AUTHORIZED" })])).toBe("PROCESSING");
    expect(operationStateFromRequests([request({ state: "FAILED", failureCode: "X" })])).toBe(
      "FAILED",
    );
    expect(operationStateFromRequests([request({ state: "UNKNOWN", failureCode: "X" })])).toBe(
      "UNKNOWN",
    );
    expect(
      operationStateFromRequests([
        request({ state: "FAILED", failureCode: "X" }),
        request({
          id: REQUEST_2,
          requestNumber: 2,
          state: "SUCCEEDED",
          providerRefundId: PROVIDER_REFUND,
        }),
      ]),
    ).toBe("CONFIRMED");
    expect(latestRequest([])).toBeNull();
  });
});

describe("cases 11, 12, 17, 18 — evidence validation", () => {
  test("invalid amount or currency cannot confirm", () => {
    const partial = applyRequestOutcome({
      obligation: obligation(),
      operation: operation(),
      requests: [request({ state: "SUBMITTED" })],
      request: request({ state: "SUBMITTED" }),
      outcome: succeeded({ amountPaise: CAPTURED_PAISE - 1 }),
      source: "api_verified",
      nowMs: NOW,
    });
    expect(partial.ok).toBe(false);
    if (partial.ok) return;
    expect(partial.code).toBe("REFUND_AMOUNT_MISMATCH");

    const tooMuch = applyRequestOutcome({
      obligation: obligation(),
      operation: operation(),
      requests: [request({ state: "SUBMITTED" })],
      request: request({ state: "SUBMITTED" }),
      outcome: succeeded({ amountPaise: CAPTURED_PAISE + 100 }),
      source: "api_verified",
      nowMs: NOW,
    });
    expect(tooMuch.ok).toBe(false);
    if (tooMuch.ok) return;
    expect(tooMuch.code).toBe("REFUND_EXCEEDS_CAPTURE");

    const wrongCurrency = applyRequestOutcome({
      obligation: obligation(),
      operation: operation(),
      requests: [request({ state: "SUBMITTED" })],
      request: request({ state: "SUBMITTED" }),
      outcome: succeeded({ currency: "USD" }),
      source: "api_verified",
      nowMs: NOW,
    });
    expect(wrongCurrency.ok).toBe(false);
    if (wrongCurrency.ok) return;
    expect(wrongCurrency.code).toBe("CURRENCY_MISMATCH");
    expect(partialRefundsSupported()).toBe(false);
  });

  test("a provider id conflict keeps the existing evidence", () => {
    const withId = operation({ providerRefundId: PROVIDER_REFUND });
    const conflict = applyRequestOutcome({
      obligation: obligation(),
      operation: withId,
      requests: [request({ state: "SUBMITTED", providerRefundId: PROVIDER_REFUND })],
      request: request({ state: "SUBMITTED", providerRefundId: PROVIDER_REFUND }),
      outcome: succeeded({ providerRefundId: "rfnd_ZZZZZZZZZZZZ" }),
      source: "api_verified",
      nowMs: NOW,
    });
    expect(conflict.ok).toBe(false);
    if (conflict.ok) return;
    expect(conflict.code).toBe("REFUND_PROVIDER_CONFLICT");
    expect(withId.providerRefundId).toBe(PROVIDER_REFUND);
  });

  test("a malformed provider id or a worker-labelled success is refused", () => {
    const badId = applyRequestOutcome({
      obligation: obligation(),
      operation: operation(),
      requests: [request({ state: "SUBMITTED" })],
      request: request({ state: "SUBMITTED" }),
      outcome: succeeded({ providerRefundId: "rfnd_ab" }),
      source: "api_verified",
      nowMs: NOW,
    });
    expect(badId.ok).toBe(false);
    if (badId.ok) return;
    expect(badId.code).toBe("INVALID_PROVIDER_REFUND_ID");

    const weakSource = applyRequestOutcome({
      obligation: obligation(),
      operation: operation(),
      requests: [request({ state: "SUBMITTED" })],
      request: request({ state: "SUBMITTED" }),
      outcome: succeeded(),
      source: "worker_reported",
      nowMs: NOW,
    });
    expect(weakSource.ok).toBe(false);
    if (weakSource.ok) return;
    expect(weakSource.code).toBe("EVIDENCE_SOURCE_INVALID");
  });

  test("an acceptance records the provider id without settling anything", () => {
    const accepted = applyRequestOutcome({
      obligation: obligation(),
      operation: operation(),
      requests: [request({ state: "AUTHORIZED" })],
      request: request({ state: "AUTHORIZED" }),
      outcome: { kind: "accepted", providerRefundId: PROVIDER_REFUND },
      source: "webhook_verified",
      nowMs: NOW,
    });
    expect(accepted.ok).toBe(true);
    if (!accepted.ok) return;
    expect(accepted.request?.state).toBe("SUBMITTED");
    expect(accepted.request?.providerRefundId).toBe(PROVIDER_REFUND);
    // Not resolved: acceptance is not money returned.
    expect(accepted.request?.resolvedAtMs).toBeNull();
    expect(accepted.operation?.state).toBe("PROCESSING");
    expect(accepted.orderPaymentStatus).toBe("PAID");
  });
});

describe("case 19 — cancellation and late capture preserve the obligation", () => {
  test("the obligation is valid only for a cancelled order, and duplicates are refused", async () => {
    expect(canCreateRefundObligation(obligation({ orderStatus: "CANCELLED" })).ok).toBe(true);

    const sql = await Bun.file(
      new URL("../supabase/migrations/20261210000000_payments.sql", import.meta.url),
    ).text();
    // One refund-pending attempt per order, and no reactivation of a cancelled order.
    expect(sql).toContain("payment_attempts_one_refund_pending_idx");
    expect(sql).toContain("if v_order.status = 'CANCELLED' then");
    expect(sql).not.toContain("status = 'CONFIRMED' where o.id = p_order_id");
  });
});

describe("case 20 — a confirmed refund is terminal", () => {
  test("no outcome can move a confirmed operation", () => {
    const confirmed = operation({
      state: "CONFIRMED",
      providerRefundId: PROVIDER_REFUND,
      confirmedAtMs: NOW,
      claimToken: null,
      claimedAtMs: null,
    });

    for (const outcome of [
      { kind: "timeout" as const },
      { kind: "failed_evidence" as const, code: "LATE_FAILURE", providerRefundId: null },
      { kind: "accepted" as const, providerRefundId: PROVIDER_REFUND },
    ]) {
      const result = applyRequestOutcome({
        obligation: obligation(),
        operation: confirmed,
        requests: [request({ state: "SUCCEEDED", providerRefundId: PROVIDER_REFUND })],
        request: request({ state: "SUCCEEDED", providerRefundId: PROVIDER_REFUND }),
        outcome,
        source: "webhook_verified",
        nowMs: NOW + 1000,
      });
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.code).toBe("REFUND_ALREADY_COMPLETED");
    }

    const claim = decideRefundClaim({
      obligation: obligation(),
      record: confirmed,
      requests: [request({ state: "SUCCEEDED", providerRefundId: PROVIDER_REFUND })],
      claimToken: "claim-z",
      nowMs: NOW + 1000,
    });
    expect(claim).toEqual({ action: "CONFIRMED" });
  });
});

describe("case 15 — duplicate and out-of-order webhooks", () => {
  test("a duplicated refund webhook keeps one dedupe key", () => {
    const raw = {
      event: "refund.processed",
      payload: {
        refund: {
          entity: {
            id: PROVIDER_REFUND,
            payment_id: "pay_MgT1aBcDeFgHi2",
            amount: CAPTURED_PAISE,
            currency: "INR",
          },
        },
      },
    };
    const hash = "a".repeat(64);
    const first = extractWebhookEvent({ raw, headerEventId: "evt_REFUND123", payloadSha256: hash });
    const second = extractWebhookEvent({
      raw,
      headerEventId: "evt_REFUND123",
      payloadSha256: hash,
    });
    expect(first?.eventType).toBe("refund.processed");
    expect(first?.eventId).toBe(second?.eventId as string);
    expect(resolveEventId("evt_REFUND123", hash)).toBe("evt_REFUND123");
    expect(first?.refund?.providerRefundId).toBe(PROVIDER_REFUND);
    expect(first?.refund?.providerPaymentId).toBe("pay_MgT1aBcDeFgHi2");
    expect(first?.refund?.amountPaise).toBe(CAPTURED_PAISE);
    expect(first?.refund?.currency).toBe("INR");
    expect(webhookResponseStatus("DUPLICATE")).toBe(200);
  });

  test("provider status strings map into the local vocabulary", () => {
    expect(reconcileProviderStatus("processed")).toBe("CONFIRMED");
    expect(reconcileProviderStatus("pending")).toBe("PROCESSING");
    expect(reconcileProviderStatus("failed")).toBe("FAILED");
    expect(reconcileProviderStatus("new_status")).toBe("UNKNOWN");
  });
});

describe("G7.4 — refund webhook extraction and mapping", () => {
  const hash = "c".repeat(64);
  const refundEvent = (type: string, entity: Record<string, unknown>, eventId = "evt_R1") =>
    extractWebhookEvent({
      raw: { event: type, payload: { refund: { entity } } },
      headerEventId: eventId,
      payloadSha256: hash,
    });

  test("the refund entity is read only after verification and never replaces payments", () => {
    const entity = {
      id: PROVIDER_REFUND,
      payment_id: "pay_MgT1aBcDeFgHi2",
      amount: CAPTURED_PAISE,
      currency: "INR",
      status: "processed",
      receipt: requestReceiptFor(ATTEMPT_ID, 1) as string,
    };
    const created = refundEvent("refund.created", entity);
    expect(created?.refund).toEqual({
      providerRefundId: PROVIDER_REFUND,
      providerPaymentId: "pay_MgT1aBcDeFgHi2",
      amountPaise: CAPTURED_PAISE,
      currency: "INR",
      status: "processed",
      receiptReference: requestReceiptFor(ATTEMPT_ID, 1) as string,
    });
    // The payment identity stays untouched, so the payment path cannot be redirected.
    expect(created?.identity).toEqual({
      providerOrderId: null,
      providerPaymentId: null,
      amountPaise: null,
      currency: null,
    });

    const other = refundEvent("refund.created", { ...entity, receipt: "not-a-receipt" });
    expect(other?.refund?.receiptReference).toBeNull();
    expect(other?.refund?.providerRefundId).toBe(PROVIDER_REFUND);

    const badId = refundEvent("refund.failed", { ...entity, id: "rfnd_ab" });
    expect(badId?.refund?.providerRefundId).toBeNull();

    const noEntity = extractWebhookEvent({
      raw: { event: "refund.processed", payload: {} },
      headerEventId: "evt_R2",
      payloadSha256: hash,
    });
    expect(noEntity?.refund).toBeNull();
  });

  test("each refund event maps to one effect, and none of them authorizes a request", () => {
    const entity = {
      providerRefundId: PROVIDER_REFUND,
      providerPaymentId: "pay_MgT1aBcDeFgHi2",
      amountPaise: CAPTURED_PAISE,
      currency: "INR",
    };
    expect(planRefundWebhook({ eventType: "refund.created", refund: entity })).toEqual({
      action: "RECORD_IDENTITY",
    });
    expect(planRefundWebhook({ eventType: "refund.processed", refund: entity })).toEqual({
      action: "CONFIRM",
    });
    expect(planRefundWebhook({ eventType: "refund.failed", refund: entity })).toEqual({
      action: "RECORD_FAILURE",
    });
    expect(planRefundWebhook({ eventType: "payment.captured", refund: entity })).toEqual({
      action: "UNSUPPORTED",
    });
    expect(planRefundWebhook({ eventType: "refund.processed", refund: null })).toEqual({
      action: "IGNORE",
      code: "EVENT_INCOMPLETE",
    });
    expect(
      planRefundWebhook({
        eventType: "refund.processed",
        refund: { ...entity, providerRefundId: null },
      }),
    ).toEqual({ action: "IGNORE", code: "INVALID_PROVIDER_REFUND_ID" });
    expect(
      planRefundWebhook({
        eventType: "refund.processed",
        refund: { ...entity, providerPaymentId: null },
      }),
    ).toEqual({ action: "IGNORE", code: "EVENT_INCOMPLETE" });
  });
});

describe("G7.5 — reconciliation planner", () => {
  const plan = (overrides: Record<string, unknown> = {}) =>
    planRefundReconciliation({
      operation: operation(),
      requests: [],
      nowMs: NOW,
      providerLookupAvailable: true,
      ...overrides,
    });

  test("no operation starts one, a confirmed operation is finished", () => {
    expect(plan({ operation: null })).toMatchObject({ action: "START", reason: "NO_OPERATION" });
    const confirmed = operation({
      state: "CONFIRMED",
      providerRefundId: PROVIDER_REFUND,
      confirmedAtMs: NOW,
    });
    expect(plan({ operation: confirmed })).toMatchObject({
      action: "DONE",
      reason: "REFUND_CONFIRMED",
    });
  });

  test("an authorized request is looked up, never re-sent", () => {
    const authorized = request({ state: "AUTHORIZED", submittedAtMs: null });
    const result = plan({ requests: [authorized], nowMs: NOW + LEASE + 1 });
    expect(result).toMatchObject({
      action: "LOOK_UP_PROVIDER",
      reason: "AUTHORIZED_LOOKUP",
      requestId: REQUEST_1,
      receiptReference: requestReceiptFor(ATTEMPT_ID, 1) as string,
    });
    // Without a provider lookup the outcome stays unknown: no blind retry.
    expect(plan({ requests: [authorized], providerLookupAvailable: false })).toMatchObject({
      action: "WAIT",
      reason: "AWAITING_LOOKUP",
    });
  });

  test("a submitted request with no response is looked up by receipt", () => {
    expect(plan({ requests: [request({ state: "SUBMITTED", submittedAtMs: NOW })] })).toMatchObject(
      {
        action: "LOOK_UP_PROVIDER",
        reason: "SUBMITTED_LOOKUP",
        receiptReference: requestReceiptFor(ATTEMPT_ID, 1) as string,
      },
    );
  });

  test("an unknown outcome never becomes a retry", () => {
    const unknown = operation({ state: "UNKNOWN", failureCode: "PROVIDER_TIMEOUT" });
    const requests = [request({ state: "UNKNOWN", failureCode: "PROVIDER_TIMEOUT" })];
    expect(plan({ operation: unknown, requests })).toMatchObject({
      action: "LOOK_UP_PROVIDER",
      reason: "UNKNOWN_LOOKUP",
    });
    expect(plan({ operation: unknown, requests, providerLookupAvailable: false })).toMatchObject({
      action: "WAIT",
      reason: "UNKNOWN_NEEDS_PROVIDER",
    });
  });

  test("a provider-confirmed failure is the only retry path", () => {
    const failed = operation({ state: "FAILED", failureCode: "CARD_DECLINED" });
    const requests = [request({ state: "FAILED", failureCode: "CARD_DECLINED" })];
    expect(plan({ operation: failed, requests })).toMatchObject({
      action: "RETRY",
      reason: "PROVIDER_CONFIRMED_FAILURE",
      requestNumber: 1,
    });
  });

  test("a stale operation is handed to an operator, not to a retry loop", () => {
    const stale = plan({
      requests: [request({ state: "UNKNOWN", failureCode: "PROVIDER_TIMEOUT" })],
      operation: operation({ state: "UNKNOWN" }),
      providerLookupAvailable: false,
      nowMs: NOW + 2 * 86_400_000,
    });
    expect(stale).toMatchObject({ action: "WAIT", reason: "STALE_NEEDS_OPERATOR" });
  });

  test("an exhausted request history needs an operator", () => {
    const requests = [
      request({ state: "FAILED", failureCode: "X", requestNumber: MAX_REFUND_REQUEST_NUMBER }),
    ];
    expect(
      plan({ operation: operation({ state: "FAILED", failureCode: "X" }), requests }),
    ).toMatchObject({ action: "OPERATOR_REVIEW", reason: "REFUND_REQUEST_LIMIT" });
  });
});

describe("G7.6 — customer refund wording", () => {
  test("only a cancelled, paid order carries refund context", () => {
    expect(customerRefundNotice({ orderStatus: "DELIVERED", paymentStatus: "PAID" })).toBeNull();
    expect(customerRefundNotice({ orderStatus: "CANCELLED", paymentStatus: "PENDING" })).toBeNull();
    expect(customerRefundNotice({ orderStatus: "CANCELLED", paymentStatus: "PAID" })).toMatchObject(
      {
        label: "Refund pending",
        tone: "progress",
      },
    );
  });

  test("the message follows the refund state and promises nothing early", () => {
    const forState = (refundState: string) =>
      customerRefundNotice({ orderStatus: "CANCELLED", paymentStatus: "PAID", refundState });
    expect(forState("PROCESSING")?.label).toBe("Refund in progress");
    expect(forState("UNKNOWN")?.label).toBe("Refund under review");
    expect(forState("FAILED")?.label).toBe("Refund failed");
    expect(forState("FAILED")?.tone).toBe("danger");
    expect(forState("CONFIRMED")?.label).toBe("Refunded");
    expect(forState("CONFIRMED")?.tone).toBe("success");
    // No internal identifier or provider reference leaks into customer copy.
    for (const state of ["PROCESSING", "UNKNOWN", "FAILED", "CONFIRMED"]) {
      const notice = forState(state);
      expect(notice?.message).not.toContain("rfnd_");
      expect(notice?.message).not.toContain("claim");
    }
  });

  test("a refunded order says so even after the refund row is archived", () => {
    expect(
      customerRefundNotice({ orderStatus: "CANCELLED", paymentStatus: "REFUNDED" })?.label,
    ).toBe("Refunded");
  });
});

describe("security and operator view", () => {
  test("no browser role may mutate a refund", () => {
    expect(refundMutationAllowed("authenticated")).toBe(false);
    expect(refundMutationAllowed("anon")).toBe(false);
    expect(refundMutationAllowed("public")).toBe(false);
    expect(refundMutationAllowed(null)).toBe(false);
    expect(refundMutationAllowed("service_role")).toBe(true);
  });

  test("each case maps to exactly one operator action", () => {
    const failed = [request({ state: "FAILED", failureCode: "CARD_DECLINED" })];
    expect(refundOperatorState(null, [], NOW)).toBe("NONE");
    expect(refundOperatorState(operation(), [], NOW)).toBe("READY");
    expect(refundOperatorState(operation({ state: "FAILED", failureCode: "X" }), failed, NOW)).toBe(
      "RETRY",
    );
    expect(
      refundOperatorState(
        operation({ state: "UNKNOWN" }),
        [request({ state: "UNKNOWN", failureCode: "X" })],
        NOW,
      ),
    ).toBe("RECONCILE");
    expect(
      refundOperatorState(
        operation({ state: "CONFIRMED", providerRefundId: PROVIDER_REFUND }),
        [],
        NOW,
      ),
    ).toBe("DONE");
    expect(
      refundOperatorState(
        operation({ state: "UNKNOWN" }),
        [request({ state: "UNKNOWN", failureCode: "X" })],
        NOW + 2 * 86_400_000,
      ),
    ).toBe("STALE");
  });
});
