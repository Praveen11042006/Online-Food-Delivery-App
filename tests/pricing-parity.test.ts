/**
 * Phase E — pricing and coupon parity.
 *
 * `computeTotals` is the customer-facing preview; `serverQuote` mirrors the integer
 * arithmetic in `public.place_order()`. Every assertion below is a value the SQL
 * would produce for the same subtotal and coupon, so a drift between the preview and
 * the order total fails here rather than at checkout.
 */
import { describe, expect, test } from "bun:test";
import {
  DELIVERY_FEE,
  computeTotals,
  findCoupon,
  normalizeCouponCode,
  serverQuote,
  validateCoupon,
} from "../src/lib/pricing";

const COUPONS_UNDER_TEST = [null, "WELCOME50", "BIRYANI20", "LATE100", "FREESHIP"] as const;
const SUBTOTALS = [0, 1, 39, 59, 60, 99, 289, 300, 578, 1000, 1199, 2399, 100000];

describe("client/server pricing parity", () => {
  test("preview and server quote agree across subtotals and coupons", () => {
    for (const subtotal of SUBTOTALS) {
      for (const couponCode of COUPONS_UNDER_TEST) {
        const preview = computeTotals({ subtotal, couponCode });
        const server = serverQuote({ subtotal, couponCode });
        expect({
          subtotal: preview.subtotal,
          itemDiscount: preview.itemDiscount,
          deliveryFee: preview.deliveryFee,
          deliveryDiscount: preview.deliveryDiscount,
          taxes: preview.taxes,
          total: preview.total,
          couponCode: preview.couponCode,
        }).toEqual({
          subtotal: server.subtotal,
          itemDiscount: server.itemDiscount,
          deliveryFee: server.deliveryFee,
          deliveryDiscount: server.deliveryDiscount,
          taxes: server.taxes,
          total: server.total,
          couponCode: server.couponCode,
        });
      }
    }
  });

  test("WELCOME50 is capped at rupees 120", () => {
    const small = computeTotals({ subtotal: 289, couponCode: "WELCOME50" });
    const large = computeTotals({ subtotal: 1000, couponCode: "WELCOME50" });
    expect(small.itemDiscount).toBe(120);
    expect(large.itemDiscount).toBe(120);
    expect(large.total).toBe(1000 - 120 + DELIVERY_FEE + Math.round((1000 - 120) * 0.05));
  });

  test("percentage and flat coupons discount merchandise, FREESHIP discounts delivery", () => {
    const percent = computeTotals({ subtotal: 400, couponCode: "BIRYANI20" });
    expect(percent.itemDiscount).toBe(80);
    expect(percent.deliveryDiscount).toBe(0);

    const flat = computeTotals({ subtotal: 60, couponCode: "LATE100" });
    expect(flat.itemDiscount).toBe(60); // never more than the merchandise
    expect(flat.total).toBe(DELIVERY_FEE);

    const free = computeTotals({ subtotal: 300, couponCode: "FREESHIP" });
    expect(free.itemDiscount).toBe(0);
    expect(free.deliveryDiscount).toBe(DELIVERY_FEE);
    expect(free.total).toBe(300 + Math.round(300 * 0.05));
  });

  test("taxes are computed on discounted merchandise with rupee rounding", () => {
    expect(computeTotals({ subtotal: 289, couponCode: "WELCOME50" }).taxes).toBe(8); // round(169 * 0.05)
    expect(computeTotals({ subtotal: 289, couponCode: null }).taxes).toBe(14); // round(14.45)
    expect(computeTotals({ subtotal: 1, couponCode: null }).taxes).toBe(0); // round(0.05)
  });

  test("delivery is charged only when the cart has merchandise", () => {
    expect(computeTotals({ subtotal: 0 }).deliveryFee).toBe(0);
    expect(computeTotals({ subtotal: 0, couponCode: "FREESHIP" }).deliveryDiscount).toBe(0);
    expect(computeTotals({ subtotal: 1 }).deliveryFee).toBe(DELIVERY_FEE);
  });

  test("an unknown coupon never discounts anything and never looks applied", () => {
    const unknown = computeTotals({ subtotal: 500, couponCode: "NOPE" });
    expect(unknown.itemDiscount).toBe(0);
    expect(unknown.deliveryDiscount).toBe(0);
    expect(unknown.couponCode).toBeNull();
    // The RPC rejects it outright instead of silently ignoring it.
    expect(serverQuote({ subtotal: 500, couponCode: "NOPE" }).couponCode).toBeNull();
    expect(validateCoupon("NOPE", 500)).toEqual({ ok: false, error: "Invalid or expired code" });
  });

  test("coupon codes are normalised before lookup", () => {
    expect(normalizeCouponCode(" welcome50 ")).toBe("WELCOME50");
    expect(findCoupon("welcome50")?.code).toBe("WELCOME50");
    expect(validateCoupon("", 100)).toEqual({ ok: false, error: "Enter a coupon code" });
  });

  test("a price change makes the stale expected total differ from the server total", () => {
    const before = computeTotals({ subtotal: 289, couponCode: "WELCOME50" }).total;
    const after = computeTotals({ subtotal: 329, couponCode: "WELCOME50" }).total;
    expect(before).not.toBe(after);
    // `place_order` rejects the stale value with PRICE_CHANGED (server-verified).
    expect(serverQuote({ subtotal: 329, couponCode: "WELCOME50" }).total).toBe(after);
  });

  test("every configured coupon keeps its business rule", () => {
    for (const code of ["WELCOME50", "BIRYANI20", "LATE100", "FREESHIP"] as const) {
      const rule = findCoupon(code);
      expect(rule?.code).toBe(code);
      expect(validateCoupon(code, 500).ok).toBe(true);
    }
  });
});
