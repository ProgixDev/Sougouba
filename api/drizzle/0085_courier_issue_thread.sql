-- A courier's incident becomes something that gets answered, and a customer
-- who is not at the door no longer needs a human at all (asked 2026-12-01).
--
-- Since the first schema a courier could report what stopped a delivery, and
-- the back office could do one thing with it: close it. Nobody answered the
-- courier — who was standing at a door with someone's groceries — and nothing
-- told them the report had been read. The big platforms do two things here,
-- and this migration is the database half of both.
--
-- 1. THE REPORT IS A CONVERSATION, as a shop's became in 0082.
--    `courier_issue_messages` holds what the courier and the platform write
--    after the first words. `courier_issues.resolution` is the closing answer,
--    in a column of its own: until now it was glued to the end of the courier's
--    message (« — Résolution: … »), which made the courier's own words a field
--    nobody could quote back. `awaiting_courier` says whose turn it is.
--
-- 2. A CUSTOMER WHO DOES NOT ANSWER HAS A PROCEDURE, not a ticket.
--    The courier says so from the app (`delivery_customer_absent`); the
--    customer is told, and a wait starts — kept here, on the delivery, so it is
--    the server's clock that says when it is over. How long is the back
--    office's to say (`platform_settings.customer_absent_wait_min`, 5 minutes
--    to begin with), and a wait keeps the length it started with: the customer
--    was told that figure. Once it is over, the courier leaves the order at the
--    door with a photo and the run is complete (`delivery_proofs.left_at_door`). The incident this opens is closed by the
--    delivery itself, with how it ended: nothing waits on the back office.
--    `courier_issues.automatic` marks a report the procedure wrote, so a screen
--    can say it in the reader's language instead of showing a stored sentence.
--
-- What does not change, so every app build already on a phone keeps reading
-- what it reads today:
--   * `courier_issues.message` is still the courier's first words;
--   * one report per order;
--   * `delivery_complete`, `admin_resolve_courier_issue` and `settings_update`
--     are called with the arguments they always took — the new one has a
--     default, and `settings_update` only learns one more key.
--
-- Apply before the server that reads these is deployed. The server deployed
-- before it does not know them; the one thing it will notice is that a report
-- it closes keeps its answer in `resolution`, which it does not show.

create type public.courier_issue_author as enum ('courier', 'admin');
--> statement-breakpoint

create table public.courier_issue_messages (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.courier_issues (order_id) on delete cascade,
  author public.courier_issue_author not null,
  -- Who wrote it: the courier's own account, or the administrator.
  author_id uuid references public.profiles (id),
  body text not null,
  -- The clock, not the transaction's start: two messages written in one
  -- transaction still read in the order written.
  created_at timestamptz not null default clock_timestamp(),
  constraint courier_issue_messages_says_something check (btrim(body) <> ''),
  constraint courier_issue_messages_length check (char_length(body) <= 2000)
);
--> statement-breakpoint

comment on table public.courier_issue_messages is
  'What the courier and the platform wrote on a courier''s incident after its first words and before its closing answer, in order.';
--> statement-breakpoint

-- A thread is always read whole, oldest first.
create index courier_issue_messages_order_created_idx on public.courier_issue_messages (order_id, created_at);
--> statement-breakpoint

alter table public.courier_issues
  add column resolution text,
  add column awaiting_courier boolean not null default false,
  add column automatic boolean not null default false;
--> statement-breakpoint

comment on column public.courier_issues.resolution is
  'How the incident was closed: an administrator''s answer, or — for one the customer-absent procedure opened — how the delivery ended.';
--> statement-breakpoint
comment on column public.courier_issues.awaiting_courier is
  'On an open incident: true when the platform wrote last and the courier is to answer; false when it is the platform''s turn.';
--> statement-breakpoint
comment on column public.courier_issues.automatic is
  'True when the customer-absent procedure opened this incident: `message` is then a stored sentence, not something the courier typed.';
--> statement-breakpoint

