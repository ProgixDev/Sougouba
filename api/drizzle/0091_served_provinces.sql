-- Where Sougouba delivers, chosen in the back office (asked 2026-12-13, see
-- `served-provinces-plan.md`).
--
-- Until now an address was accepted in four cities only — Montréal,
-- Montréal-Nord, Laval, Longueuil — by a list of postal codes written in the
-- code (`api/src/geo/cities.ts`). Sougouba opens in Québec first and then the
-- rest of Canada, a province at a time, and an administrator must be able to
-- open one without a new version of the app.
--
-- So the rule becomes the province, read from the first letter of the postal
-- code (Canada Post's), against the provinces ticked here. The city is no
-- longer checked against a list: it is what the customer, the shop or the
-- courier wrote.
--
-- What really decides whether an order can be delivered does not change: a
-- shop has to be near the customer, and a courier is only offered a run close
-- to the shop. Opening a province does not create orders where there are no
-- shops.
--
-- Québec at first. Addresses already saved are not touched: the rule is
-- checked when an address is written.
--
-- Apply before the server that reads it is deployed. The server deployed
-- before it does not know the column, and nothing it calls changes.

alter table public.platform_settings
  add column served_provinces text[] not null default '{QC}'
    constraint platform_settings_served_provinces_check check (
      cardinality(served_provinces) >= 1
      and served_provinces <@ array['NL','NS','PE','NB','QC','ON','MB','SK','AB','BC','NT','NU','YT']::text[]
    );
--> statement-breakpoint

comment on column public.platform_settings.served_provinces is
  'Provinces and territories where an address is accepted (Canada Post codes: QC, ON, …), read from the postal code''s first letter. At least one.';
--> statement-breakpoint

/*
 * `settings_update` is 0086's, plus the provinces: every key it writes is
 * listed, so a key it does not know is a key the back office cannot save.
 * Replaced whole, like the delivery fee bands: the provinces are one list.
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
         -- Replaced whole too: the provinces are one list.
         served_provinces = case when p_patch ? 'servedProvinces'
                                 then array(select jsonb_array_elements_text(p_patch -> 'servedProvinces'))
                                 else s.served_provinces end,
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
