/**
 * Authoritative pricing model for DoorDrop.
 *
 * Every surface that shows money (cart drawer, checkout, order snapshot) must use
 * `computeTotals` so the customer never sees two different totals for the same cart.
 * This module is intentionally pure (no React, no Zustand, no browser APIs) so it can
 * be unit tested and later reused server-side when orders are created in Supabase.
 */

export const DELIVERY_FEE = 39;
export const DEFAULT_TAX_RATE = 0.05;

export type CouponKind = "percent" | "flat" | "free_delivery";

export type Coupon = {
  code: string;
  label: string;
  kind: CouponKind;
  /** percent -> percentage, flat -> rupees, free_delivery -> ignored */
  value: number;
  /** cap for percent coupons, in rupees */
  maxDiscount?: number;
  /** minimum cart subtotal (rupees) required for the coupon to apply */
  minOrder?: number;
};

/**
 * Existing coupon codes are preserved verbatim from the original CartDrawer so the
 * user-visible behaviour and marketing copy do not change.
 */
export const COUPONS: Readonly<Record<string, Coupon>> = Object.freeze({
  WELCOME50: {
    code: "WELCOME50",
    label: "50% OFF up to ₹120",
    kind: "percent",
    value: 50,
    maxDiscount: 120,
  },
  FREESHIP: { code: "FREESHIP", label: "Free delivery", kind: "free_delivery", value: 0 },
  BIRYANI20: { code: "BIRYANI20", label: "20% OFF", kind: "percent", value: 20 },
  LATE100: { code: "LATE100", label: "₹100 OFF", kind: "flat", value: 100 },
});

export type PriceBreakdown = {
  /** cart merchandise total before any discount */
  subtotal: number;
  /** discount applied to merchandise (percent/flat coupons) */
  itemDiscount: number;
  /** delivery charge before delivery discount */
  deliveryFee: number;
  /** delivery discount (free-delivery coupons) */
  deliveryDiscount: number;
  /** taxes are computed on discounted merchandise */
  taxes: number;
  /** final payable amount, never negative */
  total: number;
  couponCode: string | null;
  couponLabel: string | null;
};

export function normalizeCouponCode(code: string | null | undefined): string | null {
  if (typeof code !== "string") return null;
  const normalized = code.trim().toUpperCase();
  return normalized.length > 0 ? normalized : null;
}

export function findCoupon(code: string | null | undefined): Coupon | null {
  const normalized = normalizeCouponCode(code);
  if (!normalized) return null;
  return COUPONS[normalized] ?? null;
}

export type CouponValidation = { ok: true; coupon: Coupon } | { ok: false; error: string };

export function validateCoupon(
  code: string | null | undefined,
  subtotal: number,
): CouponValidation {
  const normalized = normalizeCouponCode(code);
  if (!normalized) return { ok: false, error: "Enter a coupon code" };
  const coupon = COUPONS[normalized];
  if (!coupon) return { ok: false, error: "Invalid or expired code" };
  const safeSubtotal = Math.max(0, Math.round(subtotal));
  const minOrder = coupon.minOrder ?? 0;
  if (safeSubtotal < minOrder) {
    return { ok: false, error: `Add ₹${minOrder - safeSubtotal} more to use ${coupon.code}` };
  }
  return { ok: true, coupon };
}

const toRupees = (value: number): number => Math.max(0, Math.round(value));

/**
 * Integer arithmetic copied from `public.place_order()` (Migration 03), used only to
 * prove client/server parity in tests. `computeTotals` is the customer-facing
 * preview; this mirrors the SQL so a drift between the two fails a test instead of
 * surprising a customer at placement. Unlike the UI preview, an unknown coupon has
 * no effect here: the RPC rejects it outright (`INVALID_COUPON`).
 */
export function serverQuote(input: {
  subtotal: number;
  couponCode?: string | null;
  taxRateBps?: number;
}): PriceBreakdown {
  const subtotal = Math.max(0, Math.round(input.subtotal));
  const deliveryFee = subtotal > 0 ? DELIVERY_FEE : 0;
  const taxRateBps = input.taxRateBps ?? 500;
  const code = normalizeCouponCode(input.couponCode ?? null);

  let itemDiscount = 0;
  let deliveryDiscount = 0;

  if (code === "WELCOME50") itemDiscount = Math.min(Math.round((subtotal * 50) / 100), 120);
  else if (code === "BIRYANI20") itemDiscount = Math.round((subtotal * 20) / 100);
  else if (code === "LATE100") itemDiscount = 100;
  else if (code === "FREESHIP") deliveryDiscount = deliveryFee;

  itemDiscount = Math.max(Math.min(itemDiscount, subtotal), 0);
  deliveryDiscount = Math.max(Math.min(deliveryDiscount, deliveryFee), 0);
  const taxable = Math.max(subtotal - itemDiscount, 0);
  const taxes = Math.round((taxable * taxRateBps) / 10000);
  const total = Math.max(0, taxable + (deliveryFee - deliveryDiscount) + taxes);
  const known = code !== null && COUPONS[code] !== undefined;

  return {
    subtotal,
    itemDiscount,
    deliveryFee,
    deliveryDiscount,
    taxes,
    total,
    couponCode: known ? code : null,
    couponLabel: known ? COUPONS[code as string].label : null,
  };
}

export function computeTotals(input: {
  subtotal: number;
  couponCode?: string | null;
  deliveryFee?: number;
  taxRate?: number;
}): PriceBreakdown {
  const subtotal = toRupees(input.subtotal);
  const deliveryBase = subtotal > 0 ? toRupees(input.deliveryFee ?? DELIVERY_FEE) : 0;
  const taxRate = input.taxRate ?? DEFAULT_TAX_RATE;

  const validation = validateCoupon(input.couponCode ?? null, subtotal);
  const coupon = validation.ok ? validation.coupon : null;

  let itemDiscount = 0;
  let deliveryDiscount = 0;

  if (coupon) {
    if (coupon.kind === "percent") {
      const raw = Math.round((subtotal * coupon.value) / 100);
      itemDiscount = coupon.maxDiscount !== undefined ? Math.min(raw, coupon.maxDiscount) : raw;
    } else if (coupon.kind === "flat") {
      itemDiscount = coupon.value;
    } else {
      deliveryDiscount = deliveryBase;
    }
    // Never discount more than the merchandise is worth.
    itemDiscount = Math.min(itemDiscount, subtotal);
    deliveryDiscount = Math.min(deliveryDiscount, deliveryBase);
  }

  const taxable = Math.max(0, subtotal - itemDiscount);
  const taxes = toRupees(taxable * taxRate);
  const total = Math.max(0, taxable + (deliveryBase - deliveryDiscount) + taxes);

  return {
    subtotal,
    itemDiscount,
    deliveryFee: deliveryBase,
    deliveryDiscount,
    taxes,
    total,
    couponCode: coupon?.code ?? null,
    couponLabel: coupon?.label ?? null,
  };
}
