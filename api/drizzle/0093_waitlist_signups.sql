-- The web site's « Me prévenir » form (asked 2026-12-14).
--
-- The form posted to a mailing-list service that was never set up, so it said
-- « Le formulaire n'est pas encore relié à une liste d'envoi » and kept
-- nothing. The emails are now kept here, and the back office lists and exports
-- them for the day the apps open.
--
-- One row per address: `email` is stored lower-case and trimmed, and an
-- address given twice is the same sign-up. Only the server reads or writes it
-- — the site posts through the API — so row level security is on with no
-- policy, and the browser roles get nothing.

create table public.waitlist_signups (
  id         uuid primary key default gen_random_uuid(),
  email      text not null
    constraint waitlist_signups_email_check check (email = lower(btrim(email)) and char_length(email) between 3 and 254 and position('@' in email) > 1),
  -- Where the address was left: the landing page's form for now.
  source     text not null default 'landing'
    constraint waitlist_signups_source_check check (char_length(source) between 1 and 40),
  created_at timestamptz not null default now(),
  constraint waitlist_signups_email_key unique (email)
);
--> statement-breakpoint

create index waitlist_signups_created_at_idx on public.waitlist_signups (created_at desc);
--> statement-breakpoint

alter table public.waitlist_signups enable row level security;
--> statement-breakpoint

revoke all on public.waitlist_signups from anon, authenticated;
--> statement-breakpoint

comment on table public.waitlist_signups is
  'Addresses left on the web site to be told when the apps open. Written and read by the API only.';
