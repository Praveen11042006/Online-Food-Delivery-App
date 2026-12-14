# DoorDrop

A food-delivery web app for a placement demonstration. Customers browse kitchens, build a cart,
apply a coupon, place a **cash-on-delivery** order, and follow its status. Restaurants manage their
own order queue, and two role-gated consoles show the operations and rider views.

Built with React 19 + TanStack Start and Supabase (Postgres, Auth, Row Level Security), and built
for Cloudflare Workers (`wrangler.jsonc`). No production deployment is verified. TypeScript end to
end, with 432 automated tests.

**Status: placement demo ready, conditionally.** The customer path (sign-up to stored order,
confirmation, tracking, history) and the restaurant-owner kitchen console are verified against the
live database. The console was last opened read-only on 2026-12-13 with the real owner account. Online
payments, refunds and the delivery-partner workflow are not operational. This is not a
production-ready service.

---

## 1. What is real, and what is a demo layout

| Area | Status |
| --- | --- |
| Catalogue, search, cuisine filter, restaurant menu | real data (Supabase, bundled catalogue as fallback) |
| Cart add / increment / decrement / remove | real (guest cart in the browser, signed-in cart on the server) |
| Coupons, delivery fee, tax, totals | real, shared by cart, checkout and order snapshot |
| Registration, login, session restore, logout | real (Supabase Auth) |
| COD checkout and order placement | real (`place_order()` computes the total on the server) |
| Order confirmation, order history, order tracking | real (status read from the database) |
| Restaurant console: live queue, accept, prepare, ready, cancel | real (RLS + `transition_order_status()`) |
| Admin console numbers and charts | **real** — reads `orders` and `restaurants` through RLS; not yet opened with an admin account. The cuisine pie stays labelled demo data |
| Rider console numbers and charts | **sample data** — labelled on screen |
| Card / UPI payment | **disabled** — the rows are visible but cannot be selected |
| Live rider GPS map | **not built** — tracking shows the real order status only |
| Refunds | **not operational** — design and migration only, not deployed |

If a panel asks "is this live?", the honest answer is the table above.

---

## 2. Technology stack

| Layer | Choice |
| --- | --- |
| UI | React 19, Tailwind CSS v4, Radix UI primitives, framer-motion |
| Routing / SSR | TanStack Start + TanStack Router (file-based routes in `src/routes`) |
| Data fetching | TanStack Query, Supabase JS client |
| State | zustand (auth, cart, wishlist, UI theme) |
| Validation | zod, plus hand-written pure validators in `src/lib` |
| Database | PostgreSQL via Supabase: tables, enums, CHECKs, triggers, RLS, `SECURITY DEFINER` RPCs |
| Auth | Supabase Auth (email + password), JWT `app_metadata.role` |
| Charts / maps | Recharts, Leaflet + react-leaflet |
| Build / deploy | Vite 7, nitro, Cloudflare Workers (`wrangler.jsonc`) |
| Tests | `bun test` (pure logic, no network) |

---

## 3. Architecture

```
Browser
  ├─ TanStack Router routes (src/routes)
  ├─ components (Navbar, CartDrawer, RestaurantCard, sections…)
  ├─ zustand stores (auth, cart, wishlist, ui)
  └─ pure libs (pricing, orders, cart-*, order-status, payment-core…)
        │
        ├── Supabase JS client (publishable key, RLS applies)
        │      ├─ reads:  restaurants, menu_items, carts, orders, order_items, order_status_history
        │      └─ RPCs:   place_order, cart_change_item, cart_clear, transition_order_status, …
        │
Server (Cloudflare Worker, TanStack Start server functions)
  ├─ src/lib/authz.server.ts   verifies the caller's JWT and role
  └─ src/lib/payment-api.server.ts  (online payments disabled)
        │
        └── Supabase (a service-role client module exists for server-only use;
                         the COD demo needs no service-role key)
```

Rules the code keeps:

- the browser never sends an amount, a customer id or a payment status;
- `orders.payment_status` changes only through a server-verified path;
- a client-side route guard hides pages, but the database and server functions are the real
  boundary.

---

## 4. Database

**No migration SQL file is included in this initial GitHub snapshot.** Every migration file is
intentionally left out of the published repository and stays on the developer's local machine in
`supabase/migrations/`. Only `supabase/config.toml` is published. The table below records the
migration history in words, so the schema work can be followed without publishing the SQL.

