import { router, type Href } from 'expo-router';
import { Check, ChevronRight, ImagePlus, Landmark, PackagePlus, type LucideIcon } from 'lucide-react-native';
import { Pressable, View } from 'react-native';

import { Text } from '@/components/ui';
import { useThemeColors } from '@/hooks/useColorScheme';
import type { ShopSetupStep, ShopSetupStepKey } from '@/hooks/useShopSetup';
import { useT } from '@/lib/i18n/useT';
import { routes } from '@/lib/routes';

/** Where each step is done. The product one opens the form itself: an empty catalogue has nothing else to show. */
const STEPS: Record<ShopSetupStepKey, { icon: LucideIcon; href: Href }> = {
  products: { icon: PackagePlus, href: routes.businessProductNew },
  cover: { icon: ImagePlus, href: routes.businessShopEdit },
  payouts: { icon: Landmark, href: routes.businessStatements },
};

export interface GettingStartedCardProps {
  steps: ShopSetupStep[];
}

/**
 * What a newly approved shop still has to do, on the screen it opens on.
 *
 * A list rather than a banner: the steps are separate screens, done in any
 * order and over several sittings, so each one is its own row that ticks off
 * and stays visible — what is done says as much as what is left. The card
 * goes away by itself once nothing is left (`useShopSetup` stops handing it
 * steps); there is nothing to dismiss.
 */
export function GettingStartedCard({ steps }: GettingStartedCardProps) {
  const t = useT();
  const done = steps.filter((step) => step.done).length;

  return (
    <View className="mx-5 rounded-[20px] bg-card overflow-hidden">
      <View className="flex-row items-baseline justify-between gap-3 px-4 pt-4 pb-1">
        <Text variant="caption" weight="bold" className="text-[14px]">
          {t('business.gettingStarted.title')}
        </Text>
        <Text variant="caption" tone="muted" className="text-[12px]" style={{ fontVariant: ['tabular-nums'] }}>
          {t('business.gettingStarted.progress', { done, total: steps.length })}
        </Text>
      </View>
      {steps.map((step, index) => (
        <View key={step.key}>
          {index > 0 ? <View className="h-px bg-border ml-16" /> : null}
          <StepRow step={step} />
        </View>
      ))}
    </View>
  );
}

function StepRow({ step }: { step: ShopSetupStep }) {
  const t = useT();
  const colors = useThemeColors();
  const { icon: Icon, href } = STEPS[step.key];
  const title = t(`business.gettingStarted.${step.key}.title`);

  if (step.done) {
    return (
      <View
        className="flex-row items-center gap-3 p-4"
        accessible
        accessibilityRole="text"
        accessibilityLabel={t('business.gettingStarted.doneA11y', { step: title })}
      >
        <View className="w-9 h-9 items-center justify-center rounded-full" style={{ backgroundColor: `${colors.primary}14` }}>
          <Check size={17} color={colors.primary} strokeWidth={2.4} />
        </View>
        <Text variant="caption" tone="muted" className="flex-1">
          {title}
        </Text>
      </View>
    );
  }

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      onPress={() => router.push(href)}
      className="flex-row items-center gap-3 p-4 active:bg-muted"
    >
      <View className="w-9 h-9 items-center justify-center rounded-full bg-muted">
        <Icon size={17} color={colors.mutedForeground} strokeWidth={2} />
      </View>
      <View className="flex-1 gap-0.5">
        <Text variant="caption" weight="semibold">
          {title}
        </Text>
        <Text variant="caption" tone="muted" className="text-[12px] leading-[18px]">
          {t(`business.gettingStarted.${step.key}.hint`)}
        </Text>
      </View>
      <ChevronRight size={17} color={colors.mutedForeground} strokeWidth={2} />
    </Pressable>
  );
}
