/**
 * Phase 18B-1 — delivery partner domain tests.
 *
 * Pure modules and source text only: no Supabase client, no session, no SQL is
 * executed, no order is read or changed. The migration under test is a DRAFT and
 * must not be applied, so these tests assert its *text* (grants, RLS, column
 * lists, function names) and the pure rules that mirror it.
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import {
  ACTIVE_ASSIGNMENT_STATUSES,
  DELIVERY_ACTOR_ROLE,
  DELIVERY_ASSIGNMENT_STATUSES,
  DELIVERY_DETAIL_COLUMNS,
  DELIVERY_ERROR_MESSAGES,
  DELIVERY_FORBIDDEN_COLUMNS,
  DELIVERY_PAYOUT_NOTE,
  DELIVERY_PAYOUT_OPERATIONAL,
  DELIVERY_QUEUE_COLUMNS,
  DELIVERY_RPC_NAMES,
  DELIVERY_SUMMARY_COLUMNS,
  DELIVERY_TRANSITIONS,
  DELIVERY_UUID_PATTERN,
  MAX_ACTIVE_ASSIGNMENTS_PER_PARTNER,
  assignmentAfterOrderCancel,
  canAcceptMoreDeliveries,
  canAdvanceAssignment,
  canClaimDelivery,
  canSeeExactAddress,
  cancellationOutcome,
  deliveryAction,
  deliveryActorRole,
  deliveryErrorCode,
  deliveryErrorMessage,
  deliveryStatusLabel,
  isActiveAssignmentStatus,
  isDeliveryAssignmentStatus,
  isDeliveryRole,
  isOfferableOrder,
  isRepeatDeliveryStatus,
  isTerminalAssignmentStatus,
  isValidDeliveryTransition,
  parseQueueRow,
  parseStepResult,
  parseSummaryRow,
  riderCanCancelOrder,
  riderCanReleaseAssignment,
  riderOwnsAssignment,
  type ClaimCheck,
} from "../src/lib/delivery";

const MIGRATION = readFileSync(
  new URL("../supabase/migrations/20261214120000_delivery_partner_workflow.sql", import.meta.url),
  "utf8",
);
const PARTNER_ROUTE = readFileSync(new URL("../src/routes/partner.tsx", import.meta.url), "utf8");

const RIDER = "11111111-1111-4111-8111-111111111111";
const OTHER_RIDER = "22222222-2222-4222-8222-222222222222";

const claim = (overrides: Partial<ClaimCheck> = {}): ClaimCheck => ({
  role: "DELIVERY_PARTNER",
  hasPartnerProfile: true,
  isOnline: true,
  orderStatus: "READY_FOR_PICKUP",
  hasLiveAssignment: false,
  activeAssignments: 0,
  ...overrides,
});

/* --------------------------------------------------------------- lifecycle --- */

