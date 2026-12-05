import * as WebBrowser from 'expo-web-browser';
import { Platform, Pressable, View } from 'react-native';

import { Button, Text } from '@/components/ui';
import { type MerchantSubscriptionState, inStore } from '@/hooks/useMerchantSubscription';
import { formatDate } from '@/lib/format';
import { useT } from '@/lib/i18n/useT';
import { storePurchasesAvailable } from '@/lib/purchases';
import { lastFreeDay } from '@/lib/subscription';

/** Apple's standard licence, which this app's subscription is sold under on iPhone. */
const APPLE_EULA = 'https://www.apple.com/legal/internet-services/itunes/dev/stdeula/';
const TERMS = 'https://www.sougouba.ca/conditions';
const PRIVACY = 'https://www.sougouba.ca/confidentialite';

const STORE = Platform.OS === 'android' ? 'Google Play' : 'App Store';

export interface StoreSubscribeProps {
  billing: MerchantSubscriptionState;
  /** `sm` on the profile card, full size on the pay screen. */
  size?: 'sm' | 'md';
}

/**
 * What a merchant who does not pay yet is offered: the subscription, bought
 * through Apple or Google — or, while the free period runs, the day they can.
 *
 * Everything Apple and Google require beside a subscription's buy button is
 * here, so no screen can offer one without it: the price the store will
 * charge, that it renews every month until cancelled and where to cancel, the
 * terms of use and the privacy policy, and a way to restore a purchase made
 * on another phone.
 *
 * The button only buys. Whether the shop is subscribed is the server's answer,
 * read right after the purchase (`useMerchantSubscription`).
 */
export function StoreSubscribe({ billing, size = 'md' }: StoreSubscribeProps) {
  const t = useT();
  const { subscription } = billing;

  // Free for now: the store would charge today, so nothing is sold until the period ends.
  if (subscription?.freeUntil) {
    return (
      <Text variant="caption" tone="muted" className="text-[12px] leading-[18px]">
        {t('business.subscription.freeUntil', {
          date: lastFreeDay(subscription.freeUntil),
          from: formatDate(subscription.freeUntil),
        })}
      </Text>
    );
  }

  if (!storePurchasesAvailable()) {
    return (
      <Text variant="caption" tone="destructive" className="text-[12px] leading-[18px]">
        {t('business.paywall.unavailable')}
      </Text>
    );
  }

  if (!billing.canSubscribe || inStore(subscription)) return null;

  const open = (url: string) => void WebBrowser.openBrowserAsync(url);

  return (
    <View className="gap-2.5">
      <Button
        label={
          billing.storePrice
            ? t('business.subscription.subscribeAt', { price: billing.storePrice })
            : t('business.subscription.subscribe')
        }
        variant="primary"
        size={size}
        fullWidth
        loading={billing.busy}
        onPress={() => void billing.subscribe()}
      />
      <Text variant="caption" tone="muted" className="text-[11px] leading-[16px]">
        {t('business.subscription.autoRenew', { store: STORE })}
      </Text>
      <View className="flex-row flex-wrap items-center gap-x-4 gap-y-1">
        <Link label={t('business.subscription.terms')} onPress={() => open(Platform.OS === 'ios' ? APPLE_EULA : TERMS)} />
        <Link label={t('business.subscription.privacy')} onPress={() => open(PRIVACY)} />
        <Link label={t('business.subscription.restore')} onPress={() => void billing.restorePurchases()} />
      </View>
    </View>
  );
}

function Link({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="link" accessibilityLabel={label} onPress={onPress} hitSlop={8}>
      <Text variant="caption" tone="primary" weight="semibold" className="text-[12px] underline">
        {label}
      </Text>
    </Pressable>
  );
}

/** The store's name, as the merchant knows it. */
export const storeName = (source: 'app_store' | 'play_store' | 'stripe' | null | undefined): string =>
  source === 'play_store' ? 'Google Play' : 'App Store';
