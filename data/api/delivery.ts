import { api } from '../http';
import { deliveryPricingOf, type DeliveryPricing } from '../deliveryPricing';

/**
 * How deliveries are priced, as the back office sets it (`GET /delivery/fees`):
 * which of the two ways, the bands, the courier's rates. Public: shop cards
 * show a fee before sign-in. A server too old to answer leaves the app on its
 * own table.
 */
export async function getDeliveryPricing(): Promise<DeliveryPricing> {
  return deliveryPricingOf(await api<unknown>('/delivery/fees', { anonymous: true }));
}
