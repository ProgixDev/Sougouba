-- A cancelled order is neither offered to a courier nor taken by one (found 2026-11-29).
--
-- Two holes, both a matter of timing:
--
-- * **Offering.** Each tick the server lists the orders waiting for a courier
--   (`dispatch_waiting_orders`), picks a courier for each, then inserts the
--   offer. Nothing between the list and the insert looked at the order again:
--   one cancelled in that moment — by the customer, the shop, or the timer that
--   cancels an order nobody takes — was offered all the same. Cancelling
--   expires an order's offers, but this one did not exist yet.
-- * **Accepting.** `dispatch_accept` inserted the delivery and marked the offer
--   accepted without looking at either: the order could have been cancelled,
--   and the offer expired, since the courier's screen last heard of them. The
--   courier was then carrying an order that no longer existed, refunded, with a
--   shop that had stopped preparing it.
--
-- Both now take the same lock on the order's row that a cancellation takes
-- (`for share` against its `update`), and decide with the row as it stands once
-- they hold it. So an offer or an acceptance and a cancellation of the same
-- order happen one after the other, whichever order that is:
--   - the cancellation first: the offer is not made, the acceptance is refused;
--   - the offer or the acceptance first: the cancellation then finds it and
--     undoes it, as it always did (`private.order_cancel_apply`).
--
-- `dispatch_accept` keeps its signature: the server deployed before this
-- migration calls it as it did, and gets the refusals as errors it reports
-- rather than as a delivery on a dead order.

-- ── offering ────────────────────────────────────────────────────────────────

/*
 * Offer this order to this courier, if it is still waiting for one. Returns the
 * offer's id, or null when no offer was made: the order is no longer `ready`,
 * somebody is already carrying it, or this courier was already offered it (two
 * ticks overlapping — the unique index on the pair).
 *
 * Null is not an error. The caller made its plan from a list a moment old;
 * this is where the plan meets the order as it is now.
 */
create function public.dispatch_offer(
  p_order_id uuid,
  p_courier_id uuid,
  p_vendor_id uuid,
  p_expires_at timestamptz,
  p_distance_to_pickup_km numeric,
  p_distance_to_dropoff_km numeric,
  p_estimated_earnings_cad numeric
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
    distance_to_pickup_km, distance_to_dropoff_km, estimated_earnings_cad
  ) values (
    p_order_id, p_courier_id, p_vendor_id, p_expires_at,
    p_distance_to_pickup_km, p_distance_to_dropoff_km, p_estimated_earnings_cad
  )
  on conflict do nothing
  returning id into v_id;

  return v_id;
end;
$function$;
--> statement-breakpoint

revoke execute on function public.dispatch_offer(uuid, uuid, uuid, timestamptz, numeric, numeric, numeric) from public, anon, authenticated;
--> statement-breakpoint
grant execute on function public.dispatch_offer(uuid, uuid, uuid, timestamptz, numeric, numeric, numeric) to service_role;
--> statement-breakpoint

-- ── accepting ───────────────────────────────────────────────────────────────

/*
 * A courier takes the run — as before, with two things checked first, under
 * the order's lock:
 *
 *   SGB15  the order is no longer waiting for a courier (cancelled, usually);
 *   SGB16  the offer is not this courier's live offer on this order any more:
 *          answered, expired, or never theirs.
 *
 * Then the claim, unchanged: the delivery's primary key is the order, so of two
 * couriers only one inserts (SGB07 for the other). A refusal raises, which
 * undoes the mark on the offer with everything else.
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
     and expires_at > now();

  if not found then
    raise exception using errcode = 'SGB16', message = 'This offer is no longer available';
  end if;

  insert into public.order_deliveries (
    order_id, courier_id, accepted_at, pickup_eta_min, dropoff_eta_min,
    distance_km, pin, tip_cad, earnings_cad
  ) values (
    p_order_id, p_courier_id, now(), p_pickup_eta_min, p_dropoff_eta_min,
    p_distance_km, p_pin, 0, p_earnings_cad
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
