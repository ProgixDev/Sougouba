import { router } from 'expo-router';
import { CircleX, Clock3, FileText, PencilLine, ShieldCheck } from 'lucide-react-native';
import { useCallback, useState } from 'react';
import { Linking, RefreshControl, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button, Text } from '@/components/ui';
import { useThemeColors } from '@/hooks/useColorScheme';
import type { CourierGateState } from '@/hooks/useCourierProfile';
import { useSignOut } from '@/hooks/useSignOut';
import { useTabBarInset } from '@/hooks/useTabBarInset';
import { SUPPORT_EMAIL } from '@/lib/contact';
import { COURIER_SIGNUP_STEPS } from '@/lib/courierOnboarding';
import { useT } from '@/lib/i18n/useT';
import { routes } from '@/lib/routes';

export interface CourierGateProps {
  state: CourierGateState;
  /** What an administrator wrote when they sent the file back or refused it. */
  reason?: string | null;
  /** Re-reads the file. Pulling the screen down calls it. */
  onRefresh?: () => Promise<void>;
}

/**
 * What a courier account sees before it is cleared to take runs.
 *
 * Four states, not one — and the difference is the whole reason this screen is
 * not an error message. "Missing" is a form nobody has filled; "pending" is a
 * file sitting in the admin queue (CDC addendum v1.1, §04). Telling someone to
 * wait when they have not applied, or asking them to apply when they already
 * have, are both ways of looking broken.
 *
 * The other two are an administrator's answer, and they carry its words.
 * "Changes" is a file sent back with something to fix: it says what, and opens
 * the form to fix it. "Rejected" is final and says why. Both used to show
 * nothing at all — this component knew only the first two, so a courier who
 * had been answered landed on the ordinary screens, where going online simply
 * failed.
 *
 * Rendered by all four courier tabs rather than each writing its own version:
 * they are the same account in the same state.
 *
 * It can be pulled down to ask again. The answer to a waiting file arrives as
 * a notification, and a phone that has refused notifications — or a tab that
 * was already open when the decision was taken — otherwise went on saying
 * "pending" until the courier happened to change tab.
 */
export function CourierGate({ state, reason, onRefresh }: CourierGateProps) {
  const t = useT();
  const colors = useThemeColors();
  const tabBarInset = useTabBarInset();
  const { confirmSignOut } = useSignOut();
  const [refreshing, setRefreshing] = useState(false);
  const refresh = useCallback(async () => {
    if (!onRefresh) return;
    setRefreshing(true);
    // A failed read leaves the screen as it was; the spinner must not stay.
    await onRefresh().catch(() => undefined);
    setRefreshing(false);
  }, [onRefresh]);

  const answered = state === 'changes' || state === 'rejected';
  const Icon = { missing: FileText, pending: Clock3, changes: PencilLine, rejected: CircleX }[state];
  const tint = state === 'rejected' ? colors.destructive : colors.secondary;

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
              {t(`courier.gateCopy.${TITLE[state]}`)}
            </Text>
            <Text variant="body" tone="muted">
              {t(`courier.gateCopy.${BODY[state]}`)}
            </Text>
          </View>
        </View>

        {answered ? (
          // The administrator's own words, set apart from ours: this is the
          // part the courier came to read.
          <View className="rounded-[20px] bg-card p-5 gap-2">
            <Text variant="label" tone="muted" className="text-[10px]">
              {t(state === 'changes' ? 'courier.gateCopy.changesLabel' : 'courier.gateCopy.rejectedLabel')}
            </Text>
            <Text variant="body" className="leading-[23px]">
              {reason?.trim() || t('courier.gateCopy.noReason')}
            </Text>
          </View>
        ) : (
          <View className="rounded-[20px] bg-card p-5 gap-5">
            {COURIER_SIGNUP_STEPS.map((step, index) => (
              <View key={step} className="flex-row gap-3.5">
                <View className="w-7 h-7 rounded-full bg-secondary/10 items-center justify-center mt-0.5">
                  <Text variant="caption" weight="bold" tone="secondary" className="text-[12px]">
                    {index + 1}
                  </Text>
                </View>
                <View className="flex-1 gap-1">
                  <Text variant="caption" weight="bold">
                    {t(`onboarding.courier.${step}.title`)}
                  </Text>
                  <Text variant="caption" tone="muted" className="text-[13px] leading-[19px]">
                    {t(`onboarding.courier.${step}.body`)}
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
              {t('courier.gate.pendingBody')}
            </Text>
          </View>
        ) : state === 'rejected' ? (
          <Button
            label={t('courier.gateCopy.contactSupport')}
            variant="outline"
            size="lg"
            fullWidth
            onPress={() => Linking.openURL(`mailto:${SUPPORT_EMAIL}`)}
          />
        ) : (
          <Button
            label={state === 'changes' ? t('courier.gateCopy.changesCta') : t('courier.gateCopy.completeCta')}
            variant="primary"
            size="lg"
            fullWidth
            onPress={() => router.push(routes.courierSignup)}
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
  missing: 'completeTitle',
  pending: 'pendingTitle',
  changes: 'changesTitle',
  rejected: 'rejectedTitle',
} as const satisfies Record<CourierGateState, string>;

const BODY = {
  missing: 'completeBody',
  pending: 'pendingBody',
  changes: 'changesBody',
  rejected: 'rejectedBody',
} as const satisfies Record<CourierGateState, string>;
