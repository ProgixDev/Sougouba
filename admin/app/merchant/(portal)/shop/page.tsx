'use client';
import { useEffect, useState } from 'react';
import { Clock, CreditCard, LayoutList, Store } from 'lucide-react';
import { Text } from '@/components/ui/Text';
import { PageHeader } from '@/components/insights/Insights';
import { Skeleton } from '@/components/data/Skeleton';
import { useToast } from '@/components/Toast';
import {
  HoursSection,
  ShelvesSection,
  StorefrontHero,
  StorefrontSection,
  checkHours,
  fullWeek,
  hoursDirty,
  infoDirty,
  infoDraftOf,
  infoPatch,
  type InfoDraft,
  type InfoErrors,
} from '@/components/merchant/ShopSettings';
import { SubscriptionCard } from '@/components/merchant/SubscriptionCard';
import { Callout, SaveBar, SectionMenu, useHashSection } from '@/components/merchant/PortalUi';
import { getMyShop, setMyHours, updateMyShop, type Shop, type ShopHours } from '@/lib/api/merchantCatalog';
import type { Subscription } from '@/lib/api/merchantBilling';
import { useMerchantPortal } from '@/lib/merchantPortal';
import { failureMessage } from '@/lib/merchantForm';
import { t, lazy, useLocale } from '@/lib/i18n';

const STATUS_NOTE: Partial<Record<Shop['status'], string>> = lazy(() => ({
  pending: t('portal.shop.statusNote.pending'),
  changes_requested: t('portal.shop.statusNote.changes_requested'),
  suspended: t('portal.shop.statusNote.suspended'),
  rejected: t('portal.shop.statusNote.rejected'),
  subscription_hold: t('portal.shop.statusNote.subscription_hold'),
}));

const SECTIONS = ['vitrine', 'horaires', 'rayons', 'abonnement'] as const;
type Section = (typeof SECTIONS)[number];

/**
 * The shop's own settings, on the web: its page as customers see it, its
 * hours, its shelves and its subscription. What the mobile app's « Modifier ma
 * boutique » does, with room for a keyboard.
 *
 * Laid out as the back office's « Paramètres »: a preview of the shop on top,
 * one section at a time from a side menu (kept in the address,
 * `/merchant/shop#horaires`), and one bar that saves the storefront and the
 * hours together.
 */
