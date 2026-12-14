import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { useQueryClient } from "@tanstack/react-query";
import {
  MapPin,
  Package,
  Heart,
  CreditCard,
  Trash2,
  Plus,
  LogOut,
  Pencil,
  Check,
  ArrowRight,
} from "lucide-react";
import { useAuth } from "@/stores/auth-store";
import { useWishlist } from "@/stores/wishlist-store";
import { restaurants } from "@/lib/data";
import { RestaurantCard } from "@/components/RestaurantCard";
import { RequireAuth, SessionLoading } from "@/components/RequireAuth";
import { formatINR } from "@/lib/cart-store";
import { orderStatusLabel, orderStatusTone } from "@/lib/order-status";
import { readCustomerOrders, type CustomerOrderSummary } from "@/lib/orders-server";
import { formatPlacedAt } from "@/lib/orders";
import { supabase } from "@/integrations/supabase/client";

export const Route = createFileRoute("/profile")({
  head: () => ({
    meta: [
      { title: "Your profile — DoorDrop" },
      { name: "description", content: "Manage your orders, addresses and wishlist." },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: () => (
    <RequireAuth>
      <ProfilePage />
    </RequireAuth>
  ),
});

type Tab = "orders" | "wishlist" | "addresses" | "payments";

function ProfilePage() {
  const status = useAuth((state) => state.status);
  const user = useAuth((state) => state.user);
  const [orders, setOrders] = useState<CustomerOrderSummary[]>([]);
  const [ordersState, setOrdersState] = useState<"loading" | "ready" | "error">("loading");
  const addresses = useAuth((state) => state.addresses);
  const addAddress = useAuth((state) => state.addAddress);
  const removeAddress = useAuth((state) => state.removeAddress);
  const signOut = useAuth((state) => state.signOut);
  const wishIds = useWishlist((state) => state.ids);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<Tab>("orders");
  const [newAddr, setNewAddr] = useState({ label: "", line1: "", city: "" });
  const [editing, setEditing] = useState(false);
  const [nameDraft, setNameDraft] = useState("");
  const [phoneDraft, setPhoneDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);

  useEffect(() => {
    if (status === "authenticated" && user) {
      setNameDraft(user.name);
      setPhoneDraft(user.phone);
    }
  }, [status, user]);

  useEffect(() => {
    if (status !== "authenticated") return;
    let cancelled = false;
    setOrdersState("loading");
    readCustomerOrders()
      .then((rows) => {
        if (cancelled) return;
        setOrders(rows);
        setOrdersState("ready");
      })
      .catch(() => {
        if (cancelled) return;
        setOrdersState("error");
      });
    return () => {
      cancelled = true;
    };
  }, [status, user?.id]);

  if (status === "loading") return <SessionLoading />;
  if (!user) return null;

  const wishlisted = restaurants.filter((restaurant) => wishIds.includes(restaurant.id));

  const handleSignOut = async () => {
    const problem = await signOut();
    queryClient.clear();
    if (problem) setProfileError(problem);
    navigate({ to: "/" });
  };

  const saveProfile = async () => {
    setProfileError(null);
    const trimmedName = nameDraft.trim();
    if (!trimmedName) {
      setProfileError("Enter your name.");
      return;
    }
    if (trimmedName.length > 80) {
      setProfileError("That name is too long.");
      return;
    }
    setSaving(true);
    try {
      // Only non-privileged profile fields. Email, password and roles are not
      // editable here; roles live in app_metadata, which only the server can set.
      const { error } = await supabase.auth.updateUser({
        data: { full_name: trimmedName, phone: phoneDraft.trim().slice(0, 32) },
      });
      if (error) setProfileError("We could not save your profile. Try again.");
      else setEditing(false);
    } catch {
      setProfileError("Network problem. Check your connection and try again.");
    } finally {
      setSaving(false);
    }
  };

  const tabs: { id: Tab; label: string; icon: React.ReactNode }[] = [
    { id: "orders", label: "Orders", icon: <Package className="h-4 w-4" /> },
    { id: "wishlist", label: "Wishlist", icon: <Heart className="h-4 w-4" /> },
    { id: "addresses", label: "Addresses", icon: <MapPin className="h-4 w-4" /> },
    { id: "payments", label: "Payments", icon: <CreditCard className="h-4 w-4" /> },
  ];

  return (
    <div className="mx-auto max-w-7xl px-4 sm:px-6 py-10 pb-24">
      <motion.header
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        className="flex items-center gap-5"
      >
        <div className="h-20 w-20 rounded-full bg-amber-gradient text-primary-foreground grid place-items-center font-display text-3xl shadow-glow">
          {user.name
            .split(" ")
            .map((word) => word[0])
            .join("")
            .slice(0, 2)
            .toUpperCase()}
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-xs text-primary font-mono uppercase tracking-widest">Your account</p>
          {editing ? (
            <div className="mt-1 space-y-2 max-w-sm">
              <input
                value={nameDraft}
                onChange={(event) => setNameDraft(event.target.value)}
                placeholder="Full name"
                className="w-full h-10 px-3 rounded-lg bg-secondary border border-border text-sm outline-none focus:border-primary/50"
              />
              <input
                value={phoneDraft}
                onChange={(event) => setPhoneDraft(event.target.value)}
                placeholder="Phone (optional)"
                className="w-full h-10 px-3 rounded-lg bg-secondary border border-border text-sm outline-none focus:border-primary/50"
              />
              <div className="flex items-center gap-2">
                <button
                  onClick={saveProfile}
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 h-9 px-4 rounded-full bg-amber-gradient text-primary-foreground text-sm font-semibold shadow-glow disabled:opacity-70"
                >
                  <Check className="h-4 w-4" /> {saving ? "Saving…" : "Save"}
                </button>
                <button
                  onClick={() => {
                    setEditing(false);
                    setProfileError(null);
                  }}
                  className="h-9 px-4 rounded-full border border-border text-sm text-muted-foreground hover:text-foreground"
                >
                  Cancel
                </button>
              </div>
            </div>
          ) : (
            <>
              <h1 className="font-display text-4xl md:text-5xl truncate">{user.name}</h1>
              <p className="text-sm text-muted-foreground truncate">
                {user.email}
                {user.phone ? ` · ${user.phone}` : ""}
              </p>
              <button
                onClick={() => setEditing(true)}
                className="mt-2 inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-primary transition"
              >
                <Pencil className="h-3 w-3" /> Edit profile
              </button>
            </>
          )}
          {profileError && (
            <p role="alert" className="text-xs text-destructive mt-2">
              {profileError}
            </p>
          )}
        </div>
        <button
          onClick={handleSignOut}
          className="inline-flex items-center gap-2 h-10 px-4 rounded-full border border-border hover:border-destructive/40 text-sm text-muted-foreground hover:text-destructive transition"
        >
          <LogOut className="h-4 w-4" /> Sign out
        </button>
      </motion.header>

      <div className="mt-8 flex gap-2 overflow-x-auto border-b border-border">
        {tabs.map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            className={`inline-flex items-center gap-2 px-4 h-11 text-sm font-medium border-b-2 -mb-px transition ${
              tab === t.id
                ? "border-primary text-foreground"
                : "border-transparent text-muted-foreground hover:text-foreground"
            }`}
          >
            {t.icon}
            {t.label}
          </button>
        ))}
      </div>

      <div className="mt-8">
        {tab === "orders" && (
          <div className="grid grid-cols-1 gap-3">
            {ordersState === "loading" && (
              <div className="h-20 rounded-2xl bg-secondary animate-pulse" />
            )}
            {ordersState === "error" && (
              <p className="rounded-2xl bg-card border border-border p-5 text-sm text-destructive-foreground">
                We couldn't load your orders. Check your connection and reload.
              </p>
            )}
            {ordersState === "ready" && orders.length === 0 ? (
              <EmptyState title="No orders yet" cta="Browse kitchens" to="/" />
            ) : ordersState === "ready" ? (
              orders.map((order) => (
                <Link
                  key={order.id}
                  to="/tracking"
                  search={{ id: order.id }}
                  className="rounded-2xl bg-card border border-border p-4 sm:p-5 flex items-center gap-2 sm:gap-4 hover:border-primary/50 transition"
                >
                  <div className="h-12 w-12 shrink-0 rounded-full bg-primary/10 text-primary grid place-items-center">
                    <Package className="h-5 w-5" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="font-display text-lg truncate">{order.restaurantName}</p>
                    <p className="text-xs text-muted-foreground">
                      #{order.orderNumber} · {order.itemCount} items ·{" "}
                      {formatPlacedAt(order.placedAt)}
                    </p>
                  </div>
                  <span
                    className={`text-xs font-semibold px-2.5 py-1 rounded-full text-center max-w-20 sm:max-w-none ${
                      orderStatusTone(order.status) === "success"
                        ? "bg-success/20 text-success"
                        : orderStatusTone(order.status) === "progress"
                          ? "bg-primary/20 text-primary"
                          : "bg-destructive/20 text-destructive"
                    }`}
                  >
                    {orderStatusLabel(order.status)}
                  </span>
                  <span className="font-mono font-semibold">{formatINR(order.total)}</span>
                  <ArrowRight className="h-4 w-4 text-muted-foreground shrink-0" aria-hidden />
                </Link>
              ))
            ) : null}
          </div>
        )}

        {tab === "wishlist" && (
          <>
            {wishlisted.length === 0 ? (
              <EmptyState title="Your wishlist is empty" cta="Explore restaurants" to="/" />
            ) : (
              <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
                {wishlisted.map((restaurant, index) => (
                  <RestaurantCard key={restaurant.id} r={restaurant} i={index} />
                ))}
              </div>
            )}
          </>
        )}

        {tab === "addresses" && (
          <div className="grid md:grid-cols-2 gap-4">
            {addresses.map((address) => (
              <div
                key={address.id}
                className="rounded-2xl bg-card border border-border p-5 flex items-start gap-3"
              >
                <MapPin className="h-5 w-5 text-primary mt-0.5" />
                <div className="flex-1 min-w-0">
                  <p className="font-semibold">{address.label}</p>
                  <p className="text-sm text-muted-foreground">{address.line1}</p>
                  <p className="text-sm text-muted-foreground">{address.city}</p>
                </div>
                <button
                  onClick={() => removeAddress(address.id)}
                  className="text-muted-foreground hover:text-destructive"
                  aria-label="Remove"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
            <div className="rounded-2xl bg-card border border-dashed border-border p-5">
              <p className="font-semibold flex items-center gap-2">
                <Plus className="h-4 w-4" /> Add address
              </p>
              <div className="mt-3 space-y-2">
                <input
                  value={newAddr.label}
                  onChange={(event) => setNewAddr({ ...newAddr, label: event.target.value })}
                  placeholder="Label (Home, Work…)"
                  className="w-full h-10 px-3 rounded-lg bg-secondary border border-border text-sm outline-none focus:border-primary/50"
                />
                <input
                  value={newAddr.line1}
                  onChange={(event) => setNewAddr({ ...newAddr, line1: event.target.value })}
                  placeholder="Street address"
                  className="w-full h-10 px-3 rounded-lg bg-secondary border border-border text-sm outline-none focus:border-primary/50"
                />
                <input
                  value={newAddr.city}
                  onChange={(event) => setNewAddr({ ...newAddr, city: event.target.value })}
                  placeholder="City"
                  className="w-full h-10 px-3 rounded-lg bg-secondary border border-border text-sm outline-none focus:border-primary/50"
                />
                <button
                  onClick={() => {
                    if (!newAddr.label || !newAddr.line1) return;
                    addAddress(newAddr);
                    setNewAddr({ label: "", line1: "", city: "" });
                  }}
                  className="w-full h-10 rounded-lg bg-amber-gradient text-primary-foreground text-sm font-semibold shadow-glow"
                >
                  Save address
                </button>
              </div>
            </div>
          </div>
        )}

        {tab === "payments" && (
          <div className="rounded-2xl bg-card border border-border p-6 flex items-start gap-3">
            <CreditCard className="h-5 w-5 text-primary mt-0.5" />
            <div>
              <p className="font-display text-xl">No saved payment methods</p>
              <p className="text-sm text-muted-foreground mt-2">
                This demo takes cash on delivery only. Card and UPI are switched off, so no card,
                UPI handle or wallet balance is stored on your account.
              </p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function EmptyState({ title, cta, to }: { title: string; cta: string; to: string }) {
  return (
    <div className="text-center py-16 rounded-2xl border border-dashed border-border">
      <p className="font-display text-2xl">{title}</p>
      <Link
        to={to}
        className="inline-block mt-4 rounded-full bg-amber-gradient text-primary-foreground text-sm font-semibold px-5 h-10 leading-10 shadow-glow"
      >
        {cta}
      </Link>
    </div>
  );
}
