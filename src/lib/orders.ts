/**
 * Order contract (Phase F).
 *
 * Pure helpers shared by checkout, the confirmation page, tracking and the order
 * history. They mirror the deployed `public.place_order()` (Migration 03) exactly:
 * the same address bounds, the same machine error codes, the same payment-method
 * enum, and the same "the server owns the totals" rule. No React, no Supabase, no
 * browser APIs, so everything here is unit-testable.
 *
 * The server remains authoritative: the client only sends an optional expected
 * total, which the RPC treats as a mismatch safeguard (`PRICE_CHANGED`), never as
 * the amount to charge.
 */
import type { Database } from "@/integrations/supabase/types";
import type { OrderStatus } from "./order-status";

export type PaymentMethod = Database["public"]["Enums"]["payment_method"];

/** The payment choices the existing checkout UI offers, mapped to the enum. */
export const PAYMENT_METHOD_OPTIONS: readonly {
  value: PaymentMethod;
  label: string;
  sub: string;
}[] = Object.freeze([
  { value: "CARD", label: "Card payment", sub: "Visa, Mastercard, RuPay" },
  { value: "UPI", label: "UPI", sub: "Pay with any UPI app" },
  { value: "COD", label: "Cash on Delivery", sub: "Pay when it arrives" },
]);

export function isPaymentMethod(value: unknown): value is PaymentMethod {
  return value === "CARD" || value === "UPI" || value === "COD" || value === "WALLET";
}

/**
 * Which checkout payment rows may be selected.
 *
 * Card and UPI stay disabled while `VITE_ONLINE_PAYMENTS_ENABLED` is off, so checkout
 * never offers a payment path that cannot complete. Once an online order has been saved
 * without being paid, its method is the only selectable one: the payment must land on
 * that order. Pure, so the rule is tested instead of living only in the page.
 */
export type PaymentOptionView = {
  /** true for CARD and UPI, false for cash on delivery */
  online: boolean;
  disabled: boolean;
  /** true when the row is disabled because online payments are switched off */
  unavailableHint: boolean;
};

export function paymentOptionView(input: {
  value: PaymentMethod;
  onlinePaymentsEnabled: boolean;
  selected: PaymentMethod;
  hasPlacedOrder: boolean;
}): PaymentOptionView {
  const online = input.value !== "COD";
  const unavailableHint = online && !input.onlinePaymentsEnabled;
  const locked = input.hasPlacedOrder && input.value !== input.selected;
  return { online, disabled: unavailableHint || locked, unavailableHint };
}

export type DeliveryAddress = {
  label: string;
  line1: string;
  line2: string;
  city: string;
  pincode: string;
  lat: number | null;
  lng: number | null;
  notes: string;
};

export const EMPTY_ADDRESS: DeliveryAddress = {
  label: "",
  line1: "",
  line2: "",
  city: "",
  pincode: "",
  lat: null,
  lng: null,
  notes: "",
};

/** Bounds copied from `place_order()`; the table CHECKs are the backstop. */
export const ADDRESS_LIMITS = Object.freeze({
  label: 40,
  line1Min: 3,
  line1Max: 200,
  line2: 200,
  city: 80,
  notes: 500,
});

/** `^[1-9][0-9]{5}$`, exactly the server's pincode expression. */
export const PINCODE_PATTERN = /^[1-9][0-9]{5}$/;

export type AddressProblem = {
  field: keyof DeliveryAddress | "coordinates";
  message: string;
};

export type AddressValidation =
  | { ok: true; address: DeliveryAddress }
  | { ok: false; problem: AddressProblem };

const trim = (value: string) => value.trim();

/**
 * Validates a delivery address with the server's rules before the RPC is called,
 * so the customer gets a field-specific message instead of a generic failure. The
 * server still validates everything again.
 */
