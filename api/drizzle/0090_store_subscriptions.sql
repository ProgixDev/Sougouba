-- The merchant's subscription, bought in the app through Apple or Google
-- (decided 2026-12-02, see `revenuecat-iap-plan.md`).
--
-- Apple and Google refuse an app that sells a digital subscription through
-- anything but their own purchase: the 70 $/month bought inside the app now
-- goes through the App Store or Google Play, via RevenueCat. The web portal
-- keeps selling it through Stripe.
--
-- A shop pays on one side only, so `merchant_subscriptions` keeps one standing
-- per shop, as before, and now says where it comes from. Every reader of
-- `status` — the rule that takes a shop offline, the back office, the payouts —
-- reads it unchanged, whoever bills the shop.

create type public.subscription_source as enum ('stripe', 'app_store', 'play_store');
--> statement-breakpoint

alter table public.merchant_subscriptions
  -- Who bills the shop. 'stripe' for every row written before this migration,
  -- which is true of all of them.
  add column source        public.subscription_source not null default 'stripe',
  -- A store purchase made with a test account: App Review's, or a TestFlight
  -- tester's. Counted like a real one — Apple's reviewers must see the shop
  -- selling — and shown as such in the back office.
  add column store_sandbox boolean not null default false;
--> statement-breakpoint

comment on column public.merchant_subscriptions.source is
  'Who bills the subscription: stripe (web portal), app_store or play_store (bought in the app, read from RevenueCat).';
--> statement-breakpoint
comment on column public.merchant_subscriptions.store_sandbox is
  'The store subscription was bought with a sandbox (test) account. False for Stripe.';