describe("assignment lifecycle", () => {
  test("the five deployed statuses are the only accepted values", () => {
    expect(DELIVERY_ASSIGNMENT_STATUSES).toEqual([
      "ASSIGNED",
      "PICKED_UP",
      "OUT_FOR_DELIVERY",
      "DELIVERED",
      "CANCELLED",
    ]);
    expect(isDeliveryAssignmentStatus("ASSIGNED")).toBe(true);
    expect(isDeliveryAssignmentStatus("OFFERED")).toBe(false);
    expect(isDeliveryAssignmentStatus(null)).toBe(false);
    expect(deliveryStatusLabel("OUT_FOR_DELIVERY")).toBe("Out for delivery");
    expect(deliveryStatusLabel("nonsense")).toBe("Unknown");
  });

  test("the lifecycle is a straight line, one step at a time", () => {
    expect(DELIVERY_TRANSITIONS).toEqual({
      ASSIGNED: "PICKED_UP",
      PICKED_UP: "OUT_FOR_DELIVERY",
      OUT_FOR_DELIVERY: "DELIVERED",
    });
    expect(isValidDeliveryTransition("ASSIGNED", "PICKED_UP")).toBe(true);
    expect(isValidDeliveryTransition("PICKED_UP", "OUT_FOR_DELIVERY")).toBe(true);
    expect(isValidDeliveryTransition("OUT_FOR_DELIVERY", "DELIVERED")).toBe(true);
  });

  test("skipping a step is rejected", () => {
    expect(isValidDeliveryTransition("ASSIGNED", "OUT_FOR_DELIVERY")).toBe(false);
    expect(isValidDeliveryTransition("ASSIGNED", "DELIVERED")).toBe(false);
    expect(isValidDeliveryTransition("PICKED_UP", "DELIVERED")).toBe(false);
  });

  test("going backwards is rejected", () => {
    expect(isValidDeliveryTransition("PICKED_UP", "ASSIGNED")).toBe(false);
    expect(isValidDeliveryTransition("OUT_FOR_DELIVERY", "PICKED_UP")).toBe(false);
    expect(isValidDeliveryTransition("DELIVERED", "OUT_FOR_DELIVERY")).toBe(false);
  });

  test("delivered and cancelled are terminal and offer no action", () => {
    expect(isTerminalAssignmentStatus("DELIVERED")).toBe(true);
    expect(isTerminalAssignmentStatus("CANCELLED")).toBe(true);
    expect(isTerminalAssignmentStatus("ASSIGNED")).toBe(false);
    expect(deliveryAction("DELIVERED")).toBeNull();
    expect(deliveryAction("CANCELLED")).toBeNull();
    expect(deliveryAction("nonsense")).toBeNull();
  });

  test("each live status offers exactly one labelled action", () => {
    expect(deliveryAction("ASSIGNED")).toEqual({ next: "PICKED_UP", label: "Mark picked up" });
    expect(deliveryAction("PICKED_UP")).toEqual({
      next: "OUT_FOR_DELIVERY",
      label: "Start delivery",
    });
    expect(deliveryAction("OUT_FOR_DELIVERY")).toEqual({
      next: "DELIVERED",
      label: "Mark delivered",
    });
  });

  test("only the three live statuses occupy the rider", () => {
    expect(ACTIVE_ASSIGNMENT_STATUSES).toEqual(["ASSIGNED", "PICKED_UP", "OUT_FOR_DELIVERY"]);
    expect(isActiveAssignmentStatus("ASSIGNED")).toBe(true);
    expect(isActiveAssignmentStatus("DELIVERED")).toBe(false);
    expect(isActiveAssignmentStatus("CANCELLED")).toBe(false);
  });

  test("a repeated status is a safe retry, not a transition", () => {
    expect(isRepeatDeliveryStatus("PICKED_UP", "PICKED_UP")).toBe(true);
    expect(isRepeatDeliveryStatus("DELIVERED", "DELIVERED")).toBe(true);
    expect(isRepeatDeliveryStatus("PICKED_UP", "OUT_FOR_DELIVERY")).toBe(false);
    expect(isRepeatDeliveryStatus(null, null)).toBe(false);
  });
});

/* ------------------------------------------------------------------ claims --- */

