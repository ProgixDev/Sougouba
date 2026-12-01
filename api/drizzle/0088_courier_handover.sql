-- A courier who breaks down with the order (asked 2026-12-01).
--
-- A courier can hand a run back before the pickup (0054). After it there was
-- only the incident report: with a flat tyre three kilometres from the
-- customer, the order waited on a person, and the only thing that person could
-- do was cancel it. The goods are groceries, not a hot meal: another courier
-- can come and take them.
--
-- 1. THE COURIER SAYS SO. `delivery_request_handover` records that the courier
--    carrying an order cannot go on — why, and where they are
--    (`order_deliveries.handover_*`). The run stays theirs: nothing moves until
--    a person decides. It is listed with the late deliveries at once.
--
-- 2. THE BACK OFFICE SENDS ANOTHER COURIER. `admin_delivery_handover` ends the
--    first courier's run — recorded in `delivery_releases` as `breakdown`, with
--    what it pays for the distance done (`pay_cad`, `done_km`) — and puts the
--    order back to `ready`, marked as handed over (`orders.handover_*`): where
--    the goods are, who has them, and the road from there to the customer.
--    Dispatch then offers it as any waiting order, with that place as its
--    pickup. The first courier is never offered it again: their accepted offer
--    is on file.
--
-- 3. THE FIRST COURIER IS PAID FOR THE DISTANCE DONE. A run that is not
--    delivered paid nothing, and every figure of a courier's pay read
--    `order_deliveries` alone. They now read `private.courier_unpaid_work()` —
--    delivered runs and interrupted ones — and `payout_stamp_paid` marks both
--    as paid in one write.
--
-- 4. AN ORDER IN THE STREET IS NOT AN ORDER AT THE SHOP. If it is cancelled
--    while it waits for its second courier — by the back office, or by the
--    timer when nobody takes it — the stock is not put back, and when the
--    timer did it the shop keeps its sale (0087): it handed the order over.
--    « Courier at fault » then falls on the one who has the goods.
--
-- Everything is additive for the server deployed before it: the two lists
-- gain columns it does not read, and no order is handed over until the new
-- server offers the button. Apply before that server is deployed.

alter table public.order_deliveries
  add column handover_requested_at timestamptz,
  add column handover_reason text,
  add column handover_note text,
  add column handover_lat double precision,
  add column handover_lng double precision,
  add constraint order_deliveries_handover_reason_check
    check (handover_reason is null or handover_reason in ('breakdown', 'accident', 'other')),
  add constraint order_deliveries_handover_note_check
    check (handover_note is null or char_length(handover_note) <= 500);
--> statement-breakpoint

comment on column public.order_deliveries.handover_requested_at is
  'When the courier carrying the order said they could not go on. Null: they have not. The run stays theirs until the back office decides.';
--> statement-breakpoint

alter table public.orders
  add column handover_at timestamptz,
  add column handover_courier_id uuid references public.couriers(id) on delete set null,
  add column handover_lat double precision,
  add column handover_lng double precision,
  add column handover_distance_km numeric(8, 2),
  add column handover_duration_min integer;
--> statement-breakpoint

comment on column public.orders.handover_at is
  'Set when the back office sent another courier after a breakdown: the goods have left the shop and are with handover_courier_id at (handover_lat, handover_lng). While the order is `ready` again, that place is its pickup.';
--> statement-breakpoint

alter table public.delivery_releases
  add column pay_cad numeric(10, 2) not null default 0,
  add column done_km numeric(8, 2),
  add column paid_out_at timestamptz,
  add column stripe_transfer_id text,
  add constraint delivery_releases_pay_cad_check check (pay_cad >= 0);
--> statement-breakpoint

comment on column public.delivery_releases.pay_cad is
  'What this ended run pays its courier: the distance done before a breakdown (reason `breakdown`). 0 for every other release.';
--> statement-breakpoint

alter table public.delivery_releases drop constraint delivery_releases_reason_check;
--> statement-breakpoint
alter table public.delivery_releases
  add constraint delivery_releases_reason_check check (
    reason = any (array['vehicle_problem', 'too_far', 'shop_delay', 'personal', 'other', 'order_cancelled', 'no_show', 'not_delivered', 'breakdown'])
  );
--> statement-breakpoint

-- Unpaid interrupted runs, for the payout run's reads.
create index delivery_releases_unpaid_idx on public.delivery_releases (courier_id) where pay_cad > 0 and paid_out_at is null;
--> statement-breakpoint
-- The order a courier still holds for another to collect.
create index orders_handover_courier_idx on public.orders (handover_courier_id) where handover_at is not null;
--> statement-breakpoint

