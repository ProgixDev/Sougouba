-- A free period before the monthly subscription is asked for (client, 2026-11-29).
--
-- 0062 let an administrator require the subscription to sell. Required from
-- the first day, it asks a shop to pay 70 $ before it has seen one order — on
-- a platform it has no reason to trust yet. So a shop is now given a first
-- stretch of selling for free:
--
-- * A shop gets its free period when it is approved — once: a shop suspended
--   and reinstated keeps the date it had.
-- * A shop already live on the day the subscription becomes required gets it
--   from that day. Switching the rule on therefore takes nobody offline; it
--   starts a countdown every shop is told about.
-- * The period is a date kept on the shop, not a number of days recomputed
--   from a setting: it is a promise made to the merchant, and changing the
--   length in the settings must not move a date a shop was already told.
-- * It ends at midnight, Montréal time, after the last full free day. A shop
--   that is going to be taken offline should not be in the middle of a lunch
--   service when it happens.
--
-- While the period runs the shop sells whatever its subscription; it is
-- reminded twice before the end, and goes offline at the end if it has not
-- subscribed. That rule is in the API (`billing/subscription-standing.ts`),
-- where it has tests. The database holds what the rule reads, and grants the
-- period at the two moments above — inside the same transaction as the
-- approval or the switch, so there is no instant at which a shop is required
-- to be subscribed and has not yet been given its free period.

-- ── what the rule reads ─────────────────────────────────────────────────────

alter table public.platform_settings
  -- 0 gives no free period: a shop must then be subscribed from its approval,
  -- which is how 0062 behaved.
  add column subscription_trial_days integer not null default 30
    constraint platform_settings_subscription_trial_days_check
      check (subscription_trial_days between 0 and 365);
--> statement-breakpoint

comment on column public.platform_settings.subscription_trial_days is
  'Days a shop sells for free before it must be subscribed, counted from its approval. 0 gives none.';
--> statement-breakpoint

alter table public.merchant_subscriptions
  add column free_until timestamptz,
  -- How many of the two reminders this free period has had. Kept so that two
  -- passes a moment apart send one message, and reset with each new period.
  add column free_reminders smallint not null default 0
    constraint merchant_subscriptions_free_reminders_check
      check (free_reminders between 0 and 2);
--> statement-breakpoint

comment on column public.merchant_subscriptions.free_until is
  'End of the shop''s free period: until then it sells without a paid subscription. Null for a shop never given one.';
--> statement-breakpoint
comment on column public.merchant_subscriptions.free_reminders is
  'Reminders already sent about the current free period ending (0 to 2).';
--> statement-breakpoint

-- ── granting the period ─────────────────────────────────────────────────────

/*
 * Give these shops a free period of `p_days`, starting today. Returns how many
 * were given one.
 *
 * `p_extend` false is an approval: only a shop that never had a free period
 * gets one. True is the subscription becoming required: every shop gets the
 * period from today, unless the one it already has runs longer.
 *
 * A shop with a period of a week or less is not reminded "a week ahead" the
 * morning after it was told the date; one of two days or less is not reminded
 * at all.
 *
 * `merchant_subscriptions` has a row per shop only once something needed one
 * (a payout account, a checkout), so the row is made when it is missing.
 */
create function private.subscription_grant_free_period(p_vendor_ids uuid[], p_days integer, p_extend boolean)
returns integer
language plpgsql
as $$
declare
  v_until timestamptz;
  v_count integer;
begin
  if p_days is null or p_days <= 0 or p_vendor_ids is null then
    return 0;
  end if;

  -- Midnight, in Montréal, after `p_days` full days following today.
  v_until := (date_trunc('day', now() at time zone 'America/Montreal') + make_interval(days => p_days + 1))
             at time zone 'America/Montreal';

  insert into public.merchant_subscriptions as s (vendor_id, free_until, free_reminders)
  select t.id,
         v_until,
         case when p_days <= 2 then 2 when p_days <= 7 then 1 else 0 end
    from unnest(p_vendor_ids) as t(id)
  on conflict (vendor_id) do update
     set free_until = excluded.free_until,
         free_reminders = excluded.free_reminders,
         updated_at = now()
   where s.free_until is null
      or (p_extend and s.free_until < excluded.free_until);

  get diagnostics v_count = row_count;
  return v_count;
