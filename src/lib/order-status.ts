/**
 * Order status model.
 *
 * Pure mapping between the deployed `public.order_status` enum (Migration 03) and
 * the labels, pill tones and progress steps the existing UI already renders. No
 * React, no Supabase, no browser APIs, so it can be unit tested and reused by the
 * checkout, confirmation, profile and tracking surfaces.
 *
 * The label strings are the ones the current design uses ("In progress",
 * "Delivered", "Cancelled"); nothing here introduces new wording.
 */

import type { Database } from "@/integrations/supabase/types";

export const ORDER_STATUSES = [
  "PLACED",
  "CONFIRMED",
  "PREPARING",
  "READY_FOR_PICKUP",
  "PICKED_UP",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
  "CANCELLED",
] as const;

export type OrderStatus = (typeof ORDER_STATUSES)[number];

/** The pill labels the profile order list and the tracking page render. */
export type OrderStatusLabel = "In progress" | "Ready for pickup" | "Delivered" | "Cancelled";

/** Design-system tone for the existing pill colour classes. */
export type OrderStatusTone = "progress" | "success" | "danger";

/**
 * Progress step labels, copied verbatim from the tracking page so the UI copy and
 * the database status can never drift apart.
 */
export const TRACKING_STEP_LABELS = [
  "Order placed",
  "Confirmed by kitchen",
  "Preparing your food",
  "Ready for pickup",
  "Out for delivery",
  "Delivered",
] as const;

export type TrackingStepIndex = 0 | 1 | 2 | 3 | 4 | 5;

/** Statuses from which the customer is allowed to cancel (server-enforced). */
export const CUSTOMER_CANCELLABLE_STATUSES: readonly OrderStatus[] = ["PLACED", "CONFIRMED"];

const LABELS: Readonly<Record<OrderStatus, OrderStatusLabel>> = Object.freeze({
  PLACED: "In progress",
  CONFIRMED: "In progress",
  PREPARING: "In progress",
  READY_FOR_PICKUP: "Ready for pickup",
  PICKED_UP: "In progress",
  OUT_FOR_DELIVERY: "In progress",
  DELIVERED: "Delivered",
  CANCELLED: "Cancelled",
});

const TONES: Readonly<Record<OrderStatus, OrderStatusTone>> = Object.freeze({
  PLACED: "progress",
  CONFIRMED: "progress",
  PREPARING: "progress",
  READY_FOR_PICKUP: "progress",
  PICKED_UP: "progress",
  OUT_FOR_DELIVERY: "progress",
  DELIVERED: "success",
  CANCELLED: "danger",
});

/**
 * Which tracking step a status has reached.
 * READY_FOR_PICKUP has its own step, so the customer can see that the food is
 * waiting for a rider. PICKED_UP has no step of its own, so it maps to the closest
 * step that is truthfully reached. A cancelled order has no progress position,
 * hence `null`.
 */
const STEP_INDEXES: Readonly<Record<OrderStatus, TrackingStepIndex | null>> = Object.freeze({
  PLACED: 0,
  CONFIRMED: 1,
  PREPARING: 2,
  READY_FOR_PICKUP: 3,
  PICKED_UP: 4,
  OUT_FOR_DELIVERY: 4,
  DELIVERED: 5,
  CANCELLED: null,
});

export function isOrderStatus(value: unknown): value is OrderStatus {
  return typeof value === "string" && (ORDER_STATUSES as readonly string[]).includes(value);
}

/** Fails closed: anything unrecognised renders as "In progress". */
export function orderStatusLabel(
  status: OrderStatus | string | null | undefined,
): OrderStatusLabel {
  return isOrderStatus(status) ? LABELS[status] : "In progress";
}

export function orderStatusTone(status: OrderStatus | string | null | undefined): OrderStatusTone {
  return isOrderStatus(status) ? TONES[status] : "progress";
}

/** Delivered and cancelled are the only states a 15 s poll may stop on. */
export function isTerminalStatus(status: OrderStatus | string | null | undefined): boolean {
  return status === "DELIVERED" || status === "CANCELLED";
}

/** True while the order is still moving through the kitchen. */
export function isActiveStatus(status: OrderStatus | string | null | undefined): boolean {
  return isOrderStatus(status) && !isTerminalStatus(status);
}

/**
 * Cancellation is offered only where the server allows it. Unknown values return
 * false so an unrecognised status can never surface a cancel action.
 */
