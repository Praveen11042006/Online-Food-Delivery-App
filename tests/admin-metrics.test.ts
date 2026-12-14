import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import {
  ADMIN_ORDER_FIELDS,
  ADMIN_ORDER_LIMIT,
  ADMIN_RESTAURANT_FIELDS,
  MAX_RANGE_DAYS,
  buildDailySeries,
  defaultRange,
  filterOrdersByRange,
  isCancelledStatus,
  normalizeAmount,
  parseTimestamp,
  summarizeOrderStatuses,
  summarizeOrders,
  summarizePaymentStatus,
  summarizeRestaurants,
  type AdminOrderRow,
  type AdminRestaurantRow,
} from "../src/lib/admin-metrics";

/* --------------------------------------------------------------- fixtures ---- */

const RESTAURANT_A = "a0000000-0000-4000-8000-000000000004";
const RESTAURANT_B = "a0000000-0000-4000-8000-000000000001";

function order(overrides: Partial<AdminOrderRow> = {}): AdminOrderRow {
  return {
    id: overrides.id ?? "id-1",
    orderNumber: overrides.orderNumber ?? "DD-100004",
    restaurantId: overrides.restaurantId ?? RESTAURANT_A,
    status: overrides.status ?? "PLACED",
    total: overrides.total ?? 447,
    paymentMethod: overrides.paymentMethod ?? "COD",
    paymentStatus: overrides.paymentStatus ?? "PENDING",
    placedAt: overrides.placedAt ?? "2026-12-13T10:00:00.000Z",
  };
}

const SIGNED_IN_AT = new Date("2026-12-13T10:00:00.000Z");

/* ------------------------------------------------------------------ ranges --- */

describe("range helpers", () => {
  test("a 14-day range ends at the end of today and starts 13 days back (UTC)", () => {
    const range = defaultRange(14, SIGNED_IN_AT);
    expect(range.from).toBe("2026-11-30T00:00:00.000Z");
    expect(range.to).toBe("2026-12-13T23:59:59.999Z");
  });

  test("silly day counts fall back to a sane window", () => {
    expect(defaultRange(0, SIGNED_IN_AT).from).toBe(defaultRange(1, SIGNED_IN_AT).from);
    expect(defaultRange(Number.NaN, SIGNED_IN_AT).from).toBe(defaultRange(14, SIGNED_IN_AT).from);
    expect(defaultRange(10_000, SIGNED_IN_AT).from).toBe(
      defaultRange(MAX_RANGE_DAYS, SIGNED_IN_AT).from,
    );
  });

  test("the row cap is the documented demo-scale limit", () => {
    expect(ADMIN_ORDER_LIMIT).toBe(500);
    expect(MAX_RANGE_DAYS).toBe(90);
  });
});

/* ------------------------------------------------------------- date filters -- */

describe("filterOrdersByRange", () => {
  const range = { from: "2026-12-01T00:00:00.000Z", to: "2026-12-01T23:59:59.999Z" };

  test("an order exactly at the start belongs to the range", () => {
    expect(
      filterOrdersByRange([order({ placedAt: "2026-12-01T00:00:00.000Z" })], range),
    ).toHaveLength(1);
  });

  test("an order exactly at the end belongs to the range", () => {
    expect(
      filterOrdersByRange([order({ placedAt: "2026-12-01T23:59:59.999Z" })], range),
    ).toHaveLength(1);
  });

  test("one second before the start is outside", () => {
    expect(
      filterOrdersByRange([order({ placedAt: "2026-11-30T23:59:59.000Z" })], range),
    ).toHaveLength(0);
  });

  test("one second after the end is outside", () => {
    expect(
      filterOrdersByRange([order({ placedAt: "2026-12-02T00:00:00.000Z" })], range),
    ).toHaveLength(0);
  });

  test("invalid and missing timestamps are dropped, never guessed", () => {
    const rows = [order({ placedAt: "not-a-date" }), order({ placedAt: "" })];
    expect(filterOrdersByRange(rows, range)).toHaveLength(0);
    expect(parseTimestamp("not-a-date")).toBeNull();
    expect(parseTimestamp("")).toBeNull();
    expect(parseTimestamp(null)).toBeNull();
  });

  test("a reversed range returns nothing instead of throwing", () => {
    expect(
      filterOrdersByRange([order()], {
        from: "2026-12-02T00:00:00.000Z",
        to: "2026-12-01T00:00:00.000Z",
      }),
    ).toHaveLength(0);
  });
});

