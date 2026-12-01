-- A courier can ask to change their file, and the back office decides (asked 2026-12-01).
--
-- A courier's vehicle, plate, licence and insurance were written once, when
-- they registered, and could be touched again only if an administrator sent
-- the file back for corrections. Insurance runs out every year; a scooter gets
-- sold for a bike; a bike courier buys a car. There was no way to say so: the
-- file stayed as it was the day it was approved, and a renewed policy had
-- nowhere to go.
--
-- The way the big platforms do it: the courier sends the change from the app,
-- with the papers it calls for, **and goes on working on the file as it stands**
-- until someone has looked. Approving puts the new answers on the file;
-- refusing leaves it untouched and says why.
--
-- * `courier_change_requests` — one request: the whole of what the courier
--   wants the file to say (name, vehicle, and for a motor vehicle its plate,
--   licence and insurance), the new papers sent with it, and what the file said
--   when it was asked (`previous`) — so a review reads « was / asked » even
--   after the file has moved on. One waiting request per courier: a second
--   replaces the first.
-- * A courier's **name** changes this way too, with a piece of ID: it is what a
--   customer is shown at the door, and until now anyone holding the account
--   could rewrite it.
-- * `courier_insurance.expiry_reminded_for` / `expired_notified_for` — which
--   expiry a courier has already been warned about, and told has passed, so
--   each is said once per policy and again for the next one.
--
-- Papers are kept where a file's always were: the private `courier-documents`
-- bucket, under `applications/<account>/`, named by the API. A paper that a
-- request replaces, and the papers of a request that is refused, cancelled or
-- replaced, are listed by these functions for the API to remove — Storage
-- does not delete from SQL.
--
-- Additive: nothing here changes a file, and the server deployed before it
-- does not know any of it.

create type public.courier_change_status as enum ('pending', 'approved', 'rejected', 'cancelled');
--> statement-breakpoint

create table public.courier_change_requests (
  id uuid primary key default gen_random_uuid(),
  courier_id uuid not null references public.couriers (id) on delete cascade,
  status public.courier_change_status not null default 'pending',
  -- What the courier wants the file to say. The whole answer, not a difference:
  -- what a reviewer approves is a file, and a file is all of it.
  full_name text not null,
  vehicle public.vehicle_type not null,
  plate text,
  licence_number text,
  insurer_name text,
  policy_number text,
  -- `MM/YYYY`, as `courier_insurance.expiry` keeps it.
  insurance_expiry text,
  -- New papers sent with the request. Null: the one on the file stays.
  id_document_path text,
  licence_document_path text,
  insurance_document_path text,
  -- The courier's own words, when they had any.
  note text,
  -- What the file said when the request was made.
  previous jsonb not null,
  created_at timestamptz not null default now(),
  reviewed_by uuid references public.profiles (id),
  reviewed_at timestamptz,
  -- What the administrator answered: required to refuse, optional to approve.
  review_note text,
  constraint courier_change_requests_motor_is_complete check (
    vehicle = 'bike'
    or (plate is not null and licence_number is not null and insurer_name is not null
        and policy_number is not null and insurance_expiry is not null)
  ),
  constraint courier_change_requests_decision check (
    (status in ('pending', 'cancelled') and reviewed_by is null and reviewed_at is null)
    or (status in ('approved', 'rejected') and reviewed_at is not null)
  ),
  constraint courier_change_requests_refusal_says_why check (status <> 'rejected' or btrim(coalesce(review_note, '')) <> '')
);
--> statement-breakpoint

comment on table public.courier_change_requests is
  'A change a courier asked to their approved file — name, vehicle, licence, insurance — for the back office to approve or refuse. The file is untouched until it is approved.';
--> statement-breakpoint

-- One waiting request per courier.
create unique index courier_change_requests_one_pending on public.courier_change_requests (courier_id) where status = 'pending';
--> statement-breakpoint
-- The queue is read waiting-first, oldest first; a courier's own are read newest first.
create index courier_change_requests_status_created_idx on public.courier_change_requests (status, created_at);
--> statement-breakpoint
create index courier_change_requests_courier_created_idx on public.courier_change_requests (courier_id, created_at desc);
--> statement-breakpoint

alter table public.courier_insurance
  add column expiry_reminded_for text,
  add column expired_notified_for text;
--> statement-breakpoint

comment on column public.courier_insurance.expiry_reminded_for is
  'The expiry (MM/YYYY) the courier was last warned is coming. Compared with expiry: a renewed policy is warned about again.';
--> statement-breakpoint
comment on column public.courier_insurance.expired_notified_for is
  'The expiry (MM/YYYY) the courier was last told has passed.';
