# DoorDrop

A full-stack food-delivery web app built with **React 19, TypeScript, TanStack Start and Supabase
(PostgreSQL)**. Customers browse kitchens, build a cart, apply a coupon and place a
**cash-on-delivery** order. Restaurant owners work an order queue, and role-protected consoles cover
platform administration and the rider view.

The core of the project is server-side correctness: prices, duplicate-order protection and access
control are enforced in PostgreSQL, not in the browser.

![DoorDrop home page](docs/screenshots/home-desktop.jpg)

![Restaurant page with menu](docs/screenshots/restaurant-menu.jpg)

## What DoorDrop does

| User             | Can do                                                                                                                                                               |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Customer         | Browse 6 kitchens, search and filter by cuisine, open a menu, add to cart, apply a coupon, place a COD order, see the confirmation, track status, read order history |
| Restaurant owner | See only their own kitchen's live queue, accept an order, start preparing, mark it ready, cancel it                                                                  |
| Admin            | Read platform order and kitchen metrics, and page-view analytics                                                                                                     |
| Rider            | View a delivery console that currently shows clearly labelled sample data                                                                                            |

## Project status at a glance

| Area                                                      | Status                                                                          |
| --------------------------------------------------------- | ------------------------------------------------------------------------------- |
| Catalogue, search, cuisine filter, menus                  | Implemented, reads Supabase with a bundled catalogue fallback                   |
| Cart (guest and signed-in), coupons, delivery fee, 5% tax | Implemented, one shared pricing module                                          |
| Auth: sign-up, sign-in, session restore, logout           | Implemented with Supabase Auth                                                  |
| COD checkout and order placement                          | Implemented; the total is computed inside the database                          |
| Confirmation, order history, order tracking               | Implemented, status read from the database                                      |
| Restaurant console with status changes                    | Implemented; role, membership and RLS all check the caller                      |
| Admin dashboard and page-view analytics                   | Implemented and unit tested; not yet opened with an admin account               |
| Rider console                                             | **Demo layout** with sample data, labelled on screen                            |
| Card / UPI payment                                        | **Disabled.** Rows are visible and cannot be selected. No provider is connected |
| Refunds                                                   | **Not deployed.** Schema and RPCs exist as source only, no refund UI            |
| Live rider GPS                                            | **Not built.** Tracking shows the real order status and history only            |
| Email / SMS notifications                                 | **Not built**                                                                   |

This is a portfolio and placement project. It is **not production-ready** and no production
deployment is claimed.

## Technology stack

| Layer                 | Choice                                                                                           |
| --------------------- | ------------------------------------------------------------------------------------------------ |
| UI                    | React 19, Tailwind CSS v4, Radix UI, framer-motion, lucide-react                                 |
| Routing / SSR         | TanStack Start and TanStack Router (file-based routes under `src/routes`)                        |
| Data                  | TanStack Query, `@supabase/supabase-js`                                                          |
| Client state          | zustand stores for auth, cart, wishlist and theme                                                |
| Validation            | zod plus pure validators in `src/lib`                                                            |
| Database              | PostgreSQL on Supabase: tables, enums, CHECK constraints, triggers, RLS, `SECURITY DEFINER` RPCs |
| Auth                  | Supabase Auth (email + password), role claim in the signed JWT                                   |
| Charts / maps         | Recharts, Leaflet + react-leaflet                                                                |
| Build / deploy target | Vite 7, nitro, Cloudflare Workers (`wrangler.jsonc`)                                             |
| Tooling               | Bun, TypeScript strict, ESLint, Prettier                                                         |

## Architecture

```
Browser
  ├─ TanStack Router routes (src/routes)
  ├─ components (Navbar, CartDrawer, RestaurantCard, sections, UI primitives)
  ├─ zustand stores (auth, cart, wishlist, ui)
  └─ pure logic in src/lib (pricing, orders, cart, order-status, roles)

        │  Supabase JS client, publishable key, RLS applies
        ├─ reads: restaurants, menu_items, carts, orders, order_items, order_status_history
        └─ RPCs:  place_order, cart_change_item, cart_clear,
                  transition_order_status, delivery RPCs

Server (TanStack Start server functions on Cloudflare Workers)
  ├─ src/lib/authz.server.ts        verifies the caller's JWT and role
  └─ src/lib/payment-api.server.ts  online payments disabled
```

Rules the code keeps:

- the browser never sends an amount, a customer id or a payment status;
- `orders.payment_status` changes only through a server-verified path;
- a route guard hides a page, but the database is the real security boundary.

## What I implemented

The repository is built on a TanStack Start + Tailwind starter. The parts below are the
application work.

