import { BellRing, Camera, Landmark, LocateFixed, type LucideIcon } from 'lucide-react-native';

import { Checklist } from '@/components/ui';
import type { CourierSetup, CourierSetupStep, CourierSetupStepKey } from '@/hooks/useCourierSetup';
import { useT } from '@/lib/i18n/useT';

const ICONS: Record<CourierSetupStepKey, LucideIcon> = {
  payouts: Landmark,
  photo: Camera,
  notifications: BellRing,
  location: LocateFixed,
};

export interface CourierSetupCardProps {
  steps: CourierSetupStep[];
  /** The rest of `useCourierSetup`: what each row does when touched. */
  setup: Pick<CourierSetup, 'allow' | 'setUpPayouts' | 'settingUpPayouts' | 'payoutError'>;
  /** `useCourierPhoto`: opens the camera or the library, and saves what comes back. */
  photo: { pick: () => void; saving: boolean };
}

/**
 * What a newly approved courier still has to do before a first run — the
 * courier's counterpart of a shop's `GettingStartedCard`, drawn with the same
 * `Checklist`.
 *
 * None of its rows leads to another screen: each does the thing itself. The
 * payout row opens Stripe's form directly, the photo row opens the camera or
 * the library, and the other two are the phone's permissions, asked for there
 * and then. A permission the phone has stopped asking about says so, and the
 * row opens Settings instead.
 *
 * Docked on the map in place of the "you are offline" line, never beside an
 * offer or a run: see the note on `MissionsScreen`.
 */
export function CourierSetupCard({ steps, setup, photo }: CourierSetupCardProps) {
  const t = useT();
  const done = steps.filter((step) => step.done).length;

  return (
    <Checklist
      className="rounded-[24px]"
      title={t('courier.gettingStarted.title')}
      progress={t('courier.gettingStarted.progress', { done, total: steps.length })}
      items={steps.map((step) => {
        const title = t(`courier.gettingStarted.${step.key}.title`);
        const { key } = step;
        return {
          key,
          icon: ICONS[key],
          title,
          hint: step.blocked ? t('courier.gettingStarted.blockedHint') : t(`courier.gettingStarted.${key}.hint`),
          done: step.done,
          doneLabel: t('courier.gettingStarted.doneA11y', { step: title }),
          ...(key === 'payouts'
            ? {
                onPress: () => void setup.setUpPayouts(),
                busy: setup.settingUpPayouts,
                error: setup.payoutError,
              }
            : key === 'photo'
              ? { onPress: photo.pick, busy: photo.saving }
              : { onPress: () => void setup.allow(key) }),
        };
      })}
    />
  );
}
