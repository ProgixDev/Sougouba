-- Two ways to price a delivery, and the courier's rates as settings (2026-12-01).
--
-- The shopper's delivery fee is a band of the road distance (0076), and the
-- courier is paid a fare of their own — a flat part and a part per kilometre,
-- written in the code — which the fee never covers: Sougouba pays the gap, and
-- past the last band the fee stops growing while the fare does not.
--
-- The back office can now switch (`delivery_fee_mode`):
--   'bands'        — as before: the fee is the band's, the courier is paid the fare.
--   'courier_fare' — the fee is the courier's fare: the shopper pays what the
--                    courier is paid, on the road kilometres and the minutes of
--                    driving with traffic.
--
-- The fare's three rates become settings in either case (`courier_base_fare_cad`,
-- `courier_per_km_cad`, `courier_per_min_cad`), defaulting to what the code held:
-- 3,50 $, 0,90 $ per km, nothing per minute. Nothing changes price the day this
-- ships.
--
-- `orders.courier_fare_cad` keeps the fare the order was priced with, written
-- by the server with the order's route (0073). The courier is offered and paid
-- that amount, so a rate changed after the order — or a switch of the way of
-- pricing — touches neither what the shopper paid nor what the courier gets.
-- Null on orders placed before this: they are paid on the rates of the day.
--
-- `settings_update` is 0077's, plus those four settings.

alter table public.platform_settings
  add column if not exists delivery_fee_mode text not null default 'bands',
  add column if not exists courier_base_fare_cad numeric(6, 2) not null default 3.50,
  add column if not exists courier_per_km_cad numeric(6, 2) not null default 0.90,
  add column if not exists courier_per_min_cad numeric(6, 2) not null default 0;

alter table public.platform_settings drop constraint if exists platform_settings_delivery_fee_mode_check;
alter table public.platform_settings
  add constraint platform_settings_delivery_fee_mode_check check (delivery_fee_mode in ('bands', 'courier_fare'));
alter table public.platform_settings drop constraint if exists platform_settings_courier_rates_check;
alter table public.platform_settings
  add constraint platform_settings_courier_rates_check
  check (courier_base_fare_cad >= 0 and courier_per_km_cad >= 0 and courier_per_min_cad >= 0);

alter table public.orders
  add column if not exists courier_fare_cad numeric(10, 2);

comment on column public.orders.courier_fare_cad is
  'What the courier is paid for the run before the tip, as priced when the order was placed. Equal to delivery_fee_cad when the fee was the courier''s fare.';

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

