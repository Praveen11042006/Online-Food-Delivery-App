/**
 * Delivery partner domain model (Phase 18B-1).
 *
 * LOCAL PREPARATION ONLY. Nothing here talks to Supabase and nothing here is
 * wired into the browser yet: the migration in
 * `supabase/migrations/20261214120000_delivery_partner_workflow.sql` is a DRAFT
 * and has NOT been applied, and the generated Supabase types are deliberately
 * not edited to pretend that it was.
 *
 * Two jobs:
 *   1. a pure, unit-testable model of the assignment lifecycle and the rules a
 *      rider RPC would enforce, so the rules can be reviewed and tested before
 *      any database object exists;
 *   2. the exact read-surface column lists, so a privacy review can compare the
 *      TypeScript contract with the SQL draft line by line.
 *
 * The database stays authoritative. Every function below is UI guidance and a
 * mirror of the SQL draft; the SECURITY DEFINER RPCs re-check everything.
 */
import { isOrderStatus, type OrderStatus } from "./order-status";
import type { Role } from "./roles";

/* --------------------------------------------------------------- lifecycle --- */

export const DELIVERY_ASSIGNMENT_STATUSES = [
  "ASSIGNED",
  "PICKED_UP",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
  "CANCELLED",
] as const;

export type DeliveryAssignmentStatus = (typeof DELIVERY_ASSIGNMENT_STATUSES)[number];

export function isDeliveryAssignmentStatus(value: unknown): value is DeliveryAssignmentStatus {
  return (
    typeof value === "string" && (DELIVERY_ASSIGNMENT_STATUSES as readonly string[]).includes(value)
  );
}

export const DELIVERY_STATUS_LABELS: Readonly<Record<DeliveryAssignmentStatus, string>> =
  Object.freeze({
    ASSIGNED: "Assigned to you",
    PICKED_UP: "Picked up",
    OUT_FOR_DELIVERY: "Out for delivery",
    DELIVERED: "Delivered",
    CANCELLED: "Cancelled",
  });

export function deliveryStatusLabel(status: unknown): string {
  return isDeliveryAssignmentStatus(status) ? DELIVERY_STATUS_LABELS[status] : "Unknown";
}

/** Statuses that still occupy the rider and block a second claim. */
export const ACTIVE_ASSIGNMENT_STATUSES: readonly DeliveryAssignmentStatus[] = Object.freeze([
  "ASSIGNED",
  "PICKED_UP",
  "OUT_FOR_DELIVERY",
]);

export function isActiveAssignmentStatus(status: unknown): boolean {
  return isDeliveryAssignmentStatus(status) && ACTIVE_ASSIGNMENT_STATUSES.includes(status);
}

/** The demo rule, and the second index in the SQL draft: one live delivery. */
export const MAX_ACTIVE_ASSIGNMENTS_PER_PARTNER = 1;

/** The exact assignment lifecycle. Anything absent is not a transition. */
export const DELIVERY_TRANSITIONS: Readonly<
  Partial<Record<DeliveryAssignmentStatus, DeliveryAssignmentStatus>>
> = Object.freeze({
  ASSIGNED: "PICKED_UP",
  PICKED_UP: "OUT_FOR_DELIVERY",
  OUT_FOR_DELIVERY: "DELIVERED",
});

/** The order status each rider step produces. A claim changes no order status. */
export const DELIVERY_ORDER_STATUS_FOR: Readonly<
  Partial<Record<DeliveryAssignmentStatus, OrderStatus>>
> = Object.freeze({
  PICKED_UP: "PICKED_UP",
  OUT_FOR_DELIVERY: "OUT_FOR_DELIVERY",
  DELIVERED: "DELIVERED",
});

/** The order status a rider step must find before it may run. */
export const DELIVERY_ORDER_STATUS_BEFORE: Readonly<
  Partial<Record<DeliveryAssignmentStatus, OrderStatus>>
