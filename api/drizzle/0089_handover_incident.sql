-- A courier who cannot go on is an incident (asked 2026-12-01).
--
-- 0088 recorded the courier's « Je ne peux plus livrer » on the delivery and
-- listed it with the late deliveries — but the team looks for a courier in
-- trouble in « Incidents livreurs », and the bell counts open incidents. The
-- request now opens one too, with its own reason, `cannot_deliver`; sending
-- another courier closes it.
--
-- The enum value is added on its own and committed before the rest: a value
-- added in a transaction cannot be used in that same transaction.

alter type public.courier_issue_reason add value if not exists 'cannot_deliver';
--> statement-breakpoint

create or replace function public.delivery_request_handover(
  p_order_id uuid,
  p_courier_id uuid,
  p_reason text,
  p_note text default null,
  p_lat double precision default null,
  p_lng double precision default null
)
returns jsonb
language plpgsql
set search_path = ''
as $function$
declare
  v_run public.order_deliveries;
  v_status public.order_status;
  v_lat double precision := p_lat;
  v_lng double precision := p_lng;
  v_now timestamptz := now();
  v_body text;
begin
  select d.* into v_run
    from public.order_deliveries d
   where d.order_id = p_order_id and d.courier_id = p_courier_id
     for update;
  if v_run.order_id is null then
    raise exception using errcode = 'SGB05', message = 'No such run for this courier';
  end if;

  select o.status into v_status from public.orders o where o.id = p_order_id;
  if v_run.picked_up_at is null or v_run.delivered_at is not null or v_status is distinct from 'out_for_delivery'::public.order_status then
    raise exception using errcode = 'SGB06', message = 'This order is not being carried';
  end if;
  if v_run.handover_requested_at is not null then
    raise exception using errcode = 'SGB18', message = 'Already reported';
  end if;

  if v_lat is null or v_lng is null then
    select l.lat, l.lng into v_lat, v_lng
      from public.courier_locations l
     where l.courier_id = p_courier_id and l.order_id = p_order_id
     order by l.recorded_at desc
     limit 1;
  end if;

  update public.order_deliveries
     set handover_requested_at = v_now,
         handover_reason = p_reason,
         handover_note = nullif(btrim(p_note), ''),
         handover_lat = v_lat,
         handover_lng = v_lng
   where order_id = p_order_id;

  -- An incident too (0089): « Incidents livreurs » and the bell are where the
  -- team looks for a courier in trouble. One per order: an open one gets the
  -- request as a message, a closed one is reopened with it.
  v_body := case p_reason
              when 'breakdown' then 'Je ne peux plus livrer : panne ou crevaison.'
              when 'accident' then 'Je ne peux plus livrer : accident.'
              else 'Je ne peux plus livrer.'
            end || coalesce(' ' || nullif(btrim(p_note), ''), '');

  insert into public.courier_issues (order_id, reason, message, at, status, awaiting_courier, automatic)
  values (p_order_id, 'cannot_deliver'::public.courier_issue_reason, v_body, v_now, 'open'::public.courier_issue_status, false, false)
  on conflict (order_id) do nothing;

  if not found then
    update public.courier_issues
       set reason = 'cannot_deliver'::public.courier_issue_reason,
           status = 'open'::public.courier_issue_status,
           awaiting_courier = false,
           resolved_by = null,
           resolved_at = null,
           resolution = null
     where order_id = p_order_id;
    -- Written by the courier's account, which is who a message's author is.
    insert into public.courier_issue_messages (order_id, author, author_id, body)
    select p_order_id, 'courier'::public.courier_issue_author, c.user_id, v_body
      from public.couriers c where c.id = p_courier_id;
  end if;

  return jsonb_build_object('requestedAt', v_now, 'lat', v_lat, 'lng', v_lng);
end;
$function$;
--> statement-breakpoint