-- ── the courier says they cannot go on ──────────────────────────────────────

/*
 * Only the courier carrying the order, and only once it is picked up: before
 * that the run is simply handed back (`delivery_release`). The position is the
 * phone's, or — when it sent none — the last one it reported on this run.
 *
 * SGB05: no such run for this courier. SGB06: not picked up, or delivered.
 * SGB18: already said.
 */
create function public.delivery_request_handover(
  p_order_id uuid,
  p_courier_id uuid,
  p_reason text,
  p_note text default null,
  p_lat double precision default null,
  p_lng double precision default null
)
returns jsonb
language plpgsql
set search_path = ''
as $function$
declare
  v_run public.order_deliveries;
  v_status public.order_status;
  v_lat double precision := p_lat;
  v_lng double precision := p_lng;
  v_now timestamptz := now();
begin
  select d.* into v_run
    from public.order_deliveries d
   where d.order_id = p_order_id and d.courier_id = p_courier_id
     for update;
  if v_run.order_id is null then
    raise exception using errcode = 'SGB05', message = 'No such run for this courier';
  end if;

  select o.status into v_status from public.orders o where o.id = p_order_id;
  if v_run.picked_up_at is null or v_run.delivered_at is not null or v_status is distinct from 'out_for_delivery'::public.order_status then
    raise exception using errcode = 'SGB06', message = 'This order is not being carried';
  end if;
  if v_run.handover_requested_at is not null then
    raise exception using errcode = 'SGB18', message = 'Already reported';
  end if;

  if v_lat is null or v_lng is null then
    select l.lat, l.lng into v_lat, v_lng
      from public.courier_locations l
     where l.courier_id = p_courier_id and l.order_id = p_order_id
     order by l.recorded_at desc
     limit 1;
  end if;

  update public.order_deliveries
     set handover_requested_at = v_now,
         handover_reason = p_reason,
         handover_note = nullif(btrim(p_note), ''),
         handover_lat = v_lat,
         handover_lng = v_lng
   where order_id = p_order_id;

  return jsonb_build_object('requestedAt', v_now, 'lat', v_lat, 'lng', v_lng);
end;
$function$;
--> statement-breakpoint

revoke execute on function public.delivery_request_handover(uuid, uuid, text, text, double precision, double precision) from public, anon, authenticated;
--> statement-breakpoint
grant execute on function public.delivery_request_handover(uuid, uuid, text, text, double precision, double precision) to service_role;
--> statement-breakpoint

-- ── the back office sends another courier ───────────────────────────────────

/*
 * Ends the run of the courier who has the order and puts the order back in
 * front of the others, to be collected at (p_lat, p_lng). The figures are the
 * server's: the road from that place to the customer, the kilometres done
 * from the shop, and what they pay.
 *
 * With or without the courier having asked: a courier who phones in is helped
 * the same way. SGB04: the order is not on the road any more — delivered,
 * cancelled, or handed over by someone else in the meantime.
 */
create function public.admin_delivery_handover(
  p_admin_id uuid,
  p_order_id uuid,
  p_lat double precision,
  p_lng double precision,
  p_distance_km numeric,
  p_duration_min integer,
  p_done_km numeric,
  p_pay_cad numeric
)
returns jsonb
language plpgsql
set search_path = ''
as $function$
declare
  v_order public.orders;
  v_run public.order_deliveries;
  v_now timestamptz := now();
  v_pay numeric := greatest(coalesce(p_pay_cad, 0), 0);