> = Object.freeze({
  PICKED_UP: "READY_FOR_PICKUP",
  OUT_FOR_DELIVERY: "PICKED_UP",
  DELIVERED: "OUT_FOR_DELIVERY",
});

export const DELIVERY_ACTION_LABELS: Readonly<Partial<Record<DeliveryAssignmentStatus, string>>> =
  Object.freeze({
    PICKED_UP: "Mark picked up",
    OUT_FOR_DELIVERY: "Start delivery",
    DELIVERED: "Mark delivered",
  });

export type DeliveryAction = {
  next: DeliveryAssignmentStatus;
  label: string;
};

/**
 * The single action offered for an assignment status. Unknown, delivered and
 * cancelled assignments offer nothing (fail closed). A safe retry of the status
 * the assignment already has is handled by the RPC, not offered as a button.
 */
export function deliveryAction(
  status: DeliveryAssignmentStatus | string | null | undefined,
): DeliveryAction | null {
  if (!isDeliveryAssignmentStatus(status)) return null;
  const next = DELIVERY_TRANSITIONS[status];
  if (!next) return null;
  return { next, label: DELIVERY_ACTION_LABELS[next] ?? "Advance" };
}

/** True when `next` is the legal successor of `current` (one step only). */
export function isValidDeliveryTransition(
  current: DeliveryAssignmentStatus | string | null | undefined,
  next: DeliveryAssignmentStatus | string | null | undefined,
): boolean {
  if (!isDeliveryAssignmentStatus(current) || !isDeliveryAssignmentStatus(next)) return false;
  return DELIVERY_TRANSITIONS[current] === next;
}

/**
 * A repeat of the status the assignment already holds is a safe retry, not an
 * error: the RPC returns the current row and writes no second history entry.
 */
export function isRepeatDeliveryStatus(
  current: DeliveryAssignmentStatus | string | null | undefined,
  next: DeliveryAssignmentStatus | string | null | undefined,
): boolean {
  return (
    isDeliveryAssignmentStatus(current) && isDeliveryAssignmentStatus(next) && current === next
  );
}

/** Only a delivered assignment is finished and frees the rider. */
export function isTerminalAssignmentStatus(status: unknown): boolean {
  return status === "DELIVERED" || status === "CANCELLED";
}

/* ------------------------------------------------------------------ claims --- */

export type ClaimRejection =
  | "AUTH_REQUIRED"
  | "FORBIDDEN"
  | "PARTNER_PROFILE_MISSING"
  | "PARTNER_OFFLINE"
  | "ORDER_NOT_FOUND"
  | "NOT_READY_FOR_PICKUP"
  | "ALREADY_CLAIMED"
  | "PARTNER_BUSY"
  | "INVALID_TRANSITION"
  | "INVALID_ASSIGNMENT_STATUS"
  | "ASSIGNMENT_NOT_FOUND";

export type ClaimCheck = {
  role: Role | null | undefined;
  hasPartnerProfile: boolean;
  isOnline: boolean;
  orderStatus: OrderStatus | string | null | undefined;
  /** True when the order already has a live (not cancelled) assignment. */
  hasLiveAssignment: boolean;
  activeAssignments: number;
};

export type ClaimDecision = { ok: true } | { ok: false; code: ClaimRejection };

/**
 * Every precondition a claim needs, in the order the SQL draft checks them, so a
 * test can prove the browser would not offer a claim the server refuses.
 *
 * Note the two independent role gates: `role` is the signed-claim role and the
 * database has its own `public.user_roles` check. This function only sees the
 * claim role and is therefore a *lower* bound on the server rule.
 */
