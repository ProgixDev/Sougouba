-- A payout account can be required to sell, and to deliver (client, 2026-11-29).
--
-- Customers pay the platform, and the platform pays each shop and each courier
-- its share every Friday — into a Stripe account the shop or the courier has to
-- open. Nothing made them: a shop could be approved, sell for weeks and never
-- open one, and the platform would be holding money it had no way to pay out.
-- On the day this was written, two of the fourteen live shops had an account.
--
-- An administrator can now require one. While required:
--
-- * a shop without an active payout account is offline — the same
--   `subscription_hold` status as a shop whose subscription is not in order,
--   for the same reason: every customer-facing read asks for `approved`. Why
--   it is offline is not in the status; it is worked out from what follows
--   (`billing/subscription-standing.ts`, cause `no_payout_account`), and it
--   lifts itself the moment Stripe activates the account;
-- * a courier cannot go on shift (`CouriersService.setShift`, which reads
--   `courier_payouts.status`).
--
-- Off by default: applying this changes nothing for anyone. No grace and no
-- free period for this rule — money taken for a shop that cannot be paid has
-- nowhere to go.
--
-- Stripe is the one that knows whether an account is active, and nothing tells
-- the API when that changes. So the answer is written down each time Stripe is
-- asked, for the places that cannot ask: the hourly pass over every shop reads
-- `payouts_ready`.

alter table public.platform_settings
  add column payout_account_required boolean not null default false;
--> statement-breakpoint

comment on column public.platform_settings.payout_account_required is
  'When true, a shop sells and a courier goes on shift only with an active Stripe payout account.';
--> statement-breakpoint

alter table public.merchant_subscriptions
  -- False until Stripe has said the account is active. A shop that has never
  -- opened Stripe's form may have no row here at all, which reads the same.
  add column payouts_ready boolean not null default false;
--> statement-breakpoint

comment on column public.merchant_subscriptions.payouts_ready is
  'Stripe will pay this shop, as of the last time Stripe was asked. Written by the API; false until then.';
--> statement-breakpoint

-- ── the settings form ───────────────────────────────────────────────────────

/*
 * `settings_update`, with the new key. The body is 0066's plus one line: only
 * the keys present in the patch are written. Turning the rule on moves no shop
 * here — the API asks Stripe about every account first, then settles them.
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
         payout_account_required = coalesce((p_patch ->> 'payoutAccountRequired')::boolean, s.payout_account_required),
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
