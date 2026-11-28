-- A courier's papers, attached to the file (client, 2026-11-28).
--
-- Until now a courier typed a licence number and a policy number and an
-- administrator approved on that: nothing to open, nothing to check the typing
-- against, and a bike courier gave nothing at all beyond a name and a phone.
-- The form even promised that "proof of insurance will be requested during
-- review" — with nowhere in the product to send or to see it.
--
-- From here the application carries the documents themselves, as a shop's
-- already does (0030): a piece of ID for every courier, and for a scooter or a
-- car the driving licence and the proof of insurance.
--
-- Additive. Files already in the queue keep working and simply have no
-- documents; an older build of the app, which cannot attach any, can still
-- apply — the back office shows that the file came without them, and the
-- decision stays the administrator's.

-- ── where the paths are kept ────────────────────────────────────────────────

-- Its own table rather than three columns on `couriers`: that row is read
-- whole by the courier's own screens and joined onto orders, and a path into a
-- private bucket has no business travelling with it.
create table public.courier_documents (
  courier_id uuid primary key references public.couriers (id) on delete cascade,
  id_document_path text,
  licence_document_path text,
  insurance_document_path text,
  submitted_at timestamp with time zone not null default now()
);
--> statement-breakpoint

comment on table public.courier_documents is
  'Paths into the private courier-documents bucket, one row per courier file. Read by the API only, through signed URLs.';
--> statement-breakpoint

-- No policy on purpose: only the API's service role reads or writes this. A
-- courier never needs their own paths back, and nobody else may have them.
alter table public.courier_documents enable row level security;
--> statement-breakpoint
revoke all on table public.courier_documents from anon, authenticated;
--> statement-breakpoint
grant select, insert, update, delete on table public.courier_documents to service_role;
--> statement-breakpoint

-- ── the bucket ──────────────────────────────────────────────────────────────

-- Created empty and unbounded in 0003. Same bounds as a shop's documents:
-- 10 MB, and only formats an administrator can open in a browser. It has no
-- Storage policy, and gets none: uploads go through signed upload URLs the API
-- issues for a path it chose, reads through signed URLs it issues to
-- administrators.
update storage.buckets
   set file_size_limit = 10485760,
       allowed_mime_types = array['application/pdf', 'image/jpeg', 'image/png', 'image/heic']
 where id = 'courier-documents';
--> statement-breakpoint

-- ── the application ─────────────────────────────────────────────────────────

-- Three more arguments change the signature, so the old function is dropped
-- rather than replaced — `create or replace` would leave both, and PostgREST
-- refuses to choose between two functions a call could mean. The new arguments
-- default to null, so the API version still deployed, which names only the
-- first thirteen, keeps working across the gap.
drop function if exists public.courier_apply(
  uuid, text, text, text, text, text, text, text, double precision, double precision, text, text, text
);
--> statement-breakpoint

create function public.courier_apply(
  p_user_id uuid,
  p_full_name text,
  p_phone text,
  p_vehicle text,
  p_plate text,
  p_licence_number text,
  p_city text,
  p_postal_code text,
  p_base_lat double precision,
  p_base_lng double precision,
  p_insurer_name text default null,
  p_policy_number text default null,
  p_insurance_expiry text default null,
  p_id_document_path text default null,
  p_licence_document_path text default null,
  p_insurance_document_path text default null
)
returns uuid
language plpgsql
set search_path = ''
as $function$
declare
  v_id     uuid;
  v_prefix text := 'applications/' || p_user_id::text || '/';
  v_doc    record;
begin
  -- Every document must be one this person actually uploaded, through a URL
  -- the API issued for their own folder. Checked here, in the same transaction
  -- as the insert, so a path cannot be accepted and then turn out to be empty
  -- — or to be somebody else's licence.
  for v_doc in
    select * from (values
      ('id', p_id_document_path),
      ('licence', p_licence_document_path),
      ('insurance', p_insurance_document_path)
    ) as d(kind, path)
    where d.path is not null
  loop
    if not starts_with(v_doc.path, v_prefix)
       or not exists (
         select 1 from storage.objects o
          where o.bucket_id = 'courier-documents' and o.name = v_doc.path
       ) then
      raise exception 'document_not_found:%', v_doc.kind using errcode = '22023';
    end if;
  end loop;

  insert into public.couriers (
    user_id, full_name, phone, vehicle, plate, licence_number,
    city, postal_code, base_lat, base_lng, status, is_online
  ) values (
    p_user_id, p_full_name, p_phone, p_vehicle::public.vehicle_type, p_plate, p_licence_number,
    p_city, p_postal_code, p_base_lat, p_base_lng, 'pending', false
  )
  returning id into v_id;

  if p_vehicle <> 'bike' then
    insert into public.courier_insurance (courier_id, insurer_name, policy_number, expiry)
    values (v_id, p_insurer_name, p_policy_number, p_insurance_expiry);
  end if;

  -- A bike has no licence and no insurance to show: whatever a client sent for
  -- them is not kept, so a file never holds a paper it has no use for.
  if p_id_document_path is not null
     or (p_vehicle <> 'bike' and (p_licence_document_path is not null or p_insurance_document_path is not null)) then
    insert into public.courier_documents (courier_id, id_document_path, licence_document_path, insurance_document_path)
    values (
      v_id,
      p_id_document_path,
      case when p_vehicle <> 'bike' then p_licence_document_path end,
      case when p_vehicle <> 'bike' then p_insurance_document_path end
    );
  end if;

  update public.profiles set courier_id = v_id, updated_at = now() where id = p_user_id;

  return v_id;
end;
$function$;
--> statement-breakpoint

revoke execute on function public.courier_apply(
  uuid, text, text, text, text, text, text, text, double precision, double precision, text, text, text, text, text, text
) from public, anon, authenticated;
--> statement-breakpoint
grant execute on function public.courier_apply(
  uuid, text, text, text, text, text, text, text, double precision, double precision, text, text, text, text, text, text
) to service_role;
