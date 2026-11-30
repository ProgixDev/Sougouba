-- The weekly payout's day and hour, set from the back office (2026-11-30).
--
-- The weekly run was a timer written in the code — Friday 03:00, Montréal — and
-- moving it meant a deploy. It is now two settings, `payout_weekday` (0 Sunday
-- … 6 Saturday) and `payout_time` (HH:MM, Montréal time), changed from the back
-- office like the commission.
--
-- The server checks every minute whether the run is due, and claims it by
-- moving `payouts_last_run_at` past the due time — one update, so two servers
-- cannot both run it, and a server that was asleep at the hour runs it when it
-- wakes rather than skipping a week.
--
-- `settings_update` is 0067's, plus those three columns.

alter table public.platform_settings
  add column if not exists payout_weekday smallint not null default 5,
  add column if not exists payout_time text not null default '03:00',
  add column if not exists payouts_last_run_at timestamptz;

alter table public.platform_settings drop constraint if exists platform_settings_payout_weekday_check;
alter table public.platform_settings
  add constraint platform_settings_payout_weekday_check check (payout_weekday between 0 and 6);
alter table public.platform_settings drop constraint if exists platform_settings_payout_time_check;
alter table public.platform_settings
  add constraint platform_settings_payout_time_check check (payout_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$');

-- Counted from today: the run due last Friday is not caught up the day this ships.
update public.platform_settings set payouts_last_run_at = now() where id = 1 and payouts_last_run_at is null;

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
         -- A new day or hour counts from its next occurrence: moving Friday to a
         -- Monday already past would otherwise run the payouts the moment it is saved.
         payouts_last_run_at = case
           when (p_patch ? 'payoutWeekday' and (p_patch ->> 'payoutWeekday')::smallint is distinct from s.payout_weekday)
             or (p_patch ? 'payoutTime' and (p_patch ->> 'payoutTime') is distinct from s.payout_time)
           then now()
           else s.payouts_last_run_at
         end,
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

