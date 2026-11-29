'use client';
import { useEffect, useState } from 'react';
import { Landmark } from 'lucide-react';
import { Text } from '@/components/ui/Text';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { useToast } from '@/components/Toast';
import { getSubscriptionImpact, updateSettings, type SubscriptionImpact } from '@/lib/api/settings';
import { t, useLocale } from '@/lib/i18n';
import type { PlatformSettings } from '@/lib/types';
import { SettingsSection, StatusPill } from './SettingsUi';

/**
 * Whether a shop must have an active Stripe payout account to sell, and a
 * courier to go on shift.
 *
 * Customers pay the platform, and the platform pays each shop and courier its
 * share on Fridays — into an account they have to open. A shop that sells
 * without one leaves the platform holding money it cannot pay out.
 *
 * Saved on its own, like the subscription rule beside it, and for the same
 * reason: requiring it takes every shop without an account offline the moment
 * it is saved — there is no grace for this one — so it is asked for by name,
 * behind a confirmation that says how many shops that is.
 */
export function PayoutRuleCard({
  settings,
  canManage,
  onSaved,
}: {
  settings: PlatformSettings;
  canManage: boolean;
  onSaved: (settings: PlatformSettings) => void;
}) {
  useLocale();
  const toast = useToast();
  const required = settings.payoutAccountRequired === true;
  const [impact, setImpact] = useState<SubscriptionImpact | null>(null);
  const [dialog, setDialog] = useState<'require' | 'stop' | null>(null);
  const [busy, setBusy] = useState(false);

  // Read again after every save: the count is of shops as they stand now. The
  // server asks Stripe about each account before answering, so the number is
  // the number that would go offline.
  useEffect(() => {
    getSubscriptionImpact()
      .then(setImpact)
      .catch(() => setImpact(null));
  }, [settings]);

  async function save(next: boolean, done: string) {
    setBusy(true);
    try {
      onSaved(await updateSettings({ payoutAccountRequired: next }));
      toast('success', done);
      setDialog(null);
    } catch (error) {
      toast('error', error instanceof Error ? error.message : t('settings.saveFailed'));
    } finally {
      setBusy(false);
    }
  }

  const without = impact?.withoutPayoutAccount ?? 0;
  // An API older than the rule reports neither field: the switch is then not offered.
  const known = impact?.withoutPayoutAccount !== undefined;
  const enforceable = impact?.payoutEnforceable === true;

  return (
    <>
      <SettingsSection
        icon={Landmark}
        title={t('settings.payoutRule.title')}
        subtitle={t('settings.payoutRule.intro')}
        aside={<StatusPill on={required} onLabel={t('settings.selling.on')} offLabel={t('settings.selling.off')} />}
      >
        <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-4 sm:px-6">
          <div className="min-w-0 max-w-[60ch]">
            <Text variant="body" className="font-semibold">
              {required ? t('settings.payoutRule.stateOn') : t('settings.payoutRule.stateOff')}
            </Text>
            {impact && known && (
              <Text variant="caption" tone="muted" className="mt-0.5">
                {!enforceable
                  ? t('settings.payoutRule.notEnforceable')
                  : without === 0
                    ? t('settings.payoutRule.impactNone', { shops: impact.shops })
                    : t('settings.payoutRule.impact', { count: without, without, shops: impact.shops })}
              </Text>
            )}
          </div>
          {canManage &&
            (required ? (
              <Button variant="outline" size="sm" onClick={() => setDialog('stop')} disabled={busy}>
                {t('settings.payoutRule.stopRequiring')}
              </Button>
            ) : (
              // Not offered while it could do nothing but harm: without Stripe on
              // the server, no shop could ever open the account that brings it back.
              <Button variant="primary" size="sm" onClick={() => setDialog('require')} disabled={busy || !known || !enforceable}>
                {t('settings.payoutRule.require')}
              </Button>
            ))}
        </div>
      </SettingsSection>

      <ConfirmDialog
        open={dialog === 'require'}
        title={t('settings.payoutRule.requireTitle')}
        description={
          without === 0 ? t('settings.payoutRule.requireBodyNone') : t('settings.payoutRule.requireBody', { count: without })
        }
        confirmLabel={t('settings.payoutRule.require')}
        tone={without === 0 ? 'primary' : 'destructive'}
        busy={busy}
        onConfirm={() => save(true, t('settings.payoutRule.nowRequired'))}
        onCancel={() => setDialog(null)}
      />
      <ConfirmDialog
        open={dialog === 'stop'}
        title={t('settings.payoutRule.stopTitle')}
        description={t('settings.payoutRule.stopBody')}
        confirmLabel={t('settings.payoutRule.stopRequiring')}
        busy={busy}
        onConfirm={() => save(false, t('settings.payoutRule.noLongerRequired'))}
        onCancel={() => setDialog(null)}
      />
    </>
  );
}
