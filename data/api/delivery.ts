import { api } from '../http';
import { deliveryTiersOf, type DeliveryTier } from '../deliveryPricing';

/**
 * The delivery fee bands the back office sets (`GET /delivery/fees`). Public:
 * shop cards show a fee before sign-in. A server too old to answer leaves the
 * app on its own table.
 */
export async function getDeliveryTiers(): Promise<DeliveryTier[]> {
  const { tiers } = await api<{ tiers: unknown }>('/delivery/fees', { anonymous: true });
  return deliveryTiersOf(tiers);
}
