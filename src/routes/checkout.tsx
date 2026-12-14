import { createFileRoute, useNavigate, Link } from "@tanstack/react-router";
import { useState, lazy, Suspense } from "react";
import { motion } from "framer-motion";
import { CreditCard, Home, MapPin, ShoppingBag } from "lucide-react";
import { useCart, formatINR } from "@/lib/cart-store";
import { computeTotals } from "@/lib/pricing";
import { useCheckout } from "@/lib/use-checkout";
import {
  CHECKOUT_ADDRESS_HELP,
  CHECKOUT_ADDRESS_INITIAL,
  PAYMENT_METHOD_OPTIONS,
  checkoutAddressGate,
  orderNumberLabel,
  paymentOptionView,
  savedAddressLine1,
  type PaymentMethod,
  type PlacedOrder,
} from "@/lib/orders";
import { useAuth } from "@/stores/auth-store";
import { ONLINE_PAYMENTS_ENABLED } from "@/lib/online-payment-core";
import { paymentErrorMessage } from "@/lib/payment-core";
import { startOnlinePayment } from "@/lib/online-payment";
import { ClientOnly } from "@/components/ClientOnly";
import { RequireAuth } from "@/components/RequireAuth";

const AddressPickerMap = lazy(() =>
  import("@/components/DeliveryMap").then((m) => ({ default: m.AddressPickerMap })),
);

export const Route = createFileRoute("/checkout")({
  head: () => ({
    meta: [
      { title: "Checkout — DoorDrop" },
      {
        name: "description",
        content: "Confirm your delivery address, payment, and place your DoorDrop order.",
      },
      { property: "og:title", content: "Checkout — DoorDrop" },
      {
        property: "og:description",
        content: "Confirm your delivery address, payment, and place your DoorDrop order.",
      },
      { property: "og:url", content: "https://yum-delivery-vue.lovable.app/checkout" },
      { name: "robots", content: "noindex" },
    ],
    links: [{ rel: "canonical", href: "https://yum-delivery-vue.lovable.app/checkout" }],
  }),
  component: PrivateCheckout,
});

/** Placing an order requires a real, verified Supabase session. */
function PrivateCheckout() {
  return (
    <RequireAuth>
      <Checkout />
    </RequireAuth>
  );
}