export function canClaimDelivery(check: ClaimCheck): ClaimDecision {
  if (!check.role) return { ok: false, code: "AUTH_REQUIRED" };
  if (check.role !== "DELIVERY_PARTNER") return { ok: false, code: "FORBIDDEN" };
  if (!check.hasPartnerProfile) return { ok: false, code: "PARTNER_PROFILE_MISSING" };
  if (!check.isOnline) return { ok: false, code: "PARTNER_OFFLINE" };
  if (!isOrderStatus(check.orderStatus)) return { ok: false, code: "ORDER_NOT_FOUND" };
  if (check.orderStatus !== "READY_FOR_PICKUP") return { ok: false, code: "NOT_READY_FOR_PICKUP" };
  if (check.hasLiveAssignment) return { ok: false, code: "ALREADY_CLAIMED" };
  if (Math.max(0, Math.trunc(check.activeAssignments)) >= MAX_ACTIVE_ASSIGNMENTS_PER_PARTNER) {
    return { ok: false, code: "PARTNER_BUSY" };
  }
  return { ok: true };
}

/** An order is offerable only while it waits at the kitchen and nobody holds it. */
export function isOfferableOrder(
  orderStatus: OrderStatus | string | null | undefined,
  hasLiveAssignment: boolean,
): boolean {
  return orderStatus === "READY_FOR_PICKUP" && !hasLiveAssignment;
}

/** True when the rider may start another delivery (the demo allows one). */
export function canAcceptMoreDeliveries(activeAssignments: number): boolean {
  return Math.max(0, Math.trunc(activeAssignments)) < MAX_ACTIVE_ASSIGNMENTS_PER_PARTNER;
}

/* --------------------------------------------------------- ownership/access --- */

/**
 * Ownership is decided from the two ids only. A rider never passes another
 * rider's id: the SQL derives the caller's partner id from auth.uid().
 */
export function riderOwnsAssignment(
  viewerPartnerId: string | null | undefined,
  assignmentPartnerId: string | null | undefined,
): boolean {
  return (
    typeof viewerPartnerId === "string" &&
    viewerPartnerId.length > 0 &&
    viewerPartnerId === assignmentPartnerId
  );
}

/**
 * The exact street address is readable only by the owning rider, and only for a
 * live or delivered assignment. A cancelled assignment keeps its history but the
 * address is no longer needed, so it is withheld.
 */
export function canSeeExactAddress(
  viewerPartnerId: string | null | undefined,
  assignmentPartnerId: string | null | undefined,
  status: DeliveryAssignmentStatus | string | null | undefined,
): boolean {
  if (!riderOwnsAssignment(viewerPartnerId, assignmentPartnerId)) return false;
  if (!isDeliveryAssignmentStatus(status)) return false;
  return status !== "CANCELLED";
}

/* ------------------------------------------------------------- actor roles --- */

/** The role a rider step must record in `order_status_history.actor_role`. */
export const DELIVERY_ACTOR_ROLE: Role = "DELIVERY_PARTNER";

/**
 * Mirrors the SQL: the history row names the role that was actually used, so a
 * rider step is never recorded as an admin step.
 */
export function deliveryActorRole(): Role {
  return DELIVERY_ACTOR_ROLE;
}

/** True only for the role that the rider RPCs accept. ADMIN is not included. */
export function isDeliveryRole(role: Role | null | undefined): boolean {
  return role === "DELIVERY_PARTNER";
}

/* ------------------------------------------------------------------ errors --- */

export const DELIVERY_ERROR_MESSAGES: Readonly<Record<string, string>> = Object.freeze({
  AUTH_REQUIRED: "Your session expired. Sign in again to continue.",
  FORBIDDEN: "This delivery is not assigned to you.",
  PARTNER_PROFILE_MISSING: "No rider profile is set up for this account yet.",
  PARTNER_OFFLINE: "Go online before you accept a delivery.",
  ORDER_NOT_FOUND: "That order is no longer available.",
  NOT_READY_FOR_PICKUP: "That order is not ready for pickup yet.",
  ALREADY_CLAIMED: "Another rider took this delivery. The list has been refreshed.",
  PARTNER_BUSY: "Finish your current delivery before you accept another.",
  ASSIGNMENT_NOT_FOUND: "That delivery no longer exists.",
  ASSIGNMENT_CANCELLED: "This order was cancelled, so the delivery was released.",
  INVALID_ASSIGNMENT_STATUS: "This delivery has already moved on. Refresh and try again.",
  INVALID_TRANSITION: "That step is not possible for this order.",
});

