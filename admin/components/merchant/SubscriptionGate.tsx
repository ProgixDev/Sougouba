'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ChevronRight, ClipboardList, FileText, Lock, Store, type LucideIcon } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Text } from '@/components/ui/Text';
import { Skeleton } from '@/components/data/Skeleton';
import { useToast } from '@/components/Toast';
import { Callout } from './PortalUi';
import {
  getMyPlan,
  getMySubscription,
  openSubscriptionPortal,
  startSubscriptionCheckout,
  storeBilling,
  type Subscription,
} from '@/lib/api/merchantBilling';
import { formatCad, formatPercent } from '@/lib/format';
import { t, useLocale } from '@/lib/i18n';
import { failureMessage } from '@/lib/merchantForm';
import { useMerchantPortal } from '@/lib/merchantPortal';

/**
 * Where a shop that is offline for its subscription still goes: the orders it
 * already took — a customer who paid yesterday is still waiting — and the money
 * it already earned, which is still owed to it. Everything else is the pay
 * screen below.
 */
const OPEN_ON_HOLD = ['/merchant/orders', '/merchant/statements'];

export function openOnHold(pathname: string): boolean {
  return OPEN_ON_HOLD.some((path) => pathname === path || pathname.startsWith(`${path}/`));
}

/**
 * The portal's pages, or — for a shop offline because its monthly subscription
 * is not in order — the screen that says so and takes the payment. The same
 * rule as the phone app (`components/business/SubscriptionPaywall.tsx`): the
 * overview, the products, the promo codes and the shop's settings give way to
 * it; the orders and the payouts do not.
 *
 * A shop's status only says "offline until the merchant settles something".
 * What that something is comes with the subscription, which the server works
 * out from both of its rules — so it is read here, and reading it is also what
 * brings a shop that has just paid back online: the frame is then told to read
 * the shop again, and the page asked for takes the place of this screen. That
 * is how a merchant coming back from Stripe lands on their shop's settings and
 * not on a wall they have already paid.
 *
 * Not a wall for a shop that is offline for want of a payout account: that one
 * is still setting itself up and needs its pages, as in the app.
 */
export function SubscriptionGate({ onHold, pathname, children }: { onHold: boolean; pathname: string; children: React.ReactNode }) {
  useLocale();
  const { refreshSession } = useMerchantPortal();
  const [subscription, setSubscription] = useState<Subscription | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const gated = onHold && !openOnHold(pathname);

  useEffect(() => {
    if (!gated) return;
    let active = true;
    setFailed(false);
    setSubscription(null);
    getMySubscription()
      .then((loaded) => {
        if (!active) return;
        setSubscription(loaded);
        // Paid: the server has just put the shop back online. Have the frame say so too.
        if (loaded.offline === false) refreshSession();
      })
      .catch(() => active && setFailed(true));
    return () => {
      active = false;
    };
  }, [gated, attempt, refreshSession]);

  if (!gated) return <>{children}</>;

  if (failed) {
    return (
      <Frame>
        <Callout tone="danger">{t('portalShop.paywall.loadFailed')}</Callout>
        <div>
          <Button variant="outline" onClick={() => setAttempt((n) => n + 1)}>
            {t('portalShop.paywall.retry')}
          </Button>
        </div>
      </Frame>
    );
  }

  if (!subscription) {
    return (
      <Frame>
        <Skeleton className="h-16 w-16 rounded-full" />
        <Skeleton className="h-9 rounded-xl" />
        <Skeleton className="h-44 rounded-2xl" />
      </Frame>
    );
  }

  // Back online, an API from before the rule, or offline for a reason paying would not settle: the pages.
  if (subscription.offline !== true || subscription.offlineCause === 'no_payout_account') return <>{children}</>;

  return <PayScreen subscription={subscription} onCheck={() => setAttempt((n) => n + 1)} />;
}

function Frame({ children }: { children: React.ReactNode }) {
  return <div className="mx-auto flex max-w-[40rem] flex-col gap-5 py-4 sm:py-8">{children}</div>;
}

