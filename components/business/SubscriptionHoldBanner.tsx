import { router } from 'expo-router';
import { Store } from 'lucide-react-native';
import { View } from 'react-native';

import { Button, Text } from '@/components/ui';
import { useThemeColors } from '@/hooks/useColorScheme';
import { useT } from '@/lib/i18n/useT';
import { routes } from '@/lib/routes';

/**
 * The shop is approved but offline, so customers do not see it and no new
 * order can reach it. For one of two reasons (`useShopHold`):
 *
 * - `subscription` — its monthly subscription is not in order. Shown on the
 *   order queue, the one tab the pay screen does not replace, because an empty
 *   queue otherwise reads as a quiet day. It points at the profile, where the
 *   plan card is.
 * - `payouts` — it has no active payout account, while one is required. Shown
 *   on the dashboard and the order queue of a shop that is still setting
 *   itself up. It points at the payouts screen, where Stripe's form opens and
 *   where a form already sent says that Stripe is verifying it.
 *
 * Orders already received are still there to be prepared, which is why this
 * sits above the screen rather than replacing it the way `PendingApproval` does.
 */
export function SubscriptionHoldBanner({ cause = 'subscription' }: { cause?: 'subscription' | 'payouts' }) {
  const t = useT();
  const colors = useThemeColors();
  const copy = cause === 'payouts' ? 'business.payoutHold' : 'business.subscriptionHold';

  return (
    <View
      className="mx-5 rounded-[20px] bg-card p-4 gap-3.5"
      style={{ borderWidth: 1, borderColor: `${colors.destructive}55` }}
      accessibilityRole="alert"
    >
      <View className="flex-row gap-3">
        <View
          className="w-10 h-10 rounded-full items-center justify-center"
          style={{ backgroundColor: `${colors.destructive}14` }}
        >
          <Store size={18} color={colors.destructive} strokeWidth={2} />
        </View>
        <View className="flex-1 gap-0.5">
          <Text variant="caption" weight="bold" className="text-[14px]">
            {t(`${copy}.title`)}
          </Text>
          <Text variant="caption" tone="muted" className="text-[12px] leading-[18px]">
            {t(`${copy}.body`)}
          </Text>
        </View>
      </View>
      <Button
        label={t(`${copy}.cta`)}
        variant="primary"
        size="sm"
        fullWidth
        onPress={() => router.push(cause === 'payouts' ? routes.businessStatements : routes.businessProfile)}
      />
    </View>
  );
}
