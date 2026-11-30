import type { Address, User } from '@/data/types';

/**
 * Where distances are measured from for an account with no address yet:
 * downtown Montréal, the middle of the area the platform serves.
 *
 * A point, not an address — it has no street, is never shown and is never
 * ordered to (`POST /orders` takes the id of a saved address, and this is not
 * one). It is what lets the shop list sort by distance and a delivery fee be
 * quoted before the shopper has said where they live; the home header asks
 * them to choose an address rather than naming this one.
 */
const UNSET_DELIVERY_ORIGIN: Address = {
  id: 'unset',
  label: '',
  street: '',
  city: 'Montréal',
  postalCode: '',
  lat: 45.4959,
  lng: -73.5773,
  isDefault: false,
};

/**
 * Where an order is going, for the shopper we have.
 *
 * The rule — the address marked default, else the first one, else the centre
 * of the served area for an account with none — was written out at the
 * checkout and needed again the moment the delivery fee became distance-based:
 * the cart, the shop cards and the checkout all have to measure from the same
 * point, or the price quoted on the shop card is not the price charged at the
 * till.
 */
export function deliveryAddressFor(user: User | null | undefined): Address {
  return user?.addresses.find((a) => a.isDefault) ?? user?.addresses[0] ?? UNSET_DELIVERY_ORIGIN;
}
