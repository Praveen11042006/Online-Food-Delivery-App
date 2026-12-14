import { motion, AnimatePresence } from "framer-motion";
import { X, Minus, Plus, ShoppingBag, Trash2, Tag, Check } from "lucide-react";
import { useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useCart, formatINR } from "@/lib/cart-store";
import { useCartMutations } from "@/lib/use-cart-mutations";
import { computeTotals } from "@/lib/pricing";

export function CartDrawer() {
  const {
    drawerOpen,
    setDrawer,
    items,
    subtotal,
    restaurantName,
    couponCode,
    applyCoupon,
    removeCoupon,
    hydrationError,
    actionError,
    unavailableCount,
  } = useCart();
  const { increment, decrement, removeItem, pending } = useCartMutations();
  const navigate = useNavigate();
  const [couponInput, setCouponInput] = useState("");
  const [couponError, setCouponError] = useState<string | null>(null);

  const sub = subtotal();
  // Single source of truth shared with checkout and the order snapshot.
  const totals = computeTotals({ subtotal: sub, couponCode });
  const discount = totals.itemDiscount + totals.deliveryDiscount;

  const handleApplyCoupon = () => {
    const result = applyCoupon(couponInput);
    if (!result.ok) {
      setCouponError(result.error);
      return;
    }
    setCouponError(null);
    setCouponInput("");
  };

  return (
    <AnimatePresence>
      {drawerOpen && (
        <>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setDrawer(false)}
            className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm"
          />
          <motion.aside
            initial={{ x: "100%" }}
            animate={{ x: 0 }}
            exit={{ x: "100%" }}
            transition={{ type: "spring", damping: 28, stiffness: 280 }}
            className="fixed right-0 top-0 z-50 h-full w-full sm:w-[420px] bg-card border-l border-border flex flex-col"
          >
            <div className="flex items-center justify-between p-5 border-b border-border">
              <div>
                <h3 className="font-display text-2xl">Your Cart</h3>
                {restaurantName && (
                  <p className="text-xs text-muted-foreground mt-0.5">from {restaurantName}</p>
                )}
              </div>
              <button
                onClick={() => setDrawer(false)}
                className="h-9 w-9 grid place-items-center rounded-full hover:bg-secondary transition"
                aria-label="Close cart"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-3">
              {hydrationError && (
                <div
                  role="status"
                  className="rounded-xl border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive"
                >
                  {hydrationError}
                </div>
              )}
              {actionError && (
                <div
                  role="status"
                  className="rounded-xl border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive"
                >
                  {actionError}
                </div>
              )}
              {unavailableCount > 0 && (
                <div
                  role="status"
                  className="rounded-xl border border-border bg-secondary/50 p-3 text-xs text-muted-foreground"
                >
                  Some items in your cart are no longer available and couldn't be displayed.
                </div>
              )}
              {items.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-center gap-3">
                  <div className="h-20 w-20 rounded-full bg-secondary grid place-items-center">
                    <ShoppingBag className="h-9 w-9 text-muted-foreground" />
                  </div>
                  {unavailableCount > 0 ? (
                    <>
                      <p className="font-display text-xl">Nothing available to show</p>
                      <p className="text-sm text-muted-foreground">
                        The items saved in your cart are no longer listed.
                      </p>
                    </>
                  ) : (
                    <>
                      <p className="font-display text-xl">Your cart is empty</p>
                      <p className="text-sm text-muted-foreground">
                        Add something delicious to get started.
                      </p>
                    </>
                  )}
                </div>
              ) : (
                items.map((it) => (
                  <motion.div
                    key={it.id}
                    layout
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, x: 30 }}
                    className="flex gap-3 p-3 rounded-xl bg-secondary/50 border border-border"
                  >
                    {it.image ? (
                      <img
                        src={it.image}
                        alt={it.name}
                        className="h-16 w-16 rounded-lg object-cover"
                      />
                    ) : (
                      // A line whose image could not be resolved keeps its slot but
                      // never renders `<img src="">`, which the browser would refetch
                      // the page for.
                      <div className="h-16 w-16 rounded-lg bg-secondary grid place-items-center">
                        <ShoppingBag className="h-6 w-6 text-muted-foreground" aria-hidden="true" />
                      </div>
                    )}
                    <div className="flex-1 min-w-0">
                      <p className="font-medium text-sm truncate">{it.name}</p>
                      <p className="text-primary font-mono text-sm mt-0.5">{formatINR(it.price)}</p>
                      <div className="mt-2 flex items-center gap-2">
                        <div className="inline-flex items-center rounded-full bg-background border border-border">
                          <button
                            onClick={() => void decrement(it.id)}
                            disabled={pending > 0}
                            className="h-7 w-7 grid place-items-center hover:text-primary disabled:opacity-50"
                          >
                            <Minus className="h-3.5 w-3.5" />
                          </button>
                          <span className="w-6 text-center text-sm font-mono">{it.qty}</span>
                          <button
                            onClick={() => void increment(it.id)}
                            disabled={pending > 0}
                            className="h-7 w-7 grid place-items-center hover:text-primary disabled:opacity-50"
                          >
                            <Plus className="h-3.5 w-3.5" />
                          </button>
                        </div>
                        <button
                          onClick={() => void removeItem(it.id)}
                          disabled={pending > 0}
                          className="ml-auto text-muted-foreground hover:text-destructive disabled:opacity-50"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  </motion.div>
                ))
              )}
            </div>

            {items.length > 0 && (
              <div className="border-t border-border p-5 space-y-3">
                {/* Coupon */}
                {totals.couponCode ? (
                  <div className="flex items-center justify-between p-2.5 rounded-xl bg-success/10 border border-success/30">
                    <div className="flex items-center gap-2 text-sm">
                      <Check className="h-4 w-4 text-success" />
                      <span className="font-mono font-semibold">{totals.couponCode}</span>
                      <span className="text-muted-foreground">— {totals.couponLabel}</span>
                    </div>
                    <button onClick={() => removeCoupon()} aria-label="Remove coupon">
                      <X className="h-4 w-4 text-muted-foreground" />
                    </button>
                  </div>
                ) : (
                  <div>
                    <div className="flex items-center gap-2">
                      <div className="flex-1 relative">
                        <Tag className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                        <input
                          value={couponInput}
                          onChange={(e) => setCouponInput(e.target.value)}
                          placeholder="Coupon code"
                          className="w-full h-10 pl-9 pr-3 rounded-xl bg-secondary border border-border text-sm outline-none focus:border-primary/50"
                          onKeyDown={(e) => e.key === "Enter" && handleApplyCoupon()}
                        />
                      </div>
                      <button
                        onClick={handleApplyCoupon}
                        className="h-10 px-4 rounded-xl border border-primary/40 text-primary text-sm font-semibold hover:bg-primary/10"
                      >
                        Apply
                      </button>
                    </div>
                    {couponError && <p className="text-xs text-destructive mt-1">{couponError}</p>}
                  </div>
                )}

                <div className="space-y-1.5 text-sm">
                  <Row label="Subtotal" value={formatINR(totals.subtotal)} />
                  <Row label="Delivery" value={formatINR(totals.deliveryFee)} />
                  <Row label="Taxes" value={formatINR(totals.taxes)} />
                  {discount > 0 && <Row label="Discount" value={`-${formatINR(discount)}`} />}
                  <div className="h-px bg-border my-2" />
                  <Row label="Total" value={formatINR(totals.total)} bold />
                </div>
                <button
                  onClick={() => {
                    setDrawer(false);
                    navigate({ to: "/checkout" });
                  }}
                  className="w-full h-12 rounded-xl bg-amber-gradient text-primary-foreground font-semibold shadow-glow hover:scale-[1.02] active:scale-[0.98] transition"
                >
                  Proceed to Checkout
                </button>
              </div>
            )}
          </motion.aside>
        </>
      )}
    </AnimatePresence>
  );
}

function Row({ label, value, bold }: { label: string; value: string; bold?: boolean }) {
  return (
    <div className={`flex justify-between ${bold ? "text-base font-semibold" : "text-muted-foreground"}`}>
      <span>{label}</span>
      <span className={bold ? "text-foreground font-mono" : "font-mono"}>{value}</span>
    </div>
  );
}
