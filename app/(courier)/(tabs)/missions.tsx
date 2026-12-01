import { router, useFocusEffect } from 'expo-router';
import { Hourglass, PackageX, Power, Wallet } from 'lucide-react-native';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { StyleSheet, View, type LayoutChangeEvent } from 'react-native';

import { CourierGate, CourierHeader, CourierSetupCard, HeldOrderCard, MissionSheet, OfferCard } from '@/components/courier';
import { dialog } from '@/lib/dialog';
import { useT } from '@/lib/i18n/useT';
import { DeliveryMap } from '@/components/map';
import { Text } from '@/components/ui';
import { couriersApi, ordersApi, vendorsApi } from '@/data/api';
import { ApiError } from '@/data/http';
import type { HeldOrder, Order, Vendor } from '@/data/types';
import { useCourierEarnings } from '@/hooks/useCourierEarnings';
import { useCourierProfile } from '@/hooks/useCourierProfile';
import { useCourierPhoto } from '@/hooks/useCourierPhoto';
import { useCourierSetup } from '@/hooks/useCourierSetup';
import { useDeliveryProgress } from '@/hooks/useDeliveryProgress';
import { useDispatchEngine } from '@/hooks/useDispatchEngine';
import { useOwnPosition } from '@/hooks/useOwnPosition';
import { useTabBarInset } from '@/hooks/useTabBarInset';
import { pickupPlaceOf } from '@/lib/handover';
import { nextStatusFor } from '@/lib/orderStatus';
import { dynamicRoutes } from '@/lib/routes';
import { useDispatchStore } from '@/store/useDispatchStore';

/**
 * The courier's home: a map, and whatever is being asked of them right now.
 *
 * Map-first, unlike the other two roles. A shopper browses and a merchant reads
 * a counter, but a courier is somewhere, and everything they decide depends on
 * where. So the map is the screen and the UI floats over it — glass header at
 * the top, one card at the bottom, nothing in the middle.
 *
 * Exactly one of three things is docked at the bottom at any moment: an offer,
 * the run in progress, or a line explaining why neither. Two would be a
 * decision the courier has to make while driving.
 *
 * Off shift, that last line gives way to the first steps while any is left
 * (`CourierSetupCard`): a courier who has just been approved lands here, and
 * "you are offline" said nothing about the payout account or the permissions
 * the job depends on. It never shows on shift — nothing to read while waiting
 * for an offer — and never beside an offer or a run.
 */