/* ---------------------------------------------------------------- summarise -- */

describe("summarizeOrders", () => {
  test("an empty list gives zeros and no NaN", () => {
    const summary = summarizeOrders([]);
    expect(summary.orderCount).toBe(0);
    expect(summary.grossOrderValue).toBe(0);
    expect(summary.averageOrderValue).toBe(0);
    expect(Number.isNaN(summary.averageOrderValue)).toBe(false);
    expect(summary.statusCounts.PLACED).toBe(0);
    expect(summary.statusCounts.UNKNOWN).toBe(0);
  });

  test("cancelled orders are counted but excluded from gross value", () => {
    const summary = summarizeOrders([
      order({
        id: "1",
        total: 447,
        status: "PLACED",
        paymentMethod: "COD",
        paymentStatus: "PENDING",
      }),
      order({
        id: "2",
        total: 500,
        status: "DELIVERED",
        paymentMethod: "CARD",
        paymentStatus: "PAID",
      }),
      order({
        id: "3",
        total: 300,
        status: "CANCELLED",
        paymentMethod: "COD",
        paymentStatus: "PENDING",
      }),
    ]);
    expect(summary.orderCount).toBe(3);
    expect(summary.cancelledCount).toBe(1);
    expect(summary.countedOrderCount).toBe(2);
    expect(summary.grossOrderValue).toBe(947);
    expect(summary.averageOrderValue).toBe(474);
  });

  test("the average divides by non-cancelled orders only", () => {
    const summary = summarizeOrders([
      order({ id: "1", total: 1000, status: "DELIVERED" }),
      order({ id: "2", total: 9999, status: "CANCELLED" }),
    ]);
    expect(summary.grossOrderValue).toBe(1000);
    expect(summary.averageOrderValue).toBe(1000);
  });

  test("a pending COD order is not treated as collected money", () => {
    const buckets = summarizePaymentStatus([
      order({ paymentMethod: "COD", paymentStatus: "PENDING", total: 447 }),
    ]);
    expect(buckets).toHaveLength(1);
    expect(buckets[0]?.label).toBe("Cash on delivery · payment pending");
    expect(buckets[0]?.collected).toBe(false);
  });
});

/* ------------------------------------------------------------ status counts -- */

describe("summarizeOrderStatuses", () => {
  test("every deployed status has a counter, even at zero", () => {
    const counts = summarizeOrderStatuses([]);
    for (const status of [
      "PLACED",
      "CONFIRMED",
      "PREPARING",
      "READY_FOR_PICKUP",
      "PICKED_UP",
      "OUT_FOR_DELIVERY",
      "DELIVERED",
      "CANCELLED",
    ] as const) {
      expect(counts[status]).toBe(0);
    }
  });

  test("all eight statuses are counted separately", () => {
    const statuses = [
      "PLACED",
      "CONFIRMED",
      "PREPARING",
      "READY_FOR_PICKUP",
      "PICKED_UP",
      "OUT_FOR_DELIVERY",
      "DELIVERED",
      "CANCELLED",
    ];
    const counts = summarizeOrderStatuses(
      statuses.map((status, i) => order({ id: String(i), status })),
    );
    for (const status of statuses) expect(counts[status as keyof typeof counts]).toBe(1);
    expect(counts.UNKNOWN).toBe(0);
  });

  test("an unknown status lands in the safe bucket and does not throw", () => {
    const counts = summarizeOrderStatuses([order({ status: "SOMETHING_NEW" })]);
    expect(counts.UNKNOWN).toBe(1);
    expect(summarizeOrders([order({ status: "SOMETHING_NEW" })]).grossOrderValue).toBe(447);
  });
});

/* --------------------------------------------------------- payment buckets --- */

