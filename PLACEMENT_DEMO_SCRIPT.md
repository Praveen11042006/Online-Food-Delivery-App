# DoorDrop — 5–7 minute placement demonstration

A script you can follow live. Times are cumulative. Say the bold line, do the action.

Last verified on 2026-12-13: the owner console opens read-only with the two existing orders, and the
live Saffron House offer label reads "20% OFF your order". Payments, refunds and the rider workflow
are still not operational.

---

## Before you start (5 minutes earlier)

- [ ] `bun run dev` is running and `http://127.0.0.1:5173` answers.
- [ ] You are **signed out** and the cart is empty (this makes the first section clean).
- [ ] One customer test account and its password are ready.
- [ ] For the kitchen console: a **separate** account with `RESTAURANT_OWNER` and a membership row.
      This project has one: `[demo owner account]` owns Saffron House. The customer and the owner never
      share an account.
- [ ] Do **not** change the existing orders `DD-100004` or `DD-100005`. A new order for the demo
      needs separate explicit approval.
- [ ] Do **not** open the in-browser console. The theme attribute warning that used to appear is
      fixed, but new experiments can still print noise.
- [ ] Decide your one-sentence closing line (see §7).

If the login fails on the day, run the **guest path** in §8. It still shows catalogue, cart,
coupons, totals and the auth guard.

---

## 0:00 — 0:40 · Frame the problem

> "Ordering food online has three hard parts: the price must be correct to the rupee, the order
> must never be charged twice or created twice, and only the right people may see or change an
> order. My project is DoorDrop, a full-stack delivery app that solves those three things, and it
> is built so those rules live in the database, not in the browser."

Show the home page. Let the hero rotate once.

---

## 0:40 — 1:40 · Catalogue and menu

1. Point at the cuisine filter and click **Indian**.
   > "The list is filtered live. The catalogue comes from Supabase, and if that read fails the app
   > falls back to a bundled copy instead of showing a blank page."
2. Click **All**, then open **Ember & Co.**
   > "Each kitchen has its own page: menu, prices, ratings, delivery estimate. The Add button is the
   > only write action here."
3. Click **Add** on *Classic Smash*.

---

## 1:40 — 2:40 · Cart, coupon and the money model

The cart drawer opens by itself.

1. Click **+** once.
   > "Two burgers. The drawer recalculates instantly."
2. Type `WELCOME50`, press Enter.
   > "Subtotal ₹578, discount capped at ₹120, 5% tax on the discounted amount, ₹39 delivery, total
   > ₹520. The same `computeTotals` function runs in the cart, checkout and the order snapshot, so
   > the customer never sees two different totals for one cart."
3. Click **−** twice, then **Add** the burger again to leave one line.
   > "Decrement to zero removes the line — the empty state is handled, not a crash."

Do not spend longer here. The point is *one pricing model*, not the animation.

---

## 2:40 — 3:40 · Authentication and the guard

1. Click **Proceed to Checkout**.
   > "Checkout requires a real session. We are sent to sign-in with a return path, so we come back
   > to checkout, not to the home page."
2. Sign in with the customer account.
3. On checkout, point at the payment block.
   > "Cash on delivery is the only selectable method. Card and UPI are visible but disabled: the
   > online payment flow is deliberately switched off in this build. No fake success is shown."

Optional, 15 seconds: open `/admin` in a new tab as this customer.
> "A customer cannot see the admin console. The page guard refuses it, and the database would refuse
> the data as well — the guard is convenience, RLS is the real boundary."

---

## 3:40 — 4:40 · Place the order

1. Keep the default address (you may drag the map pin once).
   > "The address, the coupon and the cart go to a single database function, `place_order()`."
2. Click **Place Order**.
   > "The browser sends an expected total, but the server recomputes every rupee. If the price
   > changed, the order is rejected with PRICE_CHANGED instead of charging the wrong amount."
3. Land on the confirmation page.
   > "Order number, items, total, payment method — read back from the database. The cart was cleared
   > by the same transaction that created the order, so a retry cannot duplicate it."