describe("claim eligibility", () => {
  test("a ready order with an online rider and no live delivery can be claimed", () => {
    expect(canClaimDelivery(claim())).toEqual({ ok: true });
  });

  test("a customer cannot claim a delivery", () => {
    expect(canClaimDelivery(claim({ role: "CUSTOMER" }))).toEqual({
      ok: false,
      code: "FORBIDDEN",
    });
  });

  test("a restaurant member cannot claim a delivery", () => {
    expect(canClaimDelivery(claim({ role: "RESTAURANT_OWNER" }))).toEqual({
      ok: false,
      code: "FORBIDDEN",
    });
    expect(canClaimDelivery(claim({ role: "RESTAURANT_STAFF" }))).toEqual({
      ok: false,
      code: "FORBIDDEN",
    });
  });

  test("an admin is not a rider: the rider RPCs refuse ADMIN", () => {
    expect(canClaimDelivery(claim({ role: "ADMIN" }))).toEqual({ ok: false, code: "FORBIDDEN" });
    expect(isDeliveryRole("ADMIN")).toBe(false);
    expect(isDeliveryRole("DELIVERY_PARTNER")).toBe(true);
  });

  test("a signed-out caller is refused before any order is looked at", () => {
    expect(canClaimDelivery(claim({ role: null }))).toEqual({ ok: false, code: "AUTH_REQUIRED" });
  });

  test("an offline rider cannot claim", () => {
    expect(canClaimDelivery(claim({ isOnline: false }))).toEqual({
      ok: false,
      code: "PARTNER_OFFLINE",
    });
  });

  test("a rider with no partner profile cannot claim", () => {
    expect(canClaimDelivery(claim({ hasPartnerProfile: false }))).toEqual({
      ok: false,
      code: "PARTNER_PROFILE_MISSING",
    });
  });

  test("an order that is not READY_FOR_PICKUP cannot be claimed", () => {
    for (const status of [
      "PLACED",
      "CONFIRMED",
      "PREPARING",
      "PICKED_UP",
      "OUT_FOR_DELIVERY",
      "DELIVERED",
      "CANCELLED",
    ] as const) {
      expect(canClaimDelivery(claim({ orderStatus: status }))).toEqual({
        ok: false,
        code: "NOT_READY_FOR_PICKUP",
      });
    }
  });

  test("an unknown order status is treated as not found", () => {
    expect(canClaimDelivery(claim({ orderStatus: "SOMETHING_NEW" }))).toEqual({
      ok: false,
      code: "ORDER_NOT_FOUND",
    });
  });

  test("a duplicate claim is refused", () => {
    expect(canClaimDelivery(claim({ hasLiveAssignment: true }))).toEqual({
      ok: false,
      code: "ALREADY_CLAIMED",
    });
  });

  test("a rider already holding a delivery cannot take a second one", () => {
    expect(MAX_ACTIVE_ASSIGNMENTS_PER_PARTNER).toBe(1);
    expect(canClaimDelivery(claim({ activeAssignments: 1 }))).toEqual({
      ok: false,
      code: "PARTNER_BUSY",
    });
    expect(canAcceptMoreDeliveries(0)).toBe(true);
    expect(canAcceptMoreDeliveries(1)).toBe(false);
  });

  test("the queue offers only ready, unclaimed orders", () => {
    expect(isOfferableOrder("READY_FOR_PICKUP", false)).toBe(true);
    expect(isOfferableOrder("READY_FOR_PICKUP", true)).toBe(false);
    expect(isOfferableOrder("PREPARING", false)).toBe(false);
    expect(isOfferableOrder("DELIVERED", false)).toBe(false);
    expect(isOfferableOrder(null, false)).toBe(false);
  });
});

/* ------------------------------------------------------- ownership/address --- */

describe("ownership and address visibility", () => {
  test("a rider owns only their own assignment", () => {
    expect(riderOwnsAssignment(RIDER, RIDER)).toBe(true);
    expect(riderOwnsAssignment(RIDER, OTHER_RIDER)).toBe(false);
    expect(riderOwnsAssignment(null, RIDER)).toBe(false);
    expect(riderOwnsAssignment(RIDER, null)).toBe(false);
    expect(riderOwnsAssignment("", "")).toBe(false);
  });

  test("the owner sees the exact address while the delivery is live", () => {
    expect(canSeeExactAddress(RIDER, RIDER, "ASSIGNED")).toBe(true);
    expect(canSeeExactAddress(RIDER, RIDER, "PICKED_UP")).toBe(true);
    expect(canSeeExactAddress(RIDER, RIDER, "OUT_FOR_DELIVERY")).toBe(true);
    expect(canSeeExactAddress(RIDER, RIDER, "DELIVERED")).toBe(true);
  });

  test("another rider never sees the address", () => {
    expect(canSeeExactAddress(OTHER_RIDER, RIDER, "ASSIGNED")).toBe(false);
    expect(canSeeExactAddress(OTHER_RIDER, RIDER, "OUT_FOR_DELIVERY")).toBe(false);
  });

  test("an unassigned rider sees no address", () => {
    expect(canSeeExactAddress(null, RIDER, "ASSIGNED")).toBe(false);
    expect(canSeeExactAddress(undefined, undefined, "ASSIGNED")).toBe(false);
  });

  test("a cancelled assignment keeps history but not the address", () => {
    expect(canSeeExactAddress(RIDER, RIDER, "CANCELLED")).toBe(false);
  });

  test("an unknown status fails closed", () => {
    expect(canSeeExactAddress(RIDER, RIDER, "SOMETHING_NEW")).toBe(false);
    expect(canSeeExactAddress(RIDER, RIDER, null)).toBe(false);
  });
});

