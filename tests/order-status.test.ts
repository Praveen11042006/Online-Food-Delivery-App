import { describe, expect, test } from "bun:test";
import {
  CUSTOMER_CANCELLABLE_STATUSES,
  ORDER_STATUSES,
  TRACKING_STEP_LABELS,
  canCustomerCancel,
  highestStepIndex,
  isActiveStatus,
  isOrderStatus,
  isTerminalStatus,
  orderStatusLabel,
  orderStatusMessage,
  orderStatusTone,
  trackingStepIndex,
} from "../src/lib/order-status";

describe("order status enum coverage", () => {
  test("exposes exactly the eight deployed enum values, in enum order", () => {
    expect([...ORDER_STATUSES]).toEqual([
      "PLACED",
      "CONFIRMED",
      "PREPARING",
      "READY_FOR_PICKUP",
      "PICKED_UP",
      "OUT_FOR_DELIVERY",
      "DELIVERED",
      "CANCELLED",
    ]);
  });

  test("lists the tracking steps in order, with a distinct ready-for-pickup step", () => {
    expect([...TRACKING_STEP_LABELS]).toEqual([
      "Order placed",
      "Confirmed by kitchen",
      "Preparing your food",
      "Ready for pickup",
      "Out for delivery",
      "Delivered",
    ]);
  });

  test("guards against values that are not statuses", () => {
    for (const value of [null, undefined, 42, "", "placed", "PLACED ", "DELIVERING", {}]) {
      expect(isOrderStatus(value)).toBe(false);
    }
    for (const status of ORDER_STATUSES) expect(isOrderStatus(status)).toBe(true);
  });
});

describe("order status labels and pill tones", () => {
  test("maps the other active statuses to the existing 'In progress' label", () => {
    for (const status of [
      "PLACED",
      "CONFIRMED",
      "PREPARING",
      "PICKED_UP",
      "OUT_FOR_DELIVERY",
    ] as const) {
      expect(orderStatusLabel(status)).toBe("In progress");
      expect(orderStatusTone(status)).toBe("progress");
    }
  });

  test("shows READY_FOR_PICKUP as its own label, not 'In progress'", () => {
    expect(orderStatusLabel("READY_FOR_PICKUP")).toBe("Ready for pickup");
    expect(orderStatusTone("READY_FOR_PICKUP")).toBe("progress");
  });

  test("labels a ready-for-pickup history entry accurately", () => {
    const history = ["PLACED", "CONFIRMED", "PREPARING", "READY_FOR_PICKUP"] as const;
    expect(history.map((status) => orderStatusLabel(status))).toEqual([
      "In progress",
      "In progress",
      "In progress",
      "Ready for pickup",
    ]);
  });

  test("maps the terminal statuses without inventing new wording", () => {
    expect(orderStatusLabel("DELIVERED")).toBe("Delivered");
    expect(orderStatusTone("DELIVERED")).toBe("success");
    expect(orderStatusLabel("CANCELLED")).toBe("Cancelled");
    expect(orderStatusTone("CANCELLED")).toBe("danger");
  });

  test("unknown or missing input falls back to 'In progress'", () => {
    expect(orderStatusLabel(null)).toBe("In progress");
    expect(orderStatusLabel(undefined)).toBe("In progress");
    expect(orderStatusLabel("SOMETHING_ELSE")).toBe("In progress");
    expect(orderStatusTone("SOMETHING_ELSE")).toBe("progress");
  });
});

describe("terminal and active states", () => {
  test("only DELIVERED and CANCELLED are terminal", () => {
    const terminal = ORDER_STATUSES.filter((status) => isTerminalStatus(status));
    expect([...terminal]).toEqual(["DELIVERED", "CANCELLED"]);
  });

  test("every other status is active", () => {
    const active = ORDER_STATUSES.filter((status) => isActiveStatus(status));
    expect(active).toHaveLength(6);
    expect(active).not.toContain("DELIVERED");
    expect(active).not.toContain("CANCELLED");
    expect(isActiveStatus("NOT_A_STATUS")).toBe(false);
  });
});

describe("customer cancellation", () => {
  test("is offered only from PLACED and CONFIRMED", () => {
    expect([...CUSTOMER_CANCELLABLE_STATUSES]).toEqual(["PLACED", "CONFIRMED"]);
    const allowed = ORDER_STATUSES.filter((status) => canCustomerCancel(status));
    expect([...allowed]).toEqual(["PLACED", "CONFIRMED"]);
  });

  test("is refused for later, terminal and unrecognised states", () => {
    for (const status of [
      "PREPARING",
      "READY_FOR_PICKUP",
      "PICKED_UP",
      "OUT_FOR_DELIVERY",
      "DELIVERED",
      "CANCELLED",
    ] as const) {
      expect(canCustomerCancel(status)).toBe(false);
    }
    expect(canCustomerCancel("UNKNOWN")).toBe(false);
    expect(canCustomerCancel(null)).toBe(false);
  });
});

describe("tracking progress", () => {
  test("maps each status onto the closest existing step", () => {
    expect(trackingStepIndex("PLACED")).toBe(0);
    expect(trackingStepIndex("CONFIRMED")).toBe(1);
    expect(trackingStepIndex("PREPARING")).toBe(2);
    expect(trackingStepIndex("READY_FOR_PICKUP")).toBe(3);
    expect(trackingStepIndex("PICKED_UP")).toBe(4);
    expect(trackingStepIndex("OUT_FOR_DELIVERY")).toBe(4);
    expect(trackingStepIndex("DELIVERED")).toBe(5);
  });

  test("a cancelled order has no position on the progress track", () => {
    expect(trackingStepIndex("CANCELLED")).toBeNull();
    expect(highestStepIndex(["PLACED", "CANCELLED"])).toBeNull();
    expect(highestStepIndex(["PLACED", "CONFIRMED", "CANCELLED"])).toBeNull();
  });

  test("unknown input is treated as step 0 rather than advancing the bar", () => {
    expect(trackingStepIndex("UNKNOWN")).toBe(0);
    expect(trackingStepIndex(null)).toBe(0);
  });

  test("never moves backwards when history arrives out of order", () => {
    expect(highestStepIndex(["PLACED", "PREPARING", "CONFIRMED"])).toBe(2);
    expect(highestStepIndex(["OUT_FOR_DELIVERY", "PLACED"])).toBe(4);
    expect(highestStepIndex(["DELIVERED", "PLACED", "CONFIRMED"])).toBe(5);
  });

  test("empty history has no step", () => {
    expect(highestStepIndex([])).toBeNull();
  });
});

describe("status messages", () => {
  test("describes each stage without promising live delivery data", () => {
    expect(orderStatusMessage("PLACED")).toContain("received your order");
    expect(orderStatusMessage("CONFIRMED")).toContain("confirmed");
    expect(orderStatusMessage("PREPARING")).toContain("preparing");
    expect(orderStatusMessage("READY_FOR_PICKUP")).toContain("ready");
    expect(orderStatusMessage("READY_FOR_PICKUP")).not.toContain("preparing");
    expect(orderStatusMessage("PICKED_UP")).toContain("on the way");
    expect(orderStatusMessage("OUT_FOR_DELIVERY")).toContain("on the way");
    expect(orderStatusMessage("DELIVERED")).toContain("Delivered");
    expect(orderStatusMessage("CANCELLED")).toContain("cancelled");
  });

  test("unknown status reads as 'received', never as progress", () => {
    expect(orderStatusMessage("UNKNOWN")).toBe("We have received your order.");
  });
});
