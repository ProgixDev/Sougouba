-- Photos on a shop's report and on its conversation (asked 2026-12-01).
--
-- A report is often about something that has to be seen: a bag as the courier
-- left it, a screenshot of a payment, a receipt. Since 0082 the shop and the
-- back office write to each other on a report; neither could show the other
-- anything. Both now can, the way the two sides of a dispute do (0070): up to
-- three photos on the report itself and on each message after it.
--
-- * `shop-issue-attachments` — a private bucket of its own, not the disputes':
--   its readers are different (the shop and the administrators, never the
--   shopper or the courier a report may be about). No Storage policy: nothing
--   reads or writes it but the API, which signs a one-shot upload URL under the
--   order and short-lived links for reading.
-- * `vendor_issues.attachments` — the photos sent with the report.
-- * `vendor_issue_messages.attachments` — the photos of one message. A message
--   may now be photos alone: « says something » becomes words or a photo.
--
-- Paths are `<order_id>/<file>`, named by the API. `vendor_issue_post` takes
-- them; that they are this order's, and are there, is checked by the API
-- before it calls (`assertShopIssueAttachments`), as for a dispute.
--
-- Apply before the server that reads these is deployed. The server deployed
-- before it keeps working: the function's new argument has a default.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('shop-issue-attachments', 'shop-issue-attachments', false, 8388608, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;
--> statement-breakpoint

alter table public.vendor_issues
  add column attachments text[] not null default '{}';
--> statement-breakpoint
alter table public.vendor_issues
  add constraint vendor_issues_three_photos check (cardinality(attachments) <= 3);
--> statement-breakpoint

comment on column public.vendor_issues.attachments is
  'Paths in the shop-issue-attachments bucket, <order_id>/<file>: the photos sent with the report.';
--> statement-breakpoint

alter table public.vendor_issue_messages
  add column attachments text[] not null default '{}';
--> statement-breakpoint

-- A message is words, or photos, or both.
alter table public.vendor_issue_messages drop constraint vendor_issue_messages_says_something;
--> statement-breakpoint
alter table public.vendor_issue_messages
  add constraint vendor_issue_messages_says_something check (btrim(body) <> '' or cardinality(attachments) > 0);
--> statement-breakpoint
alter table public.vendor_issue_messages
  add constraint vendor_issue_messages_three_photos check (cardinality(attachments) <= 3);
--> statement-breakpoint

-- ── writing a message, with its photos ──────────────────────────────────────

-- One more argument, so the four-argument function goes: left beside the new
-- one, a call with four arguments would match both.
drop function public.vendor_issue_post(uuid, public.vendor_issue_author, uuid, text);
--> statement-breakpoint

/*
 * Add a message to a shop's report, and note whose turn it now is — as
 * migration 0082 left it, with the photos the message carries.
 *
 *   SGB05  there is no report on this order;
 *   SGB17  the report is closed.
 *
 * An administrator's message is logged with the message itself
 * (`vendor_issue.message`, against the order) and how many photos went with
 * it, in the same transaction.
 */
create function public.vendor_issue_post(
  p_order_id uuid,
  p_author public.vendor_issue_author,
  p_author_id uuid,
  p_body text,
  p_attachments text[] default '{}'
)
returns public.vendor_issue_messages
language plpgsql
set search_path = ''
as $function$
declare
  v_status public.vendor_issue_status;
  v_row public.vendor_issue_messages;
  v_photos text[] := coalesce(p_attachments, '{}');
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

  insert into public.vendor_issue_messages (order_id, author, author_id, body, attachments)
  values (p_order_id, p_author, p_author_id, btrim(coalesce(p_body, '')), v_photos)
  returning * into v_row;

  update public.vendor_issues
     set awaiting_shop = (p_author = 'admin'::public.vendor_issue_author)
   where order_id = p_order_id;

  if p_author = 'admin'::public.vendor_issue_author then
    perform private.admin_audit_write(
      p_author_id, 'vendor_issue.message', 'order'::public.audit_subject,
      p_order_id, null, nullif(btrim(coalesce(p_body, '')), ''),
      case when cardinality(v_photos) > 0 then jsonb_build_object('photos', cardinality(v_photos)) else null end
    );
  end if;

  return v_row;
end;
$function$;
--> statement-breakpoint

revoke execute on function public.vendor_issue_post(uuid, public.vendor_issue_author, uuid, text, text[]) from public, anon, authenticated;
--> statement-breakpoint
grant execute on function public.vendor_issue_post(uuid, public.vendor_issue_author, uuid, text, text[]) to service_role;
--> statement-breakpoint

notify pgrst, 'reload schema';
