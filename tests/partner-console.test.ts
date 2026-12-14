/**
 * Phase H — restaurant console domain tests.
 *
 * Pure modules only: no Supabase, no session, no order is read or changed. The
 * transition matrix asserted here is the one verified against
 * `public.transition_order_status()` in the H0 audit.
 */
import { describe, expect, test } from "bun:test";
import {
  defaultMembership,
  isRestaurantMemberRole,
  membershipFor,
  membershipRoleLabel,
  parseMembershipRow,
  parseMembershipRows,
} from "../src/lib/partner-memberships";
import {
  TRANSITION_NOTE_MAX,
  createTransitionOrder,
  describePayment,
  parseTransitionResult,
  restaurantActions,
  restaurantStatusLabel,
  splitRestaurantOrders,
  summarizeRestaurantDay,
  transitionErrorCode,
  transitionErrorMessage,
  validateCancellationNote,
  type RestaurantOrderActivity,
  type TransitionRpcArgs,
  type TransitionRpcResponse,
} from "../src/lib/partner-orders";

const order = (overrides: Partial<RestaurantOrderActivity> = {}): RestaurantOrderActivity => ({
  status: "PLACED",
  total: 342,
  placedAt: "2026-12-08T09:00:00",
  ...overrides,
});

describe("restaurant memberships", () => {
  test("accepts only the two deployed member roles", () => {
    expect(isRestaurantMemberRole("OWNER")).toBe(true);
    expect(isRestaurantMemberRole("STAFF")).toBe(true);
    expect(isRestaurantMemberRole("ADMIN")).toBe(false);
    expect(isRestaurantMemberRole(null)).toBe(false);
    expect(membershipRoleLabel("OWNER")).toBe("Owner");
    expect(membershipRoleLabel("STAFF")).toBe("Staff");
  });

  test("parses a joined row and falls back when the restaurant name is missing", () => {
    expect(
      parseMembershipRow({
        restaurant_id: "a0000000-0000-4000-8000-000000000001",
        member_role: "OWNER",
        restaurants: { name: "Ember & Co." },
      }),
    ).toEqual({
      restaurantId: "a0000000-0000-4000-8000-000000000001",
      restaurantName: "Ember & Co.",
      role: "OWNER",
    });

    expect(
      parseMembershipRow({
        restaurant_id: "a0000000-0000-4000-8000-000000000001",
        member_role: "STAFF",
        restaurants: null,
      })?.restaurantName,
    ).toBe("Restaurant");
  });

  test("drops malformed rows instead of widening access", () => {
    expect(parseMembershipRow(null)).toBeNull();
    expect(parseMembershipRow({ restaurant_id: "", member_role: "OWNER" })).toBeNull();
    expect(parseMembershipRow({ restaurant_id: "r1", member_role: "ADMIN" })).toBeNull();
    expect(parseMembershipRows([])).toEqual([]);
  });

  test("keeps the stronger role for a duplicate restaurant and sorts by name", () => {
    const rows = [
      { restaurant_id: "r2", member_role: "STAFF", restaurants: { name: "Sakura Bay" } },
      { restaurant_id: "r1", member_role: "STAFF", restaurants: { name: "Ember & Co." } },
      { restaurant_id: "r1", member_role: "OWNER", restaurants: { name: "Ember & Co." } },
    ];
    const memberships = parseMembershipRows(rows);
    expect(memberships).toHaveLength(2);
    expect(memberships[0]).toEqual({
      restaurantId: "r1",
      restaurantName: "Ember & Co.",
      role: "OWNER",
    });
    expect(defaultMembership(memberships)?.restaurantId).toBe("r1");
    expect(membershipFor(memberships, "r2")?.role).toBe("STAFF");
    expect(membershipFor(memberships, null)).toBeNull();
    expect(membershipFor(memberships, "nope")).toBeNull();
  });
});

