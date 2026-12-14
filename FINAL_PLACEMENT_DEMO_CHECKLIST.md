# DoorDrop — Final local placement demo checklist

Prepared on 2026-12-14. Local demonstration only. No production deployment is claimed.

Every line below is marked with its evidence:

- **Source** — the code in this repository.
- **Tested** — an automated test covers it (`bun test`, 432 pass).
- **Verified** — seen in a browser on a stated date, with a screenshot or a report.
- **Unverified** — built and typechecked, but not seen working.

---

## A. Presentation sequence (about 6 minutes)

| #   | Step                            | What to show                                                                                                                      | Evidence                                                                     |
| --- | ------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| 1   | Homepage and six restaurants    | Hero, cuisine filter, six kitchens from Supabase, offers                                                                          | Verified 2026-12-13 (`final-demo-homepage.png`)                              |
| 2   | Restaurant detail and menu      | Open Saffron House or Ember & Co.: menu, prices, ratings, delivery estimate, Add button                                           | Verified 2026-12-13 (`final-demo-saffron-house.png`)                         |
| 3   | Empty cart and checkout         | Empty cart state, then checkout with the address form                                                                             | Verified 2026-12-13 (`final-demo-empty-cart.png`, `final-demo-checkout.png`) |
| 4   | COD-only payment                | Cash on delivery is the only selectable method. Card and UPI are visible and disabled, with "Not available yet — pay on delivery" | Verified 2026-12-13 (`phase15-payment-rows.png`); Tested                     |
| 5   | Owner login and kitchen console | Sign in as `[demo owner account]`, open `/restaurant`: Saffron House queue with DD-100004 and DD-100005                                | Verified read-only 2026-12-13 (`final-demo-owner-kitchen.png`)               |
| 6   | Order history and status        | Open one order: items, money, payment state, four-step history. Do not press an action button                                     | Verified read-only 2026-12-13                                                |
| 7   | Supabase architecture           | Tables, RLS policies, `SECURITY DEFINER` RPCs, signed JWT role claim                                                              | Source; Tested                                                               |

**Before you start:** `bun run dev` is running, `http://127.0.0.1:5173` answers, you are signed out, and the cart is empty.

---

## B. Verified features

### Implemented in source

| Area                                    | Where                                                                                    |
| --------------------------------------- | ---------------------------------------------------------------------------------------- |
| Catalogue, search, cuisine filter, menu | `src/routes/index.tsx`, `src/routes/restaurant.$id.tsx`, `src/lib/catalog.ts`            |
| Cart (guest and signed-in)              | `src/lib/cart-store.ts`, `cart_change_item()`                                            |
| Coupons, delivery fee, 5% tax, totals   | `src/lib/pricing.ts`                                                                     |
| Auth, session restore, logout           | `src/stores/auth-store.ts`, `src/lib/use-auth-bootstrap.ts`                              |
| COD checkout and order placement        | `src/routes/checkout.tsx`, `place_order()`                                               |
| Confirmation, tracking, history         | `src/routes/order-confirmation.tsx`, `src/routes/tracking.tsx`, `src/routes/profile.tsx` |
| Kitchen console with status actions     | `src/routes/restaurant.index.tsx`, `transition_order_status()`                           |
| Admin dashboard with live reads         | `src/routes/admin.tsx`, `src/lib/admin-metrics-server.ts`                                |
| Visitor analytics page                  | `src/routes/visitors.tsx` (reads `page_views`, admin-only RLS)                           |
| Rider console (sample data)             | `src/routes/partner.tsx`, `src/lib/demo-data.ts`                                         |

### Tested automatically

| Check                                | Result                                                                                                       |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------ |
| `bun test`                           | **432 pass, 0 fail, 1,940 expects, 17 files** (2026-12-14)                                                   |
| `bun run typecheck`                  | **exit 0** (2026-12-14)                                                                                      |
| SQL rules for orders and transitions | 259 checks passed in a disposable PostgreSQL 17.12 database (`MIGRATION_03_POSTGRESQL_VALIDATION_REPORT.md`) |
| Delivery partner rules               | 73 tests in `tests/delivery.test.ts`; **SQL not yet validated**                                              |

### Visually verified (browser)

| Item                                     | Date       | Evidence                       |
| ---------------------------------------- | ---------- | ------------------------------ |
| Homepage, six kitchens                   | 2026-12-13 | `final-demo-homepage.png`      |
| Restaurant page and menu                 | 2026-12-13 | `final-demo-saffron-house.png` |
| Empty cart                               | 2026-12-13 | `final-demo-empty-cart.png`    |
| Checkout with COD only                   | 2026-12-13 | `final-demo-checkout.png`      |
| Owner kitchen console, read-only         | 2026-12-13 | `final-demo-owner-kitchen.png` |
| Customer confirmation, tracking, history | 2026-12-11 | `door-drop-verify-*.png`       |
| Mobile layout at 390 px                  | 2026-12-13 | `phase14-home-390.png`         |

