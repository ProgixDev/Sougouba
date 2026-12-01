-- A courier who takes an order and disappears (asked 2026-12-01).
--
-- Since 0086 a delivery that does not end is noticed, and the back office can
-- cancel the order: the customer is refunded in full. Three things were still
-- wrong with that, and the big platforms get all three right.
--
-- 1. THE SHOP LOST ITS SALE. A shop is paid for delivered orders only, so one
--    that prepared the order and handed it to the courier was paid nothing
--    when the courier never arrived. A delivery problem is the platform's to
--    bear, not the shop's. `order_settlements.sale_kept_at` says the shop
--    keeps the sale although the order was cancelled: it is then owed, claimed
--    and shown on its statement as any order it earned, at the moment it was
--    kept. The customer's refund comes out of the platform.
--    And its stock is no longer put back: `order_cancel_apply` restored the
--    shelf on every cancellation, including for goods a courier had already
--    left with.
--
-- 2. THE CUSTOMER COULD NOT SAY SO. A dispute opens on a delivered order; one
--    still « en livraison » two hours on offered nothing. The customer can now
--    say the order has not arrived (`order_deliveries.customer_reported_at`):
--    the team is told at once, and the order is in the back office's list of
--    late deliveries whatever its lateness.
--
-- 3. NOTHING SAID IT OF THE COURIER. The run was recorded as released because
--    the order was cancelled — the same as an order cancelled under a courier
--    who did nothing wrong. A cancellation where the courier is at fault is
--    now its own reason, `not_delivered`, which a courier's file counts.
--
-- `admin_order_cancel` takes the two decisions (`p_keep_sale`,
-- `p_courier_at_fault`), both off unless said — the server deployed before this
-- calls it as before and nothing changes for it. Both only mean something for
-- an order the courier had picked up.
--
-- Apply before the server that reads these is deployed.

alter table public.order_settlements
  add column sale_kept_at timestamptz;
--> statement-breakpoint

comment on column public.order_settlements.sale_kept_at is
  'Set when the order was cancelled after the courier picked it up and the shop keeps the sale: the shop is owed its share as for a delivered order, from this moment. Null otherwise.';
--> statement-breakpoint

alter table public.order_deliveries
  add column customer_reported_at timestamptz;
--> statement-breakpoint

comment on column public.order_deliveries.customer_reported_at is
  'When the customer said the order had not arrived, while it was in delivery. Null: they have not.';
--> statement-breakpoint

alter table public.delivery_releases drop constraint delivery_releases_reason_check;
--> statement-breakpoint
alter table public.delivery_releases
  add constraint delivery_releases_reason_check check (
    reason = any (array['vehicle_problem', 'too_far', 'shop_delay', 'personal', 'other', 'order_cancelled', 'no_show', 'not_delivered'])
  );
--> statement-breakpoint

-- ── cancelling an order ─────────────────────────────────────────────────────

/*
 * `order_cancel_apply` is 0052's, with one difference: the stock goes back on
 * the shelf only when the order had not been picked up.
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
    'pickedUp', v_delivery.picked_up_at is not null
  );
end;
$function$;
--> statement-breakpoint

/*
 * The back office cancels an order, and says two things about one a courier
 * had picked up:
 *
 *   p_keep_sale        the shop keeps the sale (it handed the order over);
 *   p_courier_at_fault the courier had it and did not deliver it.
 *
 * Both are ignored for an order nobody had picked up: there is no sale to keep
 * and nothing a courier failed to do. Dropped and created again, so there is
 * one function of this name: the two new arguments have defaults, and a
 * second overload would make every call ambiguous to PostgREST.
 *
 * Returns what `order_cancel_apply` does, plus `shopKeepsCad` (null when the
 * sale is not kept) and `courierAtFault`.
 */
drop function public.admin_order_cancel(uuid, uuid, text, text);
--> statement-breakpoint

create function public.admin_order_cancel(
  p_admin_id uuid,
  p_order_id uuid,
  p_from text,
  p_reason text,
  p_keep_sale boolean default false,
  p_courier_at_fault boolean default false
)
returns jsonb
language plpgsql
set search_path = ''
as $function$
declare
  v_result jsonb;
  v_picked_up boolean;
  v_courier uuid;
  v_kept numeric;
  v_at_fault boolean := false;
begin
  v_result := private.order_cancel_apply(p_order_id, p_from, 'admin', p_admin_id, null, p_reason);
  v_picked_up := coalesce((v_result ->> 'pickedUp')::boolean, false);
  v_courier := (v_result ->> 'courierId')::uuid;

  if v_picked_up and coalesce(p_keep_sale, false) then
    update public.order_settlements s
       set sale_kept_at = (v_result ->> 'cancelledAt')::timestamptz
     where s.order_id = p_order_id
       and s.sale_kept_at is null
       and s.payout_id is null
    returning s.share_cad - s.refund_cad into v_kept;
  end if;

  if v_picked_up and coalesce(p_courier_at_fault, false) and v_courier is not null then
    update public.delivery_releases r
       set reason = 'not_delivered'
     where r.order_id = p_order_id
       and r.courier_id = v_courier
       and r.reason = 'order_cancelled'
       and r.released_at = (v_result ->> 'cancelledAt')::timestamptz;
    v_at_fault := found;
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

