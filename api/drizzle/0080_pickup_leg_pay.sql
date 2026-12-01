-- The courier is paid for the leg to the shop too (asked 2026-12-01).
--
-- A run paid the road from the shop to the shopper and nothing for getting to
-- the shop: a courier 3 km from a shop 5 km from its customer drove 8 km and
-- was paid for 5. The big platforms pay the whole trip from where the courier
-- is when the run is offered, and charge the shopper for the shop-to-door part
-- only — the rest is theirs to carry.
--
-- So an offer now states, and a run pays, the leg to the shop on top of the
-- fare kept on the order: its road kilometres and its minutes at the fare's own
-- rates, without the flat part. Sougouba pays it, never the shopper — nobody
-- knows who will carry an order, or from where, when it is paid for. It is
-- therefore paid only while the delivery fee is by bands: when the shopper
-- pays the courier's fare, the two amounts are equal by rule, and this leg can
-- be in neither (`pickupLegPaid`, `api/src/orders/pricing.ts`).
--
-- The amount is worked out once, when the run is offered, from the road the
-- courier then has to the shop — and kept: on the offer, then on the delivery
-- when the courier accepts, then in what the run pays at the door. A courier
-- is paid what they were offered.
--
-- Apply before the server that reads these columns is deployed. The server
-- deployed before it keeps working: `dispatch_offer`'s new argument has a
-- default, `dispatch_accept` keeps its signature.

alter table public.dispatch_offers
  add column pickup_pay_cad numeric(10,2) not null default 0 check (pickup_pay_cad >= 0);
--> statement-breakpoint

comment on column public.dispatch_offers.pickup_pay_cad is
  'What the leg to the shop pays, included in estimated_earnings_cad. 0 when that leg is not paid.';
--> statement-breakpoint

alter table public.order_deliveries
  add column pickup_distance_km numeric(6,2) check (pickup_distance_km >= 0),
  add column pickup_pay_cad numeric(10,2) not null default 0 check (pickup_pay_cad >= 0);
--> statement-breakpoint

comment on column public.order_deliveries.pickup_distance_km is
  'Road kilometres from the courier to the shop when the run was offered. Null on a run taken before migration 0080.';
--> statement-breakpoint

comment on column public.order_deliveries.pickup_pay_cad is
  'What the leg to the shop pays, included in earnings_cad. 0 when that leg is not paid.';
--> statement-breakpoint

-- ── offering ────────────────────────────────────────────────────────────────

-- One more argument, so the seven-argument function goes: left beside the new
-- one, a call with seven arguments would match both.
drop function public.dispatch_offer(uuid, uuid, uuid, timestamptz, numeric, numeric, numeric);
--> statement-breakpoint

/*
 * Offer this order to this courier, if it is still waiting for one — as
 * migration 0072 left it, with what the leg to the shop pays kept on the offer.
 * `p_estimated_earnings_cad` already includes it.
 */
create function public.dispatch_offer(
  p_order_id uuid,
  p_courier_id uuid,
  p_vendor_id uuid,
  p_expires_at timestamptz,
  p_distance_to_pickup_km numeric,
  p_distance_to_dropoff_km numeric,
  p_estimated_earnings_cad numeric,
  p_pickup_pay_cad numeric default 0
)
returns uuid
language plpgsql
set search_path = ''
as $function$
declare
  v_status public.order_status;
  v_id uuid;
begin
  select o.status into v_status
    from public.orders o
   where o.id = p_order_id
     for share;

  if v_status is distinct from 'ready'::public.order_status then
    return null;
  end if;

  if exists (select 1 from public.order_deliveries d where d.order_id = p_order_id) then
    return null;
  end if;

  insert into public.dispatch_offers (
    order_id, courier_id, vendor_id, expires_at,
    distance_to_pickup_km, distance_to_dropoff_km, estimated_earnings_cad, pickup_pay_cad
  ) values (
    p_order_id, p_courier_id, p_vendor_id, p_expires_at,
    p_distance_to_pickup_km, p_distance_to_dropoff_km, p_estimated_earnings_cad, coalesce(p_pickup_pay_cad, 0)
  )
  on conflict do nothing
  returning id into v_id;

  return v_id;
end;
$function$;
--> statement-breakpoint

revoke execute on function public.dispatch_offer(uuid, uuid, uuid, timestamptz, numeric, numeric, numeric, numeric) from public, anon, authenticated;
--> statement-breakpoint
grant execute on function public.dispatch_offer(uuid, uuid, uuid, timestamptz, numeric, numeric, numeric, numeric) to service_role;
--> statement-breakpoint

-- ── accepting ───────────────────────────────────────────────────────────────

/*
 * A courier takes the run — as migration 0072 left it, and the delivery keeps
 * the leg to the shop as the offer stated it: its kilometres and what it pays.
 * Read from the offer's own row, under the same statement that accepts it, so
 * the run cannot carry a leg its offer did not promise.
 */
create or replace function public.dispatch_accept(
  p_offer_id uuid,
  p_order_id uuid,
  p_courier_id uuid,
  p_pickup_eta_min integer,
  p_dropoff_eta_min integer,
  p_distance_km numeric,
  p_pin text,
  p_earnings_cad numeric
)
returns uuid
language plpgsql
set search_path = ''
as $function$
declare
  v_status public.order_status;
  v_claimed integer;
  v_pickup_km numeric;
  v_pickup_pay numeric;
begin
  select o.status into v_status
    from public.orders o
   where o.id = p_order_id
     for share;

  if v_status is distinct from 'ready'::public.order_status then
    raise exception using errcode = 'SGB15', message = 'This order is no longer waiting for a courier';
  end if;

  update public.dispatch_offers
     set outcome = 'accepted'
   where id = p_offer_id
     and order_id = p_order_id
     and courier_id = p_courier_id
     and outcome is null
     and expires_at > now()
  returning distance_to_pickup_km, pickup_pay_cad into v_pickup_km, v_pickup_pay;

  if not found then
    raise exception using errcode = 'SGB16', message = 'This offer is no longer available';
  end if;

  insert into public.order_deliveries (
    order_id, courier_id, accepted_at, pickup_eta_min, dropoff_eta_min,
    distance_km, pin, tip_cad, earnings_cad, pickup_distance_km, pickup_pay_cad
  ) values (
    p_order_id, p_courier_id, now(), p_pickup_eta_min, p_dropoff_eta_min,
    p_distance_km, p_pin, 0, p_earnings_cad, v_pickup_km, coalesce(v_pickup_pay, 0)
  )
  on conflict do nothing;

  get diagnostics v_claimed = row_count;
  if v_claimed = 0 then
    raise exception using errcode = 'SGB07', message = 'Another courier has already taken this run';
  end if;

  -- Every other live offer on this order is moot the moment one is accepted.
  -- There should be at most one, but saying so costs a statement and stops a
  -- stale offer sitting on someone's screen.
  update public.dispatch_offers
     set outcome = 'expired'
   where order_id = p_order_id and outcome is null and id <> p_offer_id;

  return p_order_id;
end;
$function$;
--> statement-breakpoint

notify pgrst, 'reload schema';
