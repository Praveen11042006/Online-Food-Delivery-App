# DoorDrop database design

This document describes the PostgreSQL schema behind DoorDrop. It is a design overview, not a
substitute for the SQL.

**The migration SQL is not published in this repository.** It is kept on the developer's machine
under `supabase/migrations/`. Everything below is written from that source and from the application
code, so the database cannot be rebuilt from this repository alone. Only `supabase/config.toml` is
published.

## 1. Status of the schema

| Migration (local only)            | State                        | Adds                                                                                                  |
| --------------------------------- | ---------------------------- | ----------------------------------------------------------------------------------------------------- |
| visitor counter                   | applied                      | `page_views`                                                                                          |
| page_views hardening              | applied                      | RLS policies for `page_views`                                                                         |
| page_views admin read             | applied                      | admin read policy for `page_views`                                                                    |
| user_roles and restaurant_members | applied                      | `app_role`, `restaurant_member_role`, `user_roles`, `restaurant_members`, role helpers                |
| restaurant catalogue              | applied                      | `restaurants`, `menu_items`, `food_categories`, `restaurant_cuisines`, seed data                      |
| cart and orders                   | applied                      | `carts`, `cart_items`, `orders`, `order_items`, `order_status_history`, `place_order()`, status guard |
| offer label fix                   | applied                      | forward-only data fix for one `restaurants.offer_label` value                                         |
| payments                          | **source only, not applied** | `payment_attempts`, `payment_webhook_events`, payment RPCs                                            |
| payment refunds                   | **source only, not applied** | `payment_refunds`, `payment_refund_requests`, `payment_refund_events`, refund RPCs                    |
| delivery partner workflow         | **draft, never run**         | `delivery_partners`, `delivery_assignments`, rider RPCs                                               |

Seven migrations are applied to the demo project. Payments and refunds exist as source only. The
delivery workflow is a draft whose SQL has never been validated on a database.

## 2. Tables and relationships

19 tables in total. The first twelve are in the applied set; the last seven belong to the unapplied
payments, refunds and delivery work.

```
restaurants ─┬─ menu_items
             ├─ restaurant_cuisines ── food_categories
             ├─ restaurant_members ── user_roles
             └─ orders ─┬─ order_items ── menu_items
                        ├─ order_status_history
                        └─ payment_attempts

carts ── cart_items ── menu_items
page_views
```

| Table                                                                 | Purpose                                                                      |
| --------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| `restaurants`                                                         | Kitchen record: name, cuisine, rating, delivery estimate, offer label, image |
| `menu_items`                                                          | Dishes for a restaurant, price in integer rupees, veg flag, availability     |
| `food_categories`, `restaurant_cuisines`                              | Cuisine taxonomy and the join table                                          |
| `user_roles`                                                          | One row per user: `app_role` for RLS and helper functions                    |
| `restaurant_members`                                                  | User to restaurant link with `restaurant_member_role`                        |
| `carts`, `cart_items`                                                 | Server cart for a signed-in user; one cart per restaurant                    |
| `orders`                                                              | Order header with immutable snapshots of address, coupon and money           |
| `order_items`                                                         | Per-line snapshot of item name, unit price and quantity                      |
| `order_status_history`                                                | Append-only record of status changes and who made them                       |
| `page_views`                                                          | Visitor counter used by the analytics page                                   |
| `payment_attempts`                                                    | Provider attempt per order (unapplied)                                       |
| `payment_webhook_events`                                              | Raw provider events, deduplicated (unapplied)                                |
| `payment_refunds`, `payment_refund_requests`, `payment_refund_events` | Refund operation, request and event log (unapplied)                          |
| `delivery_partners`, `delivery_assignments`                           | Rider profile and order assignment (draft)                                   |

## 3. Enums

