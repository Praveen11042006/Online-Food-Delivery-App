/**
 * Refund state machine (Phase G7, corrected in G7.1.1). Source only.
 *
 * Two levels, on purpose:
 *
 *   OPERATION — `payment_refunds`, one per payment attempt. Long lived, and
 *   `CONFIRMED` is terminal. It carries the stable receipt `ddrefund_<attempt hex>`.
 *
 *   REQUEST — `payment_refund_requests`, one per provider request. Each request has
 *   its own identity, its own receipt reference `ddrefund_<attempt hex>_r<n>`, and its
 *   own immutable `authorized_at`. A retry creates a new request row; it never reuses
 *   an old timestamp or an old request id.
 *
 * Why this split (the G7.1.1 corrections):
 *  - the claim token no longer has to survive the provider call: an outcome is tied to
 *    the request row, not to the claim, so a webhook or a late worker can record it;
 *  - `provider_requested_at` is per request and immutable, so a retry cannot contradict
 *    it;
 *  - a stale worker can only write its own request row, and the operation state is
 *    derived from all requests, so it cannot overwrite a newer worker's result;
 *  - a webhook can record a confirmed failure without holding a worker claim.
 *
 * Nothing here touches a database, the network or Razorpay. It is the shared vocabulary
 * and the unit-test surface. The database enforces the rest (unique keys, one open
 * request per operation, row locks, service-role-only RPCs).
 */

/** Operation state. `UNKNOWN` exists so an ambiguous outcome is never called a failure. */
export const REFUND_STATES = ["PROCESSING", "CONFIRMED", "FAILED", "UNKNOWN"] as const;
export type RefundState = (typeof REFUND_STATES)[number];

/** Request state. One row per provider request. */
export const REFUND_REQUEST_STATES = [
  "AUTHORIZED",
  "SUBMITTED",
  "SUCCEEDED",
  "FAILED",
  "UNKNOWN",
] as const;
export type RefundRequestState = (typeof REFUND_REQUEST_STATES)[number];

export const REFUND_PROVIDER_ID_PATTERN = /^rfnd_[A-Za-z0-9]{6,64}$/;
export const REFUND_RECEIPT_PATTERN = /^ddrefund_[0-9a-f]{32}$/;
export const REFUND_REQUEST_RECEIPT_PATTERN = /^ddrefund_[0-9a-f]{32}_r[1-9][0-9]{0,2}$/;
export const REFUND_FAILURE_CODE_PATTERN = /^[A-Z0-9_]{3,64}$/;

/** Evidence provenance. Only provider-sourced evidence can confirm or fail a refund. */
export const EVIDENCE_SOURCES = ["api_verified", "webhook_verified", "worker_reported"] as const;
export type EvidenceSource = (typeof EVIDENCE_SOURCES)[number];

export const DEFAULT_REFUND_LEASE_MS = 10 * 60 * 1000;
export const MIN_REFUND_LEASE_SECONDS = 60;
export const MAX_REFUND_LEASE_SECONDS = 3600;
/** More than this many requests is an incident, not a routine retry. */
export const MAX_REFUND_REQUEST_NUMBER = 5;
export const REFUND_STALE_TARGET_MS = 24 * 60 * 60 * 1000;

export function partialRefundsSupported(): false {
  return false;
}

/** Pure mirror of the SQL grants. The database remains the real boundary. */
export const REFUND_RPC_GRANTS = Object.freeze({
  service_role: true,
  anon: false,
  authenticated: false,
  public: false,
});