| Migration (local only, not published) | State | What it adds |
| --- | --- | --- |
| `20260912091723_…` | applied | `page_views` (visitor counter) |
| `20261203000000_page_views_hardening.sql` | applied | RLS hardening for `page_views` |
| `20261204120000_page_views_admin_read.sql` | applied | admin read policy for `page_views` |
| `20261206090000_user_roles_and_restaurant_members.sql` | applied | `user_roles`, `restaurant_members`, role enums, helper functions |
| `20261206100000_restaurant_catalogue.sql` | applied | `restaurants`, `menu_items`, `food_categories`, `restaurant_cuisines` + seed |
| `20261206110000_cart_and_orders.sql` | applied | `orders`, `order_items`, `order_status_history`, `carts`, `cart_items`, `place_order()`, status guard |
| `20261213090000_correct_saffron_house_offer_label.sql` | applied 2026-12-13 | forward-only fix of one `restaurants.offer_label` value (Saffron House) |
| `20261210000000_payments.sql` | **source only**, not applied | payment attempts, webhook events, payment RPCs (card/UPI stays off) |
| `20261211000000_payment_refunds.sql` | **source only**, not applied | refund operation/request/event tables and refund RPCs |
| `20261214120000_delivery_partner_workflow.sql` | **draft**, not applied, SQL never validated | delivery partner profiles, assignments, rider RPCs, cancellation trigger |

**Status summary:** seven migrations are applied to the demo Supabase project. Three are not applied:
payments and refunds exist as source only, and the delivery partner workflow is a draft whose SQL has
never been validated on any database.

**Deployment notes:** the role, catalogue and order migrations were applied in order (M01
`20261206090000`, M02 `20261206100000`, M03 `20261206110000`).
`20261213090000_correct_saffron_house_offer_label.sql` was applied once on 2026-12-13 through the
Dashboard SQL Editor and then verified with a read-only query. The three `page_views` migrations were
not re-checked in Phases 7 and 8; later read-only checks were recorded separately.

Design points worth mentioning:

- money is stored in **paise/rupees as integers**, never floats;
- every order stores immutable snapshots of item name, price and address;
- status changes are constrained by a trigger (`orders_guard_transition`), so no client can jump
  from `PLACED` to `DELIVERED`;
- a cancellation in the same transaction moves a captured payment attempt to `REFUND_PENDING`;
- privileged writes are `SECURITY DEFINER` functions with `search_path = ''`;
- `service_role` has no direct write grant on refund tables; all writes go through RPCs.

---

## 5. Authentication and authorization

- **Sign-up / sign-in**: email + password through Supabase Auth. The full name goes into user
  metadata, never a role.
- **Session persistence**: one listener (`useAuthBootstrap`) restores the session on refresh, then
  attaches the access token to database calls (`auth-attacher`). Logout clears the session, the
  query cache and the in-memory cart.
- **Roles**: read only from the signed JWT claim `app_metadata.role`
  (`CUSTOMER`, `RESTAURANT_OWNER`, `RESTAURANT_STAFF`, `DELIVERY_PARTNER`, `ADMIN`). A user cannot
  edit `app_metadata` from the browser.
- **Route guards**: `<RequireAuth>` shows a loading panel while the session resolves, redirects
  anonymous visitors to `/auth?redirect=…` (validated to a same-site path), and shows
  "Access restricted" for a signed-in account without the role.
- **Server side**: `authorizeRequest()` verifies the token on every server function that returns
  private data.
- **Database side**: RLS on `orders`, `order_items`, `carts`, `user_roles`, `restaurant_members`;
  clients have no write grant on payment tables at all.

---

## 6. Cart and order lifecycle

```
guest:      add → stored in the browser (zustand persist, one restaurant at a time)
signed in:  add → cart_change_item() → re-read the server cart → apply
            (nothing is shown as saved until the server confirms)

checkout:   validate session + cart + address
            compute preview totals (pricing.ts)
            place_order(idempotency_key, payment_method, coupon, expected_total, address…)
              → server recomputes the total, rejects a price change (PRICE_CHANGED)
              → writes order + items + history, deletes the cart, in one transaction
            navigate to /order-confirmation?id=…

after:      order history reads the customer's own rows (RLS + customer_id filter)
            tracking shows the status the kitchen actually set, plus its history
```

One cart belongs to one restaurant; adding a dish from another kitchen asks before switching.
The client never clears the cart by hand — `place_order()` does it inside its transaction, and the
UI re-reads the empty cart.

---

## 7. COD checkout

1. Cash on delivery is the default and the only selectable method while
   `VITE_ONLINE_PAYMENTS_ENABLED` is off.
2. The address form sends label, line, city, pincode and map coordinates; bounds are checked twice
   (client, then the table CHECKs).
3. The server computes subtotal, item discount, delivery fee, delivery discount, 5% tax and total.
   The browser's `expected_total` is only a mismatch alarm.
4. A retry reuses the same idempotency key, so a double click cannot create two orders.
5. Card and UPI rows are disabled and say "Not available yet — pay on delivery". No Razorpay call
   is made in this demo.

---

## 8. Run it locally

Requirements: Node 20+ or Bun, and a Supabase project (or the bundled catalogue, which renders
without one).