### Not verified with an Admin account

| Item                                 | State                                                            |
| ------------------------------------ | ---------------------------------------------------------------- |
| `/admin` dashboard with live numbers | Code complete and tested. **Never opened with an ADMIN account** |
| `/visitors` page views               | Code complete. **Never opened with an ADMIN account**            |
| Admin cancellation of an order       | Allowed by the database rules. **Never run**                     |

---

## C. Known limitations

1. **Card and UPI are unavailable.** The rows are visible and disabled. No Razorpay account is used and no money moves.
2. **The refund workflow is not deployed.** The migration exists as source only; no customer screen shows refund state.
3. **The rider console still uses sample data.** It is labelled "Sample data — this console is a demo layout" on screen.
4. **The delivery-partner migration is a draft and is not applied.** `20261214120000_delivery_partner_workflow.sql` has never run on any database.
5. **The admin dashboard reads live rows but has no Admin-account verification.** Its cuisine pie is labelled demo data.
6. **Visitor analytics Admin access is not verified.** The `page_views` policy compares a lower-case `'admin'` claim, while the app uses upper-case `ADMIN`, so the page may return no rows even for a correct admin.
7. **No production deployment claim.** The build is configured for Cloudflare Workers, but no deployment is verified.
8. **No live rider GPS or ETA.** Tracking shows the real order status and history only.
9. **No email or SMS notifications.** Order updates appear in the app only.
10. **The production build was last verified at 320 tests (2026-12-13).** It has not been re-run since Phase 17B.

---

## D. Demo safety

- Use only the existing owner account `[demo owner account]` for the kitchen console. Do not create or promote an account.
- Do not create a new order during the presentation. A new order needs separate approval.
- Do not change the status of DD-100004 or DD-100005. Both are `READY_FOR_PICKUP`; the only action offered is Cancel, and it must not be pressed.
- Do not expose customer personal information. The kitchen console shows the delivery address of its own orders; do not read it aloud or show it on screen.
- Do not open `.env`, the Supabase dashboard keys page, or any terminal history that may hold a secret.
- Do not claim unverified functionality. Say "built and tested, not yet opened with an admin account" for `/admin` and `/visitors`.
- If sign-in fails, use the guest path in `PLACEMENT_DEMO_SCRIPT.md` §8. It still shows catalogue, cart, coupons, totals and the route guard.

---

## E. Interview talking points

**React frontend architecture.** The app uses React 19 with TanStack Router. Each file in `src/routes` is a page. Shared logic lives in `src/lib` as plain functions with no React, so it can be unit tested. Server state is fetched with TanStack Query; small client state (cart, session) lives in zustand stores.

**Supabase authentication.** Supabase Auth stores the account and returns a signed token. The token carries `app_metadata.role`, which only the server can write. The browser reads that role to show or hide a page, but the database checks it again, so editing local state cannot grant access.

**PostgreSQL and Row Level Security.** Every private table has RLS turned on. A policy is a rule the database applies to each row. For example, a customer can read only rows where `customer_id = auth.uid()`. A kitchen member can read only its own restaurant's orders. An admin is recognised by `is_admin()`, which reads `public.user_roles`.

**Server-side order pricing.** The browser sends the cart and an expected total. `place_order()` recomputes subtotal, discount, delivery fee, tax and total inside the database. If the expected total does not match, the order is rejected with `PRICE_CHANGED`. The browser never decides the amount.

**Atomic order creation and idempotency.** One database transaction writes the order, its item snapshots and the first history row, then clears the cart. Each purchase intent has an idempotency key with a unique constraint, so a double click or a retry cannot create two orders.

**Restaurant owner authorization.** Three layers must agree: the page guard needs the role, the database needs a `restaurant_members` row for that kitchen, and RLS filters every query. `transition_order_status()` re-checks the caller against the locked order before it changes a status.

**Why online payments and rider assignment stay disabled.** Both need money or identity decisions that are not finished. Card and UPI need a live provider, signature checks and refund handling. Rider assignment needs a deployed assignment table, rider accounts and a validated migration. Showing a fake success would be dishonest, so both are switched off and labelled.

---

## Quick numbers to quote

| Fact                      | Value                                                  |
| ------------------------- | ------------------------------------------------------ |
| Automated tests           | 432 pass, 0 fail, 1,940 expects, 17 files              |
| Typecheck                 | exit 0                                                 |
| SQL migration files       | 10 (7 applied, 2 source only, 1 draft)                 |
| Kitchens in the catalogue | 6                                                      |
| Existing demo orders      | DD-100004 and DD-100005, both ₹447, `READY_FOR_PICKUP` |
| Owner account             | `[demo owner account]`, `RESTAURANT_OWNER`, Saffron House   |
