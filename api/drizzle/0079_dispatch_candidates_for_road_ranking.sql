-- The nearest courier by road, not as the crow flies (2026-12-01).
--
-- A ready order went to the courier whose last position was nearest the shop
-- in a straight line. On the island of Montréal that is not the courier who
-- gets there first: a river, a bridge or a highway between the two makes the
-- "nearest" one the farthest to drive.
--
-- `dispatch_next_courier` therefore hands back the nearest few (`p_limit`),
-- still ranked by the straight line, each with the position it was ranked on.
-- The server asks Mapbox for the road distance from each to the shop and makes
-- the offer to the nearest by road (`DispatchService.offerNextCourier`); it
-- falls back to this function's own order when Mapbox does not answer.
--
-- `p_limit` defaults to 1, so a caller that does not pass it gets what it got
-- before. The return type changes (two more columns), which `create or
-- replace` cannot do: the function is dropped and made again, and its grants —
-- execute for the server's role only — are put back.

drop function if exists public.dispatch_next_courier(uuid, double precision, double precision, timestamp with time zone, double precision);

create function public.dispatch_next_courier(
  p_order_id uuid,
  p_pickup_lat double precision,
  p_pickup_lng double precision,
  p_stale_before timestamp with time zone,
  p_max_pickup_km double precision,
  p_limit integer default 1
)
returns table(id uuid, vehicle text, distance_to_pickup_km double precision, lat double precision, lng double precision)
language sql
stable
as $function$
  select c.id, c.vehicle::text, d.km, c.base_lat::double precision, c.base_lng::double precision
    from public.couriers c
    cross join lateral (
      select 6371 * 2 * asin(sqrt(
               power(sin(radians(p_pickup_lat - c.base_lat) / 2), 2)
             + cos(radians(c.base_lat)) * cos(radians(p_pickup_lat))
             * power(sin(radians(p_pickup_lng - c.base_lng) / 2), 2)
             )) as km
    ) d
   where c.status = 'approved'
     and c.is_online = true
     and c.last_seen_at is not null
     and c.last_seen_at >= p_stale_before
     -- Never already offered this order — the server-side form of the mock's
     -- `passedOrderIds`. Covers declined and expired alike.
     and not exists (
       select 1 from public.dispatch_offers o
        where o.order_id = p_order_id and o.courier_id = c.id
     )
     -- One offer at a time: a courier already looking at an offer is not handed
     -- a second one that would expire behind it.
     and not exists (
       select 1 from public.dispatch_offers o
        where o.courier_id = c.id and o.outcome is null and o.expires_at > now()
     )
     -- One run at a time. A courier mid-delivery arriving at a second pickup is
     -- how food gets cold in a bag.
     and not exists (
       select 1 from public.order_deliveries dd
        where dd.courier_id = c.id and dd.delivered_at is null
     )
     and d.km <= p_max_pickup_km
   -- Ranked by distance from the **shop**, not the shopper: the first thing
   -- that has to happen is someone reaching the counter. The straight line
   -- here; the server ranks these few again by the road.
   order by d.km asc
   limit greatest(1, least(coalesce(p_limit, 1), 24));
$function$;

revoke execute on function public.dispatch_next_courier(uuid, double precision, double precision, timestamp with time zone, double precision, integer) from public, anon, authenticated;
grant execute on function public.dispatch_next_courier(uuid, double precision, double precision, timestamp with time zone, double precision, integer) to service_role;

notify pgrst, 'reload schema';
