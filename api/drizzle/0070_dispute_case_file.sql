-- A dispute becomes a case file (client, 2026-11-29).
--
-- A dispute was one message from the shopper, one answer from the shop, and
-- two buttons for the platform: resolved, or rejected. No photo of the bruised
-- fruit, no way for the platform to ask a question, no refund from the decision
-- itself — and two defects on top:
--
-- * `admin_resolve_dispute` wrote the administrator's note into
--   `merchant_reply`. Its own comment says "appended rather than overwriting";
--   it overwrote. The shop's answer was lost, and the shopper read the
--   platform's decision under the label « réponse du commerce ».
-- * Nothing told the shopper what was decided, or why.
--
-- What changes:
--
-- * `dispute_messages` — the thread. The shopper, the shop and the platform
--   each add messages, each with up to three photos. One thread, read by all
--   three: each side sees what the other said, as they already did.
-- * The platform can ask one side a question (`kind = 'request'`); the dispute
--   then says whom it is waiting on (`disputes.waiting_on`).
-- * The decision has a place of its own: `disputes.resolution` (the
--   explanation) and `disputes.refund_amount_cad` (what was given back with
--   it), and it is the last message of the thread (`kind = 'decision'`).
--   `merchant_reply` goes back to being the shop's first answer, which is what
--   app builds already on phones read.
-- * `dispute-attachments` — a private bucket for the photos. No Storage policy,
--   like the couriers' documents: uploads go through signed upload URLs the API
--   issues for a path it chose, reads through signed URLs it issues to the
--   three parties.
--
-- Additive for everything already running: the old columns stay and keep their
-- meaning, and `admin_resolve_dispute` keeps accepting the five arguments the
-- server deployed today sends (the sixth has a default).

create type public.dispute_author as enum ('customer', 'merchant', 'admin');
--> statement-breakpoint

create type public.dispute_message_kind as enum (
  'message',
  -- The platform asks one side for something before deciding.
  'request',
  -- The platform's decision: the last message of a thread.
  'decision'
);
--> statement-breakpoint

alter table public.disputes
  -- Why the platform decided what it decided. Null until it has.
  add column resolution text,
  -- What was refunded with the decision, if anything. The order's own
  -- `refund_amount_cad` is the money; this is the decision's record of it.
  add column refund_amount_cad numeric(10, 2),
  -- Whom the platform asked a question that has not been answered yet.
  add column waiting_on public.dispute_author;
--> statement-breakpoint

alter table public.disputes
  add constraint disputes_waiting_on_a_party check (waiting_on is null or waiting_on in ('customer', 'merchant'));
--> statement-breakpoint

create table public.dispute_messages (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.disputes (order_id) on delete cascade,
  author public.dispute_author not null,
  -- Who wrote it. Null on a message rebuilt from before this table existed
  -- when the writer cannot be told.
  author_id uuid references public.profiles (id),
  kind public.dispute_message_kind not null default 'message',
  -- On a request: the side the platform is asking.
  addressed_to public.dispute_author,
  body text not null,
  -- Paths in the `dispute-attachments` bucket, `<order_id>/<file>`.
  attachments text[] not null default '{}',
  -- The clock, not the transaction's start: two messages written in one
  -- transaction (a reply, then the decision) still read in the order written.
  created_at timestamptz not null default clock_timestamp(),
  constraint dispute_messages_says_something check (btrim(body) <> '' or cardinality(attachments) > 0),
  constraint dispute_messages_three_photos check (cardinality(attachments) <= 3),
  constraint dispute_messages_request_shape check (
    (kind = 'request' and author = 'admin' and addressed_to in ('customer', 'merchant'))
    or (kind <> 'request' and addressed_to is null)
  ),
  constraint dispute_messages_decision_is_the_platforms check (kind <> 'decision' or author = 'admin')
);
--> statement-breakpoint

comment on table public.dispute_messages is
  'The thread of a dispute: what the shopper, the shop and the platform wrote, in order, with their photos.';
--> statement-breakpoint

-- A thread is always read whole, oldest first.
create index dispute_messages_order_created_idx on public.dispute_messages (order_id, created_at);
--> statement-breakpoint

-- ── who may read it ─────────────────────────────────────────────────────────
--
-- Written by the API alone (service role). Read by the administrators and by
-- the two sides of the order — the same readers as `disputes`.

alter table public.dispute_messages enable row level security;
--> statement-breakpoint
revoke all on public.dispute_messages from anon, authenticated;
--> statement-breakpoint
grant select on public.dispute_messages to authenticated;
--> statement-breakpoint
grant all on public.dispute_messages to service_role;
--> statement-breakpoint

create policy dispute_messages_select_admin on public.dispute_messages
  for select to authenticated
  using ((select private.is_admin()));
--> statement-breakpoint