describe("restaurant transition matrix", () => {
  const targets = (status: Parameters<typeof restaurantActions>[0]) =>
    restaurantActions(status).map((action) => `${action.kind}:${action.next}`);

  test("PLACED can be accepted or cancelled", () => {
    expect(targets("PLACED")).toEqual(["advance:CONFIRMED", "cancel:CANCELLED"]);
  });

  test("CONFIRMED moves to PREPARING and can be cancelled", () => {
    expect(targets("CONFIRMED")).toEqual(["advance:PREPARING", "cancel:CANCELLED"]);
  });

  test("PREPARING moves to READY_FOR_PICKUP and can be cancelled", () => {
    expect(targets("PREPARING")).toEqual(["advance:READY_FOR_PICKUP", "cancel:CANCELLED"]);
  });

  test("READY_FOR_PICKUP can only be cancelled by the restaurant", () => {
    expect(targets("READY_FOR_PICKUP")).toEqual(["cancel:CANCELLED"]);
  });

  test("rider and admin stages offer no restaurant action", () => {
    expect(targets("PICKED_UP")).toEqual([]);
    expect(targets("OUT_FOR_DELIVERY")).toEqual([]);
    expect(targets("DELIVERED")).toEqual([]);
    expect(targets("CANCELLED")).toEqual([]);
  });

  test("unknown or missing statuses fail closed", () => {
    expect(restaurantActions("WHATEVER")).toEqual([]);
    expect(restaurantActions(null)).toEqual([]);
    expect(restaurantActions(undefined)).toEqual([]);
  });

  test("only the advance targets use action copy", () => {
    expect(restaurantActions("PLACED")[0].label).toBe("Accept order");
    expect(restaurantActions("CONFIRMED")[0].label).toBe("Start preparing");
    expect(restaurantActions("PREPARING")[0].label).toBe("Mark ready for pickup");
    expect(restaurantActions("READY_FOR_PICKUP")[0].label).toBe("Cancel order");
  });
});

describe("transition errors and results", () => {
  test("maps each audited server code", () => {
    expect(transitionErrorCode("P0001: FORBIDDEN")).toBe("FORBIDDEN");
    expect(transitionErrorCode("order not found")).toBe("ORDER_NOT_FOUND");
    expect(transitionErrorCode("INVALID_TRANSITION")).toBe("INVALID_TRANSITION");
    expect(transitionErrorCode("AUDIT_NOTE_REQUIRED")).toBe("AUDIT_NOTE_REQUIRED");
    expect(transitionErrorCode("INVALID_NOTE")).toBe("INVALID_NOTE");
    expect(transitionErrorCode("network down")).toBe("UNKNOWN");
    expect(transitionErrorCode(null)).toBe("UNKNOWN");
  });

  test("uses safe copy and a fallback", () => {
    expect(transitionErrorMessage("FORBIDDEN")).toContain("another restaurant");
    expect(transitionErrorMessage("AUDIT_NOTE_REQUIRED")).toContain("3 characters");
    expect(transitionErrorMessage("UNKNOWN")).toContain("couldn't update");
  });

  test("parses a transition row and rejects malformed ones", () => {
    const parsed = parseTransitionResult({
      order_id: "33333333-3333-4333-8333-333333333333",
      status: "PREPARING",
      changed_at: "2026-12-08T12:00:00.000Z",
    });
    expect(parsed).toEqual({
      orderId: "33333333-3333-4333-8333-333333333333",
      status: "PREPARING",
      changedAt: "2026-12-08T12:00:00.000Z",
    });
    expect(parseTransitionResult(null)).toBeNull();
    expect(parseTransitionResult({ order_id: "x", status: "NOPE", changed_at: "y" })).toBeNull();
    expect(parseTransitionResult({ status: "PREPARING" })).toBeNull();
  });

  test("trims the cancellation note and defers the minimum to the server", () => {
    expect(validateCancellationNote("   ")).toEqual({ ok: true, note: null });
    expect(validateCancellationNote("  closed early ")).toEqual({ ok: true, note: "closed early" });
    expect(validateCancellationNote("no").ok).toBe(true);
    // The deployed RPC refuses a note over 300 characters.
    expect(TRANSITION_NOTE_MAX).toBe(300);
    expect(validateCancellationNote("x".repeat(300))).toEqual({
      ok: true,
      note: "x".repeat(300),
    });
    const tooLong = validateCancellationNote("x".repeat(301));
    expect(tooLong.ok).toBe(false);
    if (!tooLong.ok) expect(tooLong.message).toContain("300");
  });

  test("a restaurant cancellation needs no note", () => {
    // The RPC only requires a note for the admin-only rider stages, never for a
    // cancellation, so the client must not invent a minimum of its own.
    expect(validateCancellationNote("")).toEqual({ ok: true, note: null });
  });
});

