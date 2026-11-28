import { router, type Href } from 'expo-router';
import { ImagePlus, Landmark, PackagePlus, type LucideIcon } from 'lucide-react-native';

import { Checklist } from '@/components/ui';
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
 * The list itself is `Checklist`, shared with a courier's first steps: this
 * says what a shop's steps are and where each is done. The card goes away by
 * itself once nothing is left (`useShopSetup` stops handing it steps); there
 * is nothing to dismiss.
 */
export function GettingStartedCard({ steps }: GettingStartedCardProps) {
  const t = useT();
  const done = steps.filter((step) => step.done).length;

  return (
    <Checklist
      className="mx-5 rounded-[20px]"
      title={t('business.gettingStarted.title')}
      progress={t('business.gettingStarted.progress', { done, total: steps.length })}
      items={steps.map((step) => {
        const title = t(`business.gettingStarted.${step.key}.title`);
        return {
          key: step.key,
          icon: STEPS[step.key].icon,
          title,
          hint: t(`business.gettingStarted.${step.key}.hint`),
          done: step.done,
          doneLabel: t('business.gettingStarted.doneA11y', { step: title }),
          onPress: () => router.push(STEPS[step.key].href),
        };
      })}
    />
  );
}
