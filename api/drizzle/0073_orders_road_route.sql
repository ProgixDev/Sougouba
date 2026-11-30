-- The delivery's road route, kept on the order (2026-11-30).
--
-- The delivery fee and the courier's pay were worked out on the straight line
-- from the shop to the shopper. On the island of Montréal the road is about a
-- third longer — rivers, bridges, one-way streets — and the straight line says
-- nothing of the time. Orders are now priced on Mapbox's driving route, with
-- traffic (`GeoService.routeBetween`), and the order keeps what it was priced
-- on: the courier is offered and paid on the same kilometres
-- (`DispatchService`), and the minutes are there for a per-minute rate.
--
-- Both nullable: orders placed before this have neither, and dispatch falls
-- back to the straight line for them. Written by the server once the order is
-- placed (`OrdersService.recordRoute`), not by `order_place`, whose signature
-- stays as it is.

alter table public.orders
  add column if not exists delivery_distance_km numeric(7, 2),
  add column if not exists delivery_duration_min integer;

comment on column public.orders.delivery_distance_km is
  'Road kilometres from the shop to the delivery address the order was priced on (Mapbox driving, or the straight line × 1.35 when Mapbox did not answer).';
comment on column public.orders.delivery_duration_min is
  'Minutes of driving with traffic for that route, when the order was placed.';
