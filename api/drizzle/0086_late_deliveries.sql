-- A delivery that does not end is noticed (asked 2026-12-01).
--
-- Three timers watch an order that waits on somebody who may never come: the
-- shop's answer (0055), a courier who accepted and has not come to the shop
-- (0056), a packed order nobody takes (0054). All three stop at the pickup.
-- Once the courier has the order, nothing watched it: a delivery estimated at
-- twelve minutes could say « en livraison » for two hours and nobody — not the
-- courier, not the team — was told.
--
-- The big platforms measure a delivery against the time estimated when it was
-- accepted, and so does this. A delivery is *late* past its estimated arrival
-- at the customer: the pickup, plus the travel time worked out when the
-- courier took the run (`order_deliveries.dropoff_eta_min`). Two delays, both
-- the back office's:
--
--   * `delivery_late_remind_min` past that time, the courier is reminded, once;
--   * `delivery_late_alert_min` past it, the team is told, once — an email, and
--     the order in the back office's list of orders that need someone.
--
-- 0 switches a step off. Nothing is cancelled or refunded by a timer here: the
-- courier is holding the customer's order, and what happens to it is a
-- person's call.
--
-- Each step leaves its stamp on the delivery (`delivery_late_reminded_at`,
-- `delivery_late_alerted_at`). They are what makes a step happen once, and what
-- a courier's file counts: a delivery that reached either step was late.
--
-- An order with an incident open on it is left alone, as a late pickup is
-- (0056): a courier waiting at a door nobody answers, or one who reported a
-- wrong address, is not late — and the incident is already in front of the
-- team.
--
-- Apply before the server that reads these is deployed. The server deployed
-- before it does not know them, and nothing it calls changes.

alter table public.platform_settings
  add column delivery_late_remind_min integer not null default 10
    constraint platform_settings_delivery_late_remind_min_check check (delivery_late_remind_min between 0 and 240),
  add column delivery_late_alert_min integer not null default 20
    constraint platform_settings_delivery_late_alert_min_check check (delivery_late_alert_min between 0 and 1440);
--> statement-breakpoint

-- The team is told after the courier was reminded, not before — unless one of the two is off.
alter table public.platform_settings
  add constraint platform_settings_delivery_late_order_check
    check (delivery_late_remind_min = 0 or delivery_late_alert_min = 0 or delivery_late_alert_min > delivery_late_remind_min);
--> statement-breakpoint

comment on column public.platform_settings.delivery_late_remind_min is
  'Minutes past a delivery''s estimated arrival at the customer before the courier is reminded, once. 0: no reminder.';
--> statement-breakpoint
comment on column public.platform_settings.delivery_late_alert_min is
  'Minutes past a delivery''s estimated arrival at the customer before the team is told, once. 0: no alert.';
--> statement-breakpoint

alter table public.order_deliveries
  add column delivery_late_reminded_at timestamptz,
  add column delivery_late_alerted_at timestamptz;
--> statement-breakpoint

comment on column public.order_deliveries.delivery_late_reminded_at is
  'When the courier was reminded that this delivery was past its estimated arrival. Null: never.';
--> statement-breakpoint
comment on column public.order_deliveries.delivery_late_alerted_at is
  'When the team was told that this delivery was past its estimated arrival. Null: never.';
--> statement-breakpoint

-- The sweep reads the deliveries in progress once a minute: a handful of rows, found without reading every delivery ever made.
create index order_deliveries_in_progress_idx on public.order_deliveries (picked_up_at)
  where picked_up_at is not null and delivered_at is null;
--> statement-breakpoint

/*
 * Deliveries in progress that are past their estimated arrival at the customer
 * by at least `p_min_late_min` minutes — and, when `p_max_late_min` is given,
 * by less than that. Most overdue first.
 *
 * The estimated arrival is the pickup plus the travel time worked out when the
 * courier accepted. `has_open_issue` says an incident is open on the order:
 * the sweep leaves those to a person, and the back office's list says so.
 */
create function public.deliveries_running_late(
  p_min_late_min integer,
  p_max_late_min integer default null
)
returns table (
  order_id uuid,
  courier_id uuid,
  courier_name text,
  vendor_id uuid,
  vendor_name text,
  customer_name text,
  total_cad numeric,
  picked_up_at timestamptz,
  due_at timestamptz,
  late_min integer,
  reminded boolean,
  alerted boolean,
  has_open_issue boolean
)
language sql
stable
set search_path = ''
as $function$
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
         exists (select 1 from public.courier_issues i where i.order_id = o.id and i.status = 'open'::public.courier_issue_status)
    from public.order_deliveries d
    join public.orders o on o.id = d.order_id
    join public.vendors v on v.id = o.vendor_id
    join public.couriers c on c.id = d.courier_id
   cross join lateral (select d.picked_up_at + make_interval(mins => d.dropoff_eta_min) as due) w
   where o.status = 'out_for_delivery'::public.order_status
     and d.picked_up_at is not null
     and d.delivered_at is null
     and w.due <= now() - make_interval(mins => p_min_late_min)
     and (p_max_late_min is null or w.due > now() - make_interval(mins => p_max_late_min))
   order by w.due asc
   limit 200;
$function$;
--> statement-breakpoint

revoke execute on function public.deliveries_running_late(integer, integer) from public, anon, authenticated;
--> statement-breakpoint
grant execute on function public.deliveries_running_late(integer, integer) to service_role;
--> statement-breakpoint

/*
 * `settings_update` is 0085's, plus the two delays: every key it writes is
 * named, so a new setting is a new line here.
 */
create or replace function public.settings_update(p_admin_id uuid, p_patch jsonb, p_changes jsonb)
returns public.platform_settings
language plpgsql
as $function$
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
         customer_absent_wait_min = coalesce((p_patch ->> 'customerAbsentWaitMin')::int, s.customer_absent_wait_min),
         delivery_late_remind_min = coalesce((p_patch ->> 'deliveryLateRemindMin')::int, s.delivery_late_remind_min),
         delivery_late_alert_min = coalesce((p_patch ->> 'deliveryLateAlertMin')::int, s.delivery_late_alert_min),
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
$function$;
--> statement-breakpoint

notify pgrst, 'reload schema';