export function refundMutationAllowed(role: string | null | undefined): boolean {
  if (!role) return false;
  return REFUND_RPC_GRANTS[role as keyof typeof REFUND_RPC_GRANTS] === true;
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Stable operation receipt. */
export function refundReceiptFor(attemptId: string): string | null {
  if (!UUID_PATTERN.test(attemptId)) return null;
  return `ddrefund_${attemptId.toLowerCase().replace(/-/g, "")}`;
}

/** Per-request receipt reference: the operation receipt plus the request number. */
export function requestReceiptFor(attemptId: string, requestNumber: number): string | null {
  const receipt = refundReceiptFor(attemptId);
  if (!receipt) return null;
  if (!Number.isInteger(requestNumber) || requestNumber < 1) return null;
  if (requestNumber > MAX_REFUND_REQUEST_NUMBER + 95) return null;
  return `${receipt}_r${requestNumber}`;
}

export function isValidRefundProviderId(value: unknown): value is string {
  return typeof value === "string" && REFUND_PROVIDER_ID_PATTERN.test(value);
}

export type RefundObligation = {
  attemptId: string;
  attemptStatus: string;
  orderStatus: string;
  capturedAmountPaise: number;
  currency: string;
  providerPaymentId: string | null;
};

export type CanRefundResult = { ok: true } | { ok: false; code: string };

/** A refund may only start from an attempt that already owes one. */
export function canCreateRefundObligation(obligation: RefundObligation): CanRefundResult {
  if (obligation.attemptStatus !== "REFUND_PENDING") {
    return { ok: false, code: "ATTEMPT_NOT_REFUND_PENDING" };
  }
  if (obligation.orderStatus !== "CANCELLED") return { ok: false, code: "ORDER_NOT_CANCELLED" };
  if (!Number.isInteger(obligation.capturedAmountPaise) || obligation.capturedAmountPaise <= 0) {
    return { ok: false, code: "REFUND_AMOUNT_INVALID" };
  }
  if (obligation.currency !== "INR") return { ok: false, code: "CURRENCY_MISMATCH" };
  if (!obligation.providerPaymentId) return { ok: false, code: "MISSING_PROVIDER_PAYMENT_ID" };
  return { ok: true };
}

/** The long-lived refund operation. No request timestamp lives here any more. */
export type RefundRecord = {
  id: string;
  attemptId: string;
  state: RefundState;
  amountPaise: number;
  currency: string;
  providerRefundId: string | null;
  receipt: string;
  claimToken: string | null;
  claimedAtMs: number | null;
  confirmedAtMs: number | null;
  failureCode: string | null;
};

/** One provider request. Immutable identity, immutable authorization time. */
export type RefundRequestRecord = {
  id: string;
  refundId: string;
  requestNumber: number;
  receiptReference: string;
  state: RefundRequestState;
  authorizedAtMs: number;
  submittedAtMs: number | null;
  resolvedAtMs: number | null;
  providerRefundId: string | null;
  failureCode: string | null;
};

const isOpenRequest = (request: RefundRequestRecord): boolean =>
  request.state === "AUTHORIZED" || request.state === "SUBMITTED";

export function openRequest(requests: readonly RefundRequestRecord[]): RefundRequestRecord | null {
  return requests.find(isOpenRequest) ?? null;
}

export function latestRequest(
  requests: readonly RefundRequestRecord[],
): RefundRequestRecord | null {
  let latest: RefundRequestRecord | null = null;
  for (const request of requests) {
    if (!latest || request.requestNumber > latest.requestNumber) latest = request;
  }
  return latest;
}

/**
 * The operation state is derived, never guessed:
 *  - any SUCCEEDED request → CONFIRMED;
 *  - an open request → PROCESSING;
 *  - an UNKNOWN request and nothing open → UNKNOWN;
 *  - every request FAILED → FAILED;
 *  - no requests yet → PROCESSING.
 */
export function operationStateFromRequests(requests: readonly RefundRequestRecord[]): RefundState {
  if (requests.some((request) => request.state === "SUCCEEDED")) return "CONFIRMED";
  if (requests.some(isOpenRequest)) return "PROCESSING";
  if (requests.some((request) => request.state === "UNKNOWN")) return "UNKNOWN";
  if (requests.length > 0 && requests.every((request) => request.state === "FAILED")) {
    return "FAILED";
  }
  return "PROCESSING";
}

/**
 * A retry is allowed only when the last request was a provider-confirmed failure and
 * nothing is open or succeeded. An ambiguous request is never retryable.
 */
export function isRetryEligible(
  operation: RefundRecord,
  requests: readonly RefundRequestRecord[],
): { ok: true } | { ok: false; code: string } {
  if (operation.state === "CONFIRMED") return { ok: false, code: "REFUND_ALREADY_COMPLETED" };
  if (openRequest(requests)) return { ok: false, code: "REFUND_REQUEST_OPEN" };
  const latest = latestRequest(requests);
  if (!latest) return { ok: false, code: "REFUND_REQUEST_MISSING" };
  if (latest.state === "UNKNOWN") return { ok: false, code: "REFUND_OUTCOME_UNKNOWN" };
  if (latest.state !== "FAILED" || !latest.failureCode) {
    return { ok: false, code: "REFUND_RETRY_NOT_EVIDENCED" };
  }
  if (latest.requestNumber >= MAX_REFUND_REQUEST_NUMBER) {
    return { ok: false, code: "REFUND_REQUEST_LIMIT" };
  }
  if (requests.some((request) => request.state === "SUCCEEDED")) {
    return { ok: false, code: "REFUND_ALREADY_COMPLETED" };
  }
  return { ok: true };
}

export type ClaimDecision =
  | { action: "CLAIM"; claimToken: string }
  | { action: "CONFIRMED" }
  | { action: "IN_PROGRESS"; retryAfterMs: number }
  | { action: "RECONCILE"; reason: string }
  | { action: "REFUSED"; code: string };

/**
 * Decides whether this worker may hold the operation claim.
 *
 * The claim is about "who may create and submit the next request", not about who may
 * record an outcome. Outcomes are evidence-based and need no claim.
 */
export function decideRefundClaim(input: {
  obligation: RefundObligation;
  record: RefundRecord | null;
  requests: readonly RefundRequestRecord[];
  claimToken: string;
  nowMs: number;
  leaseMs?: number;
}): ClaimDecision {
  const allowed = canCreateRefundObligation(input.obligation);
  if (!allowed.ok) return { action: "REFUSED", code: allowed.code };
  if (!input.claimToken) return { action: "REFUSED", code: "CLAIM_TOKEN_REQUIRED" };

  const record = input.record;
  if (!record) return { action: "CLAIM", claimToken: input.claimToken };

  if (record.amountPaise !== input.obligation.capturedAmountPaise) {
    return { action: "REFUSED", code: "REFUND_AMOUNT_MISMATCH" };
  }
  if (record.state === "CONFIRMED") return { action: "CONFIRMED" };

  const open = openRequest(input.requests);
  if (open) {
    // Someone owns the request that may already exist. Never send a second one.
    return { action: "IN_PROGRESS", retryAfterMs: 0 };
  }

  const latest = latestRequest(input.requests);
  if (latest?.state === "UNKNOWN" || record.state === "UNKNOWN") {
    return { action: "RECONCILE", reason: "UNKNOWN_PROVIDER_OUTCOME" };
  }

  if (latest?.state === "FAILED") {
    const retry = isRetryEligible(record, input.requests);
    return retry.ok
      ? { action: "CLAIM", claimToken: input.claimToken }
      : { action: "REFUSED", code: retry.code };
  }

  // No request yet: a live claim blocks other workers; an expired one is safe to take.
  const leaseMs = input.leaseMs ?? DEFAULT_REFUND_LEASE_MS;
  if (record.claimedAtMs !== null && input.nowMs - record.claimedAtMs < leaseMs) {
    return {
      action: "IN_PROGRESS",
      retryAfterMs: Math.max(0, record.claimedAtMs + leaseMs - input.nowMs),
    };
  }

  return { action: "CLAIM", claimToken: input.claimToken };
}

export type AuthorizeDecision =
  | { action: "AUTHORIZE"; requestNumber: number; receiptReference: string }
  | { action: "REFUSE"; code: string };

/**
 * Authorizes exactly one provider request. Requires the current claim token, so a
 * worker whose lease was reassigned cannot start a request.
 */
export function decideRequestAuthorization(input: {
  obligation: RefundObligation;
  operation: RefundRecord;
  requests: readonly RefundRequestRecord[];
  claimToken: string;
  nowMs: number;
  leaseMs?: number;
}): AuthorizeDecision {
  const allowed = canCreateRefundObligation(input.obligation);
  if (!allowed.ok) return { action: "REFUSE", code: allowed.code };

  const { operation } = input;
  if (operation.state === "CONFIRMED")
    return { action: "REFUSE", code: "REFUND_ALREADY_COMPLETED" };
  if (!input.claimToken) return { action: "REFUSE", code: "CLAIM_TOKEN_REQUIRED" };
  if (operation.claimToken !== input.claimToken) return { action: "REFUSE", code: "CLAIM_STALE" };

  const leaseMs = input.leaseMs ?? DEFAULT_REFUND_LEASE_MS;
  if (operation.claimedAtMs === null || input.nowMs - operation.claimedAtMs >= leaseMs) {
    return { action: "REFUSE", code: "CLAIM_EXPIRED" };
  }

  const open = openRequest(input.requests);
  if (open) return { action: "REFUSE", code: "REFUND_REQUEST_OPEN" };
  if (input.requests.some((request) => request.state === "UNKNOWN")) {
    return { action: "REFUSE", code: "REFUND_OUTCOME_UNKNOWN" };
  }

  const latest = latestRequest(input.requests);
  if (latest) {
    if (latest.state !== "FAILED" || !latest.failureCode) {
      return { action: "REFUSE", code: "REFUND_RETRY_NOT_EVIDENCED" };
    }
    if (latest.requestNumber >= MAX_REFUND_REQUEST_NUMBER) {
      return { action: "REFUSE", code: "REFUND_REQUEST_LIMIT" };
    }
  }

  const requestNumber = (latest?.requestNumber ?? 0) + 1;
  const receiptReference = requestReceiptFor(operation.attemptId, requestNumber);
  if (!receiptReference) return { action: "REFUSE", code: "REFUND_RECEIPT_INVALID" };

  return { action: "AUTHORIZE", requestNumber, receiptReference };
}

export type ProviderRefundOutcome =
  | { kind: "accepted"; providerRefundId: string }
  | { kind: "succeeded"; providerRefundId: string; amountPaise: number; currency: string }
  | { kind: "failed_evidence"; code: string; providerRefundId: string | null }
  | { kind: "timeout" };

export type RefundAuditEntry = {
  attemptId: string;
  refundId: string;
  requestId: string | null;
  from: string;
  to: string;
  providerRefundId: string | null;
  source: EvidenceSource;
  code: string | null;
  atMs: number;
};

export type ApplyOutcomeResult =
  | {
      ok: true;
      request: RefundRequestRecord | null;
      operation: RefundRecord;
      audits: RefundAuditEntry[];
      orderPaymentStatus: "REFUNDED" | "PAID";
    }
  | {
      ok: false;
      code: string;
      request: RefundRequestRecord | null;
      operation: RefundRecord | null;
      audits: RefundAuditEntry[];
    };

const audit = (input: {
  obligationAttemptId: string;
  operation: RefundRecord;
  requestId: string | null;
  from: string;
  to: string;
  providerRefundId: string | null;
  source: EvidenceSource;
  code: string | null;
  atMs: number;
}): RefundAuditEntry => ({
  attemptId: input.obligationAttemptId,
  refundId: input.operation.id,
  requestId: input.requestId,
  from: input.from,
  to: input.to,
  providerRefundId: input.providerRefundId,
  source: input.source,
  code: input.code,
  atMs: input.atMs,
});

/**
 * Applies provider evidence to one request and recomputes the operation state.
 *
 * `CONFIRMED` on the operation is terminal. A late failure cannot undo it. A late
 * success can still confirm after an earlier failure, because evidence only moves the
 * operation forward.
 */
export function applyRequestOutcome(input: {
  obligation: RefundObligation;
  operation: RefundRecord;
  requests: readonly RefundRequestRecord[];
  request: RefundRequestRecord | null;
  outcome: ProviderRefundOutcome;
  source: EvidenceSource;
  nowMs: number;
}): ApplyOutcomeResult {
  const { operation, request, outcome, source, nowMs } = input;
  const fail = (code: string): ApplyOutcomeResult => ({
    ok: false,
    code,
    request: null,
    operation: null,
    audits: [],
  });

  if (!EVIDENCE_SOURCES.includes(source)) return fail("EVIDENCE_SOURCE_INVALID");
  if (outcome.kind !== "timeout" && source === "worker_reported") {
    return fail("EVIDENCE_SOURCE_INVALID");
  }

  // The terminal state wins over every request-level rule.
  if (operation.state === "CONFIRMED") {
    if (outcome.kind === "succeeded" && outcome.providerRefundId === operation.providerRefundId) {
      return { ok: true, request, operation, audits: [], orderPaymentStatus: "REFUNDED" };
    }
    return fail("REFUND_ALREADY_COMPLETED");
  }

  // Only a success may be recorded without a local request row (a refund issued outside
  // the worker is still money returned). Every other outcome must name its request, so a
  // webhook can never invent one.
  if (outcome.kind !== "succeeded" && request === null) {
    return fail("REFUND_REQUEST_NOT_FOUND");
  }
  if (request !== null) {
    if (request.state === "SUCCEEDED" && outcome.kind !== "succeeded") {
      return fail("REFUND_REQUEST_ALREADY_SUCCEEDED");
    }
    if (
      outcome.kind === "accepted" &&
      request.state !== "AUTHORIZED" &&
      request.state !== "SUBMITTED"
    ) {
      return fail("REFUND_REQUEST_STATE_INVALID");
    }
    if (outcome.kind === "timeout" && request.state === "FAILED") {
      return fail("REFUND_REQUEST_STATE_INVALID");
    }
  }

  const baseRequest =
    request ??
    ({
      id: "",
      refundId: operation.id,
      requestNumber: 0,
      receiptReference: "",
      state: "AUTHORIZED",
      authorizedAtMs: nowMs,
      submittedAtMs: null,
      resolvedAtMs: null,
      providerRefundId: null,
      failureCode: null,
    } satisfies RefundRequestRecord);
  // `request` is non-null for every kind except a success, which may stand alone.
  const hasRequest = request !== null;

  const withState = (
    nextState: RefundRequestState,
    patch: Partial<RefundRequestRecord>,
    resolvedAtMs: number | null = nowMs,
  ): RefundRequestRecord => ({
    ...baseRequest,
    ...patch,
    state: nextState,
    resolvedAtMs,
  });

  const mergeRequests = (nextRequest: RefundRequestRecord): RefundRequestRecord[] =>
    request
      ? input.requests.map((entry) => (entry.id === nextRequest.id ? nextRequest : entry))
      : [...input.requests, nextRequest];

  switch (outcome.kind) {
    case "timeout": {
      const nextRequest = withState("UNKNOWN", { failureCode: "PROVIDER_TIMEOUT" });
      const requests = mergeRequests(nextRequest);
      const operationState = operationStateFromRequests(requests);
      return {
        ok: true,
        request: nextRequest,
        operation: {
          ...operation,
          state: operationState,
          failureCode: nextRequest.failureCode,
          claimToken: null,
          claimedAtMs: null,
        },
        audits: [
          audit({
            obligationAttemptId: input.obligation.attemptId,
            operation,
            requestId: nextRequest.id || null,
            from: baseRequest.state,
            to: "UNKNOWN",
            providerRefundId: null,
            source,
            code: "PROVIDER_TIMEOUT",
            atMs: nowMs,
          }),
        ],
        orderPaymentStatus: "PAID",
      };
    }

    case "accepted": {
      if (!isValidRefundProviderId(outcome.providerRefundId))
        return fail("INVALID_PROVIDER_REFUND_ID");
      const conflict = conflictingProviderId({
        providerRefundId: outcome.providerRefundId,
        operation,
        requests: input.requests,
      });
      if (conflict) return fail("REFUND_PROVIDER_CONFLICT");
      // Acceptance is not resolution: the request stays open until it settles.
      const nextRequest = withState(
        "SUBMITTED",
        {
          providerRefundId: outcome.providerRefundId,
          submittedAtMs: baseRequest.submittedAtMs ?? nowMs,
        },
        null,
      );
      return {
        ok: true,
        request: nextRequest,
        operation,
        audits: [
          audit({
            obligationAttemptId: input.obligation.attemptId,
            operation,
            requestId: nextRequest.id || null,
            from: baseRequest.state,
            to: "SUBMITTED",
            providerRefundId: outcome.providerRefundId,
            source,
            code: null,
            atMs: nowMs,
          }),
        ],
        orderPaymentStatus: "PAID",
      };
    }

    case "failed_evidence": {
      const code = typeof outcome.code === "string" ? outcome.code.trim().toUpperCase() : "";
      if (!REFUND_FAILURE_CODE_PATTERN.test(code)) return fail("INVALID_FAILURE_CODE");
      if (isValidRefundProviderId(outcome.providerRefundId)) return fail("EVIDENCE_CONFLICT");

      const nextRequest = withState("FAILED", { failureCode: code, providerRefundId: null });
      const requests = mergeRequests(nextRequest);
      const operationState = operationStateFromRequests(requests);
      return {
        ok: true,
        request: nextRequest,
        operation: {
          ...operation,
          state: operationState,
          failureCode: code,
          claimToken: null,
          claimedAtMs: null,
        },
        audits: [
          audit({
            obligationAttemptId: input.obligation.attemptId,
            operation,
            requestId: nextRequest.id || null,
            from: baseRequest.state,
            to: "FAILED",
            providerRefundId: null,
            source,
            code,
            atMs: nowMs,
          }),
        ],
        orderPaymentStatus: "PAID",
      };
    }

    case "succeeded": {
      if (!isValidRefundProviderId(outcome.providerRefundId))
        return fail("INVALID_PROVIDER_REFUND_ID");
      if (outcome.currency !== "INR") return fail("CURRENCY_MISMATCH");
      if (outcome.currency !== operation.currency) return fail("CURRENCY_MISMATCH");
      if (outcome.amountPaise > operation.amountPaise) return fail("REFUND_EXCEEDS_CAPTURE");
      if (outcome.amountPaise !== operation.amountPaise) return fail("REFUND_AMOUNT_MISMATCH");

      // Stored evidence is never replaced: a different id at the operation or at any
      // request is a conflict, not an update.
      if (
        operation.providerRefundId !== null &&
        operation.providerRefundId !== outcome.providerRefundId
      ) {
        return fail("REFUND_PROVIDER_CONFLICT");
      }
      if (
        conflictingProviderId({
          providerRefundId: outcome.providerRefundId,
          operation,
          requests: input.requests,
        })
      ) {
        return fail("REFUND_PROVIDER_CONFLICT");
      }

      const nextRequest = hasRequest
        ? withState("SUCCEEDED", { providerRefundId: outcome.providerRefundId })
        : null;
      const nextOperation: RefundRecord = {
        ...operation,
        state: "CONFIRMED",
        providerRefundId: outcome.providerRefundId,
        confirmedAtMs: nowMs,
        failureCode: null,
        claimToken: null,
        claimedAtMs: null,
      };
      return {
        ok: true,
        request: nextRequest,
        operation: nextOperation,
        audits: [
          ...(nextRequest
            ? [
                audit({
                  obligationAttemptId: input.obligation.attemptId,
                  operation,
                  requestId: nextRequest.id,
                  from: baseRequest.state,
                  to: "SUCCEEDED",
                  providerRefundId: outcome.providerRefundId,
                  source,
                  code: null,
                  atMs: nowMs,
                }),
              ]
            : []),
          audit({
            obligationAttemptId: input.obligation.attemptId,
            operation,
            requestId: nextRequest?.id ?? null,
            from: operation.state,
            to: "CONFIRMED",
            providerRefundId: outcome.providerRefundId,
            source,
            code: null,
            atMs: nowMs,
          }),
        ],
        orderPaymentStatus: "REFUNDED",
      };
    }

    default:
      return fail("UNKNOWN_PROVIDER_OUTCOME");
  }
}

/** A provider refund id belongs to exactly one request and one operation. */
function conflictingProviderId(input: {
  providerRefundId: string;
  operation: RefundRecord;
  requests: readonly RefundRequestRecord[];
}): string | null {
  if (
    input.operation.providerRefundId !== null &&
    input.operation.providerRefundId !== input.providerRefundId
  ) {
    return input.operation.providerRefundId;
  }
  const holder = input.requests.find(
    (request) =>
      request.providerRefundId !== null && request.providerRefundId !== input.providerRefundId,
  );
  return holder?.providerRefundId ?? null;
}

/** Maps a provider refund status string to the local vocabulary (reconciliation aid). */
export function reconcileProviderStatus(status: unknown): RefundState {
  if (typeof status !== "string") return "UNKNOWN";
  switch (status.trim().toLowerCase()) {
    case "processed":
      return "CONFIRMED";
    case "pending":
    case "created":
    case "initiated":
      return "PROCESSING";
    case "failed":
    case "cancelled":
      return "FAILED";
    default:
      return "UNKNOWN";
  }
}

/** What a reconciliation pass decides for a webhook event (G7.4). Pure mapping. */
export type RefundWebhookPlan =
  | { action: "RECORD_IDENTITY" }
  | { action: "CONFIRM" }
  | { action: "RECORD_FAILURE" }
  | { action: "IGNORE"; code: string }
  | { action: "UNSUPPORTED" };

/**
 * Maps a verified `refund.*` event to the one allowed effect. A webhook never
 * authorizes a request, and a `created` event never settles the refund.
 */
export function planRefundWebhook(input: {
  eventType: string;
  refund: {
    providerRefundId: string | null;
    providerPaymentId: string | null;
    amountPaise: number | null;
    currency: string | null;
  } | null;
}): RefundWebhookPlan {
  if (
    input.eventType !== "refund.created" &&
    input.eventType !== "refund.processed" &&
    input.eventType !== "refund.failed"
  ) {
    return { action: "UNSUPPORTED" };
  }
  if (!input.refund) return { action: "IGNORE", code: "EVENT_INCOMPLETE" };
  if (!isValidRefundProviderId(input.refund.providerRefundId)) {
    return { action: "IGNORE", code: "INVALID_PROVIDER_REFUND_ID" };
  }
  if (!input.refund.providerPaymentId) {
    return { action: "IGNORE", code: "EVENT_INCOMPLETE" };
  }
  if (input.eventType === "refund.created") return { action: "RECORD_IDENTITY" };
  if (input.eventType === "refund.failed") return { action: "RECORD_FAILURE" };
  return { action: "CONFIRM" };
}

export type ReconciliationActionKind =
  | "START"
  | "LOOK_UP_PROVIDER"
  | "RETRY"
  | "WAIT"
  | "DONE"
  | "OPERATOR_REVIEW";

export type ReconciliationAction = {
  action: ReconciliationActionKind;
  /** Human code for logs and operator screens. Never a secret. */
  reason: string;
  requestId: string | null;
  requestNumber: number | null;
  receiptReference: string | null;
};

/**
 * One safe next step for a refund operation (G7.5). Pure: it reads state and returns
 * a decision; it never calls a provider, never writes and never retries blind.
 *
 * The important asymmetry: an authorized request may already have reached the
 * provider, so an expired lease is not proof that nothing was sent. Only a request
 * that resolved as a provider-confirmed failure may be retried.
 */
export function planRefundReconciliation(input: {
  operation: RefundRecord | null;
  requests: readonly RefundRequestRecord[];
  nowMs: number;
  /** True only when a verified provider lookup (by receipt reference) is possible. */
  providerLookupAvailable: boolean;
  leaseMs?: number;
  staleAfterMs?: number;
}): ReconciliationAction {
  const { operation, requests, nowMs } = input;
  const staleAfterMs = input.staleAfterMs ?? REFUND_STALE_TARGET_MS;
  const none = (action: ReconciliationActionKind, reason: string): ReconciliationAction => ({
    action,
    reason,
    requestId: null,
    requestNumber: null,
    receiptReference: null,
  });

  if (!operation) return none("START", "NO_OPERATION");
  if (operation.state === "CONFIRMED") return none("DONE", "REFUND_CONFIRMED");

  const latest = latestRequest(requests);
  const at = (action: ReconciliationActionKind, reason: string): ReconciliationAction => ({
    action,
    reason,
    requestId: latest?.id ?? null,
    requestNumber: latest?.requestNumber ?? null,
    receiptReference: latest?.receiptReference ?? null,
  });
  const stale =
    latest !== null && nowMs - (latest.submittedAtMs ?? latest.authorizedAtMs) >= staleAfterMs;

  const open = openRequest(requests);
  if (open) {
    // Sent, or possibly sent: never resubmit. Ask the provider by reference.
    if (input.providerLookupAvailable) {
      return {
        action: "LOOK_UP_PROVIDER",
        reason: open.submittedAtMs === null ? "AUTHORIZED_LOOKUP" : "SUBMITTED_LOOKUP",
        requestId: open.id,
        requestNumber: open.requestNumber,
        receiptReference: open.receiptReference,
      };
    }
    return {
      action: "WAIT",
      reason: stale ? "STALE_NEEDS_OPERATOR" : "AWAITING_LOOKUP",
      requestId: open.id,
      requestNumber: open.requestNumber,
      receiptReference: open.receiptReference,
    };
  }

  if (latest?.state === "UNKNOWN" || operation.state === "UNKNOWN") {
    if (input.providerLookupAvailable) return at("LOOK_UP_PROVIDER", "UNKNOWN_LOOKUP");
    return at("WAIT", stale ? "STALE_NEEDS_OPERATOR" : "UNKNOWN_NEEDS_PROVIDER");
  }

  const retry = isRetryEligible(operation, requests);
  if (retry.ok) return at("RETRY", "PROVIDER_CONFIRMED_FAILURE");
  if (retry.code === "REFUND_ALREADY_COMPLETED") return none("DONE", "REFUND_CONFIRMED");
  if (retry.code === "REFUND_REQUEST_MISSING") return none("START", "NO_REQUEST_YET");
  if (retry.code === "REFUND_REQUEST_OPEN") return at("WAIT", "REQUEST_OPEN");
  if (retry.code === "REFUND_OUTCOME_UNKNOWN") {
    return at("WAIT", stale ? "STALE_NEEDS_OPERATOR" : "UNKNOWN_NEEDS_PROVIDER");
  }
  return at("OPERATOR_REVIEW", retry.code);
}

export type RefundOperatorState =
  | "NONE"
  | "READY"
  | "IN_FLIGHT"
  | "RETRY"
  | "RECONCILE"
  | "DONE"
  | "STALE";

export function refundOperatorState(
  operation: RefundRecord | null,
  requests: readonly RefundRequestRecord[],
  nowMs: number,
  staleAfterMs: number = REFUND_STALE_TARGET_MS,
): RefundOperatorState {
  if (!operation) return "NONE";
  if (operation.state === "CONFIRMED") return "DONE";

  const latest = latestRequest(requests);
  const anchorMs = latest?.authorizedAtMs ?? operation.claimedAtMs ?? 0;
  if (anchorMs > 0 && nowMs - anchorMs >= staleAfterMs) return "STALE";

  if (openRequest(requests)) return "IN_FLIGHT";
  if (operation.state === "UNKNOWN") return "RECONCILE";
  if (operation.state === "FAILED") {
    return isRetryEligible(operation, requests).ok ? "RETRY" : "RECONCILE";
  }
  return "READY";
}