create policy dispute_messages_select_own on public.dispute_messages
  for select to authenticated
  using (private.owns_order_as_customer(order_id) or private.owns_order_as_merchant(order_id));
--> statement-breakpoint

-- ── the photos ──────────────────────────────────────────────────────────────

-- Photos only, and only formats every reader can draw: Android and Chrome draw
-- no HEIC, and the other side of a dispute may be on either. 8 MB is a phone
-- photo at the quality the app sends, with room.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('dispute-attachments', 'dispute-attachments', false, 8388608, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;
--> statement-breakpoint

-- ── what was already there ──────────────────────────────────────────────────
--
-- Every existing dispute gets its thread, rebuilt from its columns.

-- The shopper's words.
insert into public.dispute_messages (order_id, author, author_id, kind, body, created_at)
select d.order_id, 'customer', o.customer_id, 'message', d.message, d.opened_at
  from public.disputes d
  join public.orders o on o.id = d.order_id;
--> statement-breakpoint

-- A decided dispute whose `merchant_reply` is word for word the note the audit
-- log holds for its decision: that is the administrator's note, written over
-- the shop's answer. It moves to where it belongs. The shop's own words, if it
-- had answered, are gone — nothing kept them.
with decided as (
  select d.order_id, d.merchant_reply, d.resolved_by, d.resolved_at
    from public.disputes d
   where d.status in ('resolved', 'rejected')
     and d.merchant_reply is not null
     and exists (
       select 1 from public.admin_audit_log a
        where a.action = 'dispute.resolve' and a.subject_id = d.order_id and a.reason = d.merchant_reply
     )
), moved as (
  update public.disputes d
     set resolution = decided.merchant_reply,
         merchant_reply = null,
         answered_at = null
    from decided
   where d.order_id = decided.order_id
  returning d.order_id, d.resolution, decided.resolved_by, decided.resolved_at
)
insert into public.dispute_messages (order_id, author, author_id, kind, body, created_at)
select m.order_id, 'admin', m.resolved_by, 'decision', m.resolution, coalesce(m.resolved_at, now())
  from moved m;
--> statement-breakpoint

-- What is left in `merchant_reply` is a shop's answer.
insert into public.dispute_messages (order_id, author, author_id, kind, body, created_at)
select d.order_id, 'merchant', v.owner_id, 'message', d.merchant_reply,
       -- After the shopper's message, whatever the stored time says.
       greatest(coalesce(d.answered_at, d.opened_at), d.opened_at + interval '1 second')
  from public.disputes d
  join public.orders o on o.id = d.order_id
  join public.vendors v on v.id = o.vendor_id
 where d.merchant_reply is not null;
--> statement-breakpoint

-- ── opening one ─────────────────────────────────────────────────────────────

/*
 * The shopper opens a dispute: the row and the first message of its thread,
 * together. A second one on the same order violates the primary key, which is
 * how the API tells — what the shopper first said is not rewritten.
 */
create function public.dispute_open(
  p_order_id uuid,
  p_customer_id uuid,
  p_reason text,
  p_message text,
  p_attachments text[] default '{}'
)
returns public.disputes
language plpgsql
set search_path to ''
as $$
declare
  v_row public.disputes;
begin
  insert into public.disputes (order_id, reason, message, status)
  values (p_order_id, p_reason::public.dispute_reason, p_message, 'open')
  returning * into v_row;

  insert into public.dispute_messages (order_id, author, author_id, kind, body, attachments, created_at)
  values (p_order_id, 'customer', p_customer_id, 'message', p_message, coalesce(p_attachments, '{}'), v_row.opened_at);

  return v_row;
end;
$$;
--> statement-breakpoint

revoke execute on function public.dispute_open(uuid, uuid, text, text, text[]) from public, anon, authenticated;
--> statement-breakpoint
grant execute on function public.dispute_open(uuid, uuid, text, text, text[]) to service_role;
--> statement-breakpoint

-- ── adding to one ───────────────────────────────────────────────────────────

/*
 * One more message in a dispute's thread, and what it changes on the dispute.
 *
 *   the shop      → its first message is also `merchant_reply` (what builds
 *                   already on phones read), and an `open` dispute becomes
 *                   `answered`;
 *   the platform  → with `p_addressed_to`, a request: the dispute now waits on
 *                   that side, and the question is in the audit log;
 *   either side   → answering clears a wait that was on them.
 *
 * A decided dispute takes nothing more (SGB13). Sixty messages is the end of a
 * thread (SGB14): a case file, not a chat.
 */
create function public.dispute_post_message(
  p_order_id uuid,
  p_author text,
  p_author_id uuid,
  p_body text,
  p_attachments text[] default '{}',
  p_addressed_to text default null
)
returns public.dispute_messages
language plpgsql
set search_path to ''
as $$
declare
  v_dispute public.disputes;
  v_author public.dispute_author := p_author::public.dispute_author;
  v_to public.dispute_author := p_addressed_to::public.dispute_author;
  v_message public.dispute_messages;
begin
  -- Locked: two messages arriving together are counted one after the other.
  select * into v_dispute from public.disputes where order_id = p_order_id for update;
  if v_dispute.order_id is null then
    raise exception using errcode = 'SGB05', message = 'No dispute on this order';
  end if;
  if v_dispute.status in ('resolved', 'rejected') then
    raise exception using errcode = 'SGB13', message = 'This dispute is closed';
  end if;
  if (select count(*) from public.dispute_messages m where m.order_id = p_order_id) >= 60 then
    raise exception using errcode = 'SGB14', message = 'This dispute has reached its message limit';
  end if;
  if v_to is not null and v_author <> 'admin' then
    raise exception using errcode = '22023', message = 'Only the platform addresses a request';
  end if;

  insert into public.dispute_messages (order_id, author, author_id, kind, addressed_to, body, attachments)
  values (
    p_order_id, v_author, p_author_id,
    case when v_to is not null then 'request'::public.dispute_message_kind else 'message'::public.dispute_message_kind end,
    v_to, coalesce(p_body, ''), coalesce(p_attachments, '{}')
  )
  returning * into v_message;

  if v_author = 'merchant' then
    update public.disputes
       set merchant_reply = coalesce(merchant_reply, nullif(btrim(p_body), '')),
           answered_at = coalesce(answered_at, v_message.created_at),
           status = case when status = 'open' then 'answered'::public.dispute_status else status end,
           waiting_on = case when waiting_on = 'merchant' then null else waiting_on end
     where order_id = p_order_id;
  elsif v_author = 'customer' then
    update public.disputes
       set waiting_on = case when waiting_on = 'customer' then null else waiting_on end
     where order_id = p_order_id;
  elsif v_to is not null then
    update public.disputes set waiting_on = v_to where order_id = p_order_id;

    perform private.admin_audit_write(
      p_author_id, 'dispute.request', 'dispute'::public.audit_subject,
      p_order_id, null, p_body,
      jsonb_build_object('waitingOn', jsonb_build_object('from', v_dispute.waiting_on, 'to', v_to))
    );
  end if;

  return v_message;
end;
$$;
--> statement-breakpoint

revoke execute on function public.dispute_post_message(uuid, text, uuid, text, text[], text) from public, anon, authenticated;
--> statement-breakpoint
grant execute on function public.dispute_post_message(uuid, text, uuid, text, text[], text) to service_role;
--> statement-breakpoint

-- ── deciding one ────────────────────────────────────────────────────────────

-- A sixth argument changes the signature, so the old function is dropped rather
-- than replaced — `create or replace` would leave both, and PostgREST refuses
-- to choose between two functions a call could mean. The new argument has a
-- default: the server deployed today keeps calling with five.
drop function public.admin_resolve_dispute(uuid, uuid, text, text, jsonb);
--> statement-breakpoint

/*
 * The platform's decision on a dispute, and its audit entry, or neither.
 *
 * The explanation goes to `resolution` and closes the thread as its last
 * message. `merchant_reply` is not touched: it is the shop's. Only a dispute
 * still waiting for a decision takes one (SGB05 otherwise) — the API checks
 * first, and this is what holds when two administrators decide at once.
 */
create function public.admin_resolve_dispute(
  p_admin_id uuid,
  p_order_id uuid,
  p_outcome text,
  p_note text,
  p_changes jsonb,
  p_refund_amount_cad numeric default null
)
returns public.disputes
language plpgsql
set search_path to ''
as $$
declare
  v_row public.disputes;
begin
  update public.disputes
     set status = p_outcome::public.dispute_status,
         resolved_by = p_admin_id,
         resolved_at = now(),
         resolution = p_note,
         refund_amount_cad = p_refund_amount_cad,
         waiting_on = null
   where order_id = p_order_id
     and status in ('open', 'answered')
  returning * into v_row;

  if v_row.order_id is null then
    raise exception using errcode = 'SGB05', message = 'No dispute awaiting a decision on this order';
  end if;

  insert into public.dispute_messages (order_id, author, author_id, kind, body)
  values (p_order_id, 'admin', p_admin_id, 'decision', p_note);

  perform private.admin_audit_write(
    p_admin_id, 'dispute.resolve', 'dispute'::public.audit_subject,
    -- Keyed by order, because that is what a dispute is keyed by here and what
    -- a reader will have in hand.
    p_order_id, null, p_note, p_changes
  );

  return v_row;
end;
$$;
--> statement-breakpoint

revoke execute on function public.admin_resolve_dispute(uuid, uuid, text, text, jsonb, numeric) from public, anon, authenticated;
--> statement-breakpoint
grant execute on function public.admin_resolve_dispute(uuid, uuid, text, text, jsonb, numeric) to service_role;
