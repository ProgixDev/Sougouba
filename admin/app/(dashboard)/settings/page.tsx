'use client';
import { useCallback, useEffect, useState } from 'react';
import { BadgePercent, Clock, DoorClosed, Gift, Hourglass, MapPinned, Save, Settings, Store, type LucideIcon } from 'lucide-react';
import { Card } from '@/components/ui/Card';
import { Text } from '@/components/ui/Text';
import { Button } from '@/components/ui/Button';
import { Skeleton } from '@/components/data/Skeleton';
import { useToast } from '@/components/Toast';
import { getSettings, updateSettings } from '@/lib/api/settings';
import { t, useLocale } from '@/lib/i18n';
import type { PlatformSettings } from '@/lib/types';
import { useAdmin } from '@/lib/permissions';
import { PageHeader } from '@/components/insights/Insights';
import { CourierRatesCard } from './CourierRatesCard';
import { DeliveryFeesCard } from './DeliveryFeesCard';
import { PayoutRuleCard } from './PayoutRuleCard';
import { PayoutScheduleCard } from './PayoutScheduleCard';
import { ServedProvincesCard } from './ServedProvincesCard';
import { SubscriptionRuleCard } from './SubscriptionRuleCard';
import { DelayTimeline, NumberField, SettingRow, SettingsSection, Switch } from './SettingsUi';
import { cn } from '@/lib/cn';

/**
 * Every numeric field is edited as a free-typed local string, not a value
 * re-derived from `settings` on each keystroke — a controlled number input
 * whose `value` is recomputed from stored state (e.g. `(rate * 100).toFixed(1)`)
 * fights the user mid-edit: typing "1" already re-renders the field to "1.0",
 * so the next keystroke lands at the wrong position and corrupts the number.
 * Parsing back to `PlatformSettings` only happens on Save.
 */
interface FieldState {
  commissionPct: string;
  monthlySubscriptionCad: string;
  pointsPerCad: string;
  pointsPerCadRedeemed: string;
  redemptionPct: string;
  pointsExpiryMonths: string;
  referralRewardPoints: string;
  referralMinFirstOrderCad: string;
  /** Empty when the API does not have the two delays yet: the card is hidden and they are not sent. */
  noCourierAlertMin: string;
  noCourierCancelMin: string;
  shopConfirmRemindMin: string;
  shopConfirmCancelMin: string;
  courierLateRemindMin: string;
  courierLateReleaseMin: string;
  /** Empty when the API does not have it yet: its card is hidden and it is not sent. */
  customerAbsentWaitMin: string;
  /** Empty when the API does not have the two delays yet: the card is hidden and they are not sent. */
  deliveryLateRemindMin: string;
  deliveryLateAlertMin: string;
}

function toFields(s: PlatformSettings): FieldState {
  return {
    commissionPct: String(s.commissionRate * 100),
    monthlySubscriptionCad: String(s.monthlySubscriptionCad),
    pointsPerCad: String(s.pointsPerCad),
    pointsPerCadRedeemed: String(s.pointsPerCadRedeemed),
    redemptionPct: String(s.maxRedemptionShare * 100),
    pointsExpiryMonths: String(s.pointsExpiryMonths),
    referralRewardPoints: String(s.referralRewardPoints),
    referralMinFirstOrderCad: String(s.referralMinFirstOrderCad),
    noCourierAlertMin: s.noCourierAlertMin === undefined ? '' : String(s.noCourierAlertMin),
    noCourierCancelMin: s.noCourierCancelMin === undefined ? '' : String(s.noCourierCancelMin),
    shopConfirmRemindMin: s.shopConfirmRemindMin === undefined ? '' : String(s.shopConfirmRemindMin),
    shopConfirmCancelMin: s.shopConfirmCancelMin === undefined ? '' : String(s.shopConfirmCancelMin),
    courierLateRemindMin: s.courierLateRemindMin === undefined ? '' : String(s.courierLateRemindMin),
    courierLateReleaseMin: s.courierLateReleaseMin === undefined ? '' : String(s.courierLateReleaseMin),
    customerAbsentWaitMin: s.customerAbsentWaitMin === undefined ? '' : String(s.customerAbsentWaitMin),
    deliveryLateRemindMin: s.deliveryLateRemindMin === undefined ? '' : String(s.deliveryLateRemindMin),
    deliveryLateAlertMin: s.deliveryLateAlertMin === undefined ? '' : String(s.deliveryLateAlertMin),
  };
}