function PayScreen({ subscription, onCheck }: { subscription: Subscription; onCheck: () => void }) {
  const toast = useToast();
  const [plan, setPlan] = useState<{ commissionRate: number; monthlySubscriptionCad: number } | null>(null);
  const [leaving, setLeaving] = useState(false);

  // The commission beside the fee: what the shop pays Sougouba, in one place. Without it, the fee alone.
  useEffect(() => {
    getMyPlan().then(setPlan).catch(() => undefined);
  }, []);

  /** Off to Stripe, in this tab: it sends the merchant back to the portal when they are done. */
  async function go(link: () => Promise<string>) {
    setLeaving(true);
    try {
      window.location.href = await link();
    } catch (error) {
      toast('error', failureMessage(error, t('portalShop.subscription.stripeFailed')));
      setLeaving(false);
    }
  }

  // A card to update rather than a subscription to start: Stripe's portal, not its checkout.
  const overdue = subscription.status === 'past_due';
  // Bought in the mobile app: the payment is fixed in the phone's settings, not here.
  const store = storeBilling(subscription);
  const reason = overdue
    ? t('portalShop.paywall.pastDue')
    : subscription.status === 'canceled'
      ? t('portalShop.paywall.ended')
      : subscription.freeEnded
        ? t('portalShop.paywall.freeOver')
        : t('portalShop.paywall.never');

  return (
    <Frame>
      <div role="alert" className="flex flex-col items-start gap-4" data-subscription-paywall>
        <div className="flex h-16 w-16 items-center justify-center rounded-full bg-forest-50 text-forest-700 dark:bg-forest-950 dark:text-forest-200">
          <Store size={30} strokeWidth={1.6} />
        </div>
        <div className="flex flex-col gap-2">
          <Text variant="title">{t('portalShop.paywall.title')}</Text>
          <Text variant="body" tone="muted">
            {reason} {t('portalShop.paywall.offline')}
          </Text>
        </div>
      </div>

      <div className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-5 sm:p-6">
        <div className="flex flex-col gap-1">
          <p className="font-sans text-[0.9375rem] text-muted-foreground">
            {/* A shop that owes a payment is shown the price it is billed, which can be an older one than today's. */}
            <span className="mr-1.5 font-display text-[1.75rem] font-bold tabular text-foreground">{formatCad(subscription.priceCad)}</span>
            {t('portalShop.subscription.perMonth')}
          </p>
          {plan && (
            <Text variant="caption" tone="muted">
              {t('portalShop.paywall.commissionLine', { rate: formatPercent(plan.commissionRate) })}
            </Text>
          )}
        </div>

        {store ? (
          <Callout tone="danger">{t('portalShop.subscription.inStorePastDue', { store })}</Callout>
        ) : subscription.available ? (
          <Button onClick={() => go(overdue ? openSubscriptionPortal : startSubscriptionCheckout)} disabled={leaving} className="w-full sm:w-auto sm:self-start">
            {leaving ? t('portalShop.subscription.opening') : t(overdue ? 'portalShop.subscription.updateCard' : 'portalShop.subscription.subscribe')}
          </Button>
        ) : (
          // A server that cannot reach Stripe: nothing to open.
          <Text variant="caption" tone="destructive">
            {t('portalShop.paywall.unavailable')}
          </Text>
        )}

        <div className="flex flex-col gap-1">
          <Text variant="caption" tone="muted">
            {t('portalShop.paywall.backOnline')}
          </Text>
          <Text variant="caption" tone="muted" className="flex items-center gap-1.5">
            <Lock size={12} /> {t('portalShop.subscription.secure')}
          </Text>
        </div>

        <div>
          <button type="button" onClick={onCheck} className="font-sans text-[0.8125rem] font-semibold text-forest-700 underline-offset-2 hover:underline dark:text-forest-200">
            {t('portalShop.paywall.check')}
          </button>
        </div>
      </div>

      {/* What is not closed: an order already taken is a customer still waiting, and money already earned is still owed. */}
      <div className="flex flex-col gap-2.5">
        <Text variant="caption" tone="muted" className="px-1 font-semibold uppercase tracking-wide">
          {t('portalShop.paywall.stillOpen')}
        </Text>
        <div className="overflow-hidden rounded-2xl border border-border bg-card">
          <OpenRow href="/merchant/orders" icon={ClipboardList} title={t('portalShop.paywall.orders')} hint={t('portalShop.paywall.ordersHint')} />
          <div className="ml-16 h-px bg-border" />
          <OpenRow href="/merchant/statements" icon={FileText} title={t('portalShop.paywall.money')} hint={t('portalShop.paywall.moneyHint')} />
        </div>
      </div>
    </Frame>
  );
}

function OpenRow({ href, icon: Icon, title, hint }: { href: string; icon: LucideIcon; title: string; hint: string }) {
  return (
    <Link href={href} className="flex items-center gap-3.5 px-4 py-3.5 transition-colors hover:bg-muted/60">
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground">
        <Icon size={17} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block font-sans text-[0.9375rem] font-semibold text-foreground">{title}</span>
        <span className="block font-sans text-[0.8125rem] text-muted-foreground">{hint}</span>
      </span>
      <ChevronRight size={17} className="shrink-0 text-muted-foreground" />
    </Link>
  );
}
