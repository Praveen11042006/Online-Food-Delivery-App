import { createFileRoute } from "@tanstack/react-router";
import { parseFailureRequest } from "@/lib/payment-core";
import {
  authenticateCaller,
  checkOrigin,
  failPaymentLimiter,
  isJsonRequest,
  methodNotAllowed,
  paymentFailure,
  paymentJson,
  rateLimitResponse,
  readJsonBody,
  recordPaymentFailure,
} from "@/lib/payment-api.server";

/**
 * POST /api/payments/failed — records an abandoned or failed attempt.
 *
 * The browser may report "the customer closed the modal" or "the call failed"; it may
 * not choose the code freely (a fixed list is enforced), and it can never change
 * `orders.payment_status`. The order stays payable, so a retry is possible.
 */
export const Route = createFileRoute("/api/payments/failed")({
  server: {
    handlers: {
      GET: () => methodNotAllowed("POST"),
      POST: async ({ request }) => {
        if (!checkOrigin(request)) return paymentFailure("CROSS_ORIGIN_FORBIDDEN", 403);
        if (!isJsonRequest(request)) return paymentFailure("INVALID_REQUEST", 415);

        const caller = await authenticateCaller(request);
        if (!caller.ok) return caller.response;

        const limited = rateLimitResponse(failPaymentLimiter(caller.userId));
        if (limited) return limited;

        const body = await readJsonBody(request);
        if (!body.ok) return body.response;

        const parsed = parseFailureRequest(body.value);
        if (!parsed.ok) return paymentFailure("INVALID_REQUEST", 400);

        const result = await recordPaymentFailure({
          customerId: caller.userId,
          orderId: parsed.orderId,
          attemptId: parsed.attemptId,
          code: parsed.code,
        });
        if (!result.ok) return paymentFailure(result.code);

        return paymentJson({ ok: true, attemptStatus: result.status });
      },
    },
  },
});
