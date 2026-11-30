import { ChevronRight, MapPin, Navigation, Store } from 'lucide-react-native';
import { MotiView } from 'moti';
import { ActivityIndicator, Pressable, View } from 'react-native';

import { Badge, Text } from '@/components/ui';
import type { Order, VehicleType, Vendor } from '@/data/types';
import { useThemeColors } from '@/hooks/useColorScheme';
import type { DeliveryProgress } from '@/hooks/useDeliveryProgress';
import { useItinerary } from '@/hooks/useItinerary';
import { formatCad } from '@/lib/format';
import type { MessageKey } from '@/lib/i18n';
import { useT } from '@/lib/i18n/useT';
import { courierActionKey } from '@/lib/orderStatus';

export interface MissionSheetProps {
  order: Order;
  vendor: Vendor | null;
  progress: DeliveryProgress | null;
  onOpen: () => void;
  onAdvance: () => void;
  advancing?: boolean;
  /** For the directions: by bike, or by road. */
  vehicle?: VehicleType | null;
}

/** Keys, not sentences — this is module scope. See `courier.missionPhase.*`. */
const PHASE_KEYS: Record<DeliveryProgress['phase'], MessageKey> = {
  to_pickup: 'courier.missionPhase.to_pickup',
  awaiting_pickup: 'courier.missionPhase.awaiting_pickup',
  to_dropoff: 'courier.missionPhase.to_dropoff',
  delivered: 'courier.missionPhase.delivered',
};

/**
 * The run in progress, docked at the bottom of the map.
 *
 * Everything a courier needs while moving, and nothing else: which half of the
 * trip they are on, minutes left, where they are headed, and the one button that
 * advances it. Detail lives a tap away rather than on the driving surface.
 *
 * The ETA counts the *current* leg, not the whole run — someone on their way to
 * the shop wants to know when they arrive at the shop.
 */
export function MissionSheet({
  order,
  vendor,
  progress,
  onOpen,
  onAdvance,
  advancing = false,
  vehicle,
}: MissionSheetProps) {
  const t = useT();
  const colors = useThemeColors();
  const itinerary = useItinerary(vehicle);
  const actionKey = courierActionKey(order.status);
  const actionLabel = actionKey ? t(actionKey) : null;
  // Both branches resolve to a rendered string. An earlier pass left one of them
  // holding the raw key, which renders the dotted path on the courier's screen.
  const heading = progress
    ? t(PHASE_KEYS[progress.phase])
    : t('courier.mission.accepted');
  const towardsShop = progress?.phase === 'to_pickup' || progress?.phase === 'awaiting_pickup';
  // Where the directions lead: the shop until the bag is picked up, then the
  // customer. Read off the order's status too, so the button is right before the
  // phone has a fix and `progress` exists.
  const toShop = progress ? towardsShop : order.status !== 'out_for_delivery';
  const destination =
    progress?.phase === 'delivered'
      ? null
      : toShop
        ? vendor
          ? { lat: vendor.address.lat, lng: vendor.address.lng, label: vendor.name }
          : null
        : { lat: order.deliveryAddress.lat, lng: order.deliveryAddress.lng, label: order.deliveryAddress.street };

  return (
    <MotiView
      from={{ opacity: 0, translateY: 40 }}
      animate={{ opacity: 1, translateY: 0 }}
      transition={{ type: 'spring', damping: 20, stiffness: 190, mass: 0.9 }}
      className="rounded-[24px] bg-card overflow-hidden"
      style={{
        shadowColor: '#0A2018',
        shadowOffset: { width: 0, height: 8 },
        shadowOpacity: 0.18,
        shadowRadius: 20,
        elevation: 8,
      }}
    >
      <Pressable accessibilityRole="button" onPress={onOpen} className="p-5 gap-3">
        <View className="flex-row items-center gap-2">
          <Badge
            label={heading}
            tone={progress?.phase === 'awaiting_pickup' ? 'warning' : 'secondary'}
            size="sm"
          />
          <View className="flex-1" />
          <Text weight="bold" className="text-[15px]">
            {formatCad(order.delivery?.earningsCad ?? 0)}
          </Text>
          <ChevronRight size={16} color={colors.mutedForeground} strokeWidth={2} />
        </View>

        <View className="flex-row items-center gap-3">
          <View
            className="w-9 h-9 rounded-full items-center justify-center"
            style={{
              backgroundColor: towardsShop ? `${colors.primary}1A` : `${colors.secondary}1A`,
            }}
          >
            {towardsShop ? (
              <Store size={17} color={colors.primary} strokeWidth={2} />
            ) : (
              <MapPin size={17} color={colors.secondary} strokeWidth={2} />
            )}
          </View>
          <View className="flex-1 gap-0.5">
            <Text variant="caption" weight="bold" numberOfLines={1} className="text-[15px]">
              {towardsShop ? (vendor?.name ?? t('common.genericShop')) : order.deliveryAddress.street}
            </Text>
            <Text variant="caption" tone="muted" className="text-[12px]">
              {towardsShop
                ? (vendor?.address.street ?? '')
                : `${order.deliveryAddress.city} ${order.deliveryAddress.postalCode}`}
            </Text>
          </View>
          {/* No figure without a GPS fix: an ETA from nowhere is a guess. */}
          {progress && progress.phase !== 'delivered' && progress.etaMin !== null ? (
            <View className="items-end">
              <Text weight="bold" className="text-[19px]" style={{ fontVariant: ['tabular-nums'] }}>
                {progress.etaMin}
              </Text>
              <Text variant="caption" tone="muted" className="text-[11px]">
                min
              </Text>
            </View>
          ) : null}
        </View>
      </Pressable>

      {destination ? (
        <Pressable
          accessibilityRole="button"
          onPress={() => itinerary(destination)}
          className="h-12 flex-row items-center justify-center gap-2 border-t border-border active:bg-muted"
        >
          <Navigation size={16} color={colors.primary} strokeWidth={2.2} />
          <Text variant="caption" weight="semibold" className="text-[14px]">
            {toShop ? t('courier.itinerary.toShop') : t('courier.itinerary.toCustomer')}
          </Text>
        </Pressable>
      ) : null}

      {actionLabel ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={actionLabel}
          disabled={advancing}
          onPress={onAdvance}
          // Full-width and tall: this is pressed with a thumb, often in a hurry,
          // sometimes in gloves.
          className="h-14 flex-row items-center justify-center border-t border-border active:bg-muted"
        >
          {advancing ? (
            <ActivityIndicator size="small" color={colors.primary} />
          ) : (
            <Text variant="caption" weight="bold" tone="primary" className="text-[14px]">
              {actionLabel}
            </Text>
          )}
        </Pressable>
      ) : null}
    </MotiView>
  );
}