export function validateDeliveryAddress(input: Partial<DeliveryAddress>): AddressValidation {
  const address: DeliveryAddress = {
    label: trim(input.label ?? ""),
    line1: trim(input.line1 ?? ""),
    line2: trim(input.line2 ?? ""),
    city: trim(input.city ?? ""),
    pincode: trim(input.pincode ?? ""),
    lat: input.lat ?? null,
    lng: input.lng ?? null,
    notes: trim(input.notes ?? ""),
  };

  if (address.line1.length < ADDRESS_LIMITS.line1Min) {
    return { ok: false, problem: { field: "line1", message: "Enter your street address." } };
  }
  if (address.line1.length > ADDRESS_LIMITS.line1Max) {
    return { ok: false, problem: { field: "line1", message: "That address is too long." } };
  }
  if (address.label.length > ADDRESS_LIMITS.label) {
    return {
      ok: false,
      problem: { field: "label", message: "Keep the label under 40 characters." },
    };
  }
  if (address.line2.length > ADDRESS_LIMITS.line2) {
    return { ok: false, problem: { field: "line2", message: "That address line is too long." } };
  }
  if (address.city.length > ADDRESS_LIMITS.city) {
    return { ok: false, problem: { field: "city", message: "That city name is too long." } };
  }
  if (address.pincode !== "" && !PINCODE_PATTERN.test(address.pincode)) {
    return { ok: false, problem: { field: "pincode", message: "Enter a 6-digit PIN code." } };
  }
  if (address.notes.length > ADDRESS_LIMITS.notes) {
    return {
      ok: false,
      problem: { field: "notes", message: "Keep delivery notes under 500 characters." },
    };
  }
  if ((address.lat === null) !== (address.lng === null)) {
    return {
      ok: false,
      problem: { field: "coordinates", message: "Pick the delivery point on the map again." },
    };
  }
  if (address.lat !== null && (address.lat < -90 || address.lat > 90)) {
    return { ok: false, problem: { field: "coordinates", message: "That map pin is invalid." } };
  }
  if (address.lng !== null && (address.lng < -180 || address.lng > 180)) {
    return { ok: false, problem: { field: "coordinates", message: "That map pin is invalid." } };
  }

  return { ok: true, address };
}

/** Machine codes raised by `place_order()`, mapped to customer-facing copy. */
export const PLACE_ORDER_MESSAGES: Readonly<Record<string, string>> = Object.freeze({
  AUTH_REQUIRED: "Please sign in again to place your order.",
  IDEMPOTENCY_REQUIRED: "We couldn't start this checkout. Please try again.",
  INVALID_PAYMENT_METHOD: "Choose a payment method.",
  INVALID_ADDRESS: "Check your delivery address and try again.",
  INVALID_COUPON: "That coupon isn't valid any more. Remove it and try again.",
  CART_EMPTY: "Your cart is empty.",
  CART_NOT_FOUND: "Your cart was emptied. Please add your dishes again.",
  CART_NOT_READY: "Your cart is still loading. Please try again.",
  ITEM_NOT_FOUND: "A dish in your cart is no longer on the menu.",
  ITEM_UNAVAILABLE: "A dish in your cart is no longer available.",
  ITEM_WRONG_RESTAURANT: "A dish in your cart belongs to a different kitchen.",
  RESTAURANT_UNAVAILABLE: "This kitchen isn't taking orders right now.",
  PRICE_CHANGED: "Prices changed while you were checking out. Review the new total and try again.",
  AMOUNT_TOO_LARGE: "This order is too large to place.",
  // Payment rules added by the G2A migration (table triggers and the transition guard).
  PAYMENT_METHOD_UNSUPPORTED: "This payment method is not available. Choose cash on delivery.",
  ONLINE_PAYMENT_AMOUNT_MUST_BE_POSITIVE:
    "This order total is too small for an online payment. Choose cash on delivery.",
  ONLINE_PAYMENT_AMOUNT_TOO_LARGE: "This order total is too large for an online payment.",
  PAYMENT_REQUIRED: "This order is not paid yet, so the kitchen cannot accept it.",
});