-- The closing notes written so far sit at the end of the courier's message:
-- give each its own column back, and the courier their words.
update public.courier_issues
   set resolution = nullif(btrim(substring(message from position(E'\n\n— Résolution: ' in message) + char_length(E'\n\n— Résolution: '))), ''),
       message = left(message, position(E'\n\n— Résolution: ' in message) - 1)
 where position(E'\n\n— Résolution: ' in message) > 0;
--> statement-breakpoint

alter table public.platform_settings
  add column customer_absent_wait_min integer not null default 5
    constraint platform_settings_customer_absent_wait_min_check check (customer_absent_wait_min between 1 and 30);
--> statement-breakpoint

comment on column public.platform_settings.customer_absent_wait_min is
  'How many minutes a courier waits at a door nobody answers, once the customer is told, before the order may be left there.';
--> statement-breakpoint

alter table public.order_deliveries
  add column absent_wait_started_at timestamptz,
  add column absent_wait_min integer;
--> statement-breakpoint

comment on column public.order_deliveries.absent_wait_started_at is
  'When the courier said the customer was not at the door. The wait before the order may be left there counts from here.';
--> statement-breakpoint
comment on column public.order_deliveries.absent_wait_min is
  'How long that wait is, in minutes: the setting as it stood when the wait started, which is what the customer was told.';
--> statement-breakpoint

alter table public.delivery_proofs
  add column left_at_door boolean not null default false;
--> statement-breakpoint

comment on column public.delivery_proofs.left_at_door is
  'True when the order was left at the door because the customer could not be reached, after the wait.';
--> statement-breakpoint

-- ── who may read the conversation ───────────────────────────────────────────
--
-- Written by the API alone (service role). Read by the administrators and by
-- the courier who carries the order — not by the customer, who can read the
-- incident itself (0021): what a courier and the platform say to each other
-- about a door that did not open is not addressed to the person behind it.

alter table public.courier_issue_messages enable row level security;
--> statement-breakpoint
revoke all on public.courier_issue_messages from anon, authenticated;
--> statement-breakpoint
grant select on public.courier_issue_messages to authenticated;
--> statement-breakpoint
grant all on public.courier_issue_messages to service_role;
--> statement-breakpoint

-- Wrapped in a select so the answer is worked out once per query, not per row.
create policy courier_issue_messages_select_admin on public.courier_issue_messages
  for select to authenticated
  using ((select private.is_admin()));
--> statement-breakpoint

create policy courier_issue_messages_select_own on public.courier_issue_messages
  for select to authenticated
  using (
    exists (
      select 1
        from public.order_deliveries d
        join public.couriers c on c.id = d.courier_id
       where d.order_id = courier_issue_messages.order_id
         and c.user_id = (select auth.uid())
    )
  );
--> statement-breakpoint

-- ── writing a message ───────────────────────────────────────────────────────

/*
 * Add a message to a courier's incident, and note whose turn it now is.
 *
 * Under the incident's own lock, so a message and the closing of the incident
 * happen one after the other, whichever comes first: an incident closed a
 * moment ago takes no message (SGB17), rather than a line landing under its
 * answer.
 *
 *   SGB05  there is no incident on this order;
 *   SGB17  the incident is closed.
 *
 * Who may write is the caller's to check: the API posts as the courier only
 * for the courier who carries the order, and as the platform only for an
 * administrator allowed to resolve incidents.
 *
 * An administrator's message is logged with the message itself
 * (`courier_issue.message`, against the incident, like its closing), in the
 * same transaction: written and logged, or neither.
 */
create function public.courier_issue_post(
  p_order_id uuid,
  p_author public.courier_issue_author,
  p_author_id uuid,
  p_body text
)
returns public.courier_issue_messages
language plpgsql
set search_path = ''
as $function$
declare
  v_status public.courier_issue_status;
  v_row public.courier_issue_messages;
begin
  select i.status into v_status
    from public.courier_issues i
   where i.order_id = p_order_id
     for update;

  if v_status is null then
    raise exception using errcode = 'SGB05', message = 'No courier issue on this order';
  end if;
  if v_status <> 'open'::public.courier_issue_status then
    raise exception using errcode = 'SGB17', message = 'This incident is closed';
  end if;

  insert into public.courier_issue_messages (order_id, author, author_id, body)
  values (p_order_id, p_author, p_author_id, btrim(p_body))
  returning * into v_row;

  update public.courier_issues
     set awaiting_courier = (p_author = 'admin'::public.courier_issue_author)
   where order_id = p_order_id;

  if p_author = 'admin'::public.courier_issue_author then
    perform private.admin_audit_write(
      p_author_id, 'courier_issue.message', 'courier_issue'::public.audit_subject,
      p_order_id, null, btrim(p_body), null
    );
  end if;

  return v_row;
