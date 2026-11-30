-- A payout refused for want of money in Stripe has its own reason (2026-11-30).
--
-- On 2026-11-30 the weekly run went out on time and Stripe refused the shop's
-- transfer: "insufficient available funds". The refusal was recorded like any
-- other Stripe error, and nothing tried again until the next weekly run — a
-- shop could wait a week because the balance was short for an hour.
--
-- Such a refusal is not like the others: it fixes itself as soon as money
-- arrives. The server now records it as `insufficient_funds`, retries those
-- payouts alone when Stripe says the balance has moved (`balance.available`)
-- and every hour besides, and warns the administrators. This only widens the
-- two `reason` checks; no row changes.

alter table public.payout_attempts drop constraint if exists payout_attempts_reason_check;
alter table public.payout_attempts
  add constraint payout_attempts_reason_check
  check (reason = any (array['no_account', 'stripe_error', 'record_error', 'insufficient_funds']));

alter table public.merchant_payouts drop constraint if exists merchant_payouts_reason_check;
alter table public.merchant_payouts
  add constraint merchant_payouts_reason_check
  check (reason = any (array['stripe_error', 'record_error', 'insufficient_funds']));

-- Refusals already recorded for want of balance — Stripe's own sentence in the
-- error, and still the latest for its shop or courier — take the new reason, so
-- the retry finds them too. On 2026-11-30 that is the weekly run's refused shop payout.
update public.merchant_payouts p
   set reason = 'insufficient_funds'
 where p.status = 'failed'
   and p.reason is distinct from 'insufficient_funds'
   and p.error ilike '%insufficient available funds%'
   -- The shop's latest payout only: an earlier refusal since paid is settled history.
   and not exists (select 1 from public.merchant_payouts later where later.vendor_id = p.vendor_id and later.created_at > p.created_at);

update public.payout_attempts a
   set reason = 'insufficient_funds'
 where a.status = 'failed'
   and a.reason is distinct from 'insufficient_funds'
   and a.error ilike '%insufficient available funds%'
   and not exists (select 1 from public.payout_attempts later where later.courier_id = a.courier_id and later.created_at > a.created_at);
