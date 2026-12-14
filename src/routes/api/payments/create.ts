import { createFileRoute } from "@tanstack/react-router";
import { parseCreatePaymentRequest } from "@/lib/payment-core";
import {
  authenticateCaller,
  checkOrigin,
  createPaymentLimiter,
  isJsonRequest,
  methodNotAllowed,
  paymentFailure,
  paymentJson,
  rateLimitResponse,
  readJsonBody,
  startPaymentSession,
} from "@/lib/payment-api.server";

/**
 * POST /api/payments/create — starts (or resumes) one online payment attempt.
 *
 * SECURITY
 *  - The customer id comes from the verified Supabase session, never from the body.
 *  - The order must belong to that customer; the RPC re-checks ownership and state.
 *  - The amount is derived from `orders.total` inside `create_payment_attempt()`.
 *  - Only the public key id, the provider order id and the display data go back.
 *  - Same-origin only, JSON only, small body, rate limited per customer.
 */
export const Route = createFileRoute("/api/payments/create")({
  server: {
    handlers: {
      GET: () => methodNotAllowed("POST"),
      POST: async ({ request }) => {
        if (!checkOrigin(request)) return paymentFailure("CROSS_ORIGIN_FORBIDDEN", 403);
        if (!isJsonRequest(request)) return paymentFailure("INVALID_REQUEST", 415);

        const caller = await authenticateCaller(request);
        if (!caller.ok) return caller.response;

        const limited = rateLimitResponse(createPaymentLimiter(caller.userId));
        if (limited) return limited;

        const body = await readJsonBody(request);
        if (!body.ok) return body.response;

        const parsed = parseCreatePaymentRequest(body.value);
        if (!parsed.ok) return paymentFailure("INVALID_REQUEST", 400);

        const started = await startPaymentSession({
          customerId: caller.userId,
          orderId: parsed.orderId,
          idempotencyKey: parsed.idempotencyKey,
        });
        if (!started.ok) return paymentFailure(started.code, started.status);

        const config = process.env.RAZORPAY_KEY_ID?.trim() ?? "";
        if (!config) return paymentFailure("PAYMENT_NOT_CONFIGURED", 503);

        return paymentJson({
          ok: true,
          keyId: config,
          attemptId: started.session.attemptId,
          providerOrderId: started.session.providerOrderId,
          amountPaise: started.session.amountPaise,
          currency: started.session.currency,
          orderNumber: started.session.orderNumber,
          receipt: started.session.receipt,
        });
      },
    },
  },
});