end;
$function$;
--> statement-breakpoint

revoke execute on function public.courier_issue_post(uuid, public.courier_issue_author, uuid, text) from public, anon, authenticated;
--> statement-breakpoint
grant execute on function public.courier_issue_post(uuid, public.courier_issue_author, uuid, text) to service_role;
--> statement-breakpoint

-- ── closing one ─────────────────────────────────────────────────────────────

/*
 * Close a courier's incident with what was done about it.
 *
 * As before: one transaction with its audit line, and SGB05 when there is no
 * open incident on the order. What changes is where the note goes — into
 * `resolution`, beside the courier's words instead of appended to them.
 */
create or replace function public.admin_resolve_courier_issue(p_admin_id uuid, p_order_id uuid, p_note text)
returns public.courier_issues
language plpgsql
set search_path = ''
as $function$
declare
  v_row public.courier_issues;
begin
  update public.courier_issues
     set status = 'resolved'::public.courier_issue_status,
         resolved_by = p_admin_id,
         resolved_at = now(),
         resolution = btrim(p_note),
         awaiting_courier = false
   where order_id = p_order_id
     and status = 'open'::public.courier_issue_status
  returning * into v_row;

  if v_row.order_id is null then
    raise exception using errcode = 'SGB05', message = 'No open courier issue on this order';
  end if;

  perform private.admin_audit_write(
    p_admin_id, 'courier_issue.resolve', 'courier_issue'::public.audit_subject,
    p_order_id, null, p_note,
    jsonb_build_object('status', jsonb_build_object('from', 'open', 'to', 'resolved'))
  );

  return v_row;
end;
$function$;
--> statement-breakpoint

revoke execute on function public.admin_resolve_courier_issue(uuid, uuid, text) from public, anon, authenticated;
--> statement-breakpoint
grant execute on function public.admin_resolve_courier_issue(uuid, uuid, text) to service_role;
--> statement-breakpoint

-- ── the customer is not at the door ─────────────────────────────────────────

/*
 * The courier, with the order, at a door nobody opens: start the wait.
 *
 * Returns when the wait started and how long it is: `{ startedAt, minutes }`.
 * Its length is the back office's setting at this moment, kept on the
 * delivery — changing the setting later does not move a wait a customer has
 * already been told about. Asked twice, it answers the same wait: a courier
 * who taps again, or whose app retried, does not get a fresh one — nor a
 * shorter one.
 *
 * It also opens the incident (`customer_absent`, `automatic`), so the back
 * office sees a courier waiting at a door while it is happening. An order that
 * already has an incident keeps it: one per order.
 *
 *   SGB05  this courier does not carry this order;
 *   SGB06  the order is not at the door: not picked up yet, or already delivered.
 */
create function public.delivery_customer_absent(p_order_id uuid, p_courier_id uuid)
returns jsonb
language plpgsql
set search_path = ''
as $function$
declare
  v_picked_up timestamptz;
  v_delivered timestamptz;
  v_started timestamptz;
  v_minutes integer;
  v_found boolean := false;
