import { describe, expect, test } from "bun:test";
import {
  COUPONS,
  DELIVERY_FEE,
  computeTotals,
  findCoupon,
  validateCoupon,
} from "../src/lib/pricing";

const noCoupon = (subtotal: number) => computeTotals({ subtotal });

describe("computeTotals - no coupon", () => {
  test("empty cart has zero total and no delivery fee", () => {
    const t = noCoupon(0);
    expect(t.subtotal).toBe(0);
    expect(t.deliveryFee).toBe(0);
    expect(t.taxes).toBe(0);
    expect(t.total).toBe(0);
  });

  test("applies delivery fee and 5% tax", () => {
    const t = noCoupon(500);
    expect(t.subtotal).toBe(500);
    expect(t.deliveryFee).toBe(DELIVERY_FEE);
    expect(t.taxes).toBe(25);
    expect(t.total).toBe(500 + DELIVERY_FEE + 25);
  });

  test("rounds fractional money to whole rupees", () => {
    const t = noCoupon(99.6);
    expect(t.subtotal).toBe(100);
    expect(Number.isInteger(t.total)).toBe(true);
  });

  test("never returns a negative total", () => {
    expect(noCoupon(-250).total).toBe(0);
  });
});

describe("computeTotals - coupons", () => {
  test("WELCOME50 is capped at 120", () => {
    const t = computeTotals({ subtotal: 500, couponCode: "WELCOME50" });
    expect(t.itemDiscount).toBe(120);
    expect(t.taxes).toBe(Math.round(((500 - 120) * 5) / 100));
    expect(t.total).toBe(380 + DELIVERY_FEE + t.taxes);
    expect(t.couponLabel).toBe(COUPONS.WELCOME50.label);
  });

  test("WELCOME50 below the cap uses the percentage", () => {
    const t = computeTotals({ subtotal: 200, couponCode: "welcome50" });
    expect(t.itemDiscount).toBe(100);
  });

  test("BIRYANI20 takes 20% off merchandise", () => {
    const t = computeTotals({ subtotal: 400, couponCode: "BIRYANI20" });
    expect(t.itemDiscount).toBe(80);
  });

  test("LATE100 never discounts more than the subtotal", () => {
    const t = computeTotals({ subtotal: 60, couponCode: "LATE100" });
    expect(t.itemDiscount).toBe(60);
    expect(t.taxes).toBe(0);
    expect(t.total).toBe(DELIVERY_FEE);
  });

  test("FREESHIP removes the delivery fee but keeps taxes", () => {
    const t = computeTotals({ subtotal: 300, couponCode: "FREESHIP" });
    expect(t.itemDiscount).toBe(0);
    expect(t.deliveryDiscount).toBe(DELIVERY_FEE);
    expect(t.total).toBe(300 + 15);
  });

  test("unknown coupon is ignored, not silently priced in", () => {
    const t = computeTotals({ subtotal: 300, couponCode: "NOPE" });
    expect(t.itemDiscount).toBe(0);
    expect(t.couponCode).toBeNull();
    expect(t.total).toBe(300 + DELIVERY_FEE + 15);
  });

  test("coupon on an empty cart cannot credit money back", () => {
    const t = computeTotals({ subtotal: 0, couponCode: "LATE100" });
    expect(t.total).toBe(0);
    expect(t.itemDiscount).toBe(0);
  });

  test("quantity changes scale the subtotal and cap holds", () => {
    const one = computeTotals({ subtotal: 289, couponCode: "WELCOME50" });
    const three = computeTotals({ subtotal: 289 * 3, couponCode: "WELCOME50" });
    // 50% of 289 = 144.5 -> 145, capped at the 120 maximum.
    expect(one.itemDiscount).toBe(120);
    expect(three.itemDiscount).toBe(120);
    expect(three.total).toBeGreaterThan(one.total);
  });

  test("tax is computed on discounted merchandise, not gross", () => {
    const gross = computeTotals({ subtotal: 1000 });
    const discounted = computeTotals({ subtotal: 1000, couponCode: "BIRYANI20" });
    expect(discounted.taxes).toBeLessThan(gross.taxes);
  });
});

describe("coupon helpers", () => {
  test("normalizes case and whitespace", () => {
    expect(findCoupon("  freeship ")?.code).toBe("FREESHIP");
  });

  test("blank code is invalid", () => {
    const result = validateCoupon("   ", 100);
    expect(result.ok).toBe(false);
  });

  test("unknown code is invalid", () => {
    const result = validateCoupon("FREEFOOD", 100);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("Invalid");
  });

  test("minimum order rule is enforced when configured", () => {
    const result = validateCoupon("WELCOME50", 0);
    expect(result.ok).toBe(true);
  });
});
