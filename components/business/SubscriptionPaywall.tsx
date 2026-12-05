import { router } from 'expo-router';
import { ChevronRight, ClipboardList, FileText, Store, type LucideIcon } from 'lucide-react-native';
import { useCallback, useEffect, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button, Skeleton, Text } from '@/components/ui';
import { usePlatformPlan } from '@/data/queries';
import { useThemeColors } from '@/hooks/useColorScheme';
import { inStore, useMerchantSubscription } from '@/hooks/useMerchantSubscription';
import { useTabBarInset } from '@/hooks/useTabBarInset';
import { formatCad, formatPercent } from '@/lib/format';
import { useT } from '@/lib/i18n/useT';
import { routes } from '@/lib/routes';
import { StoreSubscribe } from './StoreSubscribe';

export interface SubscriptionPaywallProps {
  /** Re-reads the shop. Called when the subscription says the shop is back online, and on a pull. */
  onChanged: () => Promise<void>;
}

/**
 * The shop is approved but offline for its monthly subscription — its free
 * period is over, the subscription ended, or a renewal was never settled — and
 * this is the screen that says so and takes the payment.
 *
 * It stands in for the tabs a shop runs its sales from: the dashboard, the
 * catalogue and the figures. It does **not** stand in for everything. A
 * customer who ordered yesterday is still waiting for that order, and what the
 * shop sold is still owed to it — so the order queue and the money screens stay
 * where they are, and this screen points at both. What is closed is new sales,
 * which the server closes whatever the app shows.
 *
 * The payment is the store's — Apple or Google — taken from here rather than
 * from the profile: one tap fewer between "you must pay" and paying. A renewal
 * that failed is settled where it was bought: the phone's settings, or
 * Stripe's portal for a shop that pays on the web. Reading the subscription
 * afterwards is what puts the shop back online (`useMerchantSubscription`);
 * `onChanged` then re-reads the shop, and the tab draws itself again.
 */