describe("restaurant status RPC submission", () => {
  const orderId = "33333333-3333-4333-8333-333333333333";
  const successRow = {
    order_id: orderId,
    status: "CONFIRMED",
    changed_at: "2026-12-08T12:00:00.000Z",
  };

  const recorder = (response: TransitionRpcResponse = { data: [successRow], error: null }) => {
    const calls: TransitionRpcArgs[] = [];
    return {
      calls,
      rpc: async (args: TransitionRpcArgs) => {
        calls.push(args);
        return response;
      },
    };
  };

  test("a successful RPC returns the server status", async () => {
    const { calls, rpc } = recorder();
    const outcome = await createTransitionOrder(rpc)({ orderId, next: "CONFIRMED" });
    expect(outcome).toEqual({
      ok: true,
      status: "CONFIRMED",
      changedAt: "2026-12-08T12:00:00.000Z",
    });
    expect(calls).toEqual([{ p_order_id: orderId, p_next: "CONFIRMED" }]);
  });

  test("accepts exactly 300 note characters and refuses 301 before the RPC", async () => {
    const accepted = recorder();
    const note = "x".repeat(300);
    const ok = await createTransitionOrder(accepted.rpc)({
      orderId,
      next: "CANCELLED",
      note,
    });
    expect(ok.ok).toBe(true);
    expect(accepted.calls[0].p_note).toBe(note);

    const refused = recorder();
    const outcome = await createTransitionOrder(refused.rpc)({
      orderId,
      next: "CANCELLED",
      note: "x".repeat(301),
    });
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) {
      expect(outcome.code).toBe("INVALID_NOTE");
      expect(outcome.message).toContain("300");
    }
    expect(refused.calls).toHaveLength(0);
  });

  test("a rejected RPC promise becomes a safe failure and does not throw", async () => {
    const rpc = async (): Promise<TransitionRpcResponse> => {
      throw new Error("network down");
    };
    const outcome = await createTransitionOrder(rpc)({ orderId, next: "PREPARING" });
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) {
      expect(outcome.code).toBe("UNKNOWN");
      expect(outcome.message).toBe(transitionErrorMessage("UNKNOWN"));
    }
  });

  test("a returned error keeps its machine code and copy", async () => {
    const { rpc } = recorder({ data: null, error: { message: "P0001: INVALID_TRANSITION" } });
    const outcome = await createTransitionOrder(rpc)({ orderId, next: "PREPARING" });
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) {
      expect(outcome.code).toBe("INVALID_TRANSITION");
      expect(outcome.message).toContain("already changed");
    }
  });

  test("a malformed row is reported as unknown, never as success", async () => {
    const { rpc } = recorder({ data: [{ order_id: orderId, status: "NOPE" }], error: null });
    const outcome = await createTransitionOrder(rpc)({ orderId, next: "CONFIRMED" });
    expect(outcome.ok).toBe(false);
  });

  test("an invalid order id never reaches the RPC", async () => {
    const { calls, rpc } = recorder();
    const outcome = await createTransitionOrder(rpc)({ orderId: "not-a-uuid", next: "CONFIRMED" });
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) expect(outcome.code).toBe("ORDER_NOT_FOUND");
    expect(calls).toHaveLength(0);
  });

  test("an empty note is trimmed away instead of sent", async () => {
    const { calls, rpc } = recorder();
    await createTransitionOrder(rpc)({ orderId, next: "CANCELLED", note: "   " });
    expect(calls[0].p_note).toBeUndefined();
  });
});

