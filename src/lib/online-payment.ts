/**
 * Browser transport for the online payment flow (Phase G5).
 *
 * Contains the only places that touch the network, the Supabase session and the
 * Razorpay Checkout script. The ordering rules live in `online-payment-core.ts`.
 *
 * The browser receives the public key id, the provider order id and the display
 * data. It never receives a secret, never chooses an amount and never writes
 * `payment_status`.
 */
import { supabase } from "@/integrations/supabase/client";
import { paymentErrorCodeFromResponse, paymentErrorMessage } from "./payment-core";
import {
  runOnlinePayment,
  type CheckoutOutcome,
  type OnlinePaymentResult,
  type PaymentSessionData,
  type SessionResult,
  type VerifyResult,
} from "./online-payment-core";

const CHECKOUT_SCRIPT_URL = "https://checkout.razorpay.com/v1/checkout.js";

type JsonResponse = { status: number; json: unknown };

async function authorizationHeader(): Promise<Record<string, string>> {
  try {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    return token ? { authorization: `Bearer ${token}` } : {};
  } catch {
    return {};
  }
}

async function postJson(path: string, body: unknown): Promise<JsonResponse> {
  try {
    const response = await fetch(path, {
      method: "POST",
      headers: { "content-type": "application/json", ...(await authorizationHeader()) },
      body: JSON.stringify(body),
    });
    const json: unknown = await response.json().catch(() => null);
    return { status: response.status, json };
  } catch {
    // Offline, DNS failure or an aborted request: the outcome is unknown.
    return { status: 0, json: null };
  }
}

const asRecord = (value: unknown): Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};

const asText = (value: unknown): string => (typeof value === "string" ? value : "");

async function createSession(input: { orderId: string }): Promise<SessionResult> {
  const { status, json } = await postJson("/api/payments/create", { orderId: input.orderId });
  if (status === 0) {
    return { ok: false, code: "NETWORK_ERROR", message: paymentErrorMessage("NETWORK_ERROR") };
  }

  const payload = asRecord(json);
  if (status !== 200 || payload.ok !== true) {
    const code = paymentErrorCodeFromResponse(payload);
    return { ok: false, code, message: paymentErrorMessage(code) };
  }

  const amountPaise = typeof payload.amountPaise === "number" ? Math.trunc(payload.amountPaise) : 0;
  const session: PaymentSessionData = {
    attemptId: asText(payload.attemptId),
    providerOrderId: asText(payload.providerOrderId),
    amountPaise,
    currency: asText(payload.currency) || "INR",
    keyId: asText(payload.keyId),
    orderNumber: asText(payload.orderNumber),
  };

  if (!session.attemptId || !session.providerOrderId || !session.keyId || session.amountPaise <= 0) {
    return { ok: false, code: "PAYMENT_FAILED", message: paymentErrorMessage("PAYMENT_FAILED") };
  }
  return { ok: true, session };
}

async function verifyPayment(input: {
  orderId: string;
  providerOrderId: string;
  providerPaymentId: string;
  signature: string;
}): Promise<VerifyResult> {
  const { status, json } = await postJson("/api/payments/verify", {
    orderId: input.orderId,
    razorpay_order_id: input.providerOrderId,
    razorpay_payment_id: input.providerPaymentId,
    razorpay_signature: input.signature,
  });
  if (status === 0) {
    return { ok: false, code: "NETWORK_ERROR", message: paymentErrorMessage("NETWORK_ERROR") };
  }

  const payload = asRecord(json);
  if (status !== 200 || payload.ok !== true) {
    const code = paymentErrorCodeFromResponse(payload);
    return { ok: false, code, message: paymentErrorMessage(code) };
  }
  return {
    ok: true,
    paymentStatus: asText(payload.paymentStatus),
    attemptStatus: asText(payload.attemptStatus),
  };
}

async function reportFailure(input: {
  orderId: string;
  attemptId: string;
  code: string;
}): Promise<void> {
  // Best effort: a failure report must never break the customer's flow.
  await postJson("/api/payments/failed", {
    orderId: input.orderId,
    attemptId: input.attemptId,
    code: input.code,
  });
}

type RazorpayInstance = {
  open: () => void;
  close: () => void;
  on: (event: string, handler: (payload: unknown) => void) => void;
};

type RazorpayConstructor = new (options: Record<string, unknown>) => RazorpayInstance;

let checkoutScript: Promise<boolean> | null = null;

function loadCheckoutScript(): Promise<boolean> {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return Promise.resolve(false);
  }
  const global = window as unknown as { Razorpay?: unknown };
  if (global.Razorpay) return Promise.resolve(true);

  if (!checkoutScript) {
    checkoutScript = new Promise<boolean>((resolve) => {
      const script = document.createElement("script");
      script.src = CHECKOUT_SCRIPT_URL;
      script.async = true;
      script.onload = () => resolve(true);
      script.onerror = () => {
        // Allow a later attempt to load it again.
        checkoutScript = null;
        resolve(false);
      };
      document.body.appendChild(script);
    });
  }
  return checkoutScript;
}

async function openCheckout(session: PaymentSessionData): Promise<CheckoutOutcome> {
  const loaded = await loadCheckoutScript();
  if (!loaded || typeof window === "undefined") return { kind: "unavailable" };

  const Razorpay = (window as unknown as { Razorpay?: RazorpayConstructor }).Razorpay;
  if (!Razorpay) return { kind: "unavailable" };

  return new Promise<CheckoutOutcome>((resolve) => {
    let settled = false;
    const finish = (outcome: CheckoutOutcome) => {
      if (settled) return;
      settled = true;
      resolve(outcome);
    };

    try {
      const instance = new Razorpay({
        key: session.keyId,
        order_id: session.providerOrderId,
        amount: session.amountPaise,
        currency: session.currency,
        name: "DoorDrop",
        description: `Order #${session.orderNumber}`,
        handler: (response: unknown) => {
          const value = asRecord(response);
          const providerOrderId = asText(value.razorpay_order_id);
          const providerPaymentId = asText(value.razorpay_payment_id);
          const signature = asText(value.razorpay_signature);
          if (!providerOrderId || !providerPaymentId || !signature) {
            finish({ kind: "failed" });
            return;
          }
          finish({ kind: "paid", providerOrderId, providerPaymentId, signature });
        },
        modal: {
          backdropclose: false,
          escape: true,
          ondismiss: () => finish({ kind: "dismissed" }),
        },
      });

      instance.on("payment.failed", () => finish({ kind: "failed" }));
      instance.open();
    } catch {
      finish({ kind: "unavailable" });
    }
  });
}

const inFlight = new Map<string, Promise<OnlinePaymentResult>>();

/**
 * Starts one online payment for an order. A second call for the same order while the
 * first is running joins it, so a double click cannot open two checkouts.
 */
export function startOnlinePayment(input: {
  orderId: string;
  orderNumber: string;
}): Promise<OnlinePaymentResult> {
  const running = inFlight.get(input.orderId);
  if (running) return running;

  const run = runOnlinePayment(
    {
      createSession,
      openCheckout,
      verify: verifyPayment,
      reportFailure,
    },
    { orderId: input.orderId },
  ).finally(() => {
    inFlight.delete(input.orderId);
  });

  inFlight.set(input.orderId, run);
  return run;
}
