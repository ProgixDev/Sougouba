import { Truck } from 'lucide-react-native';
import { View } from 'react-native';

import { Text } from '@/components/ui';
import { useT } from '@/lib/i18n/useT';
import { useDeliveryPricing } from '@/data/queries';
import { useThemeColors } from '@/hooks/useColorScheme';
import { formatCad } from '@/lib/format';

/**
 * The delivery grid, shown to the merchant rather than asked of them.
 *
 * Shops used to type their own fee. They no longer can — every courier is
 * Sougouba's, so the price of the run is the platform's to set — and a field
 * that simply vanishes reads as something lost. This says what replaced it, the
 * way the back office has it: the bands of distance, or — when the shopper pays
 * the courier's own fare — the three rates that fare is made of.
 */
export function DeliveryGrid() {
  const t = useT();
  const colors = useThemeColors();
  const { mode, tiers, rates } = useDeliveryPricing();
  const fareRows: [string, number][] = [
    [t('business.deliveryGrid.base'), rates.baseFareCad],
    [t('business.deliveryGrid.perKm'), rates.perKmCad],
    // A minute with no price is not a line of the fare.
    ...(rates.perMinCad > 0 ? ([[t('business.deliveryGrid.perMin'), rates.perMinCad]] as [string, number][]) : []),
  ];

  return (
    <View className="rounded-2xl bg-card p-4 gap-3">
      <View className="flex-row items-center gap-2">
        <Truck size={15} color={colors.mutedForeground} strokeWidth={2} />
        <Text variant="label" tone="muted">
          {t('business.deliveryGrid.title')}
        </Text>
      </View>

      <Text variant="caption" tone="muted" className="text-[13px] leading-[19px]">
                {mode === 'courier_fare' ? t('business.deliveryGrid.bodyFare') : t('business.deliveryGrid.body')}
      </Text>

      <View className="rounded-xl bg-muted px-3 py-2">
        {mode === 'courier_fare'
          ? fareRows.map(([label, amount], index) => (
              <View key={label} className={`flex-row items-center justify-between py-1.5 ${index > 0 ? 'border-t border-border' : ''}`}>
                <Text variant="caption" tone="muted" className="text-[12px]">
                  {label}
                </Text>
                <Text variant="caption" weight="semibold" className="text-[12px]">
                  {formatCad(amount)}
                </Text>
              </View>
            ))
          : tiers.map((tier, index) => {
              const from = index === 0 ? 0 : tiers[index - 1].maxKm;
              return (
                <View
                  key={tier.maxKm}
                  className={`flex-row items-center justify-between py-1.5 ${index > 0 ? 'border-t border-border' : ''}`}
                >
                  <Text variant="caption" tone="muted" className="text-[12px]">
                    {Number.isFinite(tier.maxKm) ? `${from} – ${tier.maxKm} km` : t('business.deliveryOver', { from })}
                  </Text>
                  <Text variant="caption" weight="semibold" className="text-[12px]">
                    {formatCad(tier.feeCad)}
                  </Text>
                </View>
              );
            })}
      </View>
    </View>
  );
}