export function canCustomerCancel(status: OrderStatus | string | null | undefined): boolean {
  return isOrderStatus(status) && CUSTOMER_CANCELLABLE_STATUSES.includes(status);
}

/** `null` for cancelled orders, which have no position on the progress track. */
export function trackingStepIndex(
  status: OrderStatus | string | null | undefined,
): TrackingStepIndex | null {
  return isOrderStatus(status) ? STEP_INDEXES[status] : 0;
}

/**
 * Highest step reached, for a progress bar that must not go backwards when the
 * history is read out of order or partially.
 */
export function highestStepIndex(
  statuses: readonly (OrderStatus | string | null | undefined)[],
): TrackingStepIndex | null {
  let highest: TrackingStepIndex | null = null;
  for (const status of statuses) {
    const index = trackingStepIndex(status);
    if (index === null) return null;
    if (highest === null || index > highest) highest = index;
  }
  return highest;
}

/** Human sentence for the current status, using the existing copy. */
export function orderStatusMessage(status: OrderStatus | string | null | undefined): string {
  if (status === "CANCELLED") return "This order was cancelled.";
  if (status === "DELIVERED") return "Delivered. Enjoy your meal!";
  if (status === "OUT_FOR_DELIVERY" || status === "PICKED_UP") return "Your rider is on the way.";
  if (status === "READY_FOR_PICKUP") return "Your food is ready and waiting for pickup.";
  if (status === "PREPARING") return "The kitchen is preparing your food.";
  if (status === "CONFIRMED") return "The kitchen has confirmed your order.";
  return "We have received your order.";
}

/* ---------------------------------------------------------------------------
 * Refund context (Phase G7.6). Pure and optional: the caller supplies the refund
 * state only when the refund tables exist, so a screen never queries a table that
 * has not been deployed. When no data is supplied, nothing is rendered.
 * ------------------------------------------------------------------------- */

export type CustomerRefundNotice = {
  label:
    | "Refund pending"
    | "Refund in progress"
    | "Refunded"
    | "Refund under review"
    | "Refund failed";
  message: string;
  /** Reuses the three tones the existing pills already use. */
  tone: OrderStatusTone;
};

/**
 * Customer wording for the refund side of an order. It never promises money back
 * before the provider confirms it, and it never shows an internal code, a claim
 * token or a provider id.
 *
 * Cancelled + PAID without refund data reads as "Refund pending", which is true: the
 * cancellation trigger created the obligation. A live refund row refines the message.
 */
export function customerRefundNotice(input: {
  orderStatus: OrderStatus | string | null | undefined;
  paymentStatus: string | null | undefined;
  refundState?: string | null;
}): CustomerRefundNotice | null {
  if (input.orderStatus !== "CANCELLED") return null;
  const payment = input.paymentStatus ?? "";
  const refund = input.refundState ?? null;

  if (refund === "CONFIRMED" || payment === "REFUNDED") {
    return {
      label: "Refunded",
      message: "The full amount has been returned to your original payment method.",
      tone: "success",
    };
  }
  if (refund === "FAILED") {
    return {
      label: "Refund failed",
      message: "The refund did not complete. Our team will contact you to fix it.",
      tone: "danger",
    };
  }
  if (refund === "UNKNOWN") {
    return {
      label: "Refund under review",
      message: "We are checking this refund with the payment provider.",
      tone: "progress",
    };
  }
  if (refund === "PROCESSING") {
    return {
      label: "Refund in progress",
      message: "Your refund is on its way back to the original payment method.",
      tone: "progress",
    };
  }
  if (payment === "PAID") {
    return {
      label: "Refund pending",
      message: "This order was paid online. The full refund is being prepared.",
      tone: "progress",
    };
  }
  return null;
}

/* ---------------------------------------------------------------------------
 * Compile-time conformance with the generated schema.
 *
 * Fails `bun run typecheck` if the deployed `public.order_status` enum gains,
 * loses or renames a value that this module has not been updated to map.
 * ------------------------------------------------------------------------- */

type DeployedOrderStatus = Database["public"]["Enums"]["order_status"];

/** `Assert<false>` is a type error, so drift fails the build. */
type Assert<T extends true> = T;

export type OrderStatusSchemaConformance = [
  /** Every value mapped here exists in the deployed enum. */
  Assert<OrderStatus extends DeployedOrderStatus ? true : false>,
  /** Every deployed value has a mapping here. */
  Assert<DeployedOrderStatus extends OrderStatus ? true : false>,
];