export const DELIVERY_FALLBACK_MESSAGE =
  "We could not update this delivery. Check your connection and try again.";

const DELIVERY_ERROR_CODES = [
  "AUTH_REQUIRED",
  "FORBIDDEN",
  "PARTNER_PROFILE_MISSING",
  "PARTNER_OFFLINE",
  "ORDER_NOT_FOUND",
  "NOT_READY_FOR_PICKUP",
  "ALREADY_CLAIMED",
  "PARTNER_BUSY",
  "ASSIGNMENT_NOT_FOUND",
  "ASSIGNMENT_CANCELLED",
  "INVALID_ASSIGNMENT_STATUS",
  "INVALID_TRANSITION",
] as const;

/** Matches a machine code inside a PostgREST error message; fails closed. */
export function deliveryErrorCode(message: string | null | undefined): string {
  const text = (message ?? "").toUpperCase().replace(/[\s-]+/g, "_");
  for (const code of DELIVERY_ERROR_CODES) if (text.includes(code)) return code;
  return "UNKNOWN";
}

export function deliveryErrorMessage(code: string): string {
  return DELIVERY_ERROR_MESSAGES[code] ?? DELIVERY_FALLBACK_MESSAGE;
}

/* ------------------------------------------------------- read surface types --- */

/**
 * `public.get_available_deliveries()` row — the safe queue.
 * No address line, no customer id, no notes, no coordinates, no distance, no
 * ETA: the project holds no routing data, so nothing is invented.
 */
export type DeliveryQueueItem = {
  orderId: string;
  orderNumber: string;
  restaurantName: string;
  /** Pincode-level area only. Null when the customer gave no pincode. */
  dropArea: string | null;
  orderStatus: OrderStatus | string;
  readyAt: string | null;
};

/**
 * `public.get_my_deliveries()` row — the rider's own live and past deliveries.
 * Still no street address; the history list does not need one.
 */
export type DeliverySummary = {
  assignmentId: string;
  orderNumber: string;
  restaurantName: string;
  dropArea: string | null;
  assignmentStatus: DeliveryAssignmentStatus | string;
  orderStatus: OrderStatus | string;
  assignedAt: string;
  deliveredAt: string | null;
};

/**
 * `public.get_my_delivery()` row — the owner-only delivery details.
 * This is the complete list of customer columns a rider may receive.
 */
export type DeliveryDetails = {
  assignmentId: string;
  assignmentStatus: DeliveryAssignmentStatus | string;
  orderId: string;
  orderNumber: string;
  restaurantName: string;
  orderStatus: OrderStatus | string;
  addressLine1: string;
  addressLine2: string | null;
  addressCity: string | null;
  addressPincode: string | null;
  /** Navigation only. Withheld for a cancelled assignment. */
  deliveryLat: number | null;
  deliveryLng: number | null;
  assignedAt: string;
  pickedUpAt: string | null;
  outForDeliveryAt: string | null;
  deliveredAt: string | null;
};

export type DeliveryStepResult = {
  assignmentId: string;
  assignmentStatus: DeliveryAssignmentStatus;
  orderStatus: OrderStatus;
  changedAt: string;
};

/* ----------------------------------------------------- exact SQL columns ----- */

/** Columns `get_available_deliveries()` returns. Asserted by the tests. */
export const DELIVERY_QUEUE_COLUMNS: readonly string[] = Object.freeze([
  "order_id",
  "order_number",
  "restaurant_name",
  "drop_area",
  "order_status",
  "ready_at",
]);

