-- A shop can report a problem on an order (client, 2026-11-29).
--
-- The scope asks for disputes "entre consommateurs, commerçants et livreurs"
-- (CDC addendum v1.1, §04). A shopper could open one and a courier could
-- report an incident; a shop could only answer the shopper's. A courier who
-- never came, a customer who turned abusive, a refund charged to the shop that
-- it contests — the shop had nowhere to say so but an email.
--
-- A table of its own, shaped like `courier_issues`, rather than another row in
-- `disputes`:
--
-- * `disputes` holds one row per order, and that row is the shopper's. A shop
--   that reported first would have used it up, and the shopper's complaint —
--   the one that can end in a refund — would have had nowhere to go.
-- * Nobody answers a shop's report but the platform. There is no reply step to
--   model, and no refund hanging off it.
--
-- One report per order, like a courier's: reopening would overwrite what the
-- shop first said, which is the part an administrator is reading.
--
-- One difference from a courier's report: the platform's answer has a column of
-- its own (`resolution`) instead of being appended to the message. A courier at
-- a door never reads the answer; a shop does, in its app, and its screens
-- should not have to cut a sentence out of another.

create type public.vendor_issue_reason as enum (
  -- The courier is late, or never came for the order.
  'courier_late',
  -- How the courier behaved, or how the order was handled.
  'courier_conduct',
  -- A problem with the customer: abusive, unreachable, suspected fraud.
  'customer',
  -- A payout, a refund or a commission the shop contests.
  'payment',
  'other'
);
--> statement-breakpoint

create type public.vendor_issue_status as enum ('open', 'resolved');
--> statement-breakpoint

create table public.vendor_issues (
  order_id uuid primary key references public.orders (id) on delete cascade,
  reason public.vendor_issue_reason not null,
  -- What the shop wrote. Never rewritten: it is the evidence.
  message text not null,
  at timestamptz not null default now(),
  status public.vendor_issue_status not null default 'open',
  -- What the platform did about it — the answer the shop reads. Null while open.
  resolution text,
  resolved_by uuid references public.profiles (id),
  resolved_at timestamptz,
  constraint vendor_issues_resolved_has_answer check (
    (status = 'open' and resolution is null and resolved_at is null)
    or (status = 'resolved' and resolution is not null and resolved_at is not null)
  )
);
--> statement-breakpoint

comment on table public.vendor_issues is
  'A problem a shop reported on one of its orders, for the platform to deal with. One per order.';
--> statement-breakpoint

-- The queue is read open-first, oldest first.
create index vendor_issues_status_at_idx on public.vendor_issues (status, at);
--> statement-breakpoint

-- ── who may read it ─────────────────────────────────────────────────────────
--
-- Written and resolved by the API alone (service role). Readable by the
-- administrators and by the shop that wrote it — and not by the shopper or the
-- courier it may be about: it is addressed to the platform.

alter table public.vendor_issues enable row level security;
--> statement-breakpoint
revoke all on public.vendor_issues from anon, authenticated;
--> statement-breakpoint
grant select on public.vendor_issues to authenticated;
--> statement-breakpoint
grant all on public.vendor_issues to service_role;
--> statement-breakpoint

-- Wrapped in a select so the answer is worked out once per query, not per row.
create policy vendor_issues_select_admin on public.vendor_issues
  for select to authenticated
  using ((select private.is_admin()));
--> statement-breakpoint

create policy vendor_issues_select_own on public.vendor_issues
  for select to authenticated
  using (private.owns_order_as_merchant(order_id));
--> statement-breakpoint

-- ── closing one ─────────────────────────────────────────────────────────────

/*
 * Close a shop's report, with what was done about it.
 *
 * `admin_resolve_courier_issue`, for a shop: the resolution and its audit
 * entry commit together or not at all, and the note is kept beside the shop's
 * own words, which are not rewritten — what it reported is evidence. The order
 * itself is not touched: closing the report says a person dealt with it, not
 * that anything about the order changed.
 *
 * Logged against the order: `audit_subject` has no value for a shop's report,
 * and adding one cannot be used in the transaction that adds it.
 */
create function public.admin_resolve_vendor_issue(p_admin_id uuid, p_order_id uuid, p_note text)
returns public.vendor_issues
language plpgsql
as $$
declare
  v_row public.vendor_issues;
begin
  update public.vendor_issues
     set status = 'resolved',
         resolved_by = p_admin_id,
         resolved_at = now(),
         resolution = p_note
   where order_id = p_order_id
     and status = 'open'
  returning * into v_row;

  if v_row.order_id is null then
    raise exception using errcode = 'SGB05', message = 'No open shop issue on this order';
  end if;

  perform private.admin_audit_write(
    p_admin_id, 'vendor_issue.resolve', 'order'::audit_subject,
    p_order_id, null, p_note,
    jsonb_build_object('status', jsonb_build_object('from', 'open', 'to', 'resolved'))
  );

  return v_row;
end;
$$;
--> statement-breakpoint

revoke execute on function public.admin_resolve_vendor_issue(uuid, uuid, text) from public, anon, authenticated;
--> statement-breakpoint
grant execute on function public.admin_resolve_vendor_issue(uuid, uuid, text) to service_role;