```bash
bun install
bun run dev        # http://127.0.0.1:5173
```

Environment variable **names** only (values stay in `.env`, which is Git-ignored):

| Name | Used by | Needed for |
| --- | --- | --- |
| `VITE_SUPABASE_URL` | browser client | database + auth |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | browser client | database + auth |
| `VITE_ONLINE_PAYMENTS_ENABLED` | browser | keep `false` — card/UPI off |
| `SUPABASE_URL` | server functions | session verification |
| `SUPABASE_PUBLISHABLE_KEY` | server functions | session verification |

Server-only names that are **not** required for the COD demo: `SUPABASE_SERVICE_ROLE_KEY`,
`RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`.

Checks:

```bash
bun run typecheck
bun test
bun run build
npx eslint <files you changed>
npx prettier --check <files you changed>
```

---

## 9. What the demo needs

- one customer account (sign-up through the app is enough) — **the project already has one verified
  account**. Two COD orders exist: `DD-100004` (₹447) and `DD-100005`. Both are `READY_FOR_PICKUP`.
  Do not change them; use them for the confirmation, tracking and history pages. A new order for a
  demo needs separate approval;
- one restaurant account with a membership row — **the project already has one**: `[demo owner account]`
  is `RESTAURANT_OWNER` for Saffron House. Its console was opened read-only on 2026-12-13;
- an admin account, if you want to show `/admin` and `/visitors`.

Roles are set on the server (Supabase `app_metadata`), not from the UI. Without them the guards
show "Access restricted", which is itself a good thing to demonstrate.

A role change needs **two** writes, because the browser guard and the database read different
sources: `app_metadata.role` for the page guard, and a `public.user_roles` row for RLS, `is_admin()`
and `place_order()`. A missing `user_roles` row counts as `CUSTOMER`. A kitchen account also needs a
`restaurant_members` row for its restaurant.

---

## 10. Phase 8 update — 2026-12-13

This is the state recorded on 2026-12-13. Later phases changed the admin dashboard and added
delivery-partner source; see the phase reports for the current state.

| Item | State |
| --- | --- |
| Saffron House offer label | **deployed and verified** — one row changed from "20% OFF first order" to "20% OFF your order" by `20261213090000`; the other five restaurant rows are unchanged; the homepage shows the new text |
| Kitchen console, owner view | **verified read-only** — `[demo owner account]` (`RESTAURANT_OWNER`), Saffron House membership, queue with DD-100004 and DD-100005 |
| Accept / Start preparing / Mark ready | **not tested in this run** — both orders are already `READY_FOR_PICKUP`, so those buttons are not shown. An earlier run moved DD-100005 through all three steps |
| Card and UPI rows | **not verified in a browser** — the cart was empty and adding a line was out of scope. Source and four unit tests cover the rule |
| Checks | `bun run typecheck` exit 0; `bun test` 320 pass, 0 fail, 1,527 expects, 15 files; `bun run build` exit 0 |

What the console showed on 2026-12-13: DD-100004 (₹447, 1 × Hyderabadi Dum Biryani, 11 Dec 12:10 pm)
and DD-100005 (₹447, 1 × Hyderabadi Dum Biryani, 12 Dec 11:08 pm). Both read `READY_FOR_PICKUP`,
`Cash on delivery · payment pending`, with a four-step status history. Only Saffron House orders were
listed. No action button was pressed.

## 11. Known limitations

1. **Card and UPI are not operational.** The payment schema and RPCs exist; the provider flow is
   switched off. No Razorpay account is used and no money moves.
2. **Refunds are not deployed.** The migration is written and audited but not applied, and no
   customer screen shows refund state yet.
3. **No live rider GPS.** Tracking shows the kitchen's real status and history; the map is used for
   address picking only.
4. **The rider console uses sample numbers**, clearly labelled; it is a UI demonstration, not a
   report. The admin dashboard now reads live orders and kitchens, but it has not been opened with
   an admin account, and its cuisine pie is demo data. The delivery-partner workflow is not a
   complete live workflow.
5. **No email or SMS notifications.** Order updates are visible in the app only.
6. **Single-city demo catalogue** (Bangalore) with a small set of kitchens.
7. **No scheduler** for reconciliation or cleanup jobs.
8. **A guest cart lives in one browser only**; it moves to the server cart after sign-in.

## 12. Future enhancements

- Turn on Razorpay in test mode, then production, with server-side signature checks.
- Apply the refund migration and wire the refund webhook and reconciliation job.
- Real rider assignment, live location and ETA.
- Search and filters on the server (pagination) for a larger catalogue.
- Admin reporting aggregated in SQL instead of in the browser (the dashboard caps at 500 rows).
- Email/SMS order updates and receipts.
- Rate limiting and observability on the public endpoints.