revoke execute on function public.admin_order_cancel(uuid, uuid, text, text, boolean, boolean) from public, anon, authenticated;
--> statement-breakpoint
grant execute on function public.admin_order_cancel(uuid, uuid, text, text, boolean, boolean) to service_role;
--> statement-breakpoint

-- ── what a shop is owed ─────────────────────────────────────────────────────

/*
 * The three places that decide what a shop earned — what it is owed, what a
 * payment claims, and its account as a statement reads it — each took
 * « delivered » as the test. Each now also takes a sale that was kept, at the
 * moment it was kept. Nothing else in them changes.
 */
CREATE OR REPLACE FUNCTION public.merchant_payouts_owed(p_from timestamp with time zone, p_vendor_id uuid DEFAULT NULL::uuid)
 RETURNS TABLE(vendor_id uuid, vendor_name text, pending_cad numeric, order_count integer, adjustments_cad numeric, oldest_at timestamp with time zone, account_id text)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  with due as (
    select s.vendor_id,
           sum(s.share_cad - s.refund_cad) as total,
           count(*)::int                   as orders,
           min(coalesce(s.sale_kept_at, d.at)) as oldest_at
      from public.order_settlements s
      join public.orders o on o.id = s.order_id
      join lateral (
        select min(h.at) as at from public.order_status_history h where h.order_id = o.id and h.status = 'delivered'
      ) d on true
     where s.payout_id is null
       -- Delivered — or cancelled after the courier left with it, the sale kept (0087).
       and ((o.status = 'delivered' and d.at >= p_from) or s.sale_kept_at >= p_from)
       and (p_vendor_id is null or s.vendor_id = p_vendor_id)
     group by s.vendor_id
  ),
  adjusted as (
    select a.vendor_id, sum(a.amount_cad) as total
      from public.merchant_adjustments a
     where a.payout_id is null
       and (p_vendor_id is null or a.vendor_id = p_vendor_id)
     group by a.vendor_id
  )
  select v.id, v.name,
         coalesce(d.total, 0) + coalesce(a.total, 0),
         coalesce(d.orders, 0),
         coalesce(a.total, 0),
         d.oldest_at,
         m.stripe_connect_account_id
    from public.vendors v
    left join due d on d.vendor_id = v.id
    left join adjusted a on a.vendor_id = v.id
    left join public.merchant_subscriptions m on m.vendor_id = v.id
   where (d.vendor_id is not null or a.vendor_id is not null)
     and (p_vendor_id is null or v.id = p_vendor_id)
   order by 3 desc, v.id;
$function$;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.merchant_payout_claim(p_vendor_id uuid, p_from timestamp with time zone, p_trigger text, p_actor_id uuid DEFAULT NULL::uuid)
 RETURNS TABLE(payout_id uuid, amount_cad numeric, order_count integer, resumed boolean, claimed_at timestamp with time zone)
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_open public.merchant_payouts;
  v_id uuid;
  v_orders numeric;
  v_count integer;
  v_adjustments numeric;
begin
  perform 1 from public.vendors v where v.id = p_vendor_id for update;
  if not found then
    raise exception 'Shop not found' using errcode = 'SGB05';
  end if;

  select * into v_open from public.merchant_payouts p where p.vendor_id = p_vendor_id and p.status = 'pending';
  if found then
    return query select v_open.id, v_open.amount_cad, v_open.order_count, true, v_open.created_at;
    return;
  end if;

  -- The payout first, so the orders have something to point at; its amount is
  -- whatever ends up stamped, read back rather than computed beforehand.
  insert into public.merchant_payouts (vendor_id, trigger, actor_id)
  values (p_vendor_id, p_trigger, p_actor_id)
  returning id into v_id;

  update public.order_settlements s
     set payout_id = v_id
    from public.orders o
   where o.id = s.order_id
     and s.vendor_id = p_vendor_id
     and s.payout_id is null
     -- Delivered — or cancelled after the courier left with it, the sale kept (0087).
     and (
       (o.status = 'delivered' and exists (
         select 1 from public.order_status_history h
          where h.order_id = o.id and h.status = 'delivered' and h.at >= p_from
       ))
       or s.sale_kept_at >= p_from
     );

  update public.merchant_adjustments a
     set payout_id = v_id
   where a.vendor_id = p_vendor_id and a.payout_id is null;

  select coalesce(sum(s.share_cad - s.refund_cad), 0), count(*)::int
    into v_orders, v_count
    from public.order_settlements s where s.payout_id = v_id;
  select coalesce(sum(a.amount_cad), 0) into v_adjustments
    from public.merchant_adjustments a where a.payout_id = v_id;

  if v_orders + v_adjustments <= 0 then
    -- Nothing to pay: put everything back exactly as it was.
    update public.order_settlements s set payout_id = null where s.payout_id = v_id;
    update public.merchant_adjustments a set payout_id = null where a.payout_id = v_id;
    delete from public.merchant_payouts p where p.id = v_id;
    return;
  end if;

  update public.merchant_payouts p
     set amount_cad = v_orders + v_adjustments, order_count = v_count, adjustments_cad = v_adjustments
   where p.id = v_id;

  -- A payment started by a person, not by the Friday run, is on the audit log
  -- with the claim it belongs to — same transaction, so there is never one
  -- without the other.
  if p_actor_id is not null then
    perform private.admin_audit_write(
      p_actor_id, 'payout.pay_merchant', 'payout'::public.audit_subject, v_id,
      (select v.name from public.vendors v where v.id = p_vendor_id), null,
      jsonb_build_object('amountCad', jsonb_build_object('from', null, 'to', v_orders + v_adjustments))
    );
  end if;

  return query select v_id, v_orders + v_adjustments, v_count, false, now();