| Enum                         | Values                                                                                                            |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `order_status`               | `PLACED`, `CONFIRMED`, `PREPARING`, `READY_FOR_PICKUP`, `PICKED_UP`, `OUT_FOR_DELIVERY`, `DELIVERED`, `CANCELLED` |
| `payment_method`             | `CARD`, `UPI`, `COD`, `WALLET`                                                                                    |
| `payment_status`             | `PENDING`, `PAID`, `FAILED`, `REFUNDED`                                                                           |
| `app_role`                   | `CUSTOMER`, `ADMIN`, `RESTAURANT_OWNER`, `RESTAURANT_STAFF`, `DELIVERY_PARTNER`                                   |
| `restaurant_member_role`     | owner / staff style membership values                                                                             |
| `payment_attempt_status`     | attempt lifecycle for the payment provider                                                                        |
| `delivery_assignment_status` | assignment lifecycle for riders                                                                                   |

`WALLET` exists in the enum but is rejected by a trigger; wallet payments are not part of the
product.

## 4. Authentication and role model

- Accounts and passwords live in Supabase Auth (`auth.users`). Passwords are never handled by this
  schema.
- The application reads the role only from the signed JWT claim `app_metadata.role`. A signed-in
  user cannot write `app_metadata`, so the role cannot be self-granted from the browser.
- `public.user_roles` is the database-side copy used by RLS and by `is_admin()`,
  `is_restaurant_owner()`, `is_restaurant_member()` and `is_delivery_partner()`.
- A role change therefore needs two writes: the JWT claim (server or Supabase admin API) and a
  `user_roles` row. A missing `user_roles` row counts as `CUSTOMER`.
- A kitchen account also needs a `restaurant_members` row for its restaurant.
- Helper functions used by policies: `current_app_role()`, `can_read_order()`,
  `current_delivery_partner_id()`.

## 5. Row Level Security principles

RLS is enabled on every private table. The applied migrations define 21 policies; the delivery
draft adds 2 more. The payment and refund migrations enable RLS but add no client policy, so
clients have no direct access and all writes go through functions.

Principles:

1. **Deny by default.** Enable RLS, then add narrow policies.
2. **Own-row reads.** A customer reads only rows where `customer_id = auth.uid()`; a kitchen member
   reads only their restaurant's rows.
3. **No client write on money.** Payment and refund tables are function-only.
4. **Privileged work in `SECURITY DEFINER` functions** with `search_path = ''`, so a caller cannot
   redirect name resolution.
5. **The server checks again.** `src/lib/authz.server.ts` verifies the JWT before a server function
   returns private data. The route guard is convenience, not security.

Verified status: the catalogue, cart and order policies are applied to the demo project. The
payment, refund and delivery policies are source or draft and are **not** deployed.

## 6. RPC operations

Functions marked _applied_ are in the database used by the demo.

| Function                                                                                                                                                                                                                                                                                                           | Purpose                                                                                    | Status           |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------ | ---------------- |
| `place_order()`                                                                                                                                                                                                                                                                                                    | Recompute totals, write order, items and first history row, clear cart, in one transaction | applied          |
| `cart_change_item()`                                                                                                                                                                                                                                                                                               | Add, increment, decrement or remove one line, with menu/restaurant checks                  | applied          |
| `cart_clear()`                                                                                                                                                                                                                                                                                                     | Empty the caller's cart                                                                    | applied          |
| `transition_order_status()`                                                                                                                                                                                                                                                                                        | Move an order through allowed statuses, re-checking the caller against the locked row      | applied          |
| `can_read_order()`, `is_admin()`, `is_restaurant_owner()`, `is_restaurant_member()`, `is_delivery_partner()`, `current_app_role()`                                                                                                                                                                                 | Policy helpers                                                                             | applied          |
| `set_updated_at()`                                                                                                                                                                                                                                                                                                 | Trigger helper                                                                             | applied          |
| `create_payment_attempt()`, `attach_payment_provider_order()`, `verify_payment_and_mark_paid()`, `record_payment_failure()`, `process_payment_webhook_event()`, `payment_apply_capture()`                                                                                                                          | Online payment flow                                                                        | source only      |
| `begin_payment_refund()`, `authorize_payment_refund_request()`, `apply_payment_refund()`, `record_payment_refund_failure()`, `mark_payment_refund_request_submitted()`, `mark_payment_refund_unknown()`, `note_payment_refund_provider_id()`, `payment_refund_operation_state()`, `process_refund_webhook_event()` | Refund flow                                                                                | source only      |
| `set_partner_online()`, `get_available_deliveries()`, `claim_delivery()`, `pick_up_delivery()`, `start_delivery()`, `deliver_order()`, `get_my_deliveries()`, `get_my_delivery()`, `current_delivery_partner_id()`                                                                                                 | Rider workflow                                                                             | draft, never run |

