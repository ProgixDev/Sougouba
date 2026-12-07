'use client';
import { useEffect, useState } from 'react';
import { CalendarClock, CreditCard, Lock, Percent, type LucideIcon } from 'lucide-react';
import { Text } from '@/components/ui/Text';
import { Button } from '@/components/ui/Button';
import { Badge, type Tone } from '@/components/ui/Badge';
import { Skeleton } from '@/components/data/Skeleton';
import { useToast } from '@/components/Toast';
import { Callout, PortalSection } from './PortalUi';
import {
  getMyPlan,
  getMySubscription,
  openSubscriptionPortal,
  startSubscriptionCheckout,
  storeBilling,
  type Subscription,
} from '@/lib/api/merchantBilling';
import { failureMessage } from '@/lib/merchantForm';
import { formatCad, formatDate, formatPercent, lastFreeDay } from '@/lib/format';
import { t, lazy, useLocale } from '@/lib/i18n';

/**
 * The shop's monthly subscription: what it costs beside the commission, where
 * it stands, and the way to Stripe to start it, change the card or cancel. The
 * card is entered on Stripe's own page — this portal never sees it.
 *
 * A shop that bought it in the mobile app pays Apple or Google instead: it is
 * told so, and sent to its phone's settings, with no Stripe button at all.
 *
 * `reloadKey` changes when the merchant comes back from Stripe, so the status
 * is read again rather than assumed from the address they came back to.
 *
 * Reading it is also what brings an offline shop back once it has paid — the
 * server settles the shop on every read — so `onLoaded` hands the page what
 * came back, for it to notice that the shop is no longer where it thought.
 */

const STATUS: Record<Subscription['status'], { label: string; tone: Tone }> = lazy(() => ({
  inactive: { label: t('portalShop.subscription.status.inactive'), tone: 'neutral' },
  active: { label: t('portalShop.subscription.status.active'), tone: 'success' },
  past_due: { label: t('portalShop.subscription.status.pastDue'), tone: 'destructive' },
  canceled: { label: t('portalShop.subscription.status.canceled'), tone: 'neutral' },
}));