/** Columns `get_my_deliveries()` returns. */
export const DELIVERY_SUMMARY_COLUMNS: readonly string[] = Object.freeze([
  "assignment_id",
  "order_number",
  "restaurant_name",
  "drop_area",
  "assignment_status",
  "order_status",
  "assigned_at",
  "delivered_at",
]);

/** Columns `get_my_delivery()` returns — the full address surface. */
export const DELIVERY_DETAIL_COLUMNS: readonly string[] = Object.freeze([
  "assignment_id",
  "assignment_status",
  "order_id",
  "order_number",
  "restaurant_name",
  "order_status",
  "address_line1",
  "address_line2",
  "address_city",
  "address_pincode",
  "delivery_lat",
  "delivery_lng",
  "assigned_at",
  "picked_up_at",
  "out_for_delivery_at",
  "delivered_at",
]);

/**
 * Columns that must NEVER appear in a rider-facing read. Kept as a list so the
 * tests fail if one is added to the queue or summary surface.
 */
export const DELIVERY_FORBIDDEN_COLUMNS: readonly string[] = Object.freeze([
  "customer_id",
  "address_line1",
  "address_line2",
  "address_city",
  "delivery_notes",
  "delivery_lat",
  "delivery_lng",
  "payout",
  "address_label",
]);

/* --------------------------------------------------------------- payout ----- */

/**
 * Payout is a schema placeholder only. No payout rule exists, so no rider
 * surface returns a money figure and nothing may be shown as earned or collected.
 */
export const DELIVERY_PAYOUT_OPERATIONAL = false;

export const DELIVERY_PAYOUT_NOTE =
  "Payout is not operational. No earnings are calculated, stored as money owed, or shown.";

/* ---------------------------------------------------------- cancellation ---- */

/**
 * What happens to a live assignment when its order is cancelled.
 *
 * The order rules decide this, not the rider:
 *   PLACED / CONFIRMED / PREPARING / READY_FOR_PICKUP -> the order can be
 *     cancelled, so an ASSIGNED delivery is released in the same transaction;
 *   PICKED_UP / OUT_FOR_DELIVERY -> the order cannot be cancelled (no CANCELLED
 *     pair exists), so the assignment stays active and the rider finishes;
 *   DELIVERED -> finished, nothing to release;
 *   CANCELLED -> already released.
 */
export type CancellationOutcome =
  | "NO_ASSIGNMENT"
  | "RELEASE_ASSIGNMENT"
  | "ORDER_CANCEL_REFUSED"
  | "ALREADY_FINISHED"
  | "ALREADY_CANCELLED";

export function cancellationOutcome(
  orderStatus: OrderStatus | string | null | undefined,
): CancellationOutcome {
  if (orderStatus === "CANCELLED") return "ALREADY_CANCELLED";
  if (orderStatus === "DELIVERED") return "ALREADY_FINISHED";
  if (orderStatus === "PICKED_UP" || orderStatus === "OUT_FOR_DELIVERY") {
    return "ORDER_CANCEL_REFUSED";
  }
  if (
    orderStatus === "PLACED" ||
    orderStatus === "CONFIRMED" ||
    orderStatus === "PREPARING" ||
    orderStatus === "READY_FOR_PICKUP"
  ) {
    return "RELEASE_ASSIGNMENT";
  }
  // Unknown status: assume the cancel is refused rather than promise a release.
  return "ORDER_CANCEL_REFUSED";
}

/** The status an assignment holds after its order is cancelled. */
export function assignmentAfterOrderCancel(
  status: DeliveryAssignmentStatus | string | null | undefined,
): DeliveryAssignmentStatus | null {
  if (!isDeliveryAssignmentStatus(status)) return null;
  return status === "ASSIGNED" ? "CANCELLED" : status;
}

/** A rider has no cancellation path. Kept as a function so a test can prove it. */
export function riderCanCancelOrder(): boolean {
  return false;
}