describe("summarizePaymentStatus", () => {
  test("COD pending, COD paid, CARD paid and CARD failed stay apart", () => {
    const buckets = summarizePaymentStatus([
      order({ id: "1", paymentMethod: "COD", paymentStatus: "PENDING" }),
      order({ id: "2", paymentMethod: "COD", paymentStatus: "PAID" }),
      order({ id: "3", paymentMethod: "CARD", paymentStatus: "PAID" }),
      order({ id: "4", paymentMethod: "CARD", paymentStatus: "FAILED" }),
    ]);
    const byKey = new Map(buckets.map((b) => [b.key, b]));
    expect(byKey.get("COD:PENDING")?.collected).toBe(false);
    expect(byKey.get("COD:PAID")?.collected).toBe(true);
    expect(byKey.get("CARD:PAID")?.collected).toBe(true);
    expect(byKey.get("CARD:FAILED")?.collected).toBe(false);
  });

  test("other supported states are named, not invented", () => {
    const buckets = summarizePaymentStatus([
      order({ id: "1", paymentMethod: "UPI", paymentStatus: "PAID" }),
      order({ id: "2", paymentMethod: "WALLET", paymentStatus: "REFUNDED" }),
    ]);
    const labels = buckets.map((b) => b.label).sort();
    expect(labels).toContain("UPI · paid");
    expect(labels).toContain("Wallet · refunded");
  });

  test("an unknown pair is shown verbatim instead of being dropped", () => {
    const buckets = summarizePaymentStatus([
      order({ paymentMethod: "CRYPTO", paymentStatus: "PENDING" }),
    ]);
    expect(buckets[0]?.label).toBe("CRYPTO · payment pending");
    expect(buckets[0]?.collected).toBe(false);
  });

  test("money is summed per bucket", () => {
    const buckets = summarizePaymentStatus([
      order({ id: "1", paymentMethod: "COD", paymentStatus: "PENDING", total: 447 }),
      order({ id: "2", paymentMethod: "COD", paymentStatus: "PENDING", total: 553 }),
    ]);
    expect(buckets[0]?.count).toBe(2);
    expect(buckets[0]?.value).toBe(1000);
  });
});

/* ------------------------------------------------------------ daily series --- */

describe("buildDailySeries", () => {
  test("one point per UTC day, oldest first, including empty days", () => {
    const range = { from: "2026-12-01T00:00:00.000Z", to: "2026-12-03T23:59:59.999Z" };
    const series = buildDailySeries([], range);
    expect(series.map((p) => p.date)).toEqual(["2026-12-01", "2026-12-02", "2026-12-03"]);
    expect(series.every((p) => p.orders === 0 && p.grossOrderValue === 0)).toBe(true);
  });

  test("orders on a day are counted and cancelled money is excluded", () => {
    const range = { from: "2026-12-01T00:00:00.000Z", to: "2026-12-02T23:59:59.999Z" };
    const series = buildDailySeries(
      [
        order({ id: "1", placedAt: "2026-12-01T09:00:00.000Z", total: 447, status: "PLACED" }),
        order({ id: "2", placedAt: "2026-12-01T20:00:00.000Z", total: 300, status: "CANCELLED" }),
        order({ id: "3", placedAt: "2026-12-02T23:59:00.000Z", total: 500, status: "DELIVERED" }),
      ],
      range,
    );
    expect(series[0]).toEqual({ date: "2026-12-01", orders: 2, grossOrderValue: 447 });
    expect(series[1]).toEqual({ date: "2026-12-02", orders: 1, grossOrderValue: 500 });
  });

  test("an invalid day range gives an empty series, not a hole", () => {
    expect(buildDailySeries([order()], { from: "nope", to: "2026-12-03T00:00:00.000Z" })).toEqual(
      [],
    );
  });

  test("a row with a bad timestamp is skipped", () => {
    const range = { from: "2026-12-01T00:00:00.000Z", to: "2026-12-01T23:59:59.999Z" };
    const series = buildDailySeries([order({ placedAt: "bad" })], range);
    expect(series[0]?.orders).toBe(0);
  });
});

/* ------------------------------------------------------------- restaurants --- */

describe("summarizeRestaurants", () => {
  const restaurants: AdminRestaurantRow[] = [
    { id: RESTAURANT_A, name: "Saffron House", isActive: true },
    { id: RESTAURANT_B, name: "Ember & Co.", isActive: false },
  ];

  test("an empty catalogue is handled", () => {
    const summary = summarizeRestaurants([], []);
    expect(summary).toEqual({ total: 0, active: 0, inactive: 0, rows: [] });
  });

  test("active and inactive kitchens are separated", () => {
    const summary = summarizeRestaurants(restaurants, []);
    expect(summary.total).toBe(2);
    expect(summary.active).toBe(1);
    expect(summary.inactive).toBe(1);
  });

  test("orders are grouped per kitchen and cancelled money is excluded", () => {
    const summary = summarizeRestaurants(restaurants, [
      order({ id: "1", restaurantId: RESTAURANT_A, total: 447, status: "PLACED" }),
      order({ id: "2", restaurantId: RESTAURANT_A, total: 300, status: "CANCELLED" }),
      order({ id: "3", restaurantId: RESTAURANT_B, total: 900, status: "DELIVERED" }),
    ]);
    const saffron = summary.rows.find((r) => r.name === "Saffron House");
    const ember = summary.rows.find((r) => r.name === "Ember & Co.");
    expect(saffron).toMatchObject({ orderCount: 2, grossOrderValue: 447, isActive: true });
    expect(ember).toMatchObject({ orderCount: 1, grossOrderValue: 900, isActive: false });
  });

  test("an order with no catalogue row is not shown as a nameless kitchen", () => {
    const summary = summarizeRestaurants(
      [restaurants[0]!],
      [order({ restaurantId: "a0000000-0000-4000-8000-0000000000ff" })],
    );
    expect(summary.rows).toHaveLength(1);
    expect(summary.rows[0]?.orderCount).toBe(0);
  });
});