create or replace function public.admin_delivery_handover(
  p_admin_id uuid,
  p_order_id uuid,
  p_lat double precision,
  p_lng double precision,
  p_distance_km numeric,
  p_duration_min integer,
  p_done_km numeric,
  p_pay_cad numeric
)
returns jsonb
language plpgsql
set search_path = ''
as $function$
declare
  v_order public.orders;
  v_run public.order_deliveries;
  v_now timestamptz := now();
  v_pay numeric := greatest(coalesce(p_pay_cad, 0), 0);
begin
  select * into v_order from public.orders where id = p_order_id for update;
  if v_order.id is null or v_order.status is distinct from 'out_for_delivery'::public.order_status then
    raise exception using errcode = 'SGB04', message = 'The order status changed while you were acting on it';
  end if;

  delete from public.order_deliveries
   where order_id = p_order_id
     and picked_up_at is not null
     and delivered_at is null
  returning * into v_run;
  if v_run.order_id is null then
    raise exception using errcode = 'SGB04', message = 'The order status changed while you were acting on it';
  end if;

  insert into public.delivery_releases (order_id, courier_id, reason, note, accepted_at, picked_up_at, released_at, pay_cad, done_km)
  values (p_order_id, v_run.courier_id, 'breakdown', v_run.handover_note, v_run.accepted_at, v_run.picked_up_at, v_now, v_pay, p_done_km);

  update public.orders
     set status = 'ready',
         handover_at = v_now,
         handover_courier_id = v_run.courier_id,
         handover_lat = p_lat,
         handover_lng = p_lng,
         handover_distance_km = p_distance_km,
         handover_duration_min = p_duration_min,
         -- The wait for a courier starts again, and so does its alert.
         no_courier_alerted_at = null
   where id = p_order_id;

  insert into public.order_status_history (order_id, status, at) values (p_order_id, 'ready', v_now);

  -- The courier's incident is answered by this (0089).
  update public.courier_issues
     set status = 'resolved'::public.courier_issue_status,
         resolved_by = p_admin_id,
         resolved_at = v_now,
         resolution = 'Un autre livreur a été envoyé récupérer la commande. Votre course est payée pour la distance parcourue.',
         awaiting_courier = false
   where order_id = p_order_id
     and status = 'open'::public.courier_issue_status;

  perform private.admin_audit_write(
    p_admin_id, 'order.handover', 'order'::public.audit_subject, p_order_id, null, v_run.handover_note,
    jsonb_build_object(
      'status', jsonb_build_object('from', 'out_for_delivery', 'to', 'ready'),
      'courierId', jsonb_build_object('from', v_run.courier_id, 'to', null),
      'payCad', jsonb_build_object('from', null, 'to', v_pay)
    )
  );

  return jsonb_build_object(
    'handoverAt', v_now,
    'courierId', v_run.courier_id,
    'reason', v_run.handover_reason,
    'payCad', v_pay,
    'doneKm', p_done_km
  );
end;
$function$;
--> statement-breakpoint

-- Requests made since 0088, before this: their incident, as they would have had it.
insert into public.courier_issues (order_id, reason, message, at, status, awaiting_courier, automatic)
select d.order_id,
       'cannot_deliver'::public.courier_issue_reason,
       case d.handover_reason
         when 'breakdown' then 'Je ne peux plus livrer : panne ou crevaison.'
         when 'accident' then 'Je ne peux plus livrer : accident.'
         else 'Je ne peux plus livrer.'
       end || coalesce(' ' || nullif(btrim(d.handover_note), ''), ''),
       d.handover_requested_at, 'open'::public.courier_issue_status, false, false
  from public.order_deliveries d
  join public.orders o on o.id = d.order_id
 where d.handover_requested_at is not null
   and d.delivered_at is null
   and o.status = 'out_for_delivery'::public.order_status
on conflict (order_id) do nothing;
--> statement-breakpoint

notify pgrst, 'reload schema';