begin
  select true, d.picked_up_at, d.delivered_at, d.absent_wait_started_at, d.absent_wait_min
    into v_found, v_picked_up, v_delivered, v_started, v_minutes
    from public.order_deliveries d
   where d.order_id = p_order_id
     and d.courier_id = p_courier_id
     for update;

  if not coalesce(v_found, false) then
    raise exception using errcode = 'SGB05', message = 'This courier does not carry this order';
  end if;
  if v_picked_up is null or v_delivered is not null then
    raise exception using errcode = 'SGB06', message = 'This order is not at the customer''s door';
  end if;

  if v_started is null then
    v_started := clock_timestamp();
    select s.customer_absent_wait_min into v_minutes from public.platform_settings s where s.id = 1;
    v_minutes := coalesce(v_minutes, 5);
    update public.order_deliveries
       set absent_wait_started_at = v_started,
           absent_wait_min = v_minutes
     where order_id = p_order_id;

    insert into public.courier_issues (order_id, reason, message, status, automatic)
    values (
      p_order_id,
      'customer_absent'::public.courier_issue_reason,
      'Client injoignable à la livraison : le livreur attend à la porte.',
      'open'::public.courier_issue_status,
      true
    )
    on conflict (order_id) do nothing;
  end if;

  return jsonb_build_object('startedAt', v_started, 'minutes', coalesce(v_minutes, 5));
end;
$function$;
--> statement-breakpoint

revoke execute on function public.delivery_customer_absent(uuid, uuid) from public, anon, authenticated;
--> statement-breakpoint
grant execute on function public.delivery_customer_absent(uuid, uuid) to service_role;
--> statement-breakpoint

-- ── the length of that wait, as a setting ───────────────────────────────────

/*
 * `settings_update` is 0081's, plus that one setting: every key it writes is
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

-- ── finishing a run ─────────────────────────────────────────────────────────

/*
 * `delivery_complete`, with one more thing to say: whether the order was left
 * at the door (`p_left_at_door`, false unless said).
 *
 * Dropped and created again rather than replaced, so there is one function of
 * this name and not two: PostgREST chooses by argument names, and a second
 * overload would make every call ambiguous.
 *
 * A delivery also closes the incident a wait at the door opened — or joined —
 * with how it ended: nothing about a customer who was not there is left for an
 * administrator to do once the order is delivered. An incident on an order
 * where no wait was started is left alone.
 */
drop function public.delivery_complete(uuid, uuid, text, text, text, text, numeric, numeric);
--> statement-breakpoint

create function public.delivery_complete(
  p_order_id uuid,
  p_courier_id uuid,
  p_from text,
  p_method text,
  p_image_path text,
  p_note text,
  p_tip_cad numeric,
  p_earnings_cad numeric,
  p_left_at_door boolean default false
)
returns void
language plpgsql
set search_path = ''
as $function$
declare
  v_now timestamptz := now();
  v_updated integer;
  v_left boolean := coalesce(p_left_at_door, false);
begin
  update public.orders set status = 'delivered'::public.order_status
   where id = p_order_id and status = p_from::public.order_status;
  get diagnostics v_updated = row_count;
  if v_updated = 0 then
    raise exception using errcode = 'SGB04', message = 'The order status changed while you were acting on it';
  end if;

  update public.order_deliveries
     set delivered_at = v_now, tip_cad = p_tip_cad, earnings_cad = p_earnings_cad
   where order_id = p_order_id;

  insert into public.delivery_proofs (order_id, method, image_path, note, at, left_at_door)
  values (p_order_id, p_method::public.proof_method, p_image_path, p_note, v_now, v_left);

  insert into public.order_status_history (order_id, status, at)
  values (p_order_id, 'delivered'::public.order_status, v_now);

  update public.couriers set delivery_count = delivery_count + 1 where id = p_courier_id;

  update public.courier_issues i
     set status = 'resolved'::public.courier_issue_status,
         resolved_at = v_now,
         awaiting_courier = false,
         resolution = case
           when v_left then 'Commande déposée à la porte après l’attente, photo à l’appui.'
           else 'Le client s’est présenté : commande remise.'
         end
   where i.order_id = p_order_id
     and i.status = 'open'::public.courier_issue_status
     and i.reason = 'customer_absent'::public.courier_issue_reason
     and exists (
       select 1 from public.order_deliveries d
        where d.order_id = p_order_id and d.absent_wait_started_at is not null
     );
end;
$function$;
--> statement-breakpoint

revoke execute on function public.delivery_complete(uuid, uuid, text, text, text, text, numeric, numeric, boolean) from public, anon, authenticated;
--> statement-breakpoint
grant execute on function public.delivery_complete(uuid, uuid, text, text, text, text, numeric, numeric, boolean) to service_role;
--> statement-breakpoint

notify pgrst, 'reload schema';
