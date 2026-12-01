-- The ceiling on the paid trip to the shop becomes a setting (asked 2026-12-01).
--
-- Since 0080 a courier is paid for the leg to the shop, and since the same day
-- for 5 km of it at most — a figure written in the server. The back office now
-- holds it (`platform_settings.courier_pickup_max_km`, 5 as before): past that
-- many kilometres the leg pays what it pays from there. 0 pays no leg at all.
--
-- A ceiling that can move means "how many kilometres of this leg were paid" can
-- no longer be worked out afterwards from today's figure. So it is kept, the
-- way the leg's pay already is: on the offer, then on the delivery when the
-- courier accepts (`pickup_paid_km`). The courier's earnings screen reads it
-- there.
--
-- `settings_update` is 0078's, plus that one setting. `dispatch_offer` and
-- `dispatch_accept` are 0080's, plus the paid kilometres.
--
-- Apply before the server that reads these columns is deployed. The server
-- deployed before it keeps working: the new argument has a default, and it
-- goes on applying its own 5 km.

alter table public.platform_settings
  add column if not exists courier_pickup_max_km numeric(5, 2) not null default 5;
--> statement-breakpoint

alter table public.platform_settings drop constraint if exists platform_settings_courier_pickup_max_km_check;
--> statement-breakpoint
alter table public.platform_settings
  add constraint platform_settings_courier_pickup_max_km_check check (courier_pickup_max_km >= 0 and courier_pickup_max_km <= 100);
--> statement-breakpoint

comment on column public.platform_settings.courier_pickup_max_km is
  'The most road kilometres of a courier''s trip to the shop that are paid. 0: that trip is not paid.';
--> statement-breakpoint

alter table public.dispatch_offers
  add column if not exists pickup_paid_km numeric(6,2) not null default 0 check (pickup_paid_km >= 0);
--> statement-breakpoint

alter table public.order_deliveries
  add column if not exists pickup_paid_km numeric(6,2) not null default 0 check (pickup_paid_km >= 0);
--> statement-breakpoint

comment on column public.order_deliveries.pickup_paid_km is
  'How many kilometres of the leg to the shop were paid: pickup_distance_km up to the ceiling of the day. 0 when that leg is not paid.';
--> statement-breakpoint

-- Runs taken since 0080, all under the 5 km the server applied.
update public.order_deliveries
   set pickup_paid_km = least(coalesce(pickup_distance_km, 0), 5)
 where pickup_pay_cad > 0;
--> statement-breakpoint
update public.dispatch_offers
   set pickup_paid_km = least(distance_to_pickup_km, 5)
 where pickup_pay_cad > 0;
--> statement-breakpoint

-- ── the setting ─────────────────────────────────────────────────────────────

create or replace function public.settings_update(p_admin_id uuid, p_patch jsonb, p_changes jsonb)
returns public.platform_settings
language plpgsql
as $$
declare
  v_row public.platform_settings;
  v_was_required boolean;