--> statement-breakpoint

-- ── who may read it ─────────────────────────────────────────────────────────
--
-- Written and decided by the API alone (service role). Readable by the
-- administrators and by the courier whose file it is.

alter table public.courier_change_requests enable row level security;
--> statement-breakpoint
revoke all on public.courier_change_requests from anon, authenticated;
--> statement-breakpoint
grant select on public.courier_change_requests to authenticated;
--> statement-breakpoint
grant all on public.courier_change_requests to service_role;
--> statement-breakpoint

-- Wrapped in a select so the answer is worked out once per query, not per row.
create policy courier_change_requests_select_admin on public.courier_change_requests
  for select to authenticated
  using ((select private.is_admin()));
--> statement-breakpoint

create policy courier_change_requests_select_own on public.courier_change_requests
  for select to authenticated
  using (exists (select 1 from public.couriers c where c.id = courier_id and c.user_id = (select auth.uid())));
--> statement-breakpoint

-- ── asking ──────────────────────────────────────────────────────────────────

/*
 * A courier asks for their file to be changed. Changes nothing on the file.
 *
 *   SGB05  the account has no courier file;
 *   SGB06  the file is not approved — one still being read, or sent back, is
 *          corrected through `courier_reapply`, not here;
 *   22023  a paper named is not this account's upload, or is not there.
 *
 * A request already waiting gives way to this one. Returns the new request's
 * id and the papers of the one it replaced, which were never accepted, for the
 * API to remove.
 *
 * What the request must carry — a paper for what changed, something that
 * differs from the file — is the API's to check, where the sentence a courier
 * reads is written. Logged under the courier's own name, like a resubmission.
 */
create function public.courier_request_change(
  p_user_id uuid,
  p_full_name text,
  p_vehicle text,
  p_plate text default null,
  p_licence_number text default null,
  p_insurer_name text default null,
  p_policy_number text default null,
  p_insurance_expiry text default null,
  p_id_document_path text default null,
  p_licence_document_path text default null,
  p_insurance_document_path text default null,
  p_note text default null
)
returns jsonb
language plpgsql
set search_path = ''
as $function$
declare
  v_courier public.couriers;
  v_ins     public.courier_insurance;
  v_prefix  text := 'applications/' || p_user_id::text || '/';
  v_motor   boolean := p_vehicle <> 'bike';
  v_doc     record;
  v_dropped text[];
  v_id      uuid;
begin
  select * into v_courier from public.couriers where user_id = p_user_id for update;
  if v_courier.id is null then
    raise exception using errcode = 'SGB05', message = 'This account has no courier file';
  end if;
  if v_courier.status <> 'approved' then
    raise exception using errcode = 'SGB06', message = 'Only an approved file can ask for a change';
  end if;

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

  select * into v_ins from public.courier_insurance where courier_id = v_courier.id;

  -- A request already waiting gives way: its papers were never accepted.
  with gone as (
    update public.courier_change_requests r
       set status = 'cancelled'
     where r.courier_id = v_courier.id and r.status = 'pending'
    returning r.id_document_path, r.licence_document_path, r.insurance_document_path
  )
  select coalesce(array_agg(p.path), '{}') into v_dropped
    from gone, unnest(array[gone.id_document_path, gone.licence_document_path, gone.insurance_document_path]) as p(path)
   where p.path is not null
     and p.path is distinct from p_id_document_path
     and p.path is distinct from p_licence_document_path
     and p.path is distinct from p_insurance_document_path;

  insert into public.courier_change_requests (
    courier_id, full_name, vehicle, plate, licence_number,
    insurer_name, policy_number, insurance_expiry,
    id_document_path, licence_document_path, insurance_document_path,
    note, previous
  ) values (
    v_courier.id, btrim(p_full_name), p_vehicle::public.vehicle_type,
    case when v_motor then p_plate end,
    case when v_motor then p_licence_number end,
    case when v_motor then p_insurer_name end,
    case when v_motor then p_policy_number end,
    case when v_motor then p_insurance_expiry end,
    p_id_document_path,
    -- A bike shows neither, whatever was sent.
    case when v_motor then p_licence_document_path end,
    case when v_motor then p_insurance_document_path end,
    nullif(btrim(coalesce(p_note, '')), ''),
    jsonb_build_object(
      'fullName', v_courier.full_name,
      'vehicle', v_courier.vehicle,
      'plate', v_courier.plate,
      'licenceNumber', v_courier.licence_number,
      'insurerName', v_ins.insurer_name,
      'policyNumber', v_ins.policy_number,
      'insuranceExpiry', v_ins.expiry
    )
  )
  returning id into v_id;

  insert into public.admin_audit_log (
    actor_id, actor_name, action, subject_type, subject_id, subject_label, reason, changes
  ) values (
    null, v_courier.full_name, 'courier.change_request', 'courier'::public.audit_subject,
    v_courier.id, v_courier.full_name, nullif(btrim(coalesce(p_note, '')), ''), null
  );

  return jsonb_build_object('id', v_id, 'dropped', to_jsonb(v_dropped));