export default function MissionsScreen() {
  const t = useT();
  const tabBarInset = useTabBarInset();
  const { courier, loading, gate, reload } = useCourierProfile();

  const online = useDispatchStore((s) => s.online);
  const offer = useDispatchStore((s) => s.offer);
  const activeOrderId = useDispatchStore((s) => s.activeOrderId);
  const goOnline = useDispatchStore((s) => s.goOnline);
  const goOffline = useDispatchStore((s) => s.goOffline);
  const clearOffer = useDispatchStore((s) => s.clearOffer);
  const setActiveOrder = useDispatchStore((s) => s.setActiveOrder);

  // Mounted once for the group, from here rather than the layout so it starts
  // only when a courier is actually looking at the dispatch surface.
  useDispatchEngine(courier);

  const { todayCad, runsToday, reload: reloadEarnings } = useCourierEarnings(courier?.id);

  const [order, setOrder] = useState<Order | null>(null);
  const [vendor, setVendor] = useState<Vendor | null>(null);
  const [offerVendor, setOfferVendor] = useState<Vendor | null>(null);
  const [busy, setBusy] = useState(false);
  // Measured rather than guessed: the dock is an offer card, a mission sheet or
  // a one-line idle card, and they are nowhere near the same height.
  const [dockHeight, setDockHeight] = useState(0);
  const [headerHeight, setHeaderHeight] = useState(0);

  // The courier's real position while they are working — online and waiting,
  // or carrying a run. Off shift the GPS is left alone.
  const own = useOwnPosition(online || Boolean(activeOrderId));
  // A run taken over from a courier who broke down is collected where they
  // stand, and named after them: the sheet and the map only know a pickup.
  const pickupPlace = useMemo(() => pickupPlaceOf(order, vendor, t), [order, vendor, t]);
  const progress = useDeliveryProgress(order, pickupPlace, courier, own);

  // The other end of a hand-over: this courier's run was ended by a breakdown
  // and they still have the bag. Asked for while nothing else is on screen —
  // on arriving here, and every so often, since who is coming changes.
  const [held, setHeld] = useState<HeldOrder | null>(null);
  const idle = courier?.status === 'approved' && !activeOrderId;
  useFocusEffect(
    useCallback(() => {
      if (!idle) {
        setHeld(null);
        return;
      }
      let active = true;
      const read = () =>
        void ordersApi.getHeldOrder().then((found) => {
          if (active) setHeld(found);
        });
      read();
      const timer = setInterval(read, HELD_ORDER_POLL_MS);
      return () => {
        active = false;
        clearInterval(timer);
      };
    }, [idle])
  );

  // The offer names a shop; the card needs the shop's name.
  useEffect(() => {
    if (!offer) return setOfferVendor(null);
    let active = true;
    vendorsApi.getVendorById(offer.vendorId).then((v) => {
      if (active) setOfferVendor(v ?? null);
    });
    return () => {
      active = false;
    };
  }, [offer]);

  // Primitives, not `courier`: the profile re-reads on focus and returns a new
  // object, and a callback keyed on it re-ran the focus effect that re-reads the
  // profile — a loop that hit the API three times a second until it was rate-limited.
  const courierId = courier?.id;
  const courierApproved = courier?.status === 'approved';
  const setup = useCourierSetup(courierApproved, Boolean(courier?.photoUrl));
  const photo = useCourierPhoto(courierId, reload);

  // Going on shift. While a payout account is required, a courier without an
  // active one is told so here, with the way to fix it one tap away — rather
  // than flipping a switch the server then refuses. The server refuses it all
  // the same (`useDispatchEngine` handles that); this is the polite version.
  const { shiftBlocker, setUpPayouts } = setup;
  const startShift = useCallback(async () => {
    const blocker = await shiftBlocker();
    if (!blocker) {
      goOnline();
      return;
    }
    if (blocker === 'review') {
      // The form is done: there is nothing for the courier to do but wait for Stripe.
      dialog.notice({
        title: t('courier.payoutRequired.title'),
        message: t('courier.payoutRequired.review'),
        icon: Hourglass,
      });
      return;
    }
    dialog.confirm({
      title: t('courier.payoutRequired.title'),
      message: t('courier.payoutRequired.body'),
      icon: Wallet,
      confirmLabel: t('courier.payoutRequired.setUp'),
      cancelLabel: t('courier.payoutRequired.later'),
      // Not awaited: it opens Stripe's form, and the dialog must be gone by then.
      onConfirm: () => void setUpPayouts(),
    });
  }, [shiftBlocker, goOnline, setUpPayouts, t]);

  const loadRun = useCallback(async () => {
    if (!activeOrderId) {
      setOrder(null);
      setVendor(null);
      // The run in progress is the server's record, not this phone's: after a
      // reinstall, a new phone or a cleared store, `activeOrderId` is empty
      // while the courier is still carrying a bag. Pick it back up.
      if (courierId && courierApproved) {
        const runs = await ordersApi.getOrdersForCourier(courierId).catch(() => []);
        const carrying = runs.find((o) => o.status === 'ready' || o.status === 'out_for_delivery');
        if (carrying) setActiveOrder(carrying.id);
      }
      return;
    }
    const found = await ordersApi.getOrderById(activeOrderId);
    setOrder(found ?? null);
    if (found) setVendor((await vendorsApi.getVendorById(found.vendorId)) ?? null);
    // A run that finished elsewhere in the stack (the proof screen) must not
    // stay docked here.
    if (found && (found.status === 'delivered' || found.status === 'cancelled')) {
      setActiveOrder(null);
    }
  }, [activeOrderId, courierId, courierApproved, setActiveOrder]);

  useFocusEffect(
    useCallback(() => {
      void reload();
      void loadRun();
      void reloadEarnings();
    }, [reload, loadRun, reloadEarnings])
  );

  async function accept() {
    if (!offer || !courier || busy) return;
    setBusy(true);
    try {
      const shop = await vendorsApi.getVendorById(offer.vendorId);
      if (!shop) return;
      // The distances, the ETAs and the pay were computed when the offer was
      // made and are stored on it — so accepting sends the offer id and nothing
      // else. Passing them from here would let a courier name their own
      // earnings, which is why the server stopped accepting them.
      const assigned = await ordersApi.assignCourier(offer.id);
      // No order back: the offer is not there any more (404).
      if (!assigned) {
        runGone();
        return;
      }
      clearOffer('accepted');
      setOrder(assigned);
      setVendor(shop);
    } catch (error) {
      // 409: the server looked again and the run is not to be had — the order
      // was cancelled since the offer was shown, the offer ran out, or another
      // courier took it. The card would otherwise sit there, its button doing
      // nothing, until its timer ended.
      if (error instanceof ApiError && error.status === 409) runGone();
      else throw error;
    } finally {
      setBusy(false);
    }
  }

  /** The offer on screen cannot be accepted any more: take it down, and say why nothing happened. */
  function runGone() {
    clearOffer('declined');
    dialog.notice({ title: t('courier.offer.goneTitle'), message: t('courier.offer.goneBody'), icon: PackageX });
  }

  function decline() {
    if (!offer) return;
    // Told to the server so the run goes to the next courier now, not in 30 s.
    couriersApi.declineOffer(offer.id).catch(() => undefined);
    clearOffer('declined');
  }

  async function advance() {
    if (!order || busy) return;
    const next = nextStatusFor(order.status, 'courier');
    if (!next) return;

    // Delivering is not a status flip — it needs evidence, so it routes to the
    // proof screen instead of writing here.
    if (next === 'delivered') {
      router.push({ pathname: dynamicRoutes.courierProof, params: { id: order.id } });
      return;
    }

    setBusy(true);
    try {
      const updated = await ordersApi.markPickedUp(order.id, new Date().toISOString());
      if (updated) setOrder(updated);
    } finally {
      setBusy(false);
    }
  }

  if (loading) return null;
  if (gate) {
    return <CourierGate state={gate} reason={courier?.statusReason} onRefresh={reload} />;
  }

  // Something is always on the map: mid-run it is the run, otherwise where the
  // courier actually is — or, before a GPS fix, the area they registered in.
  const here = own ?? courier?.base ?? { lat: 45.5019, lng: -73.5674 };
  const pickup = progress?.pickup ?? here;
  const dropoff = progress?.dropoff ?? here;

  return (
    <View className="flex-1 bg-background">
      {/* `StyleSheet.absoluteFill`, not an `absolute inset-0` class: the map has
          to be measured non-zero on its first layout pass or Mapbox's core pins
          it to a 64x64 fallback and never recovers. */}
      <View style={StyleSheet.absoluteFill}>
        <DeliveryMap
          pickup={pickup}
          dropoff={dropoff}
          courier={progress?.position ?? own}
          bearing={progress?.bearing ?? own?.heading ?? 0}
          route={progress?.leg?.points}
          progress={progress?.progress ?? 0}
          padding={{
            top: headerHeight + 24,
            bottom: dockHeight + tabBarInset + 24,
            left: 40,
            right: 40,
          }}
        />
      </View>

      <View className="flex-1" pointerEvents="box-none">
        <View
          onLayout={(e: LayoutChangeEvent) => setHeaderHeight(e.nativeEvent.layout.height)}
        >
          <CourierHeader
            online={online}
          onToggle={online ? goOffline : () => void startShift()}
            earningsTodayCad={todayCad}
            runsToday={runsToday}
          />
        </View>

        <View className="flex-1" pointerEvents="none" />

        <View
          className="px-4"
          style={{ paddingBottom: tabBarInset + 16 }}
          pointerEvents="box-none"
          onLayout={(e: LayoutChangeEvent) => setDockHeight(e.nativeEvent.layout.height)}
        >
          {/* Still holding an order whose run was ended: said above whatever else is docked. */}
          {held && !order ? (
            <View className="mb-3">
              <HeldOrderCard held={held} />
            </View>
          ) : null}
          {/* The run outranks the offer. The dispatcher will not offer anything
              while one is active, so an offer sitting here alongside a run is
              by definition stale — the engine clears it within a tick, and
              this stops it flashing over the run in the meantime. */}
          {order ? (
            <MissionSheet
              order={order}
              vendor={pickupPlace}
              progress={progress}
              onOpen={() =>
                router.push({ pathname: dynamicRoutes.courierDelivery, params: { id: order.id } })
              }
              onAdvance={advance}
              advancing={busy}
              vehicle={courier?.vehicle}
            />
          ) : offer && offerVendor ? (
            <OfferCard
              offer={offer}
              vendorName={offerVendor.name}
              dropoffLabel={offer.deliveryAddressCity ?? offerVendor.city}
              onAccept={accept}
              onDecline={decline}
              busy={busy}
            />
          ) : !online && setup.steps ? (
            <CourierSetupCard steps={setup.steps} setup={setup} photo={photo} />
          ) : (
            <IdleCard online={online} />
          )}
        </View>
      </View>
    </View>
  );
}

/** How often the app asks whether a courier still holds an order, and who is coming for it. */
const HELD_ORDER_POLL_MS = 15_000;

/**
 * Why nothing is happening.
 *
 * Two different silences: offline is a choice the courier made and can undo,
 * waiting is the platform's turn. Saying "aucune course" for both would make
 * being offline look like a slow night.
 */
function IdleCard({ online }: { online: boolean }) {
  const t = useT();
  return (
    <View className="rounded-[24px] bg-card p-5 gap-2 items-center">
      {online ? null : <Power size={20} color="#8A8175" strokeWidth={2} />}
      <Text variant="caption" weight="bold" className="text-[15px]">
        {t(online ? 'courier.missions.waiting' : 'courier.missions.offline')}
      </Text>
      <Text variant="caption" tone="muted" className="text-center text-[12px] leading-[18px]">
        {online
          ? t('courier.missions.waitingBody')
          : t('courier.missions.offlineBody')}
      </Text>
    </View>
  );
}
