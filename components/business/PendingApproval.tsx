import { router } from 'expo-router';
import { CircleX, Clock3, PencilLine, ShieldCheck, Store } from 'lucide-react-native';
import { useCallback, useEffect, useState } from 'react';
import { Linking, RefreshControl, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button, Skeleton, Text } from '@/components/ui';
import { vendorsApi } from '@/data/api';
import { useThemeColors } from '@/hooks/useColorScheme';
import type { ShopGateState } from '@/hooks/useOwnerVendor';
import { useSignOut } from '@/hooks/useSignOut';
import { useTabBarInset } from '@/hooks/useTabBarInset';
import { SUPPORT_EMAIL } from '@/lib/contact';
import { MERCHANT_SIGNUP_STEPS } from '@/lib/merchantOnboarding';
import { useT } from '@/lib/i18n/useT';
import { routes } from '@/lib/routes';

export interface PendingApprovalProps {
  state: ShopGateState;
  /** Re-reads the shop. Pulling the screen down calls it. */
  onRefresh?: () => Promise<void>;
}

/**
 * What a merchant account sees before its shop is live.
 *
 * Four states, and the difference is the whole reason this is not an error
 * message. "Missing" is a form nobody has filled; "pending" is a shop sitting in
 * the admin queue (CDC addendum v1.1, §02). Telling someone to wait when they
 * have not applied, or asking them to apply when they already have, are both
 * ways of looking broken.
 *
 * The other two are an administrator's answer, and they carry its words.
 * "Changes" is an application sent back with something to fix: it says what,
 * and opens the form to fix it. "Rejected" is final and says why. The message
 * is read from the application rather than passed in — the shop the tabs hold
 * is the public one, and a reason is not something a shopper's view of a shop
 * carries.
 *
 * Registration itself used to live on the administration website and this screen
 * existed mostly to explain a redirect it could not perform. The form is in the
 * app now; what did not change is that a person approves it.
 *
 * Rendered by all five business tabs rather than each writing its own version —
 * they are all the same account in the same state.
 *
 * It can be pulled down to ask again, for the reason `CourierGate` gives: the
 * answer arrives as a notification, and without one the screen kept saying
 * "pending" until the merchant changed tab.
 */
