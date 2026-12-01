import { Bike, Phone } from 'lucide-react-native';
import { Linking, Pressable, View } from 'react-native';

import { Text } from '@/components/ui';
import type { HeldOrder } from '@/data/types';
import { useThemeColors } from '@/hooks/useColorScheme';
import { useT } from '@/lib/i18n/useT';

/**
 * The order a courier still holds after their run was ended by a breakdown.
 *
 * The run is gone from their screen — it is no longer theirs — but the bag is
 * still in their hands until the next courier arrives. This says so where the
 * run used to be: keep it, stay put, and who is coming once somebody accepted,
 * with their number.
 */
export function HeldOrderCard({ held }: { held: HeldOrder }) {
  const t = useT();
  const colors = useThemeColors();
  const taker = held.takenBy;

  return (
    <View className="rounded-[24px] bg-card p-4 gap-3">
      <View className="flex-row items-start gap-3">
        <View className="w-10 h-10 rounded-full items-center justify-center" style={{ backgroundColor: `${colors.secondary}1A` }}>
          <Bike size={18} color={colors.secondary} strokeWidth={2} />
        </View>
        <View className="flex-1 gap-0.5">
          <Text variant="caption" weight="bold" className="text-[14px]">
            {t('courier.breakdown.heldTitle', { vendor: held.vendorName })}
          </Text>
          <Text variant="caption" tone="muted" className="text-[12px] leading-[17px]">
            {taker ? t('courier.breakdown.heldTaken', { name: taker.fullName }) : t('courier.breakdown.heldSearching')}
          </Text>
        </View>
      </View>
      {taker?.phone ? (
        <Pressable
          accessibilityRole="button"
          onPress={() => void Linking.openURL(`tel:${(taker.phone ?? '').replace(/\s/g, '')}`)}
          className="flex-row items-center justify-center gap-2 rounded-2xl border border-border h-11 active:bg-muted"
        >
          <Phone size={15} color={colors.primary} strokeWidth={2} />
          <Text variant="caption" weight="semibold" className="text-[13px]">
            {t('courier.breakdown.call', { name: taker.fullName })}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}
