import type { Order, Vendor } from '@/data/types';
import type { TFunction } from '@/lib/i18n';

/**
 * Where a run is collected.
 *
 * The shop — except on a run taken over from a courier who broke down with
 * the order: the goods are where that courier stands, and that place is the
 * run's pickup for the map, the route and the itinerary alike. The shop's
 * record is kept and only its position replaced, so everything that draws a
 * pickup from a `Vendor` goes to the right place without knowing why.
 *
 * With `t`, the name and the street line are replaced too — « À récupérer
 * auprès de Mohamed » — for the surfaces that only have room for a name.
 */
export function pickupPlaceOf(order: Order | null | undefined, vendor: Vendor | null, t?: TFunction): Vendor | null {
  const handover = order?.handover;
  if (!vendor || !handover || handover.lat == null || handover.lng == null) return vendor;
  const address = { ...vendor.address, lat: handover.lat, lng: handover.lng };
  if (!t) return { ...vendor, address };
  return {
    ...vendor,
    name: handover.from ? t('courier.breakdown.collectFrom', { name: handover.from.fullName }) : t('courier.breakdown.collectFromCourier'),
    address: { ...address, street: t('courier.breakdown.collectHint') },
  };
}