/** A rider has no release path either: only the order cancel trigger releases. */
export function riderCanReleaseAssignment(): boolean {
  return false;
}

/** A cancelled assignment can never be picked up, started or delivered. */
export function canAdvanceAssignment(
  status: DeliveryAssignmentStatus | string | null | undefined,
): boolean {
  return isDeliveryAssignmentStatus(status) && DELIVERY_TRANSITIONS[status] !== undefined;
}

/* ---------------------------------------------------------------- parsing --- */

function toInt(value: unknown): number {
  return Math.max(0, Math.round(Number(value) || 0));
}

function text(value: unknown): string | null {
  return typeof value === "string" && value.trim() !== "" ? value : null;
}

function iso(value: unknown): string | null {
  return typeof value === "string" && value !== "" ? value : null;
}

export const DELIVERY_UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Rows from a rider read are ignored, never guessed, when they are malformed. */
export function parseQueueRow(row: unknown): DeliveryQueueItem | null {
  if (!row || typeof row !== "object") return null;
  const record = row as Record<string, unknown>;
  if (typeof record.order_id !== "string" || typeof record.order_number !== "string") return null;
  return {
    orderId: record.order_id,
    orderNumber: record.order_number,
    restaurantName: text(record.restaurant_name) ?? "",
    dropArea: text(record.drop_area),
    orderStatus: typeof record.order_status === "string" ? record.order_status : "UNKNOWN",
    readyAt: iso(record.ready_at),
  };
}

export function parseSummaryRow(row: unknown): DeliverySummary | null {
  if (!row || typeof row !== "object") return null;
  const record = row as Record<string, unknown>;
  if (typeof record.assignment_id !== "string") return null;
  if (typeof record.order_number !== "string") return null;
  return {
    assignmentId: record.assignment_id,
    orderNumber: record.order_number,
    restaurantName: text(record.restaurant_name) ?? "",
    dropArea: text(record.drop_area),
    assignmentStatus:
      typeof record.assignment_status === "string" ? record.assignment_status : "UNKNOWN",
    orderStatus: typeof record.order_status === "string" ? record.order_status : "UNKNOWN",
    assignedAt: iso(record.assigned_at) ?? "",
    deliveredAt: iso(record.delivered_at),
  };
}

export function parseStepResult(row: unknown): DeliveryStepResult | null {
  if (!row || typeof row !== "object") return null;
  const record = row as Record<string, unknown>;
  if (typeof record.assignment_id !== "string") return null;
  if (!isDeliveryAssignmentStatus(record.assignment_status)) return null;
  if (!isOrderStatus(record.order_status)) return null;
  return {
    assignmentId: record.assignment_id,
    assignmentStatus: record.assignment_status,
    orderStatus: record.order_status,
    changedAt: iso(record.changed_at) ?? "",
  };
}

/* ---------------------------------------------------------------- contract --- */

/**
 * The RPC surface the browser will call in Phase 18B-4, once the migration is
 * approved and applied. Declared here as types only: no client is created and no
 * function name is used in the running app yet.
 */
export const DELIVERY_RPC_NAMES = Object.freeze({
  setOnline: "set_partner_online",
  queue: "get_available_deliveries",
  claim: "claim_delivery",
  mine: "get_my_deliveries",
  details: "get_my_delivery",
  pickUp: "pick_up_delivery",
  start: "start_delivery",
  deliver: "deliver_order",
});

export type DeliveryRpcArgs = {
  set_partner_online: { p_is_online: boolean };
  get_available_deliveries: Record<string, never>;
  claim_delivery: { p_order_id: string };
  get_my_deliveries: Record<string, never>;
  get_my_delivery: { p_assignment_id: string };
  pick_up_delivery: { p_assignment_id: string };
  start_delivery: { p_assignment_id: string };
  deliver_order: { p_assignment_id: string };
};
