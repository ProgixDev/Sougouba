'use client';
import { useEffect, useState } from 'react';
import { CreditCard } from 'lucide-react';
import { Text } from '@/components/ui/Text';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { useToast } from '@/components/Toast';
import { getSubscriptionImpact, updateSettings, type SubscriptionImpact } from '@/lib/api/settings';
import { formatDate } from '@/lib/format';
import { t, useLocale } from '@/lib/i18n';
import type { PlatformSettings } from '@/lib/types';
import { NumberField, SettingRow, SettingsSection, StatusPill } from './SettingsUi';

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Whether a shop must have its monthly subscription in order to sell, how long
 * it sells for free before that, and how long it keeps selling after a renewal
 * fails.
 *
 * Saved on its own, not with the rest of the form. Requiring the subscription
 * starts a countdown for every unsubscribed shop — or, with no free period,
 * takes them offline the moment it is saved — so it is asked for by name,
 * behind a confirmation that says how many shops that is and what happens to
 * them. Never carried along by a save of the commission rate from a page left
 * open since before someone else changed it.
 */
export function SubscriptionRuleCard({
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
  const required = settings.subscriptionRequired === true;
  const [graceDays, setGraceDays] = useState(String(settings.subscriptionGraceDays ?? 7));
  const [trialDays, setTrialDays] = useState(String(settings.subscriptionTrialDays ?? 0));
  const [impact, setImpact] = useState<SubscriptionImpact | null>(null);
  const [dialog, setDialog] = useState<'require' | 'stop' | null>(null);
  const [busy, setBusy] = useState(false);

  // Read again after every save: the count is of shops as they stand now.
  useEffect(() => {
    getSubscriptionImpact()
      .then(setImpact)
      .catch(() => setImpact(null));
  }, [settings]);

  async function save(patch: Partial<PlatformSettings>, done: string) {
    setBusy(true);
    try {
      onSaved(await updateSettings(patch));
      toast('success', done);
      setDialog(null);
    } catch (error) {
      toast('error', error instanceof Error ? error.message : t('settings.saveFailed'));
    } finally {
      setBusy(false);
    }
  }

  const days = Math.round(Number(graceDays) || 0);
  const trial = Math.max(0, Math.round(Number(trialDays) || 0));
  const delaysUnchanged = days === (settings.subscriptionGraceDays ?? 7) && trial === (settings.subscriptionTrialDays ?? 0);
  const offline = impact?.notInOrder ?? 0;
  // The last free day of a period granted today — the server counts full days after today.
  const lastFreeDay = formatDate(new Date(Date.now() + trial * DAY_MS).toISOString());

  return (
    <>
      <SettingsSection
        icon={CreditCard}
        title={t('settings.subscriptionRule.title')}
        subtitle={t('settings.subscriptionRule.intro')}
        aside={<StatusPill on={required} onLabel={t('settings.selling.on')} offLabel={t('settings.selling.off')} />}
      >
        <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-4 sm:px-6">
          <div className="min-w-0 max-w-[60ch]">
            <Text variant="body" className="font-semibold">
              {required ? t('settings.subscriptionRule.stateOn') : t('settings.subscriptionRule.stateOff')}
            </Text>
            {impact && (
              <Text variant="caption" tone="muted" className="mt-0.5">
                {!impact.enforceable
                  ? t('settings.subscriptionRule.notEnforceable')
                  : offline === 0
                    ? t('settings.subscriptionRule.impactNone', { shops: impact.shops })
                    : t('settings.subscriptionRule.impact', { count: offline, notInOrder: offline, shops: impact.shops })}
              </Text>
            )}
          </div>
          {canManage &&
            (required ? (
              <Button variant="outline" size="sm" onClick={() => setDialog('stop')} disabled={busy}>
                {t('settings.subscriptionRule.stopRequiring')}
              </Button>
            ) : (
              // Not offered while it could do nothing but harm: with no fee set or no
              // Stripe, there is nothing a shop could pay to come back.
              <Button variant="primary" size="sm" onClick={() => setDialog('require')} disabled={busy || !impact?.enforceable}>
                {t('settings.subscriptionRule.require')}
              </Button>
            ))}
        </div>

        <SettingRow label={t('settings.subscriptionRule.trialDays')} hint={t('settings.subscriptionRule.trialHelper')} htmlFor="subscription-trial">
          <NumberField id="subscription-trial" value={trialDays} onChange={setTrialDays} unit={t('settings.units.days')} min={0} max={365} disabled={!canManage} />
        </SettingRow>
        <SettingRow label={t('settings.subscriptionRule.graceDays')} hint={t('settings.subscriptionRule.graceHelper')} htmlFor="subscription-grace">
          <NumberField id="subscription-grace" value={graceDays} onChange={setGraceDays} unit={t('settings.units.days')} min={0} max={60} disabled={!canManage} />
        </SettingRow>
        {canManage && (
          // The two delays save on their own: they never switch the rule on or off.
          <div className="flex justify-end bg-muted/30 px-5 py-3 sm:px-6">
            <Button
              variant="outline"
              size="sm"
              onClick={() =>
                save({ subscriptionGraceDays: days, subscriptionTrialDays: trial }, t('settings.subscriptionRule.graceSaved'))
              }
              disabled={busy || delaysUnchanged}
            >
              {t('settings.subscriptionRule.saveGrace')}
            </Button>
          </div>
        )}
      </SettingsSection>

      <ConfirmDialog
        open={dialog === 'require'}
        title={t('settings.subscriptionRule.requireTitle')}
        description={
          offline === 0
            ? t('settings.subscriptionRule.requireBodyNone')
            : trial > 0
              ? // A free period: nobody goes offline today, a countdown starts.
                t('settings.subscriptionRule.requireBodyFree', { count: offline, days: trial, date: lastFreeDay })
              : t('settings.subscriptionRule.requireBody', { count: offline })
        }
        confirmLabel={t('settings.subscriptionRule.require')}
        tone={offline === 0 || trial > 0 ? 'primary' : 'destructive'}
        busy={busy}
        onConfirm={() =>
          // The two delays as the form shows them: the free period granted is the one on screen.
          save(
            { subscriptionRequired: true, subscriptionGraceDays: days, subscriptionTrialDays: trial },
            t('settings.subscriptionRule.nowRequired')
          )
        }
        onCancel={() => setDialog(null)}
      />
      <ConfirmDialog
        open={dialog === 'stop'}
        title={t('settings.subscriptionRule.stopTitle')}
        description={t('settings.subscriptionRule.stopBody')}
        confirmLabel={t('settings.subscriptionRule.stopRequiring')}
        busy={busy}
        onConfirm={() => save({ subscriptionRequired: false }, t('settings.subscriptionRule.noLongerRequired'))}
        onCancel={() => setDialog(null)}
      />
    </>
  );
}
