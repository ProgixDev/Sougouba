-- Correcting a file an administrator sent back (client, 2026-11-28).
--
-- 0064 added the status. Getting *into* it needs nothing new: the back
-- office's decision goes through `admin_decide_vendor` / `admin_decide_courier`
-- as every other one does, which take the destination as text and write the
-- audit entry with the administrator's message.
--
-- Getting *out* is the applicant's move, and these two functions are it: the
-- whole application is sent again, the file takes the new answers, and it
-- returns to the queue as `pending`. One statement of rules for each:
--
-- * Only a file that is waiting for corrections can be corrected. A pending
--   one is being read; an approved, refused or suspended one is not the
--   applicant's to rewrite.
-- * A document that is not sent again is kept. The applicant was asked to fix
--   one thing, not to photograph everything twice.
-- * A new document must be this account's own upload, as at registration.
-- * The administrator's message stays on the file through the round trip, so
--   whoever reads the corrected file sees what had been asked. The next
--   decision overwrites it, as it always has.
-- * It is logged, under the applicant's name, beside the request it answers.
--
-- Both return the paths of the documents the correction replaced. The files
-- themselves are removed by the API afterwards: Storage does not allow its
-- objects to be deleted from SQL.

create function public.courier_reapply(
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
returns jsonb
language plpgsql
set search_path = ''
as $function$
declare
  v_courier   public.couriers;
  v_old       public.courier_documents;
  v_prefix    text := 'applications/' || p_user_id::text || '/';
  v_motor     boolean := p_vehicle <> 'bike';
  v_doc       record;
  v_id        text;
  v_licence   text;
  v_insurance text;
  v_replaced  text[];
begin
  select * into v_courier from public.couriers where user_id = p_user_id for update;
  if v_courier.id is null then
    raise exception using errcode = 'SGB05', message = 'This account has no courier file';
  end if;
  if v_courier.status <> 'changes_requested' then
    raise exception using errcode = 'SGB06', message = 'This file is not waiting for corrections';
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

  -- What the file carries afterwards: the new paper where one was sent, the
  -- one already on file otherwise — and for a bike, no licence and no
  -- insurance, including the ones a scooter had before it became one.
  select * into v_old from public.courier_documents where courier_id = v_courier.id;
  v_id := coalesce(p_id_document_path, v_old.id_document_path);
  v_licence := case when v_motor then coalesce(p_licence_document_path, v_old.licence_document_path) end;
  v_insurance := case when v_motor then coalesce(p_insurance_document_path, v_old.insurance_document_path) end;

  select coalesce(array_agg(o.path), '{}') into v_replaced
    from unnest(array[v_old.id_document_path, v_old.licence_document_path, v_old.insurance_document_path]) as o(path)
   where o.path is not null
     and o.path is distinct from v_id
     and o.path is distinct from v_licence
     and o.path is distinct from v_insurance;

  update public.couriers
     set full_name = p_full_name,
         phone = p_phone,
         vehicle = p_vehicle::public.vehicle_type,
         plate = case when v_motor then p_plate end,
         licence_number = case when v_motor then p_licence_number end,
         city = p_city,
         postal_code = p_postal_code,
         base_lat = p_base_lat,
         base_lng = p_base_lng,
         status = 'pending',
         is_online = false
   where id = v_courier.id;

  delete from public.courier_insurance where courier_id = v_courier.id;
  if v_motor then
    insert into public.courier_insurance (courier_id, insurer_name, policy_number, expiry)
    values (v_courier.id, p_insurer_name, p_policy_number, p_insurance_expiry);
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

  insert into public.admin_audit_log (
    actor_id, actor_name, action, subject_type, subject_id, subject_label, reason, changes
  ) values (
    null,
    p_full_name,
    'courier.resubmit',
    'courier'::public.audit_subject,
    v_courier.id,
    p_full_name,
    null,
    jsonb_build_object('status', jsonb_build_object('from', 'changes_requested', 'to', 'pending'))
  );

  return jsonb_build_object('id', v_courier.id, 'replaced', to_jsonb(v_replaced));
end;
$function$;
--> statement-breakpoint

revoke execute on function public.courier_reapply(
  uuid, text, text, text, text, text, text, text, double precision, double precision, text, text, text, text, text, text
) from public, anon, authenticated;
--> statement-breakpoint
grant execute on function public.courier_reapply(
  uuid, text, text, text, text, text, text, text, double precision, double precision, text, text, text, text, text, text
) to service_role;
--> statement-breakpoint

-- The shop's turn. Its type is not among the arguments: the opening sections
-- were written from it at registration, and a grocery that turns out to be a
-- restaurant is a new application, not a correction.
create function public.vendor_reapply(
  p_owner_id uuid,
  p_name text,
  p_specialty_id uuid,
  p_specialty_fr text,
  p_city text,
  p_street text,
  p_postal_code text,
  p_lat double precision,
  p_lng double precision,
  p_delivery_eta_min integer,
  p_is_halal_certified boolean,
  p_legal_name text,
  p_neq text,
  p_gst_number text,
  p_qst_number text,
  p_contact_name text,
  p_contact_phone text,
  p_mapaq_number text,
  p_mapaq_expires_on date,
  p_payout_method text,
  p_id_document_path text default null,
  p_business_number_document_path text default null,
  p_mapaq_document_path text default null,
  p_bank_document_path text default null
)
returns jsonb
language plpgsql
set search_path = ''
as $function$
declare
  v_vendor   public.vendors;
  v_old      public.vendor_registrations;
  v_prefix   text := 'applications/' || p_owner_id::text || '/';
  v_doc      record;
  v_id       text;
  v_business text;
  v_mapaq    text;
  v_bank     text;
  v_replaced text[];
begin
  select * into v_vendor from public.vendors where owner_id = p_owner_id for update;
  if v_vendor.id is null then
    raise exception using errcode = 'SGB05', message = 'This account has no shop';
  end if;
  if v_vendor.status <> 'changes_requested' then
    raise exception using errcode = 'SGB06', message = 'This file is not waiting for corrections';
  end if;

  for v_doc in
    select * from (values
      ('id', p_id_document_path),
      ('business_number', p_business_number_document_path),
      ('mapaq', p_mapaq_document_path),
      ('bank', p_bank_document_path)
    ) as d(kind, path)
    where d.path is not null
  loop
    if not starts_with(v_doc.path, v_prefix)
       or not exists (
         select 1 from storage.objects o
          where o.bucket_id = 'merchant-documents' and o.name = v_doc.path
       ) then
      raise exception 'document_not_found:%', v_doc.kind using errcode = '22023';
    end if;
  end loop;

  select * into v_old from public.vendor_registrations where vendor_id = v_vendor.id;
  v_id := coalesce(p_id_document_path, v_old.id_document_path);
  v_business := coalesce(p_business_number_document_path, v_old.business_number_document_path);
  v_mapaq := coalesce(p_mapaq_document_path, v_old.mapaq_document_path);
  -- Only kept when it is how the merchant is paid — a bank letter attached and
  -- then un-chosen is not a file the platform should hold.
  v_bank := case when p_payout_method = 'bank_document' then coalesce(p_bank_document_path, v_old.bank_document_path) end;

  -- The same list registration enforces, checked on what the file will carry
  -- rather than on what this request happens to contain.
  if v_id is null then
    raise exception 'document_missing:id' using errcode = '22023';
  end if;
  if v_mapaq is null then
    raise exception 'document_missing:mapaq' using errcode = '22023';
  end if;
  if p_neq is null and v_business is null then
    raise exception 'document_missing:business_number' using errcode = '22023';
  end if;
  if p_payout_method = 'bank_document' and v_bank is null then
    raise exception 'document_missing:bank' using errcode = '22023';
  end if;

  select coalesce(array_agg(o.path), '{}') into v_replaced
    from unnest(array[
      v_old.id_document_path, v_old.business_number_document_path, v_old.mapaq_document_path, v_old.bank_document_path
    ]) as o(path)
   where o.path is not null
     and o.path is distinct from v_id
     and o.path is distinct from v_business
     and o.path is distinct from v_mapaq
     and o.path is distinct from v_bank;

  -- The slug is left alone: it is the shop's address, and a corrected name
  -- does not need a new one.
  update public.vendors
     set name = p_name,
         specialty_id = p_specialty_id,
         specialty_fr = p_specialty_fr,
         city = p_city,
         neighborhood = p_city,
         address_street = p_street,
         address_postal_code = p_postal_code,
         address_lat = p_lat,
         address_lng = p_lng,
         delivery_eta_min = p_delivery_eta_min,
         is_halal_certified = p_is_halal_certified,
         status = 'pending',
         updated_at = now()
   where id = v_vendor.id;

  insert into public.vendor_registrations (
    vendor_id, legal_name, neq, gst_number, qst_number,
    contact_name, contact_phone, mapaq_number, mapaq_expires_on, payout_method,
    id_document_path, business_number_document_path, mapaq_document_path, bank_document_path, submitted_at
  ) values (
    v_vendor.id, p_legal_name, p_neq, p_gst_number, p_qst_number,
    p_contact_name, p_contact_phone, p_mapaq_number, p_mapaq_expires_on, p_payout_method,
    v_id, v_business, v_mapaq, v_bank, now()
  )
  on conflict (vendor_id) do update
    set legal_name = excluded.legal_name,
        neq = excluded.neq,
        gst_number = excluded.gst_number,
        qst_number = excluded.qst_number,
        contact_name = excluded.contact_name,
        contact_phone = excluded.contact_phone,
        mapaq_number = excluded.mapaq_number,
        mapaq_expires_on = excluded.mapaq_expires_on,
        payout_method = excluded.payout_method,
        id_document_path = excluded.id_document_path,
        business_number_document_path = excluded.business_number_document_path,
        mapaq_document_path = excluded.mapaq_document_path,
        bank_document_path = excluded.bank_document_path,
        submitted_at = excluded.submitted_at;

  insert into public.admin_audit_log (
    actor_id, actor_name, action, subject_type, subject_id, subject_label, reason, changes
  ) values (
    null,
    p_contact_name,
    'vendor.resubmit',
    'vendor'::public.audit_subject,
    v_vendor.id,
    p_name,
    null,
    jsonb_build_object('status', jsonb_build_object('from', 'changes_requested', 'to', 'pending'))
  );

  return jsonb_build_object('id', v_vendor.id, 'replaced', to_jsonb(v_replaced));
end;
$function$;
--> statement-breakpoint

revoke execute on function public.vendor_reapply(
  uuid, text, uuid, text, text, text, text, double precision, double precision, integer, boolean,
  text, text, text, text, text, text, text, date, text, text, text, text, text
) from public, anon, authenticated;
--> statement-breakpoint
grant execute on function public.vendor_reapply(
  uuid, text, uuid, text, text, text, text, double precision, double precision, integer, boolean,
  text, text, text, text, text, text, text, date, text, text, text, text, text
) to service_role;
