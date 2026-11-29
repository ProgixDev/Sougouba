import * as Haptics from 'expo-haptics';
import { useFocusEffect } from 'expo-router';
import { MessageCircle, Share2, Users } from 'lucide-react-native';
import { useCallback, useState } from 'react';
import { Linking, Pressable, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { BackHeader, Reveal, Text } from '@/components/ui';
import { loyaltyApi } from '@/data/api';
import {
  DEFAULT_LOYALTY_RATES,
  pointsToDiscountCad,
  referralCodeFor,
} from '@/data/loyalty';
import { useThemeColors } from '@/hooks/useColorScheme';
import { dialog } from '@/lib/dialog';
import { useT } from '@/lib/i18n/useT';
import { formatCad } from '@/lib/format';
import { useSessionStore } from '@/store/useSessionStore';

/**
 * `sougouba.ca` is the marketing site's real domain (see `web/lib/content.ts`).
 * Its home page reads `?ref=`: a friend who opens this link is shown the code,
 * can copy it, and is told where to type it
 * (`web/components/site/ReferralInvite.tsx`). The site accepts only the shape
 * `referralCodeFor` produces — change one and the other must follow.
 */
const REFERRAL_LINK_BASE = 'https://sougouba.ca/?ref=';

export default function ReferScreen() {
  const t = useT();
  const colors = useThemeColors();
  const user = useSessionStore((s) => s.user);
  const [stats, setStats] = useState({ referredCount: 0, pointsFromReferrals: 0 });
  // The reward and the minimum as the back office has them — what the shared
  // message promises a friend has to be what the server will actually pay.
  const [rates, setRates] = useState(DEFAULT_LOYALTY_RATES);

  useFocusEffect(
    useCallback(() => {
      if (!user) return;
      let active = true;
      loyaltyApi
        .getReferralStats(user.id)
        .then((next) => {
          if (active) setStats(next);
        })
        .catch(() => undefined);
      loyaltyApi
        .getBalanceDetail()
        .then((next) => {
          if (active) setRates(next.rates);
        })
        .catch(() => undefined);
      return () => {
        active = false;
      };
    }, [user])
  );

  if (!user) return null;

  const code = referralCodeFor(user.id);
  const link = `${REFERRAL_LINK_BASE}${code}`;
  const rewardCad = formatCad(pointsToDiscountCad(rates.referralRewardPoints, rates));
  const message = t('customer.referShare', {
    points: rates.referralRewardPoints,
    amount: rewardCad,
    minimum: rates.referralMinFirstOrderCad,
    code,
    link,
  });

  async function share(url: string) {
    try {
      await Linking.openURL(url);
    } catch {
      dialog.notice({
        title: t('customer.account.refer.shareFailedTitle'),
        message: t('customer.account.refer.shareFailedBody'),
        icon: Share2,
        tone: 'warning',
      });
    }
  }

  return (
    <SafeAreaView className="flex-1 bg-background" edges={['top', 'bottom']}>
      <BackHeader title={t('customer.account.refer.title')} />

      <ScrollView showsVerticalScrollIndicator={false} contentContainerClassName="px-5 pt-2 pb-8 gap-5">
        <Reveal>
          <View className="items-center gap-2 px-4">
            <Text variant="title" weight="bold" className="text-center text-[22px]">
              {t('customer.account.refer.headline', { points: rates.referralRewardPoints })}
            </Text>
            <Text variant="body" tone="muted" className="text-center">
              {t('customer.account.refer.body', {
                minimum: formatCad(rates.referralMinFirstOrderCad),
                points: rates.referralRewardPoints,
                amount: rewardCad,
              })}
            </Text>
          </View>
        </Reveal>

        <Reveal delay={60}>
          <View className="rounded-[20px] bg-card p-5 items-center gap-3">
            <Text variant="label" tone="muted">
              {t('customer.account.refer.yourCode')}
            </Text>
            <Text
              selectable
              variant="display"
              weight="extrabold"
              tone="primary"
              className="text-[30px] tracking-[2px]"
            >
              {code}
            </Text>
            <Text variant="caption" tone="muted" className="text-center text-[12px]">
              {t('customer.account.refer.copyHint')}
            </Text>
          </View>
        </Reveal>

        <Reveal delay={100}>
          <View className="gap-2.5">
            <ShareButton
              icon={<MessageCircle size={19} color="#fff" strokeWidth={2.2} />}
              label={t('customer.account.refer.whatsapp')}
              backgroundColor="#25D366"
              onPress={() => share(`https://wa.me/?text=${encodeURIComponent(message)}`)}
            />
            <ShareButton
              // Lucide dropped brand marks, so Facebook is spelled out rather
              // than mimed with a generic icon that would not read as "Facebook".
              icon={
                <Text weight="extrabold" className="text-white text-[19px] leading-[19px]">
                  f
                </Text>
              }
              label={t('customer.account.refer.facebook')}
              backgroundColor="#1877F2"
              onPress={() =>
                share(
                  `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(
                    link
                  )}&quote=${encodeURIComponent(message)}`
                )
              }
            />
          </View>
        </Reveal>

        <Reveal delay={140}>
          <View className="flex-row items-center gap-3 rounded-[20px] bg-muted p-4">
            <View className="w-10 h-10 items-center justify-center rounded-full bg-card">
              <Users size={18} color={colors.primary} strokeWidth={2} />
            </View>
            <Text variant="caption" tone="muted" className="flex-1 text-[13px] leading-[18px]">
              {t('customer.refer.summary', {
                count: stats.referredCount,
                points: t('customer.points.count', { count: stats.pointsFromReferrals }),
              })}
            </Text>
          </View>
        </Reveal>

        <Text variant="caption" tone="muted" className="px-1 text-[12px] leading-[17px]">
          {t('customer.account.refer.terms')}
        </Text>
      </ScrollView>
    </SafeAreaView>
  );
}

function ShareButton({
  icon,
  label,
  backgroundColor,
  onPress,
}: {
  icon: React.ReactNode;
  label: string;
  backgroundColor: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={() => {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        onPress();
      }}
      className="h-14 flex-row items-center justify-center gap-2.5 rounded-full active:opacity-85"
      style={{ backgroundColor }}
    >
      {icon}
      <Text variant="body" weight="bold" className="text-white tracking-wide">
        {label}
      </Text>
    </Pressable>
  );
}