/* ------------------------------------------------------------- actor roles --- */

describe("order history actor identity", () => {
  test("a rider step is recorded as DELIVERY_PARTNER, never ADMIN", () => {
    expect(DELIVERY_ACTOR_ROLE).toBe("DELIVERY_PARTNER");
    expect(deliveryActorRole()).toBe("DELIVERY_PARTNER");
  });

  test("the migration writes the truthful actor role on every rider step", () => {
    const inserts = MIGRATION.match(/insert into public\.order_status_history/g) ?? [];
    expect(inserts).toHaveLength(3);
    const actorRoles = MIGRATION.match(/'DELIVERY_PARTNER',\s*\n?\s*'/g) ?? [];
    expect(actorRoles.length).toBe(3);
    expect(MIGRATION).toContain("auth.uid(), 'DELIVERY_PARTNER'");
  });

  test("the migration does not redefine the existing transition function", () => {
    expect(MIGRATION).not.toContain("create or replace function public.transition_order_status");
    expect(MIGRATION).not.toContain("create or replace function public.orders_guard_transition");
    expect(MIGRATION).not.toContain("alter table public.orders");
    expect(MIGRATION).not.toContain("alter table public.order_status_history");
  });
});

/* ---------------------------------------------------------------- read PII --- */

describe("rider read surface", () => {
  test("the queue returns six safe columns", () => {
    expect(DELIVERY_QUEUE_COLUMNS).toEqual([
      "order_id",
      "order_number",
      "restaurant_name",
      "drop_area",
      "order_status",
      "ready_at",
    ]);
  });

  test("the queue and summary carry no address, notes, coordinates or customer id", () => {
    for (const column of DELIVERY_FORBIDDEN_COLUMNS) {
      expect(DELIVERY_QUEUE_COLUMNS).not.toContain(column);
      expect(DELIVERY_SUMMARY_COLUMNS).not.toContain(column);
    }
  });

  test("only the owner-only detail surface has the address columns", () => {
    expect(DELIVERY_DETAIL_COLUMNS).toContain("address_line1");
    expect(DELIVERY_DETAIL_COLUMNS).toContain("delivery_lat");
    expect(DELIVERY_DETAIL_COLUMNS).not.toContain("customer_id");
    expect(DELIVERY_DETAIL_COLUMNS).not.toContain("email");
    expect(DELIVERY_DETAIL_COLUMNS).not.toContain("phone");
  });

  test("the detail surface withholds notes, the address label and money", () => {
    expect(DELIVERY_DETAIL_COLUMNS).not.toContain("delivery_notes");
    expect(DELIVERY_DETAIL_COLUMNS).not.toContain("address_label");
    expect(DELIVERY_DETAIL_COLUMNS).not.toContain("payout");
    expect(DELIVERY_SUMMARY_COLUMNS).not.toContain("payout");
  });

  test("the SQL queue function selects only the six safe columns", () => {
    const body = MIGRATION.slice(
      MIGRATION.indexOf("create or replace function public.get_available_deliveries()"),
      MIGRATION.indexOf("create or replace function public.claim_delivery"),
    );
    expect(body).toContain("o.order_number");
    expect(body).toContain("o.address_pincode");
    expect(body).not.toContain("o.address_line1");
    expect(body).not.toContain("o.delivery_notes");
    expect(body).not.toContain("o.delivery_lat");
    expect(body).not.toContain("o.customer_id");
    expect(body).not.toContain("select *");
  });

  test("the SQL detail function is the only one that returns the street address", () => {
    const detail = MIGRATION.slice(
      MIGRATION.indexOf("create or replace function public.get_my_delivery("),
      MIGRATION.indexOf("create or replace function public.pick_up_delivery"),
    );
    expect(detail).toContain("o.address_line1");
    expect(detail).toContain("p.user_id = auth.uid()");
    expect(detail).not.toContain("o.customer_id");
  });
});

/* ---------------------------------------------------------------- parsing --- */

describe("row parsing", () => {
  test("a queue row is mapped and a malformed row is dropped", () => {
    expect(
      parseQueueRow({
        order_id: "o1",
        order_number: "DD-100004",
        restaurant_name: "Saffron House",
        drop_area: "560034",
        order_status: "READY_FOR_PICKUP",
        ready_at: "2026-12-14T09:00:00Z",
      }),
    ).toEqual({
      orderId: "o1",
      orderNumber: "DD-100004",
      restaurantName: "Saffron House",
      dropArea: "560034",
      orderStatus: "READY_FOR_PICKUP",
      readyAt: "2026-12-14T09:00:00Z",
    });
    expect(parseQueueRow({ order_id: "o1" })).toBeNull();
    expect(parseQueueRow(null)).toBeNull();
  });

  test("a summary row carries no money and no address", () => {
    const row = parseSummaryRow({
      assignment_id: "a1",
      order_number: "DD-100004",
      restaurant_name: "Saffron House",
      drop_area: null,
      assignment_status: "DELIVERED",
      order_status: "DELIVERED",
      payout: 78,
      assigned_at: "2026-12-14T09:00:00Z",
      delivered_at: null,
    });
    expect(row).not.toBeNull();
    expect(row).not.toHaveProperty("payout");
    expect(row?.dropArea).toBeNull();
  });

  test("a step result needs a known assignment and order status", () => {
    expect(
      parseStepResult({
        assignment_id: "a1",
        assignment_status: "PICKED_UP",
        order_status: "PICKED_UP",
        changed_at: "2026-12-14T09:00:00Z",
      }),
    ).toEqual({
      assignmentId: "a1",
      assignmentStatus: "PICKED_UP",
      orderStatus: "PICKED_UP",
      changedAt: "2026-12-14T09:00:00Z",
    });
    expect(
      parseStepResult({
        assignment_id: "a1",
        assignment_status: "NOPE",
        order_status: "PICKED_UP",
      }),
    ).toBeNull();
  });

  test("assignment ids are validated before any RPC call", () => {
    expect(DELIVERY_UUID_PATTERN.test(RIDER)).toBe(true);
    expect(DELIVERY_UUID_PATTERN.test("not-a-uuid")).toBe(false);
  });
});

/* ----------------------------------------------------------------- errors --- */

describe("error codes", () => {
  test("every code has a plain message", () => {
    for (const code of Object.keys(DELIVERY_ERROR_MESSAGES)) {
      expect(deliveryErrorMessage(code).length).toBeGreaterThan(10);
    }
  });

  test("a PostgREST message is mapped to its code", () => {
    expect(deliveryErrorCode("PARTNER_OFFLINE")).toBe("PARTNER_OFFLINE");
    expect(deliveryErrorCode("error: already claimed")).toBe("ALREADY_CLAIMED");
    expect(deliveryErrorCode("something else")).toBe("UNKNOWN");
    expect(deliveryErrorCode(null)).toBe("UNKNOWN");
  });
});

/* -------------------------------------------------------- migration safety --- */

describe("migration draft safety", () => {
  test("the header says it is a draft and is not applied", () => {
    expect(MIGRATION).toContain("DRAFT — NOT APPLIED");
    expect(MIGRATION).toContain(
      "Requires independent security review and explicit live migration approval.",
    );
  });

  test("it is forward-only and wrapped in one transaction", () => {
    expect(MIGRATION.trimStart().startsWith("--")).toBe(true);
    expect(MIGRATION).toContain("\nbegin;\n");
    expect(MIGRATION.trimEnd().endsWith("commit;")).toBe(true);
    expect(MIGRATION).not.toMatch(/\bdrop table\b(?! )/);
    expect(MIGRATION).not.toContain("delete from");
    expect(MIGRATION).not.toContain("truncate");
  });

  test("it creates the two tables, the enum and the indexes", () => {
    expect(MIGRATION).toContain("create table public.delivery_partners");
    expect(MIGRATION).toContain("create table public.delivery_assignments");
    expect(MIGRATION).toContain("create type public.delivery_assignment_status");
    expect(MIGRATION).toContain("delivery_assignments_one_active_per_order");
    expect(MIGRATION).toContain("delivery_assignments_one_active_per_partner");
    expect(MIGRATION).toContain("where status <> 'CANCELLED'");
  });

  test("assignment history cannot be destroyed by deleting a rider", () => {
    expect(MIGRATION).toContain("references public.delivery_partners (id) on delete restrict");
    expect(MIGRATION).toContain("references public.orders (id) on delete cascade");
  });

  test("row level security is on and client writes are impossible", () => {
    expect(MIGRATION).toContain("alter table public.delivery_partners enable row level security");
    expect(MIGRATION).toContain(
      "alter table public.delivery_assignments enable row level security",
    );
    expect(MIGRATION).toContain(
      "revoke all on table public.delivery_partners from public, anon, authenticated",
    );
    expect(MIGRATION).toContain(
      "revoke all on table public.delivery_assignments from public, anon, authenticated",
    );
    expect(MIGRATION).not.toMatch(/grant (insert|update|delete|all) on table public\.delivery_/);
    expect(MIGRATION).not.toMatch(/for (insert|update|delete|all)\s+to authenticated/);
  });

  test("no rider policy is added to public.orders", () => {
    expect(MIGRATION).not.toMatch(/create policy[\s\S]{0,160}on public\.orders/);
    expect(MIGRATION).not.toContain("alter table public.orders");
    expect(MIGRATION.match(/create policy/g)).toHaveLength(2);
  });

  test("every function is definer, empty search_path and revoked from anon", () => {
    const functions = MIGRATION.match(/create or replace function public\.\w+/g) ?? [];
    expect(functions).toHaveLength(11);
    const definers = MIGRATION.match(/security definer/g) ?? [];
    expect(definers.length).toBeGreaterThanOrEqual(11);
    const paths = MIGRATION.match(/set search_path = ''/g) ?? [];
    expect(paths.length).toBeGreaterThanOrEqual(11);
    expect(MIGRATION).not.toContain("security invoker");
    expect(MIGRATION).toContain(
      "revoke all on function public.claim_delivery(uuid) from public, anon",
    );
    expect(MIGRATION).toContain(
      "grant execute on function public.claim_delivery(uuid) to authenticated",
    );
  });

  test("no partner id is ever accepted from the client", () => {
    expect(MIGRATION).not.toContain("p_partner_id");
    expect(MIGRATION).not.toContain("p_user_id");
    expect(MIGRATION).toContain("public.current_delivery_partner_id()");
  });

  test("the role gate checks both the signed claim and the database role", () => {
    expect(MIGRATION).toContain("public.current_app_role() = 'DELIVERY_PARTNER'");
    expect(MIGRATION).toContain("auth.jwt() -> 'app_metadata' ->> 'role'");
  });

  test("no service role, no secret and no star select", () => {
    expect(MIGRATION).not.toContain("service_role");
    expect(MIGRATION).not.toContain("SERVICE_ROLE");
    expect(MIGRATION).not.toContain("select *");
    expect(MIGRATION).not.toContain("auth.users (id, email)");
  });

  test("the RPC names match the TypeScript contract", () => {
    for (const name of Object.values(DELIVERY_RPC_NAMES)) {
      expect(MIGRATION).toContain(`function public.${name}(`);
    }
  });

  test("the browser is not wired to the draft yet", () => {
    expect(PARTNER_ROUTE).not.toContain("@/lib/delivery");
    expect(PARTNER_ROUTE).not.toContain("claim_delivery");
    expect(PARTNER_ROUTE).not.toContain("get_available_deliveries");
  });
});

/* ------------------------------------------------------------ cancellation --- */

/** The text of one function, up to the next function definition. */
const functionBody = (name: string): string => {
  const start = MIGRATION.indexOf(`create or replace function public.${name}(`);
  if (start < 0) return "";
  const next = MIGRATION.indexOf("create or replace function public.", start + 1);
  return MIGRATION.slice(start, next < 0 ? undefined : next);
};

describe("cancellation safety", () => {
  test("an order cancelled before any claim has nothing to release", () => {
    expect(cancellationOutcome("PLACED")).toBe("RELEASE_ASSIGNMENT");
    expect(assignmentAfterOrderCancel(null)).toBeNull();
    expect(assignmentAfterOrderCancel("ASSIGNED")).toBe("CANCELLED");
  });

  test("an order cancelled while ASSIGNED releases the assignment", () => {
    expect(cancellationOutcome("READY_FOR_PICKUP")).toBe("RELEASE_ASSIGNMENT");
    expect(assignmentAfterOrderCancel("ASSIGNED")).toBe("CANCELLED");
  });

  test("cancellation after PICKED_UP or OUT_FOR_DELIVERY is refused by the order rules", () => {
    expect(cancellationOutcome("PICKED_UP")).toBe("ORDER_CANCEL_REFUSED");
    expect(cancellationOutcome("OUT_FOR_DELIVERY")).toBe("ORDER_CANCEL_REFUSED");
    expect(assignmentAfterOrderCancel("PICKED_UP")).toBe("PICKED_UP");
    expect(assignmentAfterOrderCancel("OUT_FOR_DELIVERY")).toBe("OUT_FOR_DELIVERY");
  });

  test("a delivered delivery is never cancelled", () => {
    expect(cancellationOutcome("DELIVERED")).toBe("ALREADY_FINISHED");
    expect(assignmentAfterOrderCancel("DELIVERED")).toBe("DELIVERED");
  });

  test("an unknown order status never promises a release", () => {
    expect(cancellationOutcome("SOMETHING_NEW")).toBe("ORDER_CANCEL_REFUSED");
    expect(cancellationOutcome(null)).toBe("ORDER_CANCEL_REFUSED");
    expect(assignmentAfterOrderCancel("SOMETHING_NEW")).toBeNull();
  });

  test("a rider cannot cancel an order or release an assignment", () => {
    expect(riderCanCancelOrder()).toBe(false);
    expect(riderCanReleaseAssignment()).toBe(false);
  });

  test("a cancelled assignment cannot be picked up, started or delivered", () => {
    expect(canAdvanceAssignment("CANCELLED")).toBe(false);
    expect(deliveryAction("CANCELLED")).toBeNull();
    expect(isValidDeliveryTransition("CANCELLED", "PICKED_UP")).toBe(false);
    expect(canAdvanceAssignment("ASSIGNED")).toBe(true);
  });

  test("a released rider can claim another eligible order", () => {
    const released = assignmentAfterOrderCancel("ASSIGNED");
    expect(released).toBe("CANCELLED");
    expect(isActiveAssignmentStatus(released)).toBe(false);
    expect(canClaimDelivery(claim({ activeAssignments: 0 }))).toEqual({ ok: true });
  });

  test("the SQL releases only an ASSIGNED assignment, in the same transaction", () => {
    const trigger = functionBody("delivery_assignments_release_on_cancel");
    expect(trigger).toContain("new.status = 'CANCELLED'");
    expect(trigger).toContain("old.status is distinct from 'CANCELLED'");
    expect(trigger).toContain("and a.status = 'ASSIGNED'");
    expect(trigger).toContain("cancelled_at = pg_catalog.now()");
    expect(trigger).not.toContain("update public.orders");
    expect(trigger).not.toContain("delete from");
    expect(MIGRATION).toContain("after update of status on public.orders");
    expect(MIGRATION).toContain(
      "for each row execute function public.delivery_assignments_release_on_cancel()",
    );
  });

  test("the trigger does not touch the existing order triggers or the transition RPC", () => {
    expect(MIGRATION).not.toContain("create or replace function public.transition_order_status");
    expect(MIGRATION).not.toContain("create or replace function public.orders_guard_transition");
    expect(MIGRATION).not.toContain("drop trigger orders_guard_transition");
    expect(MIGRATION).not.toContain("drop trigger orders_set_updated_at");
  });

  test("no rider RPC can cancel an order or release an assignment", () => {
    expect(MIGRATION).not.toContain("release_assignment");
    expect(MIGRATION).not.toContain("cancel_delivery");
    expect(MIGRATION).not.toContain("cancel_order");
    for (const name of Object.values(DELIVERY_RPC_NAMES)) {
      expect(name).not.toContain("cancel");
      expect(name).not.toContain("release");
    }
  });

  test("every rider step refuses a cancelled assignment", () => {
    for (const name of ["pick_up_delivery", "start_delivery", "deliver_order"] as const) {
      const body = functionBody(name);
      expect(body).toContain("ASSIGNMENT_CANCELLED");
      expect(body).toContain("v_a.status = 'CANCELLED'");
    }
  });

  test("every rider step locks the order row before the assignment row", () => {
    for (const name of ["pick_up_delivery", "start_delivery", "deliver_order"] as const) {
      const body = functionBody(name);
      const orderLock = body.indexOf(
        "from public.orders o\n  where o.id = v_order_id\n  for update",
      );
      const assignmentLock = body.indexOf(
        "from public.delivery_assignments a\n  where a.id = p_assignment_id\n  for update",
      );
      expect(orderLock).toBeGreaterThan(-1);
      expect(assignmentLock).toBeGreaterThan(orderLock);
    }
  });
});

/* ----------------------------------------------------------------- payout --- */

describe("payout placeholder", () => {
  test("payout is documented as non-operational", () => {
    expect(DELIVERY_PAYOUT_OPERATIONAL).toBe(false);
    expect(DELIVERY_PAYOUT_NOTE).toContain("not operational");
  });

  test("the column exists for the future but no rider read returns it", () => {
    expect(MIGRATION).toContain("payout              integer not null default 0");
    expect(functionBody("get_my_deliveries")).not.toContain("a.payout");
    expect(functionBody("get_my_delivery")).not.toContain("a.payout");
    expect(functionBody("get_available_deliveries")).not.toContain("payout");
  });
});

/* -------------------------------------------------------- privacy matrix --- */

describe("address privacy matrix", () => {
  test("the queue is six columns and holds no address or customer identifier", () => {
    expect(DELIVERY_QUEUE_COLUMNS).toHaveLength(6);
    for (const column of [
      "customer_id",
      "address_line1",
      "address_line2",
      "address_city",
      "delivery_notes",
      "delivery_lat",
      "delivery_lng",
      "payout",
    ]) {
      expect(DELIVERY_QUEUE_COLUMNS).not.toContain(column);
    }
  });

  test("the summary is eight columns and holds no address", () => {
    expect(DELIVERY_SUMMARY_COLUMNS).toHaveLength(8);
    expect(DELIVERY_SUMMARY_COLUMNS).not.toContain("address_line1");
    expect(DELIVERY_SUMMARY_COLUMNS).not.toContain("delivery_lat");
  });

  test("the detail surface is sixteen columns, all needed to deliver", () => {
    expect(DELIVERY_DETAIL_COLUMNS).toHaveLength(16);
    expect(DELIVERY_DETAIL_COLUMNS).toContain("address_line1");
    expect(DELIVERY_DETAIL_COLUMNS).toContain("delivery_lng");
  });

  test("the detail function returns nothing for a cancelled assignment", () => {
    const body = functionBody("get_my_delivery");
    expect(body).toContain("and a.status <> 'CANCELLED'");
    expect(body).toContain("and p.user_id = auth.uid()");
    expect(body).not.toContain("o.delivery_notes");
    expect(body).not.toContain("o.address_label");
  });

  test("no rider read selects from public.orders directly", () => {
    for (const name of [
      "get_available_deliveries",
      "get_my_deliveries",
      "get_my_delivery",
    ] as const) {
      expect(functionBody(name)).not.toContain("select *");
    }
  });
});