function toPatch(f: FieldState, doublePointsActive: boolean): PlatformSettings {
  const num = (v: string) => Number(v) || 0;
  return {
    commissionRate: num(f.commissionPct) / 100,
    monthlySubscriptionCad: num(f.monthlySubscriptionCad),
    pointsPerCad: num(f.pointsPerCad),
    pointsPerCadRedeemed: num(f.pointsPerCadRedeemed),
    maxRedemptionShare: num(f.redemptionPct) / 100,
    pointsExpiryMonths: num(f.pointsExpiryMonths),
    referralRewardPoints: num(f.referralRewardPoints),
    referralMinFirstOrderCad: num(f.referralMinFirstOrderCad),
    doublePointsActive,
    ...(f.noCourierAlertMin !== '' && f.noCourierCancelMin !== ''
      ? { noCourierAlertMin: Math.round(num(f.noCourierAlertMin)), noCourierCancelMin: Math.round(num(f.noCourierCancelMin)) }
      : {}),
    ...(f.shopConfirmRemindMin !== '' && f.shopConfirmCancelMin !== ''
      ? { shopConfirmRemindMin: Math.round(num(f.shopConfirmRemindMin)), shopConfirmCancelMin: Math.round(num(f.shopConfirmCancelMin)) }
      : {}),
    ...(f.courierLateRemindMin !== '' && f.courierLateReleaseMin !== ''
      ? { courierLateRemindMin: Math.round(num(f.courierLateRemindMin)), courierLateReleaseMin: Math.round(num(f.courierLateReleaseMin)) }
      : {}),
    ...(f.customerAbsentWaitMin !== '' ? { customerAbsentWaitMin: Math.round(num(f.customerAbsentWaitMin)) } : {}),
    ...(f.deliveryLateRemindMin !== '' && f.deliveryLateAlertMin !== ''
      ? { deliveryLateRemindMin: Math.round(num(f.deliveryLateRemindMin)), deliveryLateAlertMin: Math.round(num(f.deliveryLateAlertMin)) }
      : {}),
  };
}

type SectionKey = 'monetization' | 'selling' | 'area' | 'loyalty' | 'delays';

const SECTIONS: { key: SectionKey; icon: LucideIcon; fields: (keyof FieldState)[] }[] = [
  { key: 'monetization', icon: BadgePercent, fields: ['commissionPct', 'monthlySubscriptionCad'] },
  // Its two rules save themselves, behind their own confirmations: nothing here for the form's bar.
  { key: 'selling', icon: Store, fields: [] },
  // The provinces save themselves too.
  { key: 'area', icon: MapPinned, fields: [] },
  {
    key: 'loyalty',
    icon: Gift,
    fields: ['pointsPerCad', 'pointsPerCadRedeemed', 'redemptionPct', 'pointsExpiryMonths', 'referralRewardPoints', 'referralMinFirstOrderCad'],
  },
  {
    key: 'delays',
    icon: Clock,
    fields: [
      'shopConfirmRemindMin',
      'shopConfirmCancelMin',
      'courierLateRemindMin',
      'courierLateReleaseMin',
      'noCourierAlertMin',
      'noCourierCancelMin',
      'deliveryLateRemindMin',
      'deliveryLateAlertMin',
      'customerAbsentWaitMin',
    ],
  },
];

function isSection(value: string): value is SectionKey {
  return SECTIONS.some((s) => s.key === value);
}

/**
 * The platform's settings, laid out as "Mon compte" is: one section at a time
 * from a side menu (tabs on a phone), kept in the address (`/settings#delays`),
 * one row per setting with its value and unit on the right.
 *
 * The numbers are one form, saved together. A bar appears at the foot of the
 * page while it holds changes, with a dot on each section that has some, and
 * leaving the page asks first — a commission typed and never saved used to look
 * exactly like one that was. The two rules for selling are not part of it: each
 * saves on its own, behind a confirmation that says what it does to whom.
 */
