/**
 * Online payment flow core (Phase G5).
 *
 * The ordering rules of a Razorpay Checkout session, with every side effect injected
 * so the flow is unit testable without a browser, a network or a session:
 *
 *   1. ask the Worker for a session (it owns the attempt and the provider order);
 *   2. open Razorpay Checkout with the returned public data only;
 *   3. always verify on the server afterwards — a Checkout callback is a claim,
 *      never proof;
 *   4. treat "customer closed the modal" and "payment failed" as an attempt-only
 *      failure, so the already-placed order stays payable.
 *
 * Nothing here reads a secret, an amount from the browser or `payment_status`.
 */
import { paymentErrorMessage } from "./payment-core";

export type PaymentSessionData = {
  attemptId: string;
  providerOrderId: string;
  amountPaise: number;
  currency: string;
  keyId: string;
  orderNumber: string;
};

export type SessionResult =
  | { ok: true; session: PaymentSessionData }
  | { ok: false; code: string; message: string };

export type CheckoutOutcome =
  | {
      kind: "paid";
      providerOrderId: string;
      providerPaymentId: string;
      signature: string;
    }
  | { kind: "dismissed" }
  | { kind: "failed" }
  | { kind: "unavailable" };

export type VerifyResult =
  | { ok: true; paymentStatus: string; attemptStatus: string }
  | { ok: false; code: string; message: string };

export type OnlinePaymentDeps = {
  createSession: (input: { orderId: string }) => Promise<SessionResult>;
  openCheckout: (session: PaymentSessionData) => Promise<CheckoutOutcome>;
  verify: (input: {
    orderId: string;
    providerOrderId: string;
    providerPaymentId: string;
    signature: string;
  }) => Promise<VerifyResult>;
  reportFailure: (input: { orderId: string; attemptId: string; code: string }) => Promise<void>;
};

export type OnlinePaymentResult =
  | { ok: true; paymentStatus: string; attemptStatus: string }
  | { ok: false; code: string; message: string };

const failure = (code: string): OnlinePaymentResult => ({
  ok: false,
  code,
  message: paymentErrorMessage(code),
});

/** Runs one complete online payment for an order that already exists. */
export async function runOnlinePayment(
  deps: OnlinePaymentDeps,
  input: { orderId: string },
): Promise<OnlinePaymentResult> {
  const created = await deps.createSession({ orderId: input.orderId });
  if (!created.ok) {
    const code = created.code || "PAYMENT_FAILED";
    return { ok: false, code, message: created.message || paymentErrorMessage(code) };
  }

  const outcome = await deps.openCheckout(created.session);

  if (outcome.kind === "dismissed") {
    await deps.reportFailure({
      orderId: input.orderId,
      attemptId: created.session.attemptId,
      code: "CHECKOUT_DISMISSED",
    });
    return failure("PAYMENT_CANCELLED");
  }

  if (outcome.kind === "unavailable") {
    // The script did not load: no provider interaction happened, so nothing is
    // recorded against the attempt and the same session can be retried.
    return failure("PAYMENT_PROVIDER_UNAVAILABLE");
  }

  if (outcome.kind === "failed") {
    await deps.reportFailure({
      orderId: input.orderId,
      attemptId: created.session.attemptId,
      code: "CHECKOUT_FAILED",
    });
    return failure("PAYMENT_FAILED");
  }

  // Only the server may decide that money was received.
  const verified = await deps.verify({
    orderId: input.orderId,
    providerOrderId: outcome.providerOrderId,
    providerPaymentId: outcome.providerPaymentId,
    signature: outcome.signature,
  });
  if (!verified.ok) {
    const code = verified.code || "PAYMENT_FAILED";
    // No failure is recorded here: a transport or provider outage can happen after
    // the money moved, and the webhook is the backstop that settles it.
    return { ok: false, code, message: verified.message || paymentErrorMessage(code) };
  }

  return {
    ok: true,
    paymentStatus: verified.paymentStatus,
    attemptStatus: verified.attemptStatus,
  };
}

function readEnvFlag(): unknown {
  try {
    // Static member access on purpose: Vite substitutes the value at build time.
    // A dynamic lookup would stay a runtime read and the flag could never turn on.
    return import.meta.env.VITE_ONLINE_PAYMENTS_ENABLED;
  } catch {
    return undefined;
  }
}

/**
 * Online methods stay hidden until the operator switches them on.
 *
 * They need three things that are separate from this code: the payment migration
 * applied (G3), the Worker endpoints deployed with Razorpay secrets (G4) and
 * webhook registration. Flipping `VITE_ONLINE_PAYMENTS_ENABLED=true` is the last step.
 */
/** Only an explicit `true` or `1` turns online payment on; anything else is off. */
export function onlinePaymentsEnabled(value: unknown): boolean {
  return value === "true" || value === "1";
}

export const ONLINE_PAYMENTS_ENABLED = onlinePaymentsEnabled(readEnvFlag());