4. Click **Track your order**.
   > "Status and history come from the order the kitchen actually updates. Live rider GPS is not
   > built — the page says so instead of pretending."

---

## 4:40 — 5:40 · The restaurant side (if the role account is ready)

1. Sign out, sign in as the owner account (`[demo owner account]`), open `/restaurant`.
   > "Deny by default: role first, then a membership row, then RLS. Only this kitchen's orders are
   > visible."
2. Open **Details** on `DD-100004`.
   > "One Hyderabadi Dum Biryani, ₹389 plus ₹39 delivery and ₹19 tax, ₹447 in total. Cash on delivery,
   > payment pending. The history shows who moved the order, and when."
3. Point at the action button, and do not press it.
   > "Both orders are already ready for pickup, so the only action offered is Cancel. Accept, Start
   > preparing and Mark ready appear only for the earlier statuses. Moving a real order would change
   > demo data, so I am not pressing anything today."

A new order is needed to show the three transitions live. That needs separate approval.

If you do not have the role account, skip to §6 and say:
> "Role-gated consoles are built and tested, but this demo account has no restaurant role, so the
> guard shows Access restricted. That refusal is the security model working."

---

## 5:40 — 6:20 · Engineering decisions worth asking about

Say these three, in this order, without slides:

1. **Money is integer rupees in the database**, and one pure function computes totals on both sides.
   A test compares the client preview with the SQL formula, so drift fails a test.
2. **Idempotency**: one key per purchase intent. A double click joins the running call; a retry
   reuses the key; the database has a unique constraint as the final backstop.
3. **Authorization is layered**: route guard, then a server-side token check, then RLS and
   `SECURITY DEFINER` functions. The browser can hide a page; it cannot grant itself data.

---

## 6:20 — 6:50 · Testing and honesty

> "432 automated tests pass and typecheck is clean. Ten SQL migration files exist: the role,
> catalogue, order and offer-label migrations are applied; the payment, refund and delivery-partner
> migrations are source only, and the delivery one is still a draft. What is *not* finished: card and
> UPI payments are off, refunds are designed but not deployed, the delivery-partner workflow is not a
> complete live workflow, and the rider console uses clearly labelled sample data. The admin dashboard
> reads live rows but has not been opened with an admin account. I would rather show you a working COD
> flow than a fake payment success."

---

## 7:00 · Close

> "DoorDrop is a COD-first delivery platform where the money rules, the duplicate-order protection
> and the access control are enforced by the database. The next step is enabling the payment
> provider in test mode, then deploying the refund flow that is already designed and audited."

---

## 8. Guest fallback path (use if sign-in is unavailable)

1. Home → restaurant → **Add** two items → open cart.
2. Apply `WELCOME50`, then `FREESHIP`, and remove the coupon.
3. Press **Proceed to Checkout** → the app asks you to sign in, with `redirect=/checkout`.
   > "Without a session the order cannot be placed. That is the guard, not a bug."
4. Open `/tracking` and `/order-confirmation` with no id → both show a clean empty state.

Say plainly: "Checkout itself needs a test account I did not create in this session."

---

## 9. Questions you should be ready for

| Question | Answer |
| --- | --- |
| Is the payment real? | No. Card/UPI is disabled; COD is real. The schema is ready, the provider is off. |
| Where is the total calculated? | On the server inside `place_order()`; the client preview exists only to detect a mismatch. |
| What stops a double order? | Idempotency key + a unique constraint + a single transaction that clears the cart. |
| How do roles work? | `app_metadata.role` in the signed JWT; read server-side; enforced by RLS. |
| Is the admin dashboard live? | It reads live orders and kitchens through RLS, but it has not been opened with an admin account yet. The cuisine pie is labelled demo data. |
| What would you do next? | Razorpay in test mode, then the refund webhook and reconciliation job, then live rider tracking. |
| Is the rider app finished? | No. The delivery-partner workflow is not a complete live workflow; the rider console shows labelled sample data. |
| How does tracking work? | It shows the order status the kitchen sets, plus its history. There is no GPS rider location. |
