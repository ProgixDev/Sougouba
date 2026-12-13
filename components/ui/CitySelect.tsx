import { useEffect } from 'react';

import { geoApi } from '@/data/api';
import { useT } from '@/lib/i18n/useT';

import { Input } from './Input';

export interface CitySelectProps {
  label?: string;
  value: string;
  onChange: (city: string) => void;
  error?: string;
  helperText?: string;
}

/**
 * The city of an address, as the person writes it.
 *
 * It was a row of four chips — the only cities Sougouba served. Sougouba now
 * delivers to the provinces ticked in the back office (migration 0091), read
 * from the postal code, so the city is free text again: the map search fills
 * it in, and the server geocodes it with the postal code on save.
 *
 * Kept under its old name, with the same props, so the address book, the shop
 * and the courier forms did not change. It also asks the server where Sougouba
 * delivers, so the postal-code check under it says the truth of today.
 */
export function CitySelect({ label, value, onChange, error, helperText }: CitySelectProps) {
  const t = useT();

  useEffect(() => {
    void geoApi.getServedProvinces();
  }, []);

  return (
    <Input
      label={label ?? t('common.ui.city')}
      value={value}
      onChangeText={onChange}
      error={error}
      helperText={helperText}
      autoCapitalize="words"
      autoCorrect={false}
      textContentType="addressCity"
    />
  );
}