/* ------------------------------------------------------------------ safety --- */

describe("data safety in the admin metric path", () => {
  const serverSource = readFileSync(
    new URL("../src/lib/admin-metrics-server.ts", import.meta.url),
    "utf8",
  );
  const routeSource = readFileSync(new URL("../src/routes/admin.tsx", import.meta.url), "utf8");

  test("the order query lists exactly the eight allowed fields", () => {
    expect(ADMIN_ORDER_FIELDS).toBe(
      "id, order_number, restaurant_id, status, total, payment_method, payment_status, placed_at",
    );
    expect(ADMIN_RESTAURANT_FIELDS).toBe("id, name, is_active");
    expect(serverSource).toContain(`.select(ADMIN_ORDER_FIELDS)`);
  });

  test("no star select and no write in the data path", () => {
    expect(serverSource).not.toContain('.select("*")');
    for (const write of [".insert(", ".update(", ".upsert(", ".delete(", ".rpc("]) {
      expect(serverSource).not.toContain(write);
    }
  });

  test("no customer PII reaches the browser query", () => {
    for (const field of [
      "customer_id",
      "address_line1",
      "address_city",
      "address_pincode",
      "delivery_lat",
      "delivery_lng",
      "delivery_notes",
      "coupon_code",
      "email",
      "phone",
    ]) {
      expect(ADMIN_ORDER_FIELDS).not.toContain(field);
    }
  });

  test("no service-role key and no auth.users query", () => {
    expect(serverSource).not.toContain("SERVICE_ROLE");
    expect(serverSource).not.toContain("service_role");
    expect(routeSource).not.toContain("auth.users");
    expect(routeSource).not.toContain("doordrop.app");
  });

  test("the fabricated order and user tables are gone", () => {
    expect(routeSource).not.toContain("mockOrders");
    expect(routeSource).not.toContain("mockUsers");
    expect(routeSource).not.toContain("revenueSeries");
    expect(routeSource).not.toContain("sampleOffset");
    expect(routeSource).not.toContain("Math.random");
  });

  test("the cuisine mix is labelled demo data", () => {
    expect(routeSource).toContain("Demo data — not live analytics");
  });

  test("the users tab states that no customer directory is available", () => {
    expect(routeSource).toContain(
      "Customer directory unavailable — no approved customer-data source is configured.",
    );
  });

  test("the dashboard never calls gross value revenue", () => {
    expect(routeSource).not.toContain("Revenue");
    expect(routeSource).toContain("Gross order value");
  });
});

/* ------------------------------------------------------------- edge inputs --- */

describe("defensive parsing", () => {
  test("amounts are finite, whole and non-negative", () => {
    expect(normalizeAmount(447.4)).toBe(447);
    expect(normalizeAmount(-5)).toBe(0);
    expect(normalizeAmount("389")).toBe(389);
    expect(normalizeAmount(Number.POSITIVE_INFINITY)).toBe(0);
    expect(normalizeAmount(null)).toBe(0);
    expect(normalizeAmount(undefined)).toBe(0);
  });

  test("only CANCELLED is treated as cancelled", () => {
    expect(isCancelledStatus("CANCELLED")).toBe(true);
    expect(isCancelledStatus("DELIVERED")).toBe(false);
    expect(isCancelledStatus(null)).toBe(false);
  });

  test("an order with a negative or broken total cannot subtract money", () => {
    const summary = summarizeOrders([
      order({ id: "1", total: -500 }),
      order({ id: "2", total: Number.NaN }),
    ]);
    expect(summary.grossOrderValue).toBe(0);
    expect(summary.averageOrderValue).toBe(0);
  });
});
