import { useEffect, useState } from 'react';
import { View } from 'react-native';

import { geoApi } from '@/data/api';
import { cityKey, listedCitiesFor } from '@/data/provinces';
import { useT } from '@/lib/i18n/useT';

import { Chip } from './Chip';
import { Input } from './Input';
import { Text } from './Text';

export interface CitySelectProps {
  label?: string;
  value: string;
  onChange: (city: string) => void;
  error?: string;
  helperText?: string;
  /**
   * The address's postal code, as typed so far. Its province decides the
   * field: limited to some cities in the back office (migration 0092), the
   * city is picked from them — nothing to type, nothing to misspell; served
   * whole, it is written.
   */
  postalCode?: string;
}

/**
 * The city of an address.
 *
 * Sougouba delivers to the provinces ticked in the back office (migration
 * 0091), read from the postal code, and a province can be limited to some
 * cities (migration 0092). For such a province the cities are chips and the
 * only way to answer, spelled as the back office (and Mapbox) spell them —
 * what the server compares. Elsewhere the field is free text, filled in by the
 * map search. The server checks, on save, that the address really is there.
 *
 * Kept under its old name, so the address book, the shop and the courier
 * forms did not change beyond passing the postal code. It asks the server
 * where Sougouba delivers when it opens, so the choice says the truth of today.
 */
export function CitySelect({ label, value, onChange, error, helperText, postalCode }: CitySelectProps) {
  const t = useT();
  const [, setLoaded] = useState(0);

  useEffect(() => {
    let alive = true;
    void geoApi.getServedProvinces().then(() => {
      if (alive) setLoaded((n) => n + 1);
    });
    return () => {
      alive = false;
    };
  }, []);

  const resolvedLabel = label ?? t('common.ui.city');
  const listed = listedCitiesFor(postalCode);

  if (listed.length > 0) {
    return (
      <View className="gap-2.5">
        <Text variant="label" tone="muted">
          {resolvedLabel}
        </Text>
        <View className="flex-row flex-wrap gap-2">
          {listed.map((city) => (
            <Chip key={city} label={city} selected={cityKey(city) === cityKey(value)} onPress={() => onChange(city)} />
          ))}
        </View>
        <Text variant="caption" tone={error ? 'destructive' : 'muted'} className="text-[12px]">
          {error ?? t('common.ui.cityPick')}
        </Text>
      </View>
    );
  }

  return (
    <Input
      label={resolvedLabel}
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