export default function SettingsPage() {
  useLocale();
  const toast = useToast();
  const { can } = useAdmin();
  const canManage = can('settings.manage');
  const [loaded, setLoaded] = useState(false);
  const [fields, setFields] = useState<FieldState | null>(null);
  /** The settings as last read or saved — what the form is compared with, and what the rules' cards show and save from. */
  const [settings, setSettings] = useState<PlatformSettings | null>(null);
  const [doublePointsActive, setDoublePointsActive] = useState(false);
  const [saving, setSaving] = useState(false);
  const [section, setSection] = useState<SectionKey>('monetization');

  useEffect(() => {
    getSettings().then((s) => {
      setSettings(s);
      setFields(toFields(s));
      setDoublePointsActive(s.doublePointsActive);
      setLoaded(true);
    });
  }, []);

  useEffect(() => {
    const read = () => {
      const hash = window.location.hash.slice(1);
      if (isSection(hash)) setSection(hash);
    };
    read();
    window.addEventListener('hashchange', read);
    return () => window.removeEventListener('hashchange', read);
  }, []);

  const open = useCallback((key: SectionKey) => {
    setSection(key);
    window.history.replaceState(null, '', `#${key}`);
  }, []);

  const saved = settings ? toFields(settings) : null;
  const changedIn = (key: SectionKey) => {
    if (!fields || !saved || !settings) return false;
    const entry = SECTIONS.find((s) => s.key === key)!;
    return (
      entry.fields.some((f) => fields[f] !== saved[f]) ||
      (key === 'loyalty' && doublePointsActive !== settings.doublePointsActive)
    );
  };
  const dirty = SECTIONS.some((s) => changedIn(s.key));

  // Closing the tab or reloading with changes not saved: the browser asks first.
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  if (!loaded || !fields || !settings) {
    return (
      <div className="mx-auto flex max-w-content flex-col gap-4">
        <Skeleton className="h-6 w-64" />
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[220px_minmax(0,1fr)]">
          <Skeleton className="h-48 rounded-card" />
          <Skeleton className="h-72 rounded-card" />
        </div>
      </div>
    );
  }

  function field(key: keyof FieldState) {
    return {
      id: `setting-${key}`,
      value: fields![key],
      onChange: (value: string) => setFields((f) => (f ? { ...f, [key]: value } : f)),
      disabled: !canManage,
    };
  }

  function discard() {
    setFields(toFields(settings!));
    setDoublePointsActive(settings!.doublePointsActive);
  }

  async function handleSave() {
    if (!fields) return;
    setSaving(true);
    try {
      const next = await updateSettings(toPatch(fields, doublePointsActive));
      setSettings(next);
      setFields(toFields(next));
      setDoublePointsActive(next.doublePointsActive);
      toast('success', t('settings.saved'));
    } catch (error) {
      // A refused value — a cancellation delay shorter than the alert delay,
      // say — used to leave the button spinning for good.
      toast('error', error instanceof Error ? error.message : t('settings.saveFailed'));
    } finally {
      setSaving(false);
    }
  }

  const rulesKnown =
    settings.subscriptionRequired !== undefined || settings.payoutAccountRequired !== undefined || settings.payoutWeekday !== undefined;

  return (
    <div className="mx-auto flex max-w-content flex-col gap-6">
      <PageHeader
        icon={Settings}
        title={t('settings.title')}
        description={t('settings.description')}
        actions={
          canManage ? undefined : (
            <Text variant="caption" tone="muted">
              {t('settings.readOnly')}
            </Text>
          )
        }
      />

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[220px_minmax(0,1fr)]">
        <nav aria-label={t('settings.nav.label')} className="lg:sticky lg:top-6">
          <ul className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-1 lg:mx-0 lg:flex-col lg:overflow-visible lg:px-0 lg:pb-0">
            {SECTIONS.map(({ key, icon: Icon }) => {
              const active = key === section;
              return (
                <li key={key} className="shrink-0">
                  <button
                    type="button"
                    onClick={() => open(key)}
                    aria-current={active ? 'page' : undefined}
                    className={cn(
                      'flex w-full cursor-pointer items-center gap-2.5 whitespace-nowrap rounded-full px-3.5 py-2 font-sans text-[0.8125rem] font-semibold transition-colors lg:rounded-xl lg:py-2.5',
                      active ? 'bg-card text-foreground shadow-card' : 'text-muted-foreground hover:bg-muted hover:text-foreground'
                    )}
                  >
                    <Icon size={16} className={active ? 'text-primary' : undefined} />
                    <span className="flex-1 text-left">{t(`settings.nav.${key}`)}</span>
                    {changedIn(key) && (
                      <span className="h-2 w-2 rounded-full bg-terracotta-500" title={t('settings.unsaved.dot')} aria-label={t('settings.unsaved.dot')} />
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        </nav>

        <div className="flex min-w-0 flex-col gap-6">
          {section === 'monetization' && (
            <SettingsSection icon={BadgePercent} title={t('settings.monetization.title')} subtitle={t('settings.monetization.intro')}>
              <SettingRow label={t('settings.monetization.commissionRate')} hint={t('settings.monetization.commissionHelper')} htmlFor="setting-commissionPct">
                <NumberField {...field('commissionPct')} unit={t('settings.units.percent')} step={0.1} min={0} max={100} />
              </SettingRow>
              <SettingRow label={t('settings.monetization.monthlySubscription')} hint={t('settings.monetization.monthlyHelper')} htmlFor="setting-monthlySubscriptionCad">
                <NumberField {...field('monthlySubscriptionCad')} unit={t('settings.units.cadPerMonth')} min={0} />
              </SettingRow>
            </SettingsSection>
          )}
          {/* Hidden against an API that does not send the bands yet. */}
          {section === 'monetization' && settings.deliveryFeeTiers !== undefined && (
            <DeliveryFeesCard settings={settings} canManage={canManage} onSaved={setSettings} />
          )}
          {section === 'monetization' && settings.deliveryFeeMode !== undefined && (
            <CourierRatesCard settings={settings} canManage={canManage} onSaved={setSettings} />
          )}

          {section === 'selling' && (
            <>
              <Text variant="body" tone="muted" className="-mb-2 max-w-[70ch]">
                {t('settings.selling.intro')}
              </Text>
              {/* Each hidden against an API that does not know the rule yet. */}
              {settings.subscriptionRequired !== undefined && (
                <SubscriptionRuleCard settings={settings} canManage={canManage} onSaved={setSettings} />
              )}
              {settings.payoutAccountRequired !== undefined && (
                <PayoutRuleCard settings={settings} canManage={canManage} onSaved={setSettings} />
              )}
              {settings.payoutWeekday !== undefined && (
                <PayoutScheduleCard settings={settings} canManage={canManage} onSaved={setSettings} />
              )}
              {!rulesKnown && (
                <Card className="p-6">
                  <Text variant="body" tone="muted">
                    {t('settings.selling.unavailable')}
                  </Text>
                </Card>
              )}
            </>
          )}

          {section === 'area' &&
            (settings.servedProvinces !== undefined ? (
              <ServedProvincesCard settings={settings} canManage={canManage} onSaved={setSettings} />
            ) : (
              <Card className="p-6">
                <Text variant="body" tone="muted">
                  {t('settings.servedProvinces.unavailable')}
                </Text>
              </Card>
            ))}

          {section === 'loyalty' && (
            <SettingsSection icon={Gift} title={t('settings.loyalty.title')} subtitle={t('settings.loyalty.intro')}>
              <GroupLabel>{t('settings.loyalty.points')}</GroupLabel>
              <SettingRow label={t('settings.loyalty.pointsPerCad')} htmlFor="setting-pointsPerCad">
                <NumberField {...field('pointsPerCad')} unit={t('settings.units.points')} step={0.1} min={0} />
              </SettingRow>
              <SettingRow label={t('settings.loyalty.pointsPerCadRedeemed')} htmlFor="setting-pointsPerCadRedeemed">
                <NumberField {...field('pointsPerCadRedeemed')} unit={t('settings.units.points')} min={1} />
              </SettingRow>
              <SettingRow label={t('settings.loyalty.redemptionCap')} hint={t('settings.loyalty.redemptionHelper')} htmlFor="setting-redemptionPct">
                <NumberField {...field('redemptionPct')} unit={t('settings.units.percent')} min={0} max={100} />
              </SettingRow>
              <SettingRow label={t('settings.loyalty.pointsExpiry')} htmlFor="setting-pointsExpiryMonths">
                <NumberField {...field('pointsExpiryMonths')} unit={t('settings.units.months')} min={1} />
              </SettingRow>
              <GroupLabel>{t('settings.loyalty.referral')}</GroupLabel>
              <SettingRow label={t('settings.loyalty.referralPoints')} htmlFor="setting-referralRewardPoints">
                <NumberField {...field('referralRewardPoints')} unit={t('settings.units.points')} min={0} />
              </SettingRow>
              <SettingRow label={t('settings.loyalty.referralMinFirstOrder')} hint={t('settings.loyalty.referralMinHelper')} htmlFor="setting-referralMinFirstOrderCad">
                <NumberField {...field('referralMinFirstOrderCad')} unit={t('settings.units.cad')} min={0} />
              </SettingRow>
              <GroupLabel>{t('settings.loyalty.promotions')}</GroupLabel>
              <SettingRow label={t('settings.loyalty.doublePointsTitle')} hint={t('settings.loyalty.doublePointsBody')}>
                <Switch checked={doublePointsActive} onChange={setDoublePointsActive} disabled={!canManage} label={t('settings.loyalty.doublePointsTitle')} />
              </SettingRow>
            </SettingsSection>
          )}

          {section === 'delays' && (
            <>
              <Text variant="body" tone="muted" className="-mb-2 max-w-[70ch]">
                {t('settings.delays.intro')}
              </Text>
              {fields.shopConfirmRemindMin !== '' && (
                <SettingsSection icon={Store} title={t('settings.shopConfirm.title')} subtitle={t('settings.shopConfirm.intro')}>
                  <DelayTimeline
                    start={t('settings.delays.ordered')}
                    steps={[
                      { label: t('settings.delays.remind'), minutes: minutesOf(fields.shopConfirmRemindMin) },
                      { label: t('settings.delays.cancel'), minutes: minutesOf(fields.shopConfirmCancelMin) },
                    ]}
                  />
                  <SettingRow label={t('settings.shopConfirm.remindAfter')} hint={t('settings.shopConfirm.remindHelper')} htmlFor="setting-shopConfirmRemindMin">
                    <NumberField {...field('shopConfirmRemindMin')} unit={t('settings.units.minutes')} min={0} max={120} />
                  </SettingRow>
                  <SettingRow label={t('settings.shopConfirm.cancelAfter')} hint={t('settings.shopConfirm.cancelHelper')} htmlFor="setting-shopConfirmCancelMin">
                    <NumberField {...field('shopConfirmCancelMin')} unit={t('settings.units.minutes')} min={0} max={1440} />
                  </SettingRow>
                </SettingsSection>
              )}
              {fields.courierLateRemindMin !== '' && (
                <SettingsSection icon={Clock} title={t('settings.courierLate.title')} subtitle={t('settings.courierLate.intro')}>
                  <DelayTimeline
                    start={t('settings.delays.dueAt')}
                    steps={[
                      { label: t('settings.delays.remind'), minutes: minutesOf(fields.courierLateRemindMin) },
                      { label: t('settings.delays.release'), minutes: minutesOf(fields.courierLateReleaseMin) },
                    ]}
                  />
                  <SettingRow label={t('settings.courierLate.remindAfter')} hint={t('settings.courierLate.remindHelper')} htmlFor="setting-courierLateRemindMin">
                    <NumberField {...field('courierLateRemindMin')} unit={t('settings.units.minutes')} min={0} max={240} />
                  </SettingRow>
                  <SettingRow label={t('settings.courierLate.releaseAfter')} hint={t('settings.courierLate.releaseHelper')} htmlFor="setting-courierLateReleaseMin">
                    <NumberField {...field('courierLateReleaseMin')} unit={t('settings.units.minutes')} min={0} max={1440} />
                  </SettingRow>
                </SettingsSection>
              )}
              {fields.noCourierAlertMin !== '' && (
                <SettingsSection icon={Clock} title={t('settings.noCourier.title')} subtitle={t('settings.noCourier.intro')}>
                  <DelayTimeline
                    start={t('settings.delays.ready')}
                    steps={[
                      { label: t('settings.delays.alert'), minutes: minutesOf(fields.noCourierAlertMin) },
                      { label: t('settings.delays.cancel'), minutes: minutesOf(fields.noCourierCancelMin) },
                    ]}
                  />
                  <SettingRow label={t('settings.noCourier.alertAfter')} hint={t('settings.noCourier.alertHelper')} htmlFor="setting-noCourierAlertMin">
                    <NumberField {...field('noCourierAlertMin')} unit={t('settings.units.minutes')} min={1} max={1440} />
                  </SettingRow>
                  <SettingRow label={t('settings.noCourier.cancelAfter')} hint={t('settings.noCourier.cancelHelper')} htmlFor="setting-noCourierCancelMin">
                    <NumberField {...field('noCourierCancelMin')} unit={t('settings.units.minutes')} min={0} max={1440} />
                  </SettingRow>
                </SettingsSection>
              )}
              {/* The courier has the order and is past the estimated arrival: a reminder, then the team — never a cancellation. */}
              {fields.deliveryLateRemindMin !== '' && (
                <SettingsSection icon={Hourglass} title={t('settings.deliveryLate.title')} subtitle={t('settings.deliveryLate.intro')}>
                  <DelayTimeline
                    start={t('settings.delays.dueAtCustomer')}
                    steps={[
                      { label: t('settings.delays.remind'), minutes: minutesOf(fields.deliveryLateRemindMin) },
                      { label: t('settings.delays.alert'), minutes: minutesOf(fields.deliveryLateAlertMin) },
                    ]}
                  />
                  <SettingRow label={t('settings.deliveryLate.remindAfter')} hint={t('settings.deliveryLate.remindHelper')} htmlFor="setting-deliveryLateRemindMin">
                    <NumberField {...field('deliveryLateRemindMin')} unit={t('settings.units.minutes')} min={0} max={240} />
                  </SettingRow>
                  <SettingRow label={t('settings.deliveryLate.alertAfter')} hint={t('settings.deliveryLate.alertHelper')} htmlFor="setting-deliveryLateAlertMin">
                    <NumberField {...field('deliveryLateAlertMin')} unit={t('settings.units.minutes')} min={0} max={1440} />
                  </SettingRow>
                </SettingsSection>
              )}
              {/* A customer who does not answer the door: how long the courier waits before leaving the order there. */}
              {fields.customerAbsentWaitMin !== '' && (
                <SettingsSection icon={DoorClosed} title={t('settings.customerAbsent.title')} subtitle={t('settings.customerAbsent.intro')}>
                  <DelayTimeline
                    start={t('settings.delays.customerTold')}
                    steps={[{ label: t('settings.delays.leftAtDoor'), minutes: minutesOf(fields.customerAbsentWaitMin) }]}
                  />
                  <SettingRow label={t('settings.customerAbsent.waitFor')} hint={t('settings.customerAbsent.waitHelper')} htmlFor="setting-customerAbsentWaitMin">
                    <NumberField {...field('customerAbsentWaitMin')} unit={t('settings.units.minutes')} min={1} max={30} />
                  </SettingRow>
                </SettingsSection>
              )}
            </>
          )}

          {canManage && dirty && (
            // At the foot of the section column, held in view while scrolling: what is typed is not yet in force.
            <div className="sticky bottom-4 z-30">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-forest-950 px-5 py-3.5 text-white shadow-floating">
                <div className="min-w-0">
                  <p className="font-sans text-[0.875rem] font-semibold">{t('settings.unsaved.title')}</p>
                  <p className="font-sans text-[0.75rem] text-white/70">{t('settings.unsaved.body')}</p>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={discard}
                    disabled={saving}
                    className="cursor-pointer rounded-full px-4 py-2 font-sans text-[0.8125rem] font-semibold text-white/80 hover:bg-white/10 hover:text-white disabled:opacity-50"
                  >
                    {t('settings.unsaved.discard')}
                  </button>
                  <Button variant="primary" onClick={handleSave} disabled={saving}>
                    <Save size={16} /> {saving ? t('settings.saving') : t('common.actions.save')}
                  </Button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/** A delay as typed, for the timeline: what the server would store. */
function minutesOf(value: string): number {
  return Math.max(0, Math.round(Number(value) || 0));
}

/** A small heading between groups of rows in one section. */
function GroupLabel({ children }: { children: React.ReactNode }) {
  useLocale();
  return (
    <div className="bg-muted/40 px-5 py-2 sm:px-6">
      <Text variant="label" tone="muted">
        {children}
      </Text>
    </div>
  );
}