describe("queue split and day metrics", () => {
  const now = new Date("2026-12-08T12:00:00");

  test("live orders are oldest first, history newest first", () => {
    const rows = [
      order({ status: "PREPARING", placedAt: "2026-12-08T11:30:00" }),
      order({ status: "DELIVERED", placedAt: "2026-12-08T08:00:00" }),
      order({ status: "PLACED", placedAt: "2026-12-08T09:10:00" }),
      order({ status: "CANCELLED", placedAt: "2026-12-08T10:00:00" }),
      order({ status: "READY_FOR_PICKUP", placedAt: "2026-12-08T09:40:00" }),
    ];
    const { live, history } = splitRestaurantOrders(rows);
    expect(live.map((row) => row.placedAt)).toEqual([
      "2026-12-08T09:10:00",
      "2026-12-08T09:40:00",
      "2026-12-08T11:30:00",
    ]);
    expect(history.map((row) => row.status)).toEqual(["CANCELLED", "DELIVERED"]);
  });

  test("counts the live workload and today's value", () => {
    const rows = [
      order({ status: "PLACED", total: 342 }),
      order({ status: "CONFIRMED", total: 500 }),
      order({ status: "PREPARING", total: 200 }),
      order({ status: "READY_FOR_PICKUP", total: 150 }),
      order({ status: "DELIVERED", total: 400, placedAt: "2026-12-08T08:00:00" }),
      order({ status: "CANCELLED", total: 999, placedAt: "2026-12-08T08:30:00" }),
      order({ status: "DELIVERED", total: 700, placedAt: "2026-12-07T20:00:00" }),
      order({ status: "PICKED_UP", total: 120, placedAt: "2026-12-07T21:00:00" }),
    ];
    const metrics = summarizeRestaurantDay(rows, now);
    expect(metrics).toEqual({
      liveQueue: 5,
      awaitingAcceptance: 1,
      preparing: 2,
      readyForPickup: 1,
      ordersToday: 6,
      // 342 + 500 + 200 + 150 + 400; cancelled excluded, yesterday excluded.
      valueToday: 1592,
    });
  });

  test("an empty queue reports zeroes", () => {
    expect(summarizeRestaurantDay([], now)).toEqual({
      liveQueue: 0,
      awaitingAcceptance: 0,
      preparing: 0,
      readyForPickup: 0,
      ordersToday: 0,
      valueToday: 0,
    });
  });

  test("ignores unparseable timestamps without inflating today", () => {
    const metrics = summarizeRestaurantDay(
      [order({ status: "PLACED", total: 100, placedAt: "not-a-date" })],
      now,
    );
    expect(metrics.liveQueue).toBe(1);
    expect(metrics.ordersToday).toBe(0);
    expect(metrics.valueToday).toBe(0);
  });
});

describe("restaurant labels", () => {
  test("kitchen status labels are distinct from the customer pill copy", () => {
    expect(restaurantStatusLabel("PLACED")).toBe("New");
    expect(restaurantStatusLabel("CONFIRMED")).toBe("Accepted");
    expect(restaurantStatusLabel("READY_FOR_PICKUP")).toBe("Ready for pickup");
    expect(restaurantStatusLabel("UNKNOWN")).toBe("Unknown");
  });

  test("describes the payment method and state", () => {
    expect(describePayment("COD", "PENDING")).toBe("Cash on delivery · payment pending");
    expect(describePayment("CARD", "PAID")).toBe("Card · paid");
    expect(describePayment("UPI", "FAILED")).toBe("UPI · payment failed");
    expect(describePayment("WALLET", "REFUNDED")).toBe("Wallet · refunded");
    expect(describePayment("BANK", "PENDING")).toBe("BANK · payment pending");
  });
});