begin
  select s.subscription_required into v_was_required
    from public.platform_settings s
   where s.id = 1
     for update;

  -- Only the keys actually present in the patch are written. `jsonb` distinguishes
  -- an absent key from an explicit null, which a set of nullable arguments could not.
  update public.platform_settings s
     set points_per_cad = coalesce((p_patch ->> 'pointsPerCad')::numeric, s.points_per_cad),
         points_per_cad_redeemed = coalesce((p_patch ->> 'pointsPerCadRedeemed')::numeric, s.points_per_cad_redeemed),
         max_redemption_share = coalesce((p_patch ->> 'maxRedemptionShare')::numeric, s.max_redemption_share),
         points_expiry_months = coalesce((p_patch ->> 'pointsExpiryMonths')::int, s.points_expiry_months),
         referral_reward_points = coalesce((p_patch ->> 'referralRewardPoints')::int, s.referral_reward_points),
         referral_min_first_order_cad = coalesce((p_patch ->> 'referralMinFirstOrderCad')::numeric, s.referral_min_first_order_cad),
         double_points_active = coalesce((p_patch ->> 'doublePointsActive')::boolean, s.double_points_active),
         double_points_starts_at = case when p_patch ? 'doublePointsStartsAt'
                                        then (p_patch ->> 'doublePointsStartsAt')::timestamptz
                                        else s.double_points_starts_at end,
         double_points_ends_at   = case when p_patch ? 'doublePointsEndsAt'
                                        then (p_patch ->> 'doublePointsEndsAt')::timestamptz
                                        else s.double_points_ends_at end,
         commission_rate = coalesce((p_patch ->> 'commissionRate')::numeric, s.commission_rate),
         monthly_subscription_cad = coalesce((p_patch ->> 'monthlySubscriptionCad')::numeric, s.monthly_subscription_cad),
         subscription_required = coalesce((p_patch ->> 'subscriptionRequired')::boolean, s.subscription_required),
         subscription_grace_days = coalesce((p_patch ->> 'subscriptionGraceDays')::int, s.subscription_grace_days),
         subscription_trial_days = coalesce((p_patch ->> 'subscriptionTrialDays')::int, s.subscription_trial_days),
         payout_account_required = coalesce((p_patch ->> 'payoutAccountRequired')::boolean, s.payout_account_required),
         courier_location_retention_days = coalesce((p_patch ->> 'courierLocationRetentionDays')::int, s.courier_location_retention_days),
         delivery_proof_retention_days = coalesce((p_patch ->> 'deliveryProofRetentionDays')::int, s.delivery_proof_retention_days),
         no_courier_alert_min = coalesce((p_patch ->> 'noCourierAlertMin')::int, s.no_courier_alert_min),
         no_courier_cancel_min = coalesce((p_patch ->> 'noCourierCancelMin')::int, s.no_courier_cancel_min),
         shop_confirm_remind_min = coalesce((p_patch ->> 'shopConfirmRemindMin')::int, s.shop_confirm_remind_min),
         shop_confirm_cancel_min = coalesce((p_patch ->> 'shopConfirmCancelMin')::int, s.shop_confirm_cancel_min),
         courier_late_remind_min = coalesce((p_patch ->> 'courierLateRemindMin')::int, s.courier_late_remind_min),
         courier_late_release_min = coalesce((p_patch ->> 'courierLateReleaseMin')::int, s.courier_late_release_min),
         payout_weekday = coalesce((p_patch ->> 'payoutWeekday')::smallint, s.payout_weekday),
         payout_time = coalesce(p_patch ->> 'payoutTime', s.payout_time),
         payout_time_zone = coalesce(p_patch ->> 'payoutTimeZone', s.payout_time_zone),
         -- A new day, hour or time zone counts from its next occurrence: moving
         -- Friday to a Monday already past, or 03:00 to a zone where 03:00 has
         -- already struck, would otherwise run the payouts the moment it is saved.
         payouts_last_run_at = case
           when (p_patch ? 'payoutWeekday' and (p_patch ->> 'payoutWeekday')::smallint is distinct from s.payout_weekday)
             or (p_patch ? 'payoutTime' and (p_patch ->> 'payoutTime') is distinct from s.payout_time)
             or (p_patch ? 'payoutTimeZone' and (p_patch ->> 'payoutTimeZone') is distinct from s.payout_time_zone)
           then now()
           else s.payouts_last_run_at
         end,
         delivery_fee_mode = coalesce(p_patch ->> 'deliveryFeeMode', s.delivery_fee_mode),
         courier_base_fare_cad = coalesce((p_patch ->> 'courierBaseFareCad')::numeric, s.courier_base_fare_cad),
         courier_per_km_cad = coalesce((p_patch ->> 'courierPerKmCad')::numeric, s.courier_per_km_cad),
         courier_per_min_cad = coalesce((p_patch ->> 'courierPerMinCad')::numeric, s.courier_per_min_cad),
         courier_pickup_max_km = coalesce((p_patch ->> 'courierPickupMaxKm')::numeric, s.courier_pickup_max_km),
         -- Replaced whole: the bands are one grid, not fields to merge.
         delivery_fee_tiers = coalesce(p_patch -> 'deliveryFeeTiers', s.delivery_fee_tiers),
         updated_at = now()
   where s.id = 1
  returning * into v_row;

  if v_row.id is null then
    raise exception using errcode = 'SGB05', message = 'Platform settings row is missing';
  end if;

  -- The subscription has just become required: the countdown starts today for
  -- every shop customers can see, and for any still held from the last time.
  if v_row.subscription_required and not coalesce(v_was_required, false) then
    perform private.subscription_grant_free_period(
      array(select v.id from public.vendors v where v.status in ('approved', 'subscription_hold')),
      v_row.subscription_trial_days,
      true
    );
  end if;

  perform private.admin_audit_write(
    p_admin_id, 'settings.update', 'settings'::audit_subject,
    -- No uuid to point at: there is exactly one settings row, by check
    -- constraint. `subject_label` carries what a reader needs instead.
    null, 'Réglages de la plateforme', null, p_changes
  );

  return v_row;
