-- A shop's report becomes a conversation (asked 2026-12-01).
--
-- Since 0068 a shop could report a problem on an order, and the platform could
-- answer it once — by closing it. The answer was the closing note: no way to
-- ask the shop what happened before deciding, and no way for the shop to add
-- anything to a report whose first words were "call me". The big platforms
-- treat a merchant's report as a case with replies; this makes ours one.
--
-- What does not change, so every app build already on a phone keeps reading
-- what it reads today:
--   * `vendor_issues.message` is still the shop's first words, never rewritten;
--   * `vendor_issues.resolution` is still the platform's closing answer, and
--     closing still takes one (`admin_resolve_vendor_issue`, untouched);
--   * one report per order.
--
-- What is added is everything said in between: `vendor_issue_messages`, written
-- by the shop or by an administrator while the report is open. The thread a
-- screen shows is the first words, these messages in order, then the closing
-- answer — put together by the server, not copied into this table.
--
-- `vendor_issues.awaiting_shop` says whose turn it is on an open report: false,
-- the platform's (the shop wrote last, or has only just reported); true, the
-- shop's (an administrator wrote last). The back office's badge counts the
-- platform's turns only.
--
-- A closed report takes no more messages. Apply before the server that reads
-- these is deployed; the server deployed before it does not know them and is
-- not affected.

create type public.vendor_issue_author as enum ('shop', 'admin');
--> statement-breakpoint

create table public.vendor_issue_messages (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.vendor_issues (order_id) on delete cascade,
  author public.vendor_issue_author not null,
  -- Who wrote it: the shop's owner, or the administrator.
  author_id uuid references public.profiles (id),
  body text not null,
  -- The clock, not the transaction's start: two messages written in one
  -- transaction still read in the order written.
  created_at timestamptz not null default clock_timestamp(),
  constraint vendor_issue_messages_says_something check (btrim(body) <> ''),
  constraint vendor_issue_messages_length check (char_length(body) <= 2000)
);
--> statement-breakpoint

comment on table public.vendor_issue_messages is
  'What the shop and the platform wrote on a shop''s report after its first words and before its closing answer, in order.';
--> statement-breakpoint

-- A thread is always read whole, oldest first.
create index vendor_issue_messages_order_created_idx on public.vendor_issue_messages (order_id, created_at);
--> statement-breakpoint

alter table public.vendor_issues
  add column awaiting_shop boolean not null default false;
--> statement-breakpoint

comment on column public.vendor_issues.awaiting_shop is
  'On an open report: true when the platform wrote last and the shop is to answer; false when it is the platform''s turn.';
--> statement-breakpoint

-- ── who may read it ─────────────────────────────────────────────────────────
--
-- The same readers as the report itself (0068): written by the API alone
-- (service role), read by the administrators and by the shop that reported.

alter table public.vendor_issue_messages enable row level security;
--> statement-breakpoint
revoke all on public.vendor_issue_messages from anon, authenticated;
--> statement-breakpoint
grant select on public.vendor_issue_messages to authenticated;
--> statement-breakpoint
grant all on public.vendor_issue_messages to service_role;
--> statement-breakpoint

-- Wrapped in a select so the answer is worked out once per query, not per row.
create policy vendor_issue_messages_select_admin on public.vendor_issue_messages
  for select to authenticated
  using ((select private.is_admin()));
--> statement-breakpoint

create policy vendor_issue_messages_select_own on public.vendor_issue_messages
  for select to authenticated
  using (private.owns_order_as_merchant(order_id));
--> statement-breakpoint

-- ── writing one ─────────────────────────────────────────────────────────────

/*
 * Add a message to a shop's report, and note whose turn it now is.
 *
 * Under the report's own lock, so a message and the closing of the report
 * happen one after the other, whichever comes first: a report closed a moment
 * ago takes no message (SGB17), rather than a line landing under its answer.
 *
 *   SGB05  there is no report on this order;
 *   SGB17  the report is closed.
 *
 * Who may write is the caller's to check: the API posts as the shop only for
 * the shop that owns the order, and as the platform only for an administrator
 * allowed to resolve reports.
 *
 * An administrator's message is logged with the message itself
 * (`vendor_issue.message`, against the order, like the closing of the report),
 * in the same transaction: written and logged, or neither.
 */
create function public.vendor_issue_post(
  p_order_id uuid,
  p_author public.vendor_issue_author,
  p_author_id uuid,
  p_body text
)
returns public.vendor_issue_messages
language plpgsql
set search_path = ''
as $function$
declare
  v_status public.vendor_issue_status;
  v_row public.vendor_issue_messages;
begin
  select i.status into v_status
    from public.vendor_issues i
   where i.order_id = p_order_id
     for update;

  if v_status is null then
    raise exception using errcode = 'SGB05', message = 'No shop issue on this order';
  end if;
  if v_status <> 'open'::public.vendor_issue_status then
    raise exception using errcode = 'SGB17', message = 'This report is closed';
  end if;

  insert into public.vendor_issue_messages (order_id, author, author_id, body)
  values (p_order_id, p_author, p_author_id, btrim(p_body))
  returning * into v_row;

  update public.vendor_issues
     set awaiting_shop = (p_author = 'admin'::public.vendor_issue_author)
   where order_id = p_order_id;

  if p_author = 'admin'::public.vendor_issue_author then
    perform private.admin_audit_write(
      p_author_id, 'vendor_issue.message', 'order'::public.audit_subject,
      p_order_id, null, btrim(p_body), null
    );
  end if;

  return v_row;
end;
$function$;
--> statement-breakpoint

revoke execute on function public.vendor_issue_post(uuid, public.vendor_issue_author, uuid, text) from public, anon, authenticated;
--> statement-breakpoint
grant execute on function public.vendor_issue_post(uuid, public.vendor_issue_author, uuid, text) to service_role;
--> statement-breakpoint

notify pgrst, 'reload schema';