function Checkout() {
  const navigate = useNavigate();
  const { items, subtotal, restaurantName, couponCode } = useCart();
  const { pending, error, submit } = useCheckout();
  const [pos, setPos] = useState<[number, number]>([12.9719, 77.6412]);
  // No sample address: the customer types one or picks a saved one, then confirms it.
  const [address, setAddress] = useState(CHECKOUT_ADDRESS_INITIAL);
  const [addressLabel, setAddressLabel] = useState("");
  const [addressConfirmed, setAddressConfirmed] = useState(false);
  const savedAddresses = useAuth((state) => state.addresses);
  // CARD and UPI are selectable only when online payments are switched on.
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("COD");
  const [onlinePending, setOnlinePending] = useState(false);
  const [onlineError, setOnlineError] = useState<string | null>(null);
  // An online order is placed once and stays payable until its payment succeeds.
  const [placedOrder, setPlacedOrder] = useState<PlacedOrder | null>(null);
  const busy = pending || onlinePending;
  const message = onlineError ?? error;

  // Same utility the cart drawer uses, including the applied coupon.
  const totals = computeTotals({ subtotal: subtotal(), couponCode });
  const discount = totals.itemDiscount + totals.deliveryDiscount;
  // A valid written address AND an explicit confirmation, or Place Order stays off.
  const addressGate = checkoutAddressGate({ line1: address, confirmed: addressConfirmed });

  /** Pays an order that already exists. Only the server decides that it is paid. */
  const payForOrder = async (order: PlacedOrder) => {
    setOnlinePending(true);
    setOnlineError(null);
    try {
      const payment = await startOnlinePayment({
        orderId: order.orderId,
        orderNumber: order.orderNumber,
      });
      if (!payment.ok) {
        setOnlineError(payment.message);
        return;
      }
      navigate({ to: "/order-confirmation", search: { id: order.orderId } });
    } catch {
      // An unexpected failure must never leave the page silent: the order stays
      // saved and unpaid, and the customer can retry.
      setOnlineError(paymentErrorMessage("PAYMENT_FAILED"));
    } finally {
      setOnlinePending(false);
    }
  };

  if (items.length === 0) {
    // `place_order()` cleared the cart. An online order that is saved but unpaid
    // must stay retryable, so it is never shown as an empty cart.
    if (placedOrder) {
      return (
        <div className="mx-auto max-w-lg px-4 sm:px-6 py-14">
          <Card>
            <h1 className="font-display text-3xl">Payment not completed</h1>
            <p className="mt-2 text-sm text-muted-foreground">
              Order {orderNumberLabel(placedOrder.orderNumber)} is saved and still unpaid. Retry the
              payment to send it to the kitchen.
            </p>
            {message && (
              <p className="mt-4 rounded-xl border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive-foreground">
                {message}
              </p>
            )}
            <button
              onClick={() => payForOrder(placedOrder)}
              disabled={onlinePending}
              className="mt-5 w-full h-12 rounded-xl bg-amber-gradient text-primary-foreground font-semibold shadow-glow hover:scale-[1.02] active:scale-[0.98] transition disabled:opacity-70"
            >
              {onlinePending
                ? "Opening payment…"
                : `Retry payment • ${formatINR(placedOrder.total)}`}
            </button>
            <p className="mt-3 text-xs text-muted-foreground">
              This order is unpaid, so the kitchen has not accepted it yet.
            </p>
          </Card>
        </div>
      );
    }

    return (
      <div className="min-h-[70vh] grid place-items-center text-center px-4">
        <div>
          <div className="mx-auto h-20 w-20 rounded-full bg-secondary grid place-items-center">
            <ShoppingBag className="h-10 w-10 text-muted-foreground" />
          </div>
          <h1 className="font-display text-4xl mt-5">Your cart is empty</h1>
          <p className="text-muted-foreground mt-2">Add some food before checking out.</p>
          <Link
            to="/"
            className="mt-6 inline-block rounded-full bg-amber-gradient text-primary-foreground font-semibold px-6 h-11 leading-[44px] shadow-glow"
          >
            Browse kitchens
          </Link>
        </div>
      </div>
    );
  }

  const placeOrder = async () => {
    // The label comes from a saved address when one was chosen; nothing is invented.
    const addressInput = { label: addressLabel, line1: address, lat: pos[0], lng: pos[1] };

    if (paymentMethod === "COD") {
      const result = await submit({ paymentMethod, address: addressInput });
      // The cart is cleared by `place_order()`, never by this page.
      if (result.ok) {
        navigate({ to: "/order-confirmation", search: { id: result.order.orderId } });
      }
      return;
    }

    // Place the order first (once), then pay it. A failed or cancelled payment
    // leaves the saved order unpaid, so the customer can retry without ordering
    // again. Only the server decides that the payment succeeded.
    let order = placedOrder;
    if (!order) {
      const placed = await submit({ paymentMethod, address: addressInput });
      if (!placed.ok) return;
      order = placed.order;
      setPlacedOrder(order);
    }

    await payForOrder(order);
  };

  return (
    <div className="mx-auto max-w-7xl px-4 sm:px-6 py-10 pb-24">
      <motion.h1
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        className="font-display text-4xl md:text-5xl mb-8"
      >
        Checkout
      </motion.h1>

      <div className="grid lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 space-y-6">
          {/* Address */}
          <Card>
            <div className="flex items-center gap-2 mb-4">
              <Home className="h-5 w-5 text-primary" />
              <h2 className="font-display text-2xl">Delivery address</h2>
            </div>

            <label htmlFor="checkout-address" className="text-sm font-medium">
              Where should we deliver?
            </label>
            <textarea
              id="checkout-address"
              value={address}
              onChange={(e) => {
                setAddress(e.target.value);
                setAddressLabel("");
              }}
              rows={2}
              placeholder="Flat, building, street, area, city"
              aria-describedby="checkout-address-help"
              className="mt-2 w-full rounded-xl bg-secondary border border-border p-3 text-sm outline-none focus:border-primary/50 transition resize-none"
            />
            <p id="checkout-address-help" className="text-xs text-muted-foreground mt-2">
              {CHECKOUT_ADDRESS_HELP}
            </p>

            {savedAddresses.length > 0 && (
              <div className="mt-4">
                <p className="text-xs uppercase tracking-widest text-muted-foreground">
                  Saved addresses on this browser
                </p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {savedAddresses.map((saved) => (
                    <button
                      key={saved.id}
                      type="button"
                      onClick={() => {
                        setAddress(savedAddressLine1(saved));
                        setAddressLabel(saved.label);
                        setAddressConfirmed(true);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-full border border-border px-3 h-8 text-xs hover:border-primary/50 transition"
                    >
                      <MapPin className="h-3.5 w-3.5 text-primary" />
                      {saved.label}: {saved.line1}
                    </button>
                  ))}
                </div>
                <p className="mt-2 text-[11px] text-muted-foreground">
                  Saved addresses stay in this browser only. They are not synced to your account.
                </p>
              </div>
            )}

            <div className="mt-4 flex items-start gap-2">
              <input
                id="confirm-address"
                type="checkbox"
                checked={addressConfirmed}
                onChange={(e) => setAddressConfirmed(e.target.checked)}
                className="mt-0.5 h-4 w-4 accent-[color:var(--primary)]"
              />
              <label htmlFor="confirm-address" className="text-sm">
                I will receive the order at this address.
              </label>
            </div>

            <div className="mt-5">
              <p className="text-xs uppercase tracking-widest text-muted-foreground">
                Delivery point on the map
              </p>
              <p className="text-xs text-muted-foreground mt-1 mb-3">
                Optional. Tap the map or drag the pin to mark the delivery point. This moves the pin
                only; it does not change the written address above. Nothing is requested from your
                device until you press “Use my location”.
              </p>
              <Suspense
                fallback={<div className="h-[300px] rounded-2xl bg-secondary animate-pulse" />}
              >
                <ClientOnly
                  fallback={<div className="h-[300px] rounded-2xl bg-secondary animate-pulse" />}
                >
                  <AddressPickerMap position={pos} onChange={setPos} height="300px" />
                </ClientOnly>
              </Suspense>
              <p className="text-xs text-muted-foreground mt-3 font-mono">
                Pin: {pos[0].toFixed(4)}, {pos[1].toFixed(4)}
              </p>
            </div>
          </Card>

          {/* Payment */}
          <Card>
            <div className="flex items-center gap-2 mb-4">
              <CreditCard className="h-5 w-5 text-primary" />
              <h2 className="font-display text-2xl">Payment</h2>
            </div>
            <div className="space-y-3">
              {PAYMENT_METHOD_OPTIONS.map((option) => {
                // One rule, shared with the tests: card and UPI need online payments
                // switched on, and a saved unpaid order fixes the method.
                const view = paymentOptionView({
                  value: option.value,
                  onlinePaymentsEnabled: ONLINE_PAYMENTS_ENABLED,
                  selected: paymentMethod,
                  hasPlacedOrder: placedOrder !== null,
                });
                return (
                  <PaymentRow
                    key={option.value}
                    label={option.label}
                    sub={view.unavailableHint ? "Not available yet — pay on delivery" : option.sub}
                    value={option.value}
                    checked={paymentMethod === option.value}
                    disabled={view.disabled}
                    onChange={() => {
                      setPaymentMethod(option.value);
                      setOnlineError(null);
                    }}
                  />
                );
              })}
            </div>
            <p className="mt-3 text-xs text-muted-foreground">
              {ONLINE_PAYMENTS_ENABLED
                ? "Card and UPI payments are handled by Razorpay. Your order is confirmed only after the payment succeeds."
                : "Online payments are not enabled yet. Your order will be placed as cash on delivery."}
            </p>
            {placedOrder && (
              <p className="mt-2 text-xs text-muted-foreground">
                Order {orderNumberLabel(placedOrder.orderNumber)} is saved and still unpaid. Retry
                the payment below.
              </p>
            )}
          </Card>
        </div>

        {/* Summary */}
        <div>
          <Card className="lg:sticky lg:top-20">
            <p className="text-xs text-muted-foreground uppercase tracking-widest">Order from</p>
            <p className="font-display text-2xl mt-1">{restaurantName}</p>
            <div className="my-4 h-px bg-border" />
            <div className="space-y-2.5">
              {items.map((it) => (
                <div key={it.id} className="flex justify-between text-sm">
                  <span className="text-muted-foreground">
                    <span className="text-foreground font-mono">{it.qty}×</span> {it.name}
                  </span>
                  <span className="font-mono">{formatINR(it.price * it.qty)}</span>
                </div>
              ))}
            </div>
            <div className="my-4 h-px bg-border" />
            <div className="space-y-1.5 text-sm">
              <Row label="Subtotal" value={formatINR(totals.subtotal)} />
              <Row label="Delivery" value={formatINR(totals.deliveryFee)} />
              <Row label="Taxes" value={formatINR(totals.taxes)} />
              {discount > 0 && <Row label="Discount" value={`-${formatINR(discount)}`} />}
            </div>
            <div className="my-4 h-px bg-border" />
            <div className="flex justify-between items-baseline">
              <span className="font-display text-xl">Total</span>
              <span className="font-display text-3xl text-amber-gradient">
                {formatINR(totals.total)}
              </span>
            </div>
            {message && (
              <p className="mt-4 rounded-xl border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive-foreground">
                {message}
              </p>
            )}
            <button
              onClick={placeOrder}
              disabled={busy || !addressGate.ready}
              className="mt-5 w-full h-12 rounded-xl bg-amber-gradient text-primary-foreground font-semibold shadow-glow hover:scale-[1.02] active:scale-[0.98] transition disabled:opacity-70"
            >
              {busy
                ? paymentMethod === "COD"
                  ? "Placing order…"
                  : "Opening payment…"
                : placedOrder
                  ? `Retry payment • ${formatINR(totals.total)}`
                  : `Place Order • ${formatINR(totals.total)}`}
            </button>
            {!addressGate.ready && !placedOrder && (
              <p className="mt-3 text-xs text-muted-foreground">
                Enter your delivery address and tick “I will receive the order at this address” to
                place the order.
              </p>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}

function Card({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return (
    <div className={`rounded-2xl bg-card border border-border p-6 shadow-card ${className}`}>
      {children}
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between text-muted-foreground">
      <span>{label}</span>
      <span className="font-mono text-foreground">{value}</span>
    </div>
  );
}

function PaymentRow({
  label,
  sub,
  value,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  sub: string;
  value: PaymentMethod;
  checked: boolean;
  disabled?: boolean;
  onChange: () => void;
}) {
  return (
    <label
      className={`flex items-center gap-3 p-3 rounded-xl border transition ${
        checked ? "border-primary bg-primary/5" : "border-border hover:border-primary/30"
      } ${disabled ? "cursor-not-allowed opacity-60" : "cursor-pointer"}`}
    >
      <input
        type="radio"
        name="pm"
        value={value}
        checked={checked}
        disabled={disabled}
        onChange={onChange}
        className="accent-[color:var(--primary)]"
      />
      <div>
        <p className="font-medium">{label}</p>
        <p className="text-xs text-muted-foreground">{sub}</p>
      </div>
    </label>
  );
}