export default function MerchantShopPage() {
  useLocale();
  const toast = useToast();
  const { refreshSession } = useMerchantPortal();
  const [shop, setShop] = useState<Shop | null>(null);
  const [draft, setDraft] = useState<InfoDraft | null>(null);
  const [week, setWeek] = useState<ShopHours[] | null>(null);
  const [errors, setErrors] = useState<InfoErrors>({});
  const [badDays, setBadDays] = useState<number[]>([]);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const [subscriptionKey, setSubscriptionKey] = useState(0);
  const [section, open] = useHashSection(SECTIONS, 'vitrine');

  /** The shop as saved, and the drafts started again from it. */
  function settle(next: Shop) {
    setShop(next);
    setDraft(infoDraftOf(next));
    setWeek(fullWeek(next.hours));
  }

  useEffect(() => {
    getMyShop()
      .then((loaded) => {
        settle(loaded);
        // Offline for its subscription: that is what the owner came for, unless a link said otherwise.
        if (loaded.status === 'subscription_hold' && !window.location.hash) open('abonnement');
      })
      .catch(() => setFailed(true));
    // Once, on arrival.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /**
   * The subscription was just read, which is also when the server puts the
   * shop where it belongs. If that is no longer where this page has it — it
   * paid and is back online, or the reverse — read the shop again, and have
   * the top bar do the same.
   */
  function onSubscription(subscription: Subscription) {
    if (!shop || subscription.offline === undefined) return;
    if ((shop.status === 'subscription_hold') === subscription.offline) return;
    getMyShop()
      .then((next) => setShop((current) => (current ? { ...current, status: next.status } : next)))
      .catch(() => undefined);
    refreshSession();
  }

  // Back from Stripe: say what happened, read the subscription again, and take
  // the marker out of the address so a reload does not say it twice.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const state = params.get('abonnement');
    if (!state) return;
    window.history.replaceState(null, '', `${window.location.pathname}#abonnement`);
    open('abonnement');
    if (state === 'cancel') toast('info', t('portal.shop.subscriptionUnchanged'));
    else setSubscriptionKey((key) => key + 1);
  }, [toast, open]);

  const infoChanged = Boolean(shop && draft && infoDirty(shop, draft));
  const hoursChanged = Boolean(shop && week && hoursDirty(shop, week));

  function discard() {
    if (!shop) return;
    settle(shop);
    setErrors({});
    setBadDays([]);
  }

  async function save() {
    if (!shop || !draft || !week) return;
    const info = infoChanged ? infoPatch(shop, draft) : null;
    const hours = hoursChanged ? checkHours(week) : null;
    if (info && 'errors' in info) {
      setErrors(info.errors);
      open('vitrine');
      toast('error', t('portalShop.fixFields'));
      return;
    }
    if (hours && 'bad' in hours) {
      setBadDays(hours.bad);
      open('horaires');
      toast('error', t('portalShop.hours.wrongOrder'));
      return;
    }
    if (!(info && Object.keys(info.patch).length > 0) && !hours) {
      // Only spaces around a name were typed: nothing the server would store differently.
      discard();
      toast('info', t('portalShop.info.nothingToSave'));
      return;
    }
    setSaving(true);
    setErrors({});
    setBadDays([]);
    try {
      let next = shop;
      if (info && Object.keys(info.patch).length > 0) {
        next = await updateMyShop(info.patch);
        // Kept at once: if the hours fail next, the storefront is not sent twice.
        setShop(next);
      }
      if (hours) next = await setMyHours(hours.week);
      settle(next);
      toast('success', t('portalShop.saved'));
    } catch (error) {
      toast('error', failureMessage(error, t('portalShop.saveFailed')));
    } finally {
      setSaving(false);
    }
  }

  const restaurant = shop?.vendorType === 'restaurant';

  return (
    <div className="flex flex-col gap-6">
      <PageHeader icon={Store} title={t('nav.merchant.shop')} description={t('portal.shop.description')} />

      {failed ? (
        <Text variant="body" tone="destructive">
          {t('portal.shop.loadFailed')}
        </Text>
      ) : !shop || !draft || !week ? (
        <>
          <Skeleton className="h-60 rounded-card" />
          <Skeleton className="h-96 rounded-card" />
        </>
      ) : (
        <>
          {STATUS_NOTE[shop.status] && (
            <Callout tone={shop.status === 'pending' || shop.status === 'changes_requested' ? 'warning' : 'danger'}>{STATUS_NOTE[shop.status]}</Callout>
          )}

          <StorefrontHero shop={shop} draft={draft} week={week} />

          <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[220px_minmax(0,1fr)]">
            <SectionMenu<Section>
              label={t('portalShop.nav.label')}
              current={section}
              onOpen={open}
              items={[
                { key: 'vitrine', label: t('portalShop.nav.vitrine'), icon: Store, dot: infoChanged },
                { key: 'horaires', label: t('portalShop.nav.horaires'), icon: Clock, dot: hoursChanged },
                { key: 'rayons', label: restaurant ? t('portalShop.nav.menu') : t('portalShop.nav.rayons'), icon: LayoutList },
                { key: 'abonnement', label: t('portalShop.nav.abonnement'), icon: CreditCard, dot: shop.status === 'subscription_hold' },
              ]}
            />

            <div className="flex min-w-0 flex-col gap-6">
              {section === 'vitrine' && (
                <StorefrontSection
                  draft={draft}
                  errors={errors}
                  onChange={(next) => {
                    setDraft(next);
                    setErrors({});
                  }}
                />
              )}
              {section === 'horaires' && (
                <HoursSection
                  week={week}
                  badDays={badDays}
                  onChange={(next) => {
                    setWeek(next);
                    setBadDays([]);
                  }}
                />
              )}
              {section === 'rayons' && <ShelvesSection shop={shop} onChanged={(sections) => setShop({ ...shop, sections })} />}
              {/* Mounted only here, so the card reads Stripe when the section is opened, and again on each return from Stripe. */}
              {section === 'abonnement' && <SubscriptionCard reloadKey={subscriptionKey} onLoaded={onSubscription} />}

              {(infoChanged || hoursChanged) && (
                <SaveBar title={t('portalShop.unsaved.title')} body={t('portalShop.unsaved.body')} saving={saving} onSave={save} onDiscard={discard} />
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