/**
 * Initial value of the checkout address field.
 *
 * Deliberately empty: the form must never open with somebody else's address. A
 * pre-filled sample is accepted by the validators and would be submitted by a
 * customer who does not read the box.
 */
export const CHECKOUT_ADDRESS_INITIAL = "";

/** Copy shown under the checkout address field, under the map, and on the order. */
export const CHECKOUT_ADDRESS_HELP =
  "The kitchen delivers to the written address. The map pin only marks the delivery point on the map. The two are not linked, so check both before you place the order.";

export type CheckoutAddressProblem = "EMPTY" | "INVALID" | "NOT_CONFIRMED" | null;

export type CheckoutAddressGate = {
  /** true only when the written address is valid AND the customer confirmed it */
  ready: boolean;
  problem: CheckoutAddressProblem;
};

/**
 * Decides whether "Place Order" may run.
 *
 * Two conditions, both required: a valid written address, and an explicit
 * confirmation from the customer. This is what stops a leftover or sample value
 * from being submitted silently. The server still validates the same bounds.
 */
export function checkoutAddressGate(input: {
  line1: string;
  confirmed: boolean;
}): CheckoutAddressGate {
  const line1 = (input.line1 ?? "").trim();
  if (line1 === "") return { ready: false, problem: "EMPTY" };

  const validation = validateDeliveryAddress({ line1 });
  if (!validation.ok) return { ready: false, problem: "INVALID" };

  if (!input.confirmed) return { ready: false, problem: "NOT_CONFIRMED" };
  return { ready: true, problem: null };
}

/** One readable line for a saved address, so the order text is never invented. */
export function savedAddressLine1(address: { line1: string; city: string }): string {
  const line1 = (address.line1 ?? "").trim();
  const city = (address.city ?? "").trim();
  return city ? `${line1}, ${city}` : line1;
}

export const PLACE_ORDER_FALLBACK_MESSAGE =
  "We couldn't place your order. Check your connection and try again.";

export function placeOrderMessage(code: string): string {
  return PLACE_ORDER_MESSAGES[code] ?? PLACE_ORDER_FALLBACK_MESSAGE;
}

const PLACE_ORDER_CODES = [
  // Longest first: ONLINE_PAYMENT_AMOUNT_TOO_LARGE must win over AMOUNT_TOO_LARGE.
  "ONLINE_PAYMENT_AMOUNT_MUST_BE_POSITIVE",
  "ONLINE_PAYMENT_AMOUNT_TOO_LARGE",
  "PAYMENT_METHOD_UNSUPPORTED",
  "PAYMENT_REQUIRED",
  "PRICE_CHANGED",
  "INVALID_COUPON",
  "INVALID_ADDRESS",
  "INVALID_PAYMENT_METHOD",
  "ITEM_UNAVAILABLE",
  "ITEM_NOT_FOUND",
  "ITEM_WRONG_RESTAURANT",
  "RESTAURANT_UNAVAILABLE",
  "CART_EMPTY",
  "CART_NOT_FOUND",
  "AMOUNT_TOO_LARGE",
  "IDEMPOTENCY_REQUIRED",
  "AUTH_REQUIRED",
] as const;

/** Matches a machine code inside a PostgREST error message (fails closed). */
export function placeOrderErrorCode(message: string | null | undefined): string {
  const text = (message ?? "").toUpperCase().replace(/[\s-]+/g, "_");
  for (const code of PLACE_ORDER_CODES) if (text.includes(code)) return code;
  return "UNKNOWN";
}

/** One row from `place_order()`; the only source of the real order number/total. */
export type PlacedOrder = {
  orderId: string;
  orderNumber: string;
  status: OrderStatus;
  total: number;
  placedAt: string;
  replayed: boolean;
};