| Area                             | Location                                                                                                                                                 |
| -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| All page routes and layouts      | `src/routes/` (home, restaurant, auth, checkout, confirmation, tracking, profile, admin, partner, visitor analytics, blog, sitemaps)                     |
| Application components           | `src/components/` (21 files: Navbar, CartDrawer, RestaurantCard, DeliveryMap, SearchPalette, RequireAuth, home sections)                                 |
| Pricing, order and cart logic    | `src/lib/pricing.ts`, `src/lib/orders.ts`, `src/lib/order-status.ts`, `src/lib/cart-*.ts`, `src/lib/checkout.ts`                                         |
| Auth and role model              | `src/stores/auth-store.ts`, `src/lib/use-auth-bootstrap.ts`, `src/integrations/supabase/auth-attacher.ts`, `src/lib/roles.ts`, `src/lib/authz.server.ts` |
| Supabase integration             | `src/integrations/supabase/` (browser and server clients, session verification)                                                                          |
| Database security and RPC design | `supabase/migrations/` (kept private, described in [docs/DATABASE.md](docs/DATABASE.md))                                                                 |
| Payment and refund core logic    | `src/lib/payment-core.ts`, `src/lib/online-payment-core.ts`, `src/lib/payment-refund-core.ts`                                                            |
| Tests                            | `tests/` (17 files, 432 tests)                                                                                                                           |
| CI workflow                      | `.github/workflows/ci.yml`                                                                                                                               |

Not authored by me: the UI primitives in `src/components/ui/` (46 generated shadcn/Radix
components), `src/routeTree.gen.ts` (generated by the router plugin),
`src/integrations/supabase/types.ts` (generated from the database schema), and the starter build
configuration.

## Testing and verification

| Check               | Result                                                                                                                                                             |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `bun test`          | 432 pass, 0 fail, 1,940 assertions, 17 files                                                                                                                       |
| `bun run typecheck` | passes (`tsc --noEmit`, strict mode)                                                                                                                               |
| `bun run build`     | production build completes                                                                                                                                         |
| `bun run lint`      | reports pre-existing Prettier formatting errors across older source files (301 errors, mostly formatting). Formatting is not enforced by CI; the app is unaffected |

The tests are pure logic tests: pricing and coupon rules, cart reducers, order and status rules,
role and authz rules, payment and refund state machines, partner console logic. They need no
network and no database.

What is tested by hand or not tested: the browser flows were checked visually during development,
but there is no end-to-end test suite and no test user is included in the repository. The SQL rules
were validated separately in a disposable PostgreSQL instance; that SQL is not published here.

## Run it locally

Requirements: Bun (or Node 20+ with npm) and, for the database features, a Supabase project.

```bash
bun install
bun run dev        # http://127.0.0.1:5173
```

The catalogue renders from a bundled fallback without a database, so the UI can be explored with
no configuration. Sign-in, cart persistence and order placement need a Supabase project with the
schema described in [docs/DATABASE.md](docs/DATABASE.md).

Environment variables (names only; values belong in a local `.env`, which is Git-ignored):

| Name                            | Used by          | Needed for                      |
| ------------------------------- | ---------------- | ------------------------------- |
| `VITE_SUPABASE_URL`             | browser client   | database and auth               |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | browser client   | database and auth               |
| `VITE_ONLINE_PAYMENTS_ENABLED`  | browser          | keep `false`; card/UPI stay off |
| `SUPABASE_URL`                  | server functions | session verification            |
| `SUPABASE_PUBLISHABLE_KEY`      | server functions | session verification            |

Server-only names that are **not** required for the COD flow: `SUPABASE_SERVICE_ROLE_KEY`,
`RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`.

Other commands:

```bash
bun run typecheck
bun test
bun run build
bun run lint
```

## Database design

Full detail is in [docs/DATABASE.md](docs/DATABASE.md). In short:

- **19 tables** across catalogue, cart, orders, payments, refunds and delivery.
- Money is stored as **integer paise/rupees**, never floating point.
- Every order stores immutable snapshots of item name, price and delivery address.
- Status changes pass through a trigger (`orders_guard_transition`), so a client cannot jump from
  `PLACED` to `DELIVERED`.
- Not one but three layers protect privileged data: route guard, server-side JWT check, then RLS
  and `SECURITY DEFINER` RPCs.
- `place_order()` recomputes the total and rejects a mismatch (`PRICE_CHANGED`); an idempotency key
  plus a unique constraint stops duplicate orders.

The migration SQL is intentionally **not** in this repository. Only `supabase/config.toml` is
published, so the database cannot be recreated from this repository alone.

## Known limitations

1. Card and UPI are not operational. No payment provider is connected and no money moves.
2. Refunds are designed and written but not deployed; no customer screen shows refund state.
3. The rider console shows sample data; real assignment and live GPS are not built.
4. The admin dashboard reads live rows but has not been opened with an admin account.
5. The delivery-partner migration is a draft and has never run on a database.
6. No email or SMS notifications.
7. One city (Bangalore) with a small demo catalogue of six kitchens.
8. No scheduler for reconciliation or cleanup jobs.
9. A guest cart lives in one browser; it moves to the server cart after sign-in.
10. No end-to-end tests.
11. Schema SQL is not published, so the database cannot be reproduced from this repository.

## Next steps

- Enable a payment provider in test mode with server-side signature checks.
- Deploy the refund flow and add a customer refund view.
- Real rider assignment, live location and ETA.
- Server-side pagination and search for a larger catalogue.
- Aggregate admin reporting in SQL instead of the browser.
- Email or SMS order updates, rate limiting and observability on public endpoints.

## Author

**Praveen S** — full-stack development, database design and testing.
