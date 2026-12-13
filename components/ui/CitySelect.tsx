import { useEffect, useState } from 'react';
import { View } from 'react-native';

import { geoApi } from '@/data/api';
import { cityKey, currentListedCities } from '@/data/provinces';
import { useT } from '@/lib/i18n/useT';

import { Chip } from './Chip';
import { Input } from './Input';

export interface CitySelectProps {
  label?: string;
  value: string;
  onChange: (city: string) => void;
  error?: string;
  helperText?: string;
}

/**
 * The city of an address.
 *
 * Sougouba delivers to the provinces ticked in the back office (migration
 * 0091), read from the postal code, and a province can be limited to some
 * cities (migration 0092). The field is free text — the map search fills it in
 * — and when a list exists, its cities are offered as chips under it: a tap
 * writes the city, spelled as the back office wrote it, which is what the
 * server compares. The server also checks, on save, that the address really
 * is in that city.
 *
 * Kept under its old name, with the same props, so the address book, the shop
 * and the courier forms did not change. It asks the server where Sougouba
 * delivers when it opens, so the list and the checks under it say the truth
 * of today.
 */
export function CitySelect({ label, value, onChange, error, helperText }: CitySelectProps) {
  const t = useT();
  const [listed, setListed] = useState<string[]>(currentListedCities);

  useEffect(() => {
    let alive = true;
    void geoApi.getServedProvinces().then(() => {
      if (alive) setListed(currentListedCities());
    });
    return () => {
      alive = false;
    };
  }, []);

  return (
    <View className="gap-2.5">
      <Input
        label={label ?? t('common.ui.city')}
        value={value}
        onChangeText={onChange}
        error={error}
        helperText={listed.length > 0 ? t('common.ui.cityPick') : helperText}
        autoCapitalize="words"
        autoCorrect={false}
        textContentType="addressCity"
      />
      {listed.length > 0 ? (
        <View className="flex-row flex-wrap gap-2">
          {listed.map((city) => (
            <Chip key={city} label={city} selected={cityKey(city) === cityKey(value)} onPress={() => onChange(city)} />
          ))}
        </View>
      ) : null}
    </View>
  );
}