export function PendingApproval({ state, onRefresh }: PendingApprovalProps) {
  const t = useT();
  const colors = useThemeColors();
  const tabBarInset = useTabBarInset();
  const { confirmSignOut } = useSignOut();
  const [refreshing, setRefreshing] = useState(false);
  /** Bumped by a pull, so the administrator's message is read again too. */
  const [asked, setAsked] = useState(0);
  const refresh = useCallback(async () => {
    if (!onRefresh) return;
    setRefreshing(true);
    // A failed read leaves the screen as it was; the spinner must not stay.
    await onRefresh().catch(() => undefined);
    setAsked((n) => n + 1);
    setRefreshing(false);
  }, [onRefresh]);

  const answered = state === 'changes' || state === 'rejected';
  /** Undefined while it is being read; null when there is none, or it could not be read. */
  const [reason, setReason] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    if (!answered) return;
    let active = true;
    setReason(undefined);
    vendorsApi
      .getShopApplication()
      .then((file) => active && setReason(file?.statusReason?.trim() || null))
      .catch(() => active && setReason(null));
    return () => {
      active = false;
    };
  }, [answered, state, asked]);

  const Icon = { missing: Store, pending: Clock3, changes: PencilLine, rejected: CircleX }[state];
  const tint = state === 'rejected' ? colors.destructive : colors.primary;

  return (
    <SafeAreaView className="flex-1 bg-background" edges={['top']}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        // The tab bar is positioned absolutely so content scrolls under its
        // blur; every scroll container inside `(tabs)` reserves this.
        contentContainerStyle={{ padding: 20, paddingBottom: tabBarInset + 28, gap: 20 }}
        refreshControl={onRefresh ? <RefreshControl refreshing={refreshing} onRefresh={refresh} /> : undefined}
      >
        <View className="items-start gap-4 pt-6">
          <View className="w-16 h-16 rounded-full items-center justify-center" style={{ backgroundColor: `${tint}1A` }}>
            <Icon size={30} color={tint} strokeWidth={1.6} />
          </View>
          <View className="gap-2">
            <Text variant="title" weight="bold" className="text-[26px]">
              {t(TITLE[state])}
            </Text>
            <Text variant="body" tone="muted">
              {t(BODY[state])}
            </Text>
          </View>
        </View>

        {answered ? (
          // The administrator's own words, set apart from ours: this is the
          // part the merchant came to read.
          <View className="rounded-[20px] bg-card p-5 gap-2">
            <Text variant="label" tone="muted" className="text-[10px]">
              {t(state === 'changes' ? 'business.gate.changesLabel' : 'business.gate.rejectedLabel')}
            </Text>
            {reason === undefined ? (
              <Skeleton height={46} radius={10} />
            ) : (
              <Text variant="body" className="leading-[23px]">
                {reason ?? t('business.gate.noReason')}
              </Text>
            )}
          </View>
        ) : (
          <View className="rounded-[20px] bg-card p-5 gap-5">
            {MERCHANT_SIGNUP_STEPS.map((step, index) => (
              <View key={step} className="flex-row gap-3.5">
                <View className="w-7 h-7 rounded-full bg-primary/10 items-center justify-center mt-0.5">
                  <Text variant="caption" weight="bold" tone="primary" className="text-[12px]">
                    {index + 1}
                  </Text>
                </View>
                <View className="flex-1 gap-1">
                  <Text variant="caption" weight="bold">
                    {t(`onboarding.merchant.${step}.title`)}
                  </Text>
                  <Text variant="caption" tone="muted" className="text-[13px] leading-[19px]">
                    {t(`onboarding.merchant.${step}.body`)}
                  </Text>
                </View>
              </View>
            ))}
          </View>
        )}

        {state === 'pending' ? (
          <View className="flex-row items-start gap-2.5 rounded-2xl border border-border p-4">
            <ShieldCheck
              size={15}
              color={colors.mutedForeground}
              strokeWidth={2}
              className="mt-0.5"
            />
            <Text variant="caption" tone="muted" className="flex-1 text-[13px] leading-[19px]">
            {t('business.pending.body')}
            </Text>
          </View>
        ) : state === 'rejected' ? (
          <Button
            label={t('business.gate.contactSupport')}
            variant="outline"
            size="lg"
            fullWidth
            onPress={() => Linking.openURL(`mailto:${SUPPORT_EMAIL}`)}
          />
        ) : (
          <Button
            label={t(state === 'changes' ? 'business.gate.changesCta' : 'business.shopProfile.registerShop')}
            variant="primary"
            size="lg"
            fullWidth
            onPress={() => router.push(routes.businessSignup)}
          />
        )}

        {/* The one way out of this screen. The tabs all show it while the file
            waits, and only the merchant's Shop tab kept a sign-out further down —
            the courier's Profile tab is this screen too — so an account waiting
            for approval had no way to sign out from where it stood. */}
        <Button
          label={t('common.signOut.confirmAction')}
          variant="ghost"
          size="lg"
          fullWidth
          onPress={confirmSignOut}
        />
      </ScrollView>
    </SafeAreaView>
  );
}

const TITLE = {
  missing: 'business.queue.registerShop',
  pending: 'business.shopProfile.pendingTitle',
  changes: 'business.gate.changesTitle',
  rejected: 'business.gate.rejectedTitle',
} as const satisfies Record<ShopGateState, string>;

const BODY = {
  missing: 'business.queue.missingBody',
  pending: 'business.queue.pendingBody',
  changes: 'business.gate.changesBody',
  rejected: 'business.gate.rejectedBody',
} as const satisfies Record<ShopGateState, string>;