export function SubscriptionCard({ reloadKey, onLoaded }: { reloadKey: number; onLoaded?: (subscription: Subscription) => void }) {
  useLocale();
  const toast = useToast();
  const [subscription, setSubscription] = useState<Subscription | null>(null);
  const [plan, setPlan] = useState<{ commissionRate: number; monthlySubscriptionCad: number } | null>(null);
  const [failed, setFailed] = useState(false);
  const [leaving, setLeaving] = useState(false);

  useEffect(() => {
    setFailed(false);
    getMySubscription()
      .then((loaded) => {
        setSubscription(loaded);
        onLoaded?.(loaded);
      })
      .catch(() => setFailed(true));
    // `onLoaded` is the page's to keep stable or not; a new one is no reason to ask Stripe again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reloadKey]);

  // The commission beside the fee: what the shop pays Sougouba, in one place. Without it, the fee alone.
  useEffect(() => {
    getMyPlan().then(setPlan).catch(() => undefined);
  }, []);

  /** Off to Stripe, in this tab: it sends the merchant back here when they are done. */
  async function go(link: () => Promise<string>) {
    setLeaving(true);
    try {
      window.location.href = await link();
    } catch (error) {
      toast('error', failureMessage(error, t('portalShop.subscription.stripeFailed')));
      setLeaving(false);
    }
  }

  const subscribed = subscription?.status === 'active' || subscription?.status === 'past_due';
  const store = subscription ? storeBilling(subscription) : null;
  // What the subscription means for the shop being online — said only while it is required to sell.
  const notice = !subscription
    ? null
    : subscription.offline
      ? // Offline for want of a payout account: paying the subscription would not bring the shop back.
        t(
          subscription.offlineCause === 'no_payout_account'
            ? 'portalShop.subscription.notice.offlinePayouts'
            : 'portalShop.subscription.notice.offline'
        )
      : // Selling on its free period: its last day, and what keeps the shop online after.
        subscription.required && subscription.freeUntil
        ? t('portalShop.subscription.notice.freeUntil', { date: lastFreeDay(subscription.freeUntil) })
        : subscription.offlineAt
          ? t('portalShop.subscription.notice.offlineOn', { date: formatDate(subscription.offlineAt) })
          : subscription.required && !subscribed
            ? t('portalShop.subscription.notice.required')
            : null;
  // A free period ending is a date to know, not an alarm.
  const alarming = Boolean(subscription?.offline || (subscription?.offlineAt && !subscription.freeUntil));

  return (
    <PortalSection
      icon={CreditCard}
      title={t('portalShop.subscription.title')}
      subtitle={t('portalShop.subscription.intro')}
      aside={subscription && <Badge tone={STATUS[subscription.status].tone}>{STATUS[subscription.status].label}</Badge>}
    >
      {failed ? (
        <Text variant="body" tone="destructive">
          {t('portalShop.subscription.loadFailed')}
        </Text>
      ) : !subscription ? (
        <Skeleton className="h-40 rounded-xl" />
      ) : (
        <div className="flex flex-col gap-5">
          <div className="grid gap-3 sm:grid-cols-2">
            <PlanFigure icon={CalendarClock} label={t('portalShop.subscription.monthly')} value={formatCad(subscription.priceCad)} unit={t('portalShop.subscription.perMonth')} />
            {plan && (
              <PlanFigure
                icon={Percent}
                label={t('portalShop.subscription.commission')}
                value={formatPercent(plan.commissionRate)}
                unit={t('portalShop.subscription.perSale')}
              />
            )}
          </div>

          {notice && <Callout tone={alarming ? 'danger' : 'info'}>{notice}</Callout>}

          <div className="flex flex-col gap-3 rounded-xl bg-muted/50 p-4 sm:flex-row sm:items-center sm:justify-between">
            <Text variant="body">{describe(subscription)}</Text>
            {subscription.available && !store && (
              <div className="shrink-0">
                {subscribed ? (
                  <Button variant="outline" onClick={() => go(openSubscriptionPortal)} disabled={leaving}>
                    {leaving
                      ? t('portalShop.subscription.opening')
                      : subscription.status === 'past_due'
                        ? t('portalShop.subscription.updateCard')
                        : t('portalShop.subscription.manage')}
                  </Button>
                ) : (
                  <Button onClick={() => go(startSubscriptionCheckout)} disabled={leaving}>
                    {leaving ? t('portalShop.subscription.opening') : t('portalShop.subscription.subscribe')}
                  </Button>
                )}
              </div>
            )}
          </div>

          {store ? (
            <Callout tone={subscription.status === 'past_due' ? 'danger' : 'info'}>
              {t(subscription.status === 'past_due' ? 'portalShop.subscription.inStorePastDue' : 'portalShop.subscription.inStore', {
                store,
              })}
            </Callout>
          ) : !subscription.available ? (
            <Text variant="caption" tone="muted">
              {t('portalShop.subscription.unavailable')}
            </Text>
          ) : (
            <div className="flex flex-col gap-1">
              {/* Subscribing during the free period costs none of it: the card is charged when it ends. */}
              {!subscribed && subscription.firstChargeAt && (
                <Text variant="caption" tone="muted">
                  {t('portalShop.subscription.firstCharge', { date: formatDate(subscription.firstChargeAt) })}
                </Text>
              )}
              <Text variant="caption" tone="muted" className="flex items-center gap-1.5">
                <Lock size={12} /> {t('portalShop.subscription.secure')}
              </Text>
            </div>
          )}
        </div>
      )}
    </PortalSection>
  );
}

function PlanFigure({ icon: Icon, label, value, unit }: { icon: LucideIcon; label: string; value: string; unit: string }) {
  useLocale();
  return (
    <div className="flex items-center gap-3.5 rounded-xl border border-border p-4">
      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-terracotta-50 text-terracotta-700 dark:bg-terracotta-950 dark:text-terracotta-200">
        <Icon size={18} />
      </div>
      <div className="min-w-0">
        <Text variant="caption" tone="muted">
          {label}
        </Text>
        <p className="font-sans text-[0.875rem] text-muted-foreground">
          <span className="mr-1 font-display text-[1.5rem] font-bold tabular text-foreground">{value}</span>
          {unit}
        </p>
      </div>
    </div>
  );
}

function describe(subscription: Subscription): string {
  const end = subscription.currentPeriodEnd ? formatDate(subscription.currentPeriodEnd) : null;
  switch (subscription.status) {
    case 'active':
      if (subscription.cancelAt) return t('portalShop.subscription.describe.cancelling', { date: formatDate(subscription.cancelAt) });
      return end ? t('portalShop.subscription.describe.nextCharge', { date: end }) : t('portalShop.subscription.describe.active');
    case 'past_due':
      return t('portalShop.subscription.describe.pastDue');
    case 'canceled':
      return t('portalShop.subscription.describe.canceled');
    default:
      return t('portalShop.subscription.describe.inactive');
  }
}
