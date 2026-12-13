import { describe, expect, it } from 'vitest';

import { cityKey, servedArea } from './served-area.js';

/** The cities shown under each province in the back office's « Zone desservie ». */
describe('servedArea', () => {
  it('groups shops and couriers by province, then by city', () => {
    const area = servedArea({
      shops: [
        { city: 'Montréal', postalCode: 'H4J 1J8' },
        { city: 'montreal', postalCode: 'H2S 3K9' },
        { city: 'Laval', postalCode: 'H7S 1Y7' },
        { city: 'Toronto', postalCode: 'M5V 2T6' },
      ],
      pendingShops: [{ city: 'Montréal', postalCode: 'H2D 3J4' }],
      couriers: [{ city: 'Montréal', postalCode: 'H1G 2S4' }],
    });

    expect(area.map((p) => p.code)).toEqual(['QC', 'ON']);
    expect(area[0].cities).toEqual([
      // The spelling most of them used; « montreal » counted with it.
      { city: 'Montréal', shops: 2, pendingShops: 1, couriers: 1 },
      { city: 'Laval', shops: 1, pendingShops: 0, couriers: 0 },
    ]);
    expect(area[1].cities).toEqual([{ city: 'Toronto', shops: 1, pendingShops: 0, couriers: 0 }]);
  });

  it('leaves out what cannot be placed', () => {
    const area = servedArea({
      shops: [
        { city: null, postalCode: 'H4J 1J8' },
        { city: 'Montréal', postalCode: null },
        { city: 'Nulle part', postalCode: 'W1A 1A1' },
      ],
      pendingShops: [],
      couriers: [],
    });
    expect(area).toEqual([]);
  });

  it('compares city names without accents, case or punctuation', () => {
    expect(cityKey('Saint-Jean-sur-Richelieu')).toBe(cityKey('saint jean sur richelieu'));
    expect(cityKey('Québec')).toBe(cityKey('QUEBEC '));
  });
});