export type PlaceOrderRow = {
  order_id: string;
  order_number: string;
  status: string;
  total: number;
  placed_at: string;
  replayed: boolean;
};

export function parsePlacedOrder(row: PlaceOrderRow | null | undefined): PlacedOrder | null {
  if (!row) return null;
  if (typeof row.order_id !== "string" || typeof row.order_number !== "string") return null;
  return {
    orderId: row.order_id,
    orderNumber: row.order_number,
    status: (row.status as OrderStatus) ?? "PLACED",
    total: Math.max(0, Math.round(Number(row.total) || 0)),
    placedAt: row.placed_at,
    replayed: row.replayed === true,
  };
}

/** Stable identity for one checkout attempt: reused on retries, never on a change. */
export function createIdempotencyKey(): string {
  const cryptoApi = globalThis.crypto;
  if (cryptoApi && typeof cryptoApi.randomUUID === "function") return cryptoApi.randomUUID();
  // Should never run in a supported browser or Bun; keeps the module usable in tests.
  throw new Error("crypto.randomUUID is unavailable");
}

export type PlaceOrderArgs = {
  p_idempotency_key: string;
  p_payment_method: PaymentMethod;
  p_coupon_code?: string;
  p_expected_total?: number;
  p_address_label?: string;
  p_address_line1?: string;
  p_address_line2?: string;
  p_address_city?: string;
  p_address_pincode?: string;
  p_delivery_lat?: number;
  p_delivery_lng?: number;
  p_delivery_notes?: string;
};

/** Builds the RPC arguments. Empty optional strings become null server-side. */
export function buildPlaceOrderArgs(input: {
  key: string;
  paymentMethod: PaymentMethod;
  couponCode: string | null;
  expectedTotal: number | null;
  address: DeliveryAddress;
}): PlaceOrderArgs {
  const args: PlaceOrderArgs = {
    p_idempotency_key: input.key,
    p_payment_method: input.paymentMethod,
  };
  if (input.couponCode) args.p_coupon_code = input.couponCode;
  if (input.expectedTotal !== null) args.p_expected_total = input.expectedTotal;
  if (input.address.label) args.p_address_label = input.address.label;
  if (input.address.line1) args.p_address_line1 = input.address.line1;
  if (input.address.line2) args.p_address_line2 = input.address.line2;
  if (input.address.city) args.p_address_city = input.address.city;
  if (input.address.pincode) args.p_address_pincode = input.address.pincode;
  if (input.address.lat !== null) args.p_delivery_lat = input.address.lat;
  if (input.address.lng !== null) args.p_delivery_lng = input.address.lng;
  if (input.address.notes) args.p_delivery_notes = input.address.notes;
  return args;
}

/**
 * Identity of the purchase intent. A retry of the same cart and coupon reuses the
 * idempotency key; any change (dish, quantity, coupon, kitchen) starts a new key so
 * a changed intent can never be replayed onto the original order.
 */
export function cartSignature(input: {
  restaurantId: string | null;
  items: readonly { id: string; qty: number }[];
  couponCode: string | null;
}): string {
  const lines = input.items
    .map((item) => `${item.id}x${item.qty}`)
    .sort()
    .join(",");
  return `${input.restaurantId ?? ""}|${input.couponCode ?? ""}|${lines}`;
}

/** The only place the UI may present an order number: straight from the server. */
export function orderNumberLabel(orderNumber: string): string {
  return `#${orderNumber}`;
}

/** Short, stable placed-at label; falls back to the raw string if unparseable. */
export function formatPlacedAt(iso: string, now: Date = new Date()): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const diffMinutes = Math.floor((now.getTime() - date.getTime()) / 60000);
  if (diffMinutes >= 0 && diffMinutes < 1) return "Just now";
  if (diffMinutes >= 1 && diffMinutes < 60) return `${diffMinutes} min ago`;
  return date.toLocaleString("en-IN", {
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  });
}