export function SubscriptionPaywall({ onChanged }: SubscriptionPaywallProps) {
  const t = useT();
  const colors = useThemeColors();
  const tabBarInset = useTabBarInset();
  const plan = usePlatformPlan();
  const billing = useMerchantSubscription(true);
  const { subscription, reload } = billing;
  const [refreshing, setRefreshing] = useState(false);

  // Paid: the server has put the shop back online. Say so to whoever holds the shop.
  const backOnline = subscription?.offline === false;
  useEffect(() => {
    if (backOnline) void onChanged();
  }, [backOnline, onChanged]);

  const refresh = useCallback(async () => {
    setRefreshing(true);
    // A failed read leaves the screen as it was; the spinner must not stay.
    await reload().catch(() => undefined);
    await onChanged().catch(() => undefined);
    setRefreshing(false);
  }, [reload, onChanged]);

  // A payment to fix rather than a subscription to start: where it was bought, not a second purchase.
  const overdue = subscription?.status === 'past_due';
  const reason = overdue
    ? 'business.paywall.pastDue'
    : subscription?.status === 'canceled'
      ? 'business.paywall.ended'
      : subscription?.freeEnded
        ? 'business.paywall.freeOver'
        : 'business.paywall.never';

  return (
    <SafeAreaView className="flex-1 bg-background" edges={['top']}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        // The tab bar is positioned absolutely so content scrolls under its
        // blur; every scroll container inside `(tabs)` reserves this.
        contentContainerStyle={{ padding: 20, paddingBottom: tabBarInset + 28, gap: 20 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} />}
      >
        <View className="items-start gap-4 pt-6" accessibilityRole="alert">
          <View
            className="w-16 h-16 rounded-full items-center justify-center"
            style={{ backgroundColor: `${colors.primary}1A` }}
          >
            <Store size={30} color={colors.primary} strokeWidth={1.6} />
          </View>
          <View className="gap-2">
            <Text variant="title" weight="bold" className="text-[26px]">
              {t('business.paywall.title')}
            </Text>
            <Text variant="body" tone="muted">
              {t(reason)} {t('business.paywall.offline')}
            </Text>
          </View>
        </View>

        <View className="rounded-[20px] bg-card p-5 gap-4">
          <View className="gap-1">
            <Text variant="title" weight="bold" className="text-[22px]">
              {t('business.shopProfile.monthlyFee', {
                // A shop that owes a payment is shown the price it is billed, which can be an older one than today's.
                amount: formatCad(subscription?.priceCad ?? plan.monthlySubscriptionCad),
              })}
            </Text>
            <Text variant="caption" tone="muted" className="text-[13px] leading-[19px]">
              {t('business.shopProfile.commissionLine', { rate: formatPercent(plan.commissionRate) })}
            </Text>
          </View>

          {!billing.loaded ? (
            <Skeleton height={52} radius={16} />
          ) : !subscription ? (
            // Unread: nothing to offer yet. Pulling down asks again.
            <Text variant="caption" tone="destructive" className="text-[13px] leading-[19px]">
              {t('business.paywall.unavailable')}
            </Text>
          ) : overdue ? (
            <Button
              label={t(inStore(subscription) ? 'business.subscription.updatePayment' : 'business.subscription.updateCard')}
              variant="primary"
              fullWidth
              loading={billing.busy}
              onPress={() => void billing.manage()}
            />
          ) : (
            <StoreSubscribe billing={billing} />
          )}
          {billing.error ? (
            <Text variant="caption" tone="destructive" className="text-[13px]">
              {billing.error}
            </Text>
          ) : null}
          <Text variant="caption" tone="muted" className="text-[12px] leading-[18px]">
            {t('business.paywall.backOnline')}
          </Text>
        </View>

        {/* What is not closed: an order already taken is a customer still waiting, and money already earned is still owed. */}
        <View className="gap-2.5">
          <Text variant="label" tone="muted" className="text-[10px] px-1">
            {t('business.paywall.stillOpen')}
          </Text>
          <View className="rounded-[20px] bg-card overflow-hidden">
            <OpenRow
              icon={ClipboardList}
              title={t('business.paywall.orders')}
              hint={t('business.paywall.ordersHint')}
              onPress={() => router.push(routes.businessOrders)}
            />
            <View className="h-px bg-border ml-16" />
            <OpenRow
              icon={FileText}
              title={t('business.paywall.money')}
              hint={t('business.paywall.moneyHint')}
              onPress={() => router.push(routes.businessStatements)}
            />
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

/**
 * What an offline shop's tab shows for the moment it takes to learn *why* the
 * shop is offline (`useShopHold`). Neither the pay screen nor the tab: showing
 * either first and the other a beat later reads as the app changing its mind.
 */
export function ShopHoldLoading() {
  const tabBarInset = useTabBarInset();
  return (
    <SafeAreaView className="flex-1 bg-background" edges={['top']}>
      <View style={{ padding: 20, paddingBottom: tabBarInset + 28, gap: 20 }}>
        <View className="gap-4 pt-6">
          <Skeleton width={64} height={64} radius={32} />
          <Skeleton height={34} radius={10} />
          <Skeleton height={54} radius={10} />
        </View>
        <Skeleton height={170} radius={20} />
      </View>
    </SafeAreaView>
  );
}

/** The Shop tab's menu row, for the two screens this one leaves open. */
function OpenRow({
  icon: Icon,
  title,
  hint,
  onPress,
}: {
  icon: LucideIcon;
  title: string;
  hint: string;
  onPress: () => void;
}) {
  const colors = useThemeColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      onPress={onPress}
      className="flex-row items-center gap-3 p-4 active:bg-muted"
    >
      <View className="w-9 h-9 items-center justify-center rounded-full bg-muted">
        <Icon size={17} color={colors.mutedForeground} strokeWidth={2} />
      </View>
      <View className="flex-1 gap-0.5">
        <Text variant="caption" weight="semibold">
          {title}
        </Text>
        <Text variant="caption" tone="muted" className="text-[12px]">
          {hint}
        </Text>
      </View>
      <ChevronRight size={17} color={colors.mutedForeground} strokeWidth={2} />
    </Pressable>
  );
}