end;
$$;
--> statement-breakpoint

revoke execute on function private.subscription_grant_free_period(uuid[], integer, boolean) from public, anon, authenticated;
--> statement-breakpoint
grant execute on function private.subscription_grant_free_period(uuid[], integer, boolean) to service_role;
--> statement-breakpoint

-- ── at approval ─────────────────────────────────────────────────────────────

/*
 * `admin_decide_vendor`, as it was, plus one thing: a shop that is approved is
 * given its free period, if it never had one. Granted whether or not the
 * subscription is required today — while it is not, the date means nothing,
 * and the day it becomes required every live shop is given a new one.
 */
create or replace function public.admin_decide_vendor(
  p_admin_id uuid,
  p_vendor_id uuid,
  p_from text,
  p_to text,
  p_reason text,
  p_action text,
  p_label text
)
returns public.vendors
language plpgsql
as $$
declare
  v_row public.vendors;
begin
  update public.vendors
     set status = p_to::vendor_status,
         status_reason = p_reason,
         reviewed_by = p_admin_id,
         reviewed_at = now(),
         updated_at = now()
   where id = p_vendor_id
     -- The status changed under us — two administrators working the same queue.
     and status = p_from::vendor_status
  returning * into v_row;

  if v_row.id is null then
    raise exception using
      errcode = 'SGB06',
      message = 'This file was decided by someone else while you were reviewing it';
  end if;

  if p_to = 'approved' then
    perform private.subscription_grant_free_period(
      array[p_vendor_id],
      (select subscription_trial_days from public.platform_settings where id = 1),
      false
    );
  end if;

  perform private.admin_audit_write(
    p_admin_id, p_action, 'vendor'::audit_subject, p_vendor_id, p_label, p_reason,
    -- The transition itself, not just the destination: "suspended" alone does
    -- not say whether a live shop was pulled or a queue was cleared.
    jsonb_build_object('status', jsonb_build_object('from', p_from, 'to', p_to))
  );

  return v_row;
end;
$$;
--> statement-breakpoint

-- ── the settings form, and the day the subscription becomes required ────────

/*
 * `settings_update`, with the new key — and the grant. The body is 0062's plus
 * three things: the row is read first, to know whether the subscription was
 * already required; `subscriptionTrialDays` is written; and when this change
 * is the one that makes the subscription required, every shop that is live or
 * held for its subscription is given the free period from today.
 *
 * Read `for update`: two administrators saving at once must not both see the
 * rule as off and both grant.
 */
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
         courier_location_retention_days = coalesce((p_patch ->> 'courierLocationRetentionDays')::int, s.courier_location_retention_days),
         delivery_proof_retention_days = coalesce((p_patch ->> 'deliveryProofRetentionDays')::int, s.delivery_proof_retention_days),
         no_courier_alert_min = coalesce((p_patch ->> 'noCourierAlertMin')::int, s.no_courier_alert_min),
         no_courier_cancel_min = coalesce((p_patch ->> 'noCourierCancelMin')::int, s.no_courier_cancel_min),
         shop_confirm_remind_min = coalesce((p_patch ->> 'shopConfirmRemindMin')::int, s.shop_confirm_remind_min),
         shop_confirm_cancel_min = coalesce((p_patch ->> 'shopConfirmCancelMin')::int, s.shop_confirm_cancel_min),
         courier_late_remind_min = coalesce((p_patch ->> 'courierLateRemindMin')::int, s.courier_late_remind_min),
         courier_late_release_min = coalesce((p_patch ->> 'courierLateReleaseMin')::int, s.courier_late_release_min),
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