begin
  select * into v_order from public.orders where id = p_order_id for update;
  if v_order.id is null or v_order.status is distinct from 'out_for_delivery'::public.order_status then
    raise exception using errcode = 'SGB04', message = 'The order status changed while you were acting on it';
  end if;

  delete from public.order_deliveries
   where order_id = p_order_id
     and picked_up_at is not null
     and delivered_at is null
  returning * into v_run;
  if v_run.order_id is null then
    raise exception using errcode = 'SGB04', message = 'The order status changed while you were acting on it';
  end if;

  insert into public.delivery_releases (order_id, courier_id, reason, note, accepted_at, picked_up_at, released_at, pay_cad, done_km)
  values (p_order_id, v_run.courier_id, 'breakdown', v_run.handover_note, v_run.accepted_at, v_run.picked_up_at, v_now, v_pay, p_done_km);

  update public.orders
     set status = 'ready',
         handover_at = v_now,
         handover_courier_id = v_run.courier_id,
         handover_lat = p_lat,
         handover_lng = p_lng,
         handover_distance_km = p_distance_km,
         handover_duration_min = p_duration_min,
         -- The wait for a courier starts again, and so does its alert.
         no_courier_alerted_at = null
   where id = p_order_id;

  insert into public.order_status_history (order_id, status, at) values (p_order_id, 'ready', v_now);

  perform private.admin_audit_write(
    p_admin_id, 'order.handover', 'order'::public.audit_subject, p_order_id, null, v_run.handover_note,
    jsonb_build_object(
      'status', jsonb_build_object('from', 'out_for_delivery', 'to', 'ready'),
      'courierId', jsonb_build_object('from', v_run.courier_id, 'to', null),
      'payCad', jsonb_build_object('from', null, 'to', v_pay)
    )
  );

  return jsonb_build_object(
    'handoverAt', v_now,
    'courierId', v_run.courier_id,
    'reason', v_run.handover_reason,
    'payCad', v_pay,
    'doneKm', p_done_km
  );
end;
$function$;
--> statement-breakpoint

revoke execute on function public.admin_delivery_handover(uuid, uuid, double precision, double precision, numeric, integer, numeric, numeric) from public, anon, authenticated;
--> statement-breakpoint
grant execute on function public.admin_delivery_handover(uuid, uuid, double precision, double precision, numeric, integer, numeric, numeric) to service_role;
--> statement-breakpoint

-- ── dispatch: the pickup of a handed-over order ─────────────────────────────

CREATE OR REPLACE FUNCTION public.dispatch_waiting_orders(p_limit integer DEFAULT 50)
 RETURNS TABLE(order_id uuid, vendor_id uuid, pickup_lat double precision, pickup_lng double precision, dropoff_lat double precision, dropoff_lng double precision)
 LANGUAGE sql
 STABLE
AS $function$
  -- An order handed over after a breakdown (0088) is collected where the
  -- courier who has it stands, not at the shop.
  select o.id, o.vendor_id,
         coalesce(o.handover_lat, v.address_lat)::double precision,
         coalesce(o.handover_lng, v.address_lng)::double precision,
         o.delivery_address_lat, o.delivery_address_lng
    from public.orders o
    join public.vendors v on v.id = o.vendor_id
   -- "Waiting" is `ready` with no delivery row and no *live* offer outstanding.
   -- An order still `preparing` is deliberately not offerable: a courier who
   -- arrives before the food does is a courier standing in a kitchen.
   where o.status = 'ready'
     and not exists (select 1 from public.order_deliveries d where d.order_id = o.id)
     and not exists (select 1 from public.dispatch_offers f where f.order_id = o.id and f.outcome is null)
   -- Oldest first: the order that has waited longest is the one whose shopper
   -- has waited longest.
   order by o.created_at asc
   limit p_limit;
$function$;
--> statement-breakpoint

/*
 * `dispatch_stalled_orders` is 0056's, with one more column — `handover` — so
 * the back office's list says which waiting order is in the street. Its
 * return type changes, so it is dropped and created again.
 */
drop function public.dispatch_stalled_orders(integer, integer);
--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.dispatch_stalled_orders(p_min_waiting_min integer, p_max_waiting_min integer DEFAULT NULL::integer)
 RETURNS TABLE(order_id uuid, vendor_id uuid, vendor_name text, customer_name text, total_cad numeric, waiting_since timestamp with time zone, waiting_min integer, alerted boolean, offers integer, handover boolean)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select o.id,
         o.vendor_id,
         v.name,
         o.customer_name,
         o.total_cad,
         w.since,
         floor(extract(epoch from (now() - w.since)) / 60)::integer,
         (o.no_courier_alerted_at is not null and o.no_courier_alerted_at >= w.since),
         (select count(*)::integer from public.dispatch_offers f where f.order_id = o.id),
         o.handover_at is not null
    from public.orders o
    join public.vendors v on v.id = o.vendor_id
   cross join lateral (
     select greatest(
              coalesce(
                (select max(h.at) from public.order_status_history h where h.order_id = o.id and h.status = 'ready'),
                o.created_at
              ),
              coalesce(
                (select max(r.released_at) from public.delivery_releases r where r.order_id = o.id),
                '-infinity'::timestamptz
              )
            ) as since
   ) w
   where o.status = 'ready'
     and not exists (select 1 from public.order_deliveries d where d.order_id = o.id)
     and w.since <= now() - make_interval(mins => p_min_waiting_min)
     and (p_max_waiting_min is null or w.since > now() - make_interval(mins => p_max_waiting_min))
   order by w.since asc
   limit 200;