## 7. Order lifecycle

```
PLACED → CONFIRMED → PREPARING → READY_FOR_PICKUP → PICKED_UP → OUT_FOR_DELIVERY → DELIVERED
                                 ↘ CANCELLED (allowed only from early states)
```

- A trigger, `orders_guard_transition`, rejects a status jump that the flow does not allow.
- `transition_order_status()` locks the order and re-checks the caller before the change.
- Each change appends a row to `order_status_history` with the actor.
- A cancellation in the same transaction can move a captured payment attempt to a refund-pending
  state. That path belongs to the unapplied refund work.

## 8. Cart and checkout design

- **Guest cart** lives in the browser (zustand persist), limited to one restaurant at a time.
- **Signed-in cart** lives in `carts` and `cart_items`. Writes go through `cart_change_item()`, and
  the UI re-reads the server state instead of trusting the local copy.
- **Price authority:** `src/lib/pricing.ts` computes the preview, and `place_order()` recomputes
  every rupee in SQL. If the client's `expected_total` disagrees, the order is rejected with
  `PRICE_CHANGED`.
- **Money:** integer rupees in the schema, no floating point. Delivery fee, coupon cap and 5% tax
  are computed in one place.
- **No duplicate orders:** one idempotency key per purchase intent, a unique constraint, and one
  transaction that writes the order and clears the cart.
- **Address rules:** pincode format and coordinate bounds are checked on the client and again by
  table CHECK constraints.

## 9. Payments, refunds and delivery status

| Area             | Implementation state                                                              | What is missing                                                                             |
| ---------------- | --------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| Cash on delivery | Working. Order is created with `payment_method = COD`, `payment_status = PENDING` | Settlement and reconciliation                                                               |
| Card / UPI       | Schema and RPCs written, feature flag off, rows disabled in the UI                | Provider account, signature verification, webhook deployment, tests against a real provider |
| Refunds          | Schema, RPCs and state machine written and unit tested                            | Migration not applied, no customer UI, no reconciliation worker deployed                    |
| Delivery partner | Draft SQL plus client logic and unit tests                                        | SQL never validated, no rider accounts, no live assignment or GPS                           |

Nothing here is production-ready. No payment provider is connected and no money moves.

## 10. What is verified and what is not

Verified against a database:

- catalogue, cart, order placement, confirmation, tracking and history, through the app;
- the owner console reading its own kitchen's orders (read-only session);
- order and status rules validated in a disposable PostgreSQL instance.

Not verified:

- admin console with an admin account;
- payment and refund SQL on any database (source only);
- delivery partner SQL on any database (draft);
- production load, backup or migration rollback behaviour.

## 11. Design notes for review

- `SECURITY DEFINER` functions use `search_path = ''` and schema-qualify every object.
- `service_role` has no direct write grant on refund tables.
- Snapshots on `orders` and `order_items` keep history correct when a menu price changes later.
- Immutability triggers protect refund identity fields and the refund event log.
- A rejected wallet path and a rejected zero-total online order path are enforced by triggers.