end;
$function$;
--> statement-breakpoint

/*
 * A courier takes back the request that is waiting. Returns whether there was
 * one, and its papers for the API to remove.
 */
create function public.courier_cancel_change(p_user_id uuid)
returns jsonb
language plpgsql
set search_path = ''
as $function$
declare
  v_dropped text[];
  v_count integer;
begin
  with gone as (
    update public.courier_change_requests r
       set status = 'cancelled'
      from public.couriers c
     where c.id = r.courier_id and c.user_id = p_user_id and r.status = 'pending'
    returning r.id_document_path, r.licence_document_path, r.insurance_document_path
  )
  select count(*), coalesce(array_agg(p.path) filter (where p.path is not null), '{}')
    into v_count, v_dropped
    from gone
    left join lateral unnest(array[gone.id_document_path, gone.licence_document_path, gone.insurance_document_path]) as p(path) on true;

  return jsonb_build_object('cancelled', v_count > 0, 'dropped', to_jsonb(v_dropped));
end;
$function$;
--> statement-breakpoint

-- ── deciding ────────────────────────────────────────────────────────────────

/*
 * An administrator approves or refuses a courier's request.
 *
 *   SGB05  no such request;
 *   SGB06  it is not waiting any more — decided, cancelled or replaced since
 *          the page was opened;
 *   22023  a refusal with no reason.
 *
 * **Approving** writes the request onto the file in one transaction: the name
 * and the vehicle, and for a motor vehicle its plate, licence and insurance —
 * a bike keeps neither, including the ones a scooter had before it became one.
 * A paper the request sent takes the place of the one on file; one it did not
 * send stays. **Refusing** changes nothing on the file.
 *
 * Returns whose file it was, and the papers the API is to remove: the ones an
 * approval replaced, or the ones a refused request sent. Logged with what
 * changed (`courier.change_approve`, `courier.change_reject`).
 */
create function public.admin_decide_courier_change(
  p_admin_id uuid,
  p_request_id uuid,
  p_approve boolean,
  p_note text default null
)
returns jsonb
language plpgsql
set search_path = ''
as $function$
declare
  v_req       public.courier_change_requests;
  v_courier   public.couriers;
  v_ins       public.courier_insurance;
  v_old       public.courier_documents;
  v_motor     boolean;
  v_id        text;
  v_licence   text;
  v_insurance text;
  v_removed   text[] := '{}';
  v_note      text := nullif(btrim(coalesce(p_note, '')), '');
  v_changes   jsonb;