$function$;
--> statement-breakpoint

revoke execute on function public.dispatch_stalled_orders(integer, integer) from public, anon, authenticated;
--> statement-breakpoint
grant execute on function public.dispatch_stalled_orders(integer, integer) to service_role;
--> statement-breakpoint

/*
 * `deliveries_running_late` is 0087's, with two more columns —
 * `handover_requested`, `handover_reason` — and one more way in: a delivery
 * whose courier cannot go on is listed however late it is.
 */
drop function public.deliveries_running_late(integer, integer);
--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.deliveries_running_late(p_min_late_min integer, p_max_late_min integer DEFAULT NULL::integer)
 RETURNS TABLE(order_id uuid, courier_id uuid, courier_name text, vendor_id uuid, vendor_name text, customer_name text, total_cad numeric, picked_up_at timestamp with time zone, due_at timestamp with time zone, late_min integer, reminded boolean, alerted boolean, has_open_issue boolean, customer_reported boolean, handover_requested boolean, handover_reason text)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select o.id,
         d.courier_id,
         c.full_name,
         o.vendor_id,
         v.name,
         o.customer_name,
         o.total_cad,
         d.picked_up_at,
         w.due,
         floor(extract(epoch from (now() - w.due)) / 60)::integer,
         d.delivery_late_reminded_at is not null,
         d.delivery_late_alerted_at is not null,
         exists (select 1 from public.courier_issues i where i.order_id = o.id and i.status = 'open'::public.courier_issue_status),
         d.customer_reported_at is not null,
         d.handover_requested_at is not null,
         d.handover_reason
    from public.order_deliveries d
    join public.orders o on o.id = d.order_id
    join public.vendors v on v.id = o.vendor_id
    join public.couriers c on c.id = d.courier_id
   cross join lateral (select d.picked_up_at + make_interval(mins => d.dropoff_eta_min) as due) w
   where o.status = 'out_for_delivery'::public.order_status
     and d.picked_up_at is not null
     and d.delivered_at is null
     -- Late enough to be asked about — or said missing by the customer, or by
     -- the courier who cannot go on: either is enough at any lateness.
     and (w.due <= now() - make_interval(mins => p_min_late_min)
          or d.customer_reported_at is not null
          or d.handover_requested_at is not null)
     and (p_max_late_min is null or w.due > now() - make_interval(mins => p_max_late_min))
   order by w.due asc
   limit 200;
$function$;
--> statement-breakpoint

revoke execute on function public.deliveries_running_late(integer, integer) from public, anon, authenticated;
--> statement-breakpoint
grant execute on function public.deliveries_running_late(integer, integer) to service_role;
--> statement-breakpoint

-- ── cancelling an order that is in the street ───────────────────────────────

/*
 * `order_cancel_apply` is 0087's: an order handed over counts as picked up —
 * its stock is not put back — and the answer says who has the goods (`heldBy`).
 */