end;
$function$;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.merchant_ledger(p_vendor_id uuid, p_from timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS TABLE(kind text, at timestamp with time zone, ref_id uuid, amount_cad numeric, receipt_number bigint, subtotal_cad numeric, gst_cad numeric, qst_cad numeric, coupon_discount_cad numeric)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  with settled as (
    -- `delivered_at` is when the shop earned the order: its delivery — or, for
    -- one cancelled after the courier left with it, when the sale was kept (0087).
    select s.order_id, s.share_cad, s.refund_cad, coalesce(s.sale_kept_at, d.at) as delivered_at,
           -- The shopper's refund on a kept sale is the platform's to bear: it is not dated here.
           case when s.sale_kept_at is null then o.refunded_at end as refunded_at,
           o.receipt_number, o.subtotal_cad, o.gst_cad, o.qst_cad, o.coupon_discount_cad
      from public.order_settlements s
      join public.orders o on o.id = s.order_id
      join lateral (
        select min(h.at) as at from public.order_status_history h where h.order_id = o.id and h.status = 'delivered'
      ) d on true
     where s.vendor_id = p_vendor_id
       and ((o.status = 'delivered' and d.at is not null) or s.sale_kept_at is not null)
       and (p_from is null or coalesce(s.sale_kept_at, d.at) >= p_from or s.payout_id is not null)
  )
  select 'order', t.delivered_at, t.order_id, t.share_cad,
         t.receipt_number::bigint, t.subtotal_cad, t.gst_cad, t.qst_cad, t.coupon_discount_cad
    from settled t
  union all
  select 'refund', greatest(t.delivered_at, coalesce(t.refunded_at, t.delivered_at)), t.order_id, -t.refund_cad,
         t.receipt_number::bigint, null, null, null, null
    from settled t
   where t.refund_cad > 0
  union all
  select 'refund', a.created_at, a.order_id, a.amount_cad,
         o.receipt_number::bigint, null, null, null, null
    from public.merchant_adjustments a
    left join public.orders o on o.id = a.order_id
   where a.vendor_id = p_vendor_id
  union all
  select 'payout', p.paid_at, p.id, -p.amount_cad, null, null, null, null, null
    from public.merchant_payouts p
   where p.vendor_id = p_vendor_id and p.status = 'paid' and p.paid_at is not null;
$function$;
--> statement-breakpoint

-- ── the list of late deliveries, with what the customer said ────────────────

/*
 * `deliveries_running_late` is 0086's, with one more column —
 * `customer_reported` — and one more way in: a delivery the customer has said
 * is missing is listed however late it is. Its return type changes, so it is
 * dropped and created again.
 */
drop function public.deliveries_running_late(integer, integer);
--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.deliveries_running_late(p_min_late_min integer, p_max_late_min integer DEFAULT NULL::integer)
 RETURNS TABLE(order_id uuid, courier_id uuid, courier_name text, vendor_id uuid, vendor_name text, customer_name text, total_cad numeric, picked_up_at timestamp with time zone, due_at timestamp with time zone, late_min integer, reminded boolean, alerted boolean, has_open_issue boolean, customer_reported boolean)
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
         d.customer_reported_at is not null
    from public.order_deliveries d
    join public.orders o on o.id = d.order_id
    join public.vendors v on v.id = o.vendor_id
    join public.couriers c on c.id = d.courier_id
   cross join lateral (select d.picked_up_at + make_interval(mins => d.dropoff_eta_min) as due) w
   where o.status = 'out_for_delivery'::public.order_status
     and d.picked_up_at is not null
     and d.delivered_at is null
     -- Late enough to be asked about — or said missing by the customer, which is enough at any lateness.
     and (w.due <= now() - make_interval(mins => p_min_late_min) or d.customer_reported_at is not null)
     and (p_max_late_min is null or w.due > now() - make_interval(mins => p_max_late_min))
   order by w.due asc
   limit 200;
$function$;
--> statement-breakpoint

revoke execute on function public.deliveries_running_late(integer, integer) from public, anon, authenticated;
--> statement-breakpoint
grant execute on function public.deliveries_running_late(integer, integer) to service_role;
--> statement-breakpoint

notify pgrst, 'reload schema';