begin
  select * into v_req from public.courier_change_requests where id = p_request_id for update;
  if v_req.id is null then
    raise exception using errcode = 'SGB05', message = 'No such change request';
  end if;
  if v_req.status <> 'pending' then
    raise exception using errcode = 'SGB06', message = 'This request is no longer waiting';
  end if;

  select * into v_courier from public.couriers where id = v_req.courier_id for update;

  if not p_approve then
    if v_note is null then
      raise exception 'A refusal needs a reason' using errcode = '22023';
    end if;

    update public.courier_change_requests
       set status = 'rejected', reviewed_by = p_admin_id, reviewed_at = now(), review_note = v_note
     where id = v_req.id;

    -- Its papers were never accepted.
    select coalesce(array_agg(p.path), '{}') into v_removed
      from unnest(array[v_req.id_document_path, v_req.licence_document_path, v_req.insurance_document_path]) as p(path)
     where p.path is not null;

    perform private.admin_audit_write(
      p_admin_id, 'courier.change_reject', 'courier'::public.audit_subject,
      v_courier.id, v_courier.full_name, v_note, null
    );

    return jsonb_build_object('courierId', v_courier.id, 'userId', v_courier.user_id, 'status', 'rejected', 'removed', to_jsonb(v_removed));
  end if;

  v_motor := v_req.vehicle <> 'bike';
  select * into v_ins from public.courier_insurance where courier_id = v_courier.id;
  select * into v_old from public.courier_documents where courier_id = v_courier.id;

  -- What changed, as it stands now — the file may have moved since the request was made.
  v_changes := jsonb_strip_nulls(jsonb_build_object(
    'fullName', case when v_courier.full_name is distinct from v_req.full_name
                     then jsonb_build_object('from', v_courier.full_name, 'to', v_req.full_name) end,
    'vehicle', case when v_courier.vehicle is distinct from v_req.vehicle
                    then jsonb_build_object('from', v_courier.vehicle, 'to', v_req.vehicle) end,
    'plate', case when v_courier.plate is distinct from v_req.plate
                  then jsonb_build_object('from', v_courier.plate, 'to', v_req.plate) end,
    'licenceNumber', case when v_courier.licence_number is distinct from v_req.licence_number
                          then jsonb_build_object('from', v_courier.licence_number, 'to', v_req.licence_number) end,
    'insurerName', case when v_ins.insurer_name is distinct from v_req.insurer_name
                        then jsonb_build_object('from', v_ins.insurer_name, 'to', v_req.insurer_name) end,
    'policyNumber', case when v_ins.policy_number is distinct from v_req.policy_number
                         then jsonb_build_object('from', v_ins.policy_number, 'to', v_req.policy_number) end,
    'insuranceExpiry', case when v_ins.expiry is distinct from v_req.insurance_expiry
                            then jsonb_build_object('from', v_ins.expiry, 'to', v_req.insurance_expiry) end
  ));

  -- The papers the file carries afterwards: the new one where one was sent,
  -- the one already on file otherwise — and for a bike, the ID alone.
  v_id := coalesce(v_req.id_document_path, v_old.id_document_path);
  v_licence := case when v_motor then coalesce(v_req.licence_document_path, v_old.licence_document_path) end;
  v_insurance := case when v_motor then coalesce(v_req.insurance_document_path, v_old.insurance_document_path) end;

  select coalesce(array_agg(o.path), '{}') into v_removed
    from unnest(array[v_old.id_document_path, v_old.licence_document_path, v_old.insurance_document_path]) as o(path)
   where o.path is not null
     and o.path is distinct from v_id
     and o.path is distinct from v_licence
     and o.path is distinct from v_insurance;

  update public.couriers
     set full_name = v_req.full_name,
         vehicle = v_req.vehicle,
         plate = case when v_motor then v_req.plate end,
         licence_number = case when v_motor then v_req.licence_number end
   where id = v_courier.id;

  delete from public.courier_insurance where courier_id = v_courier.id;
  if v_motor then
    insert into public.courier_insurance (courier_id, insurer_name, policy_number, expiry)
    values (v_courier.id, v_req.insurer_name, v_req.policy_number, v_req.insurance_expiry);
  end if;

  if v_id is null and v_licence is null and v_insurance is null then
    delete from public.courier_documents where courier_id = v_courier.id;
  else
    insert into public.courier_documents (courier_id, id_document_path, licence_document_path, insurance_document_path, submitted_at)
    values (v_courier.id, v_id, v_licence, v_insurance, now())
    on conflict (courier_id) do update
      set id_document_path = excluded.id_document_path,
          licence_document_path = excluded.licence_document_path,
          insurance_document_path = excluded.insurance_document_path,
          submitted_at = excluded.submitted_at;
  end if;

  update public.courier_change_requests
     set status = 'approved', reviewed_by = p_admin_id, reviewed_at = now(), review_note = v_note
   where id = v_req.id;

  perform private.admin_audit_write(
    p_admin_id, 'courier.change_approve', 'courier'::public.audit_subject,
    v_courier.id, v_req.full_name, v_note, v_changes
  );

  return jsonb_build_object('courierId', v_courier.id, 'userId', v_courier.user_id, 'status', 'approved', 'removed', to_jsonb(v_removed));
end;
$function$;
--> statement-breakpoint

revoke execute on function public.courier_request_change(uuid, text, text, text, text, text, text, text, text, text, text, text) from public, anon, authenticated;
--> statement-breakpoint
grant execute on function public.courier_request_change(uuid, text, text, text, text, text, text, text, text, text, text, text) to service_role;
--> statement-breakpoint
revoke execute on function public.courier_cancel_change(uuid) from public, anon, authenticated;
--> statement-breakpoint
grant execute on function public.courier_cancel_change(uuid) to service_role;
--> statement-breakpoint
revoke execute on function public.admin_decide_courier_change(uuid, uuid, boolean, text) from public, anon, authenticated;
--> statement-breakpoint
grant execute on function public.admin_decide_courier_change(uuid, uuid, boolean, text) to service_role;
--> statement-breakpoint

notify pgrst, 'reload schema';