CREATE OR REPLACE FUNCTION private.order_cancel_apply(p_order_id uuid, p_from text, p_by text, p_by_id uuid, p_reason text, p_note text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_now       timestamptz := now();
  v_order     public.orders;
  v_delivery  public.order_deliveries;
  v_coupon_id uuid;
  v_picked_up boolean;
begin
  update public.orders
     set status = 'cancelled',
         cancelled_at = v_now,
         cancelled_by = p_by,
         cancelled_by_id = p_by_id,
         cancel_reason = nullif(btrim(p_reason), ''),
         cancel_note = nullif(btrim(p_note), '')
   where id = p_order_id
     and status = p_from::public.order_status
     and status not in ('delivered', 'cancelled')
  returning * into v_order;

  if v_order.id is null then
    raise exception using
      errcode = 'SGB04',
      message = 'The order status changed while you were acting on it';
  end if;

  insert into public.order_status_history (order_id, status, at)
  values (p_order_id, 'cancelled', v_now);

  -- What was ordered goes back on the shelf — unless a courier already left
  -- with it. Goods that walked out of the shop are not in the shop.
  select exists (
    select 1 from public.order_deliveries d
     where d.order_id = p_order_id and d.picked_up_at is not null and d.delivered_at is null
  ) into v_picked_up;
  -- …or it is in the street with a courier who broke down, waiting for another (0088).
  v_picked_up := v_picked_up or v_order.handover_at is not null;

  if not v_picked_up then
    update public.products p
       set stock_qty = p.stock_qty + i.qty,
           updated_at = v_now
      from (
        select product_id, sum(qty)::integer as qty
          from public.order_items
         where order_id = p_order_id
         group by product_id
      ) i
     where p.id = i.product_id;
  end if;

  if coalesce(v_order.points_redeemed, 0) > 0 then
    insert into public.loyalty_transactions (customer_id, points, reason, order_id, expires_at)
    values (v_order.customer_id, v_order.points_redeemed, 'order_refunded', p_order_id, null)
    on conflict do nothing;
  end if;

  for v_coupon_id in
    delete from public.coupon_redemptions where order_id = p_order_id returning coupon_id
  loop
    update public.coupons set used_count = greatest(used_count - 1, 0) where id = v_coupon_id;
  end loop;

  delete from public.order_deliveries
   where order_id = p_order_id
     and delivered_at is null
  returning * into v_delivery;

  if v_delivery.order_id is not null then
    insert into public.delivery_releases (order_id, courier_id, reason, accepted_at, picked_up_at, released_at)
    values (p_order_id, v_delivery.courier_id, 'order_cancelled', v_delivery.accepted_at, v_delivery.picked_up_at, v_now);
  end if;

  update public.dispatch_offers
     set outcome = 'expired'
   where order_id = p_order_id and outcome is null;

  return jsonb_build_object(
    'cancelledAt', v_now,
    'courierId', v_delivery.courier_id,
    'pickedUp', v_picked_up,
    -- Who physically has the goods, when somebody does: the courier carrying
    -- them, or the one who broke down and is waiting to hand them over.
    'heldBy', case
                when v_delivery.picked_up_at is not null then v_delivery.courier_id
                when v_order.handover_at is not null then v_order.handover_courier_id
              end
  );
end;
$function$;
--> statement-breakpoint

/*
 * `order_cancel` — the customer's, the shop's and the timers' — is 0052's,
 * with one rule more: when a timer gives up on an order whose goods had left
 * the shop (nobody took the hand-over), the shop keeps its sale as it does
 * when the back office says so (0087). It handed the order over; that no
 * second courier came is not its doing. The answer carries `shopKeepsCad`.
 */
create or replace function public.order_cancel(
  p_order_id uuid,
  p_from text,
  p_by text,
  p_by_id uuid default null,
  p_reason text default null,
  p_note text default null
)
returns jsonb
language plpgsql
set search_path = ''
as $function$
declare
  v_result jsonb;
  v_kept numeric;
begin
  if p_by not in ('customer', 'merchant', 'system') then
    raise exception using errcode = '22023', message = 'order_cancel: unknown actor';
  end if;
  v_result := private.order_cancel_apply(p_order_id, p_from, p_by, p_by_id, p_reason, p_note);

  if p_by = 'system' and coalesce((v_result ->> 'pickedUp')::boolean, false) then
    update public.order_settlements s
       set sale_kept_at = (v_result ->> 'cancelledAt')::timestamptz
     where s.order_id = p_order_id
       and s.sale_kept_at is null
       and s.payout_id is null
    returning s.share_cad - s.refund_cad into v_kept;
  end if;

  return v_result || jsonb_build_object('shopKeepsCad', v_kept);
end;
$function$;
--> statement-breakpoint

/*
 * `admin_order_cancel` is 0087's: « courier at fault » falls on whoever has
 * the goods — which may be the courier of an interrupted run.
 */
CREATE OR REPLACE FUNCTION public.admin_order_cancel(p_admin_id uuid, p_order_id uuid, p_from text, p_reason text, p_keep_sale boolean DEFAULT false, p_courier_at_fault boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_result jsonb;
  v_picked_up boolean;
  v_courier uuid;
  v_holder uuid;
  v_kept numeric;
  v_at_fault boolean := false;
begin
  v_result := private.order_cancel_apply(p_order_id, p_from, 'admin', p_admin_id, null, p_reason);
  v_picked_up := coalesce((v_result ->> 'pickedUp')::boolean, false);
  v_courier := (v_result ->> 'courierId')::uuid;
  v_holder := (v_result ->> 'heldBy')::uuid;

  if v_picked_up and coalesce(p_keep_sale, false) then
    update public.order_settlements s
       set sale_kept_at = (v_result ->> 'cancelledAt')::timestamptz
     where s.order_id = p_order_id
       and s.sale_kept_at is null
       and s.payout_id is null
    returning s.share_cad - s.refund_cad into v_kept;
  end if;

  -- Held against whoever has the goods — who, since 0088, may be a courier who
  -- said they broke down and never handed the order over: their interrupted
  -- run becomes a non-delivery, and what it was to pay is taken back.
  if v_picked_up and coalesce(p_courier_at_fault, false) and v_holder is not null then
    update public.delivery_releases r
       set reason = 'not_delivered'
     where r.order_id = p_order_id
       and r.courier_id = v_holder
       and r.reason = 'order_cancelled'
       and r.picked_up_at is not null
       and r.released_at = (v_result ->> 'cancelledAt')::timestamptz;
    v_at_fault := found;
    if not v_at_fault then
      update public.delivery_releases r
         set reason = 'not_delivered',
             pay_cad = case when r.paid_out_at is null then 0 else r.pay_cad end
       where r.id = (
         select x.id from public.delivery_releases x
          where x.order_id = p_order_id and x.courier_id = v_holder and x.reason = 'breakdown'
          order by x.released_at desc
          limit 1
       );
      v_at_fault := found;
    end if;
  end if;

  perform private.admin_audit_write(
    p_admin_id, 'order.cancel', 'order'::public.audit_subject, p_order_id, null, p_reason,
    jsonb_build_object(
      'status', jsonb_build_object('from', p_from, 'to', 'cancelled'),
      'courierId', jsonb_build_object('from', v_result -> 'courierId', 'to', null)
    )
    || case when v_kept is null then '{}'::jsonb else jsonb_build_object('shopKeepsCad', jsonb_build_object('from', null, 'to', v_kept)) end
    || case when v_at_fault then jsonb_build_object('courierAtFault', jsonb_build_object('from', null, 'to', true)) else '{}'::jsonb end
  );

  return v_result || jsonb_build_object('shopKeepsCad', v_kept, 'courierAtFault', v_at_fault);
end;
$function$;
--> statement-breakpoint

-- ── a courier's pay, with the interrupted runs ──────────────────────────────

/*
 * Everything a courier has earned and not been paid: delivered runs, and runs
 * interrupted by a breakdown, for the distance done. One definition, read by
 * what the payout run pays and by the back office's figures. The columns keep
 * the names the delivered runs had, so the queries around it read the same.
 */
create function private.courier_unpaid_work()
returns table (courier_id uuid, earnings_cad numeric, delivered_at timestamptz, order_id uuid, kind text)
language sql
stable
set search_path = ''
as $function$
  select d.courier_id, d.earnings_cad, d.delivered_at, d.order_id, 'delivery'::text
    from public.order_deliveries d
   where d.delivered_at is not null and d.paid_out_at is null
  union all
  select r.courier_id, r.pay_cad, r.released_at, r.order_id, 'handover'::text
    from public.delivery_releases r
   where r.pay_cad > 0 and r.paid_out_at is null;
$function$;
--> statement-breakpoint

revoke execute on function private.courier_unpaid_work() from public, anon, authenticated;
--> statement-breakpoint
grant execute on function private.courier_unpaid_work() to service_role;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.payouts_owed()
 RETURNS TABLE(courier_id uuid, pending_cad numeric, run_count integer, account_id text)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select d.courier_id, sum(d.earnings_cad), count(*)::int, max(p.stripe_connect_account_id)
    from private.courier_unpaid_work() d
    left join public.courier_payouts p on p.courier_id = d.courier_id
   group by d.courier_id;
$function$;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.admin_payouts_owed(p_filter text DEFAULT 'all'::text, p_search text DEFAULT NULL::text, p_limit integer DEFAULT 25, p_offset integer DEFAULT 0, p_sort text DEFAULT 'amount'::text, p_dir text DEFAULT 'desc'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare
  v_items jsonb;
  v_total integer;
  v_asc boolean := lower(coalesce(p_dir, 'desc')) = 'asc';
begin
  with owed as (
    select d.courier_id,
           sum(d.earnings_cad)  as pending_cad,
           count(*)::int        as run_count,
           min(d.delivered_at)  as oldest_at
      from private.courier_unpaid_work() d
     group by d.courier_id
  ),
  matched as (
    select o.*, c.full_name, c.photo_url, c.status as courier_status,
           p.stripe_connect_account_id as account_id, p.status as connect_status,
           la.status as last_status, la.reason as last_reason, la.error as last_error, la.created_at as last_at
      from owed o
      join public.couriers c on c.id = o.courier_id
      left join public.courier_payouts p on p.courier_id = o.courier_id
      left join lateral (
        select a.status, a.reason, a.error, a.created_at
          from public.payout_attempts a
         where a.courier_id = o.courier_id
         order by a.created_at desc
         limit 1
      ) la on true
     where (p_search is null or c.full_name ilike p_search)
       and (
         coalesce(p_filter, 'all') = 'all'
         or (p_filter = 'no_account' and p.stripe_connect_account_id is null)
         or (p_filter = 'failed' and la.status = 'failed')
       )
  ),
  ranked as (
    select m.*,
           row_number() over (
             order by
               case when p_sort = 'oldest' and     v_asc then m.oldest_at end asc nulls last,
               case when p_sort = 'oldest' and not v_asc then m.oldest_at end desc nulls last,
               case when p_sort = 'name'   and     v_asc then lower(m.full_name) end asc nulls last,
               case when p_sort = 'name'   and not v_asc then lower(m.full_name) end desc nulls last,
               case when p_sort = 'runs'   and     v_asc then m.run_count end asc nulls last,
               case when p_sort = 'runs'   and not v_asc then m.run_count end desc nulls last,
               case when v_asc then m.pending_cad end asc,
               m.pending_cad desc,
               m.courier_id
           ) as rn
      from matched m
  )
  select
    coalesce(
      (select jsonb_agg(row order by rn)
         from (
           select r.rn,
                  jsonb_build_object(
                    'courierId',     r.courier_id,
                    'courierName',   r.full_name,
                    'photoUrl',      r.photo_url,
                    'courierStatus', r.courier_status,
                    'pendingCad',    r.pending_cad::float8,
                    'runCount',      r.run_count,
                    'oldestAt',      r.oldest_at,
                    'accountId',     r.account_id,
                    'connectStatus', r.connect_status,
                    'lastAttempt',   case when r.last_status is null then null else jsonb_build_object(
                                       'status', r.last_status, 'reason', r.last_reason,
                                       'error', r.last_error, 'at', r.last_at) end
                  ) as row
             from ranked r
            where r.rn > p_offset and r.rn <= p_offset + p_limit
         ) page),
      '[]'::jsonb),
    (select count(*)::int from matched)
  into v_items, v_total;

  return jsonb_build_object('items', v_items, 'total', v_total);
end;
$function$;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.admin_payout_insights()
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  with owed as (
    select d.courier_id, sum(d.earnings_cad) as cad, count(*) as runs, min(d.delivered_at) as oldest_at
      from private.courier_unpaid_work() d
     group by d.courier_id
  ),
  owed_acc as (
    select o.*, p.stripe_connect_account_id as account_id
      from owed o left join public.courier_payouts p on p.courier_id = o.courier_id
  ),
  paid30 as (
    select a.courier_id, a.amount_cad
      from public.payout_attempts a
     where a.status = 'paid' and a.created_at >= now() - interval '30 days'
  ),
  last_run as (
    select * from public.payout_runs order by started_at desc, id desc limit 1
  )
  select jsonb_build_object(
    'owedCad',           coalesce((select sum(cad) from owed_acc), 0)::float8,
    'owedCouriers',      (select count(*) from owed_acc)::int,
    'owedRuns',          coalesce((select sum(runs) from owed_acc), 0)::int,
    'oldestUnpaidAt',    (select min(oldest_at) from owed_acc),
    'noAccountCad',      coalesce((select sum(cad) from owed_acc where account_id is null), 0)::float8,
    'noAccountCouriers', (select count(*) from owed_acc where account_id is null)::int,
    'paid30Cad',         coalesce((select sum(amount_cad) from paid30), 0)::float8,
    'paid30Couriers',    (select count(distinct courier_id) from paid30)::int,
    'failed30',          (select count(*) from public.payout_attempts
                           where status = 'failed' and created_at >= now() - interval '30 days')::int,
    'paidAllTimeCad',    coalesce((select sum(amount_cad) from public.payout_attempts where status = 'paid'), 0)::float8,
    'lastRun',           (select jsonb_build_object(
                            'id', id, 'trigger', trigger, 'status', status, 'startedAt', started_at,
                            'finishedAt', finished_at, 'paidCount', paid_count, 'skippedCount', skipped_count,
                            'failedCount', failed_count, 'paidCad', paid_cad::float8)
                            from last_run)
  );
$function$;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.admin_courier_stats(p_courier_id uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
AS $function$
  -- All the real numbers live on `order_deliveries`, not on the courier row.
  -- `unpaidCad` uses exactly the predicate the partial index
  -- `order_deliveries_unpaid_idx` was built for, so it is index-served.
  select jsonb_build_object(
    'runCount',         count(*)::int,
    'deliveredCount',   (count(*) filter (where delivered_at is not null))::int,
    -- With what interrupted runs paid (0088): the distance done before a breakdown.
    'earningsTotalCad', round(coalesce(sum(earnings_cad) filter (where delivered_at is not null), 0)
                              + (select coalesce(sum(r.pay_cad), 0) from public.delivery_releases r where r.courier_id = p_courier_id), 2)::float8,
    'unpaidCad',        round(coalesce(sum(earnings_cad) filter (where paid_out_at is null and delivered_at is not null), 0)
                              + (select coalesce(sum(r.pay_cad), 0) from public.delivery_releases r
                                  where r.courier_id = p_courier_id and r.paid_out_at is null), 2)::float8,
    'tipsTotalCad',     round(coalesce(sum(tip_cad), 0), 2)::float8,
    'avgDistanceKm',    round(coalesce(avg(distance_km), 0), 2)::float8,
    'lastDeliveredAt',  max(delivered_at),
    'openIssues',       (select count(*) from public.courier_issues ci
                           join public.order_deliveries d2 on d2.order_id = ci.order_id
                          where d2.courier_id = p_courier_id and ci.status = 'open')::int
  )
  from public.order_deliveries where courier_id = p_courier_id;
$function$;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.courier_earnings(p_courier_id uuid, p_since timestamp with time zone)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
AS $function$
  with window_runs as (
    select earnings_cad, tip_cad, distance_km, delivered_at
      from public.order_deliveries
     where courier_id = p_courier_id
       and delivered_at is not null
       and delivered_at >= p_since
    union all
    -- A run interrupted by a breakdown, paid for the distance done (0088): it
    -- counts on the day it stopped, for what it paid and the kilometres ridden.
    select r.pay_cad, 0, coalesce(r.done_km, 0), r.released_at
      from public.delivery_releases r
     where r.courier_id = p_courier_id
       and r.pay_cad > 0
       and r.released_at >= p_since
  )
  select jsonb_build_object(
    'earningsCad', (select coalesce(sum(earnings_cad), 0)::float8 from window_runs),
    'tipsCad',     (select coalesce(sum(tip_cad), 0)::float8      from window_runs),
    'distanceKm',  (select coalesce(sum(distance_km), 0)::float8  from window_runs),
    'runCount',    (select count(*)::int                          from window_runs),
    -- Empty days are filled in by the client, which knows the window it asked
    -- for. Emitting them here would mean generating a date series to ship rows
    -- that are all zero.
    'buckets', coalesce((
      select jsonb_agg(b order by day)
        from (
          select (delivered_at at time zone 'America/Montreal')::date as day,
                 jsonb_build_object(
                   'date',        to_char((delivered_at at time zone 'America/Montreal')::date, 'YYYY-MM-DD'),
                   'earningsCad', coalesce(sum(earnings_cad), 0)::float8,
                   'distanceKm',  coalesce(sum(distance_km), 0)::float8,
                   'runCount',    count(*)::int
                 ) as b
            from window_runs
           group by (delivered_at at time zone 'America/Montreal')::date
        ) buckets), '[]'::jsonb)
  );
$function$;
--> statement-breakpoint

/*
 * Marks as paid everything a transfer covered — delivered runs and interrupted
 * ones — in one write, so neither can be paid twice for the other's failure.
 * Returns how many lines it stamped.
 */
create function public.payout_stamp_paid(p_courier_id uuid, p_paid_at timestamptz, p_transfer_id text)
returns integer
language plpgsql
set search_path = ''
as $function$
declare
  v_runs integer;
  v_interrupted integer;
begin
  update public.order_deliveries
     set paid_out_at = p_paid_at, stripe_transfer_id = p_transfer_id
   where courier_id = p_courier_id
     and delivered_at is not null
     and paid_out_at is null;
  get diagnostics v_runs = row_count;

  update public.delivery_releases
     set paid_out_at = p_paid_at, stripe_transfer_id = p_transfer_id
   where courier_id = p_courier_id
     and pay_cad > 0
     and paid_out_at is null;
  get diagnostics v_interrupted = row_count;

  return v_runs + v_interrupted;
end;
$function$;
--> statement-breakpoint

revoke execute on function public.payout_stamp_paid(uuid, timestamptz, text) from public, anon, authenticated;
--> statement-breakpoint
grant execute on function public.payout_stamp_paid(uuid, timestamptz, text) to service_role;
--> statement-breakpoint

notify pgrst, 'reload schema';
