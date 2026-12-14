import { createFileRoute } from "@tanstack/react-router";
import { parseVerifyPaymentRequest } from "@/lib/payment-core";
import {
  authenticateCaller,
  checkOrigin,
  completePaymentSession,
  isJsonRequest,
  methodNotAllowed,
  paymentFailure,
  paymentJson,
  rateLimitResponse,
  readJsonBody,
  verifyPaymentLimiter,
} from "@/lib/payment-api.server";

/**
 * POST /api/payments/verify — verifies the Checkout handler response.
 *
 * SECURITY
 *  - A browser "success" flag is never trusted: the HMAC is computed here with the
 *    server-only key secret and compared in constant time.
 *  - The attempt must belong to the signed-in customer and to the named order.
 *  - The amount that reaches the database is read back from the attempt row.
 *  - A repeated verification is idempotent: the RPC returns the recorded state.
 *  - Safe for retries: an unverifiable response is never turned into a PAID order.
 */
export const Route = createFileRoute("/api/payments/verify")({
  server: {
    handlers: {
      GET: () => methodNotAllowed("POST"),
      POST: async ({ request }) => {
        if (!checkOrigin(request)) return paymentFailure("CROSS_ORIGIN_FORBIDDEN", 403);
        if (!isJsonRequest(request)) return paymentFailure("INVALID_REQUEST", 415);

        const caller = await authenticateCaller(request);
        if (!caller.ok) return caller.response;

        const limited = rateLimitResponse(verifyPaymentLimiter(caller.userId));
        if (limited) return limited;

        const body = await readJsonBody(request);
        if (!body.ok) return body.response;

        const parsed = parseVerifyPaymentRequest(body.value);
        if (!parsed.ok) return paymentFailure("INVALID_REQUEST", 400);

        const result = await completePaymentSession({
          customerId: caller.userId,
          orderId: parsed.orderId,
          providerOrderId: parsed.providerOrderId,
          providerPaymentId: parsed.providerPaymentId,
          signature: parsed.signature,
        });
        if (!result.ok) return paymentFailure(result.code, result.status);

        return paymentJson({
          ok: true,
          paymentStatus: result.paymentStatus,
          attemptStatus: result.attemptStatus,
          outcome: result.outcome,
          evidence: result.evidence,
        });
      },
    },
  },
});