end;
$$;
--> statement-breakpoint

-- ── offering ────────────────────────────────────────────────────────────────

-- One more argument, so the eight-argument function goes: left beside the new
-- one, a call with eight arguments would match both.
drop function public.dispatch_offer(uuid, uuid, uuid, timestamptz, numeric, numeric, numeric, numeric);
--> statement-breakpoint

/*
 * Offer this order to this courier, if it is still waiting for one — as
 * migration 0080 left it, with how many kilometres of the leg to the shop its
 * pay covers.
 */
create function public.dispatch_offer(
  p_order_id uuid,
  p_courier_id uuid,
  p_vendor_id uuid,
  p_expires_at timestamptz,
  p_distance_to_pickup_km numeric,
  p_distance_to_dropoff_km numeric,
  p_estimated_earnings_cad numeric,
  p_pickup_pay_cad numeric default 0,
  p_pickup_paid_km numeric default 0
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
    distance_to_pickup_km, distance_to_dropoff_km, estimated_earnings_cad, pickup_pay_cad, pickup_paid_km
  ) values (
    p_order_id, p_courier_id, p_vendor_id, p_expires_at,
    p_distance_to_pickup_km, p_distance_to_dropoff_km, p_estimated_earnings_cad, coalesce(p_pickup_pay_cad, 0), coalesce(p_pickup_paid_km, 0)
  )
  on conflict do nothing
  returning id into v_id;

  return v_id;
end;
$function$;
--> statement-breakpoint

revoke execute on function public.dispatch_offer(uuid, uuid, uuid, timestamptz, numeric, numeric, numeric, numeric, numeric) from public, anon, authenticated;
--> statement-breakpoint
grant execute on function public.dispatch_offer(uuid, uuid, uuid, timestamptz, numeric, numeric, numeric, numeric, numeric) to service_role;
--> statement-breakpoint

-- ── accepting ───────────────────────────────────────────────────────────────

/*
 * A courier takes the run — as migration 0080 left it, and the delivery keeps
 * the paid kilometres of the leg to the shop with the rest of what the offer
 * stated.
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
  v_pickup_paid_km numeric;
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
  returning distance_to_pickup_km, pickup_pay_cad, pickup_paid_km into v_pickup_km, v_pickup_pay, v_pickup_paid_km;

  if not found then
    raise exception using errcode = 'SGB16', message = 'This offer is no longer available';
  end if;

  insert into public.order_deliveries (
    order_id, courier_id, accepted_at, pickup_eta_min, dropoff_eta_min,
    distance_km, pin, tip_cad, earnings_cad, pickup_distance_km, pickup_pay_cad, pickup_paid_km
  ) values (
    p_order_id, p_courier_id, now(), p_pickup_eta_min, p_dropoff_eta_min,
    p_distance_km, p_pin, 0, p_earnings_cad, v_pickup_km, coalesce(v_pickup_pay, 0), coalesce(v_pickup_paid_km, 0)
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
