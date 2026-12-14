-- G7.2 / G7.8 harness. NOT A MIGRATION. Never applied to Supabase.
--
-- Reduced copies of the deployed objects the refund migration depends on, so the real
-- migration file can be applied and exercised in a disposable PostgreSQL container.
--
-- Faithful where it matters:
--   * column names, types, CHECK patterns and unique keys of payment_attempts
--   * payment_webhook_events columns: processing_status / error_code / attempt_id /
--     received_at / processed_at (there is no `outcome` or `duplicate` column)
--   * orders_guard_transition fires on `update of status` only
--   * payment_refund_on_cancel is AFTER UPDATE OF status, SECURITY DEFINER, and moves a
--     captured attempt to REFUND_PENDING in the same transaction
--   * set_updated_at is SECURITY INVOKER with an empty search_path
-- NOT faithful: shortened orders columns, no RLS policies, no other RPCs, no auth
-- claims. See G7.2 report "Remaining limitations".

create schema if not exists auth;

create table auth.users (id uuid primary key, email text);

create type public.order_status as enum (
  'PLACED', 'CONFIRMED', 'PREPARING', 'READY_FOR_PICKUP',
  'PICKED_UP', 'OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED'
);
create type public.payment_status as enum ('PENDING', 'PAID', 'FAILED', 'REFUNDED');
create type public.payment_method as enum ('CARD', 'UPI', 'COD', 'WALLET');
create type public.payment_attempt_status as enum (
  'CREATED', 'AUTHORIZED', 'CAPTURED', 'FAILED', 'ABANDONED', 'REFUND_PENDING', 'REFUNDED'
);

create table public.orders (
  id             uuid primary key default gen_random_uuid(),
  order_number   text not null,
  customer_id    uuid not null,
  status         public.order_status not null default 'PLACED',
  payment_method public.payment_method not null default 'COD',
  payment_status public.payment_status not null default 'PENDING',
  total          integer not null,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

create table public.payment_attempts (
  id                  uuid primary key default gen_random_uuid(),
  order_id            uuid not null references public.orders (id) on delete restrict,
  customer_id         uuid not null references auth.users (id) on delete restrict,
  provider            text not null default 'razorpay' check (provider = 'razorpay'),
  provider_receipt    text not null check (provider_receipt ~ '^ddpay_[0-9a-f]{32}$'),
  provider_order_id   text check (provider_order_id is null
                                 or provider_order_id ~ '^order_[A-Za-z0-9]{6,64}$'),
  provider_payment_id text check (provider_payment_id is null
                                 or provider_payment_id ~ '^pay_[A-Za-z0-9]{6,64}$'),
  amount_paise        integer not null check (amount_paise between 100 and 2147483647),
  currency            text not null default 'INR' check (currency = 'INR'),
  status              public.payment_attempt_status not null default 'CREATED',
  idempotency_key     uuid not null,
  signature_verified  boolean not null default false,
  failure_code        text check (failure_code is null or failure_code ~ '^[A-Z0-9_]{3,64}$'),
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  verified_at         timestamptz,
  constraint payment_attempts_provider_receipt_key unique (provider_receipt),
  constraint payment_attempts_provider_payment_key unique (provider_payment_id),
  constraint payment_attempts_captured_verified_chk
    check (status not in ('CAPTURED', 'REFUND_PENDING', 'REFUNDED') or signature_verified),
  constraint payment_attempts_captured_payment_id_chk
    check (status not in ('CAPTURED', 'REFUND_PENDING')
           or (provider_payment_id is not null and length(provider_payment_id) > 0))
);

create unique index payment_attempts_one_captured_idx
  on public.payment_attempts (order_id) where status = 'CAPTURED';
create unique index payment_attempts_one_refund_pending_idx
  on public.payment_attempts (order_id) where status = 'REFUND_PENDING';

create table public.payment_webhook_events (
  id                  uuid primary key default gen_random_uuid(),
  provider            text not null default 'razorpay' check (provider = 'razorpay'),
  provider_event_id   text not null check (provider_event_id ~ '^[A-Za-z0-9_-]{6,128}$'),
  event_type          text not null,
  provider_order_id   text,
  provider_payment_id text,
  amount_paise        integer check (amount_paise is null or amount_paise > 0),
  currency            text check (currency is null or currency = 'INR'),
  payload_sha256      text not null check (payload_sha256 ~ '^[0-9a-f]{64}$'),
  processing_status   text not null default 'RECEIVED'
                        check (processing_status in ('RECEIVED', 'PROCESSED', 'IGNORED', 'FAILED')),
  attempt_id          uuid references public.payment_attempts (id) on delete restrict,
  error_code          text check (error_code is null or error_code ~ '^[A-Z0-9_]{3,64}$'),
  received_at         timestamptz not null default now(),
  processed_at        timestamptz,
  constraint payment_webhook_events_event_key unique (provider_event_id)
);

create or replace function public.set_updated_at()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create trigger payment_attempts_set_updated_at
  before update on public.payment_attempts
  for each row execute function public.set_updated_at();

create or replace function public.orders_guard_transition()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if old.status = new.status then
    return new;
  end if;
  if old.status in ('DELIVERED', 'CANCELLED') then
    raise exception using errcode = 'P0001', message = 'ORDER_TRANSITION_INVALID',
      detail = pg_catalog.json_build_object('guard', 'orders_guard_transition')::text;
  end if;
  return new;
end;
$$;

create trigger orders_guard_transition
  before update of status on public.orders
  for each row execute function public.orders_guard_transition();

create or replace function public.payment_refund_on_cancel()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_captured integer;
begin
  if new.status = 'CANCELLED' and old.status is distinct from 'CANCELLED' then
    select count(*) into v_captured
      from public.payment_attempts pa
     where pa.order_id = new.id and pa.status = 'CAPTURED';
    if v_captured > 1 then
      raise exception using errcode = 'P0001', message = 'PAYMENT_STATE_AMBIGUOUS';
    end if;
    if v_captured = 1 then
      update public.payment_attempts pa
         set status = 'REFUND_PENDING'
       where pa.order_id = new.id and pa.status = 'CAPTURED';
    end if;
  end if;
  return null;
end;
$$;

create trigger orders_payment_refund_on_cancel
  after update of status on public.orders
  for each row execute function public.payment_refund_on_cancel();

-- Same lock order as the deployed transition path: orders, then payment_attempts.
create or replace function public.transition_order_status(
  p_order_id uuid,
  p_status public.order_status
) returns public.order_status language plpgsql security definer set search_path = '' as $$
declare v_status public.order_status;
begin
  select o.status into v_status from public.orders o where o.id = p_order_id for update;
  if v_status is null then
    raise exception using errcode = 'P0001', message = 'ORDER_NOT_FOUND';
  end if;
  update public.orders set status = p_status where id = p_order_id;
  return p_status;
end;
$$;

create role anon nologin;
create role authenticated nologin;
create role service_role nologin;
grant usage on schema public to anon, authenticated, service_role;
grant usage on schema auth to anon, authenticated, service_role;
