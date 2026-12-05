import { router, type Href } from 'expo-router';
import { ImagePlus, Landmark, PackagePlus, Receipt, type LucideIcon } from 'lucide-react-native';

import { Checklist } from '@/components/ui';
import type { MerchantSubscriptionState } from '@/hooks/useMerchantSubscription';
import type { ShopSetupStep, ShopSetupStepKey } from '@/hooks/useShopSetup';
import { formatDate } from '@/lib/format';
import { useT } from '@/lib/i18n/useT';
import { routes } from '@/lib/routes';
import { lastFreeDay } from '@/lib/subscription';

/**
 * Where each step is done. The product one opens the form itself: an empty
 * catalogue has nothing else to show. The subscription has no screen of its
 * own — its row opens the profile, where the store's price and terms stand
 * beside the button, see below.
 */
const STEPS: Record<ShopSetupStepKey, { icon: LucideIcon; href: Href | null }> = {
  products: { icon: PackagePlus, href: routes.businessProductNew },
  cover: { icon: ImagePlus, href: routes.businessShopEdit },
  payouts: { icon: Landmark, href: routes.businessStatements },
  subscription: { icon: Receipt, href: null },
};

export interface GettingStartedCardProps {
  steps: ShopSetupStep[];
  /**
   * `useMerchantSubscription`, for the subscription row: what it says (the
   * free period's last day) and whether it leads anywhere yet (the profile,
   * once the subscription can be bought). Needed only when `steps` has that row.
   */
  billing?: Pick<MerchantSubscriptionState, 'subscription' | 'canSubscribe'>;
}

/**
 * What a newly approved shop still has to do, on the screen it opens on.
 *
 * The list itself is `Checklist`, shared with a courier's first steps: this
 * says what a shop's steps are and where each is done. The card goes away by
 * itself once nothing is left (`useShopSetup` stops handing it steps); there
 * is nothing to dismiss.
 *
 * The subscription row is the one that stays longest, on purpose: a shop on
 * its free period reads here, every time it opens the app, the day that period
 * ends.
 */
export function GettingStartedCard({ steps, billing }: GettingStartedCardProps) {
  const t = useT();
  const done = steps.filter((step) => step.done).length;
  const freeUntil = billing?.subscription?.freeUntil;

  return (
    <Checklist
      className="mx-5 rounded-[20px]"
      title={t('business.gettingStarted.title')}
      progress={t('business.gettingStarted.progress', { done, total: steps.length })}
      items={steps.map((step) => {
        const title = t(`business.gettingStarted.${step.key}.title`);
        const { icon, href } = STEPS[step.key];
        const base = {
          key: step.key,
          icon,
          title,
          done: step.done,
          doneLabel: t('business.gettingStarted.doneA11y', { step: title }),
        };
        if (href === null) {
          return {
            ...base,
            hint: freeUntil
              ? t('business.gettingStarted.subscription.hintFree', { date: lastFreeDay(freeUntil), from: formatDate(freeUntil) })
              : t('business.gettingStarted.subscription.hint'),
            // On a free period there is nothing to buy yet: the store would charge today.
            // Otherwise the profile, where the store's price and terms stand beside the button.
            onPress: () => {
              if (billing?.canSubscribe) router.push(routes.businessProfile);
            },
          };
        }
        return {
          ...base,
          hint: t(`business.gettingStarted.${step.key}.hint`),
          onPress: () => router.push(href),
        };
      })}
    />
  );
}
