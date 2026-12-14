import { createFileRoute } from "@tanstack/react-router";
import {
  extractWebhookEvent,
  sha256Hex,
  verifyWebhookSignature,
  webhookResponseStatus,
} from "@/lib/payment-core";
import {
  methodNotAllowed,
  paymentFailure,
  paymentJson,
  processWebhookEvent,
  readRawWebhookBody,
  readWebhookConfig,
} from "@/lib/payment-api.server";

/**
 * POST /api/payments/webhook — Razorpay payment notifications.
 *
 * SECURITY
 *  - This endpoint has no customer session on purpose. It is authenticated by the
 *    HMAC over the exact raw bytes, checked before the body is parsed.
 *  - The SHA-256 of those same bytes is stored, so a duplicate delivery is provably
 *    the same event and a tampered one cannot reuse an event id.
 *  - Nothing from the payload is trusted or logged before verification.
 *  - 2xx is returned for PROCESSED, IGNORED and DUPLICATE (no retry storm); 5xx only
 *    for PROCESSING_FAILED, so Razorpay retries. A bad signature is 400.
 */
export const Route = createFileRoute("/api/payments/webhook")({
  server: {
    handlers: {
      GET: () => methodNotAllowed("POST"),
      POST: async ({ request }) => {
        const config = readWebhookConfig();
        if (!config.ok) return paymentFailure("PAYMENT_NOT_CONFIGURED", 503);

        const body = await readRawWebhookBody(request);
        if (!body.ok) return body.response;

        const signatureValid = await verifyWebhookSignature({
          webhookSecret: config.config.webhookSecret,
          rawBody: body.text,
          signature: request.headers.get("x-razorpay-signature"),
        });
        if (!signatureValid) return paymentFailure("WEBHOOK_REJECTED", 400);

        const payloadSha256 = await sha256Hex(body.text);

        let raw: unknown;
        try {
          raw = JSON.parse(body.text);
        } catch {
          return paymentFailure("WEBHOOK_REJECTED", 400);
        }

        const event = extractWebhookEvent({
          raw,
          headerEventId: request.headers.get("x-razorpay-event-id"),
          payloadSha256,
        });
        if (!event) return paymentFailure("WEBHOOK_REJECTED", 400);

        const applied = await processWebhookEvent({
          eventId: event.eventId,
          eventType: event.eventType,
          providerOrderId: event.identity.providerOrderId,
          providerPaymentId: event.identity.providerPaymentId,
          amountPaise: event.identity.amountPaise,
          currency: event.identity.currency,
          payloadSha256,
        });
        if (!applied.ok) return paymentFailure("WEBHOOK_REJECTED", 400);

        return paymentJson(
          {
            ok: applied.outcome !== "PROCESSING_FAILED",
            outcome: applied.outcome,
            duplicate: applied.duplicate,
          },
          webhookResponseStatus(applied.outcome),
        );
      },
    },
  },
});
