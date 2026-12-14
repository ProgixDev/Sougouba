import { describe, expect, it } from 'vitest';

import { updateSettingsSchema } from './admin.dto.js';

/**
 * What « Zone desservie » sends (migration 0092): only the provinces limited
 * to some cities. The schema once demanded all thirteen and refused every save.
 */
describe('updateSettingsSchema — servedCities', () => {
  it('takes only the provinces that are limited', () => {
    const parsed = updateSettingsSchema.safeParse({ servedProvinces: ['QC', 'AB'], servedCities: { AB: ['Calgary'] } });
    expect(parsed.success).toBe(true);
    if (parsed.success) expect(parsed.data.servedCities).toEqual({ AB: ['Calgary'] });
  });

  it('takes no list at all: every province served whole', () => {
    expect(updateSettingsSchema.safeParse({ servedCities: {} }).success).toBe(true);
  });

  it('refuses an unknown province', () => {
    expect(updateSettingsSchema.safeParse({ servedCities: { XX: ['Nowhere'] } }).success).toBe(false);
  });
});
