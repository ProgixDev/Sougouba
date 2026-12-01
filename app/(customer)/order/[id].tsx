import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { CircleX, Headset, MapPin, MessageSquareWarning, PackageX, ReceiptText, Repeat2, Sparkles, Star, Store } from 'lucide-react-native';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { CancelOrderSheet, CourierTrackingCard, DisputeSheet, OrderStatusTimeline, ReviewSheet } from '@/components/customer';
import { DisputeComposer, DisputeThread, uploadDisputePhotos } from '@/components/disputes';
import type { ReviewInput } from '@/components/customer';
import { DeliveryMap } from '@/components/map';
import { useThemeColors } from '@/hooks/useColorScheme';
import type { PickedImage } from '@/hooks/useImagePicker';
import { useDeliveryProgress } from '@/hooks/useDeliveryProgress';
import { useOrderChatUnread } from '@/hooks/useOrderChatUnread';
import { useOrderReceipt } from '@/hooks/useOrderReceipt';
import { Badge, BackHeader, Button, EmptyState, PriceSummary, Reveal, Skeleton, StarRating, Text } from '@/components/ui';
import { loyaltyApi, ordersApi, vendorsApi } from '@/data/api';
import type { Courier, CustomerCancelReason, DisputeReason, Order, Vendor } from '@/data/types';
import { canCustomerCancel, canReportNotReceived, cancellationReasonKey, cancelledByKey } from '@/lib/cancellation';
import { formatCad, formatDate, formatTime } from '@/lib/format';
import { dialog } from '@/lib/dialog';
import { canAskSupportAbout, canOpenDispute, canReview, disputeReasonKey, disputeStatusKey, isDisputeSettled } from '@/lib/disputes';
import { useT } from '@/lib/i18n/useT';
import { isActiveStatus, orderStatusKey, orderStatusTone } from '@/lib/orderStatus';
import { dynamicRoutes, routes } from '@/lib/routes';
import { orderReference } from '@/lib/orderRef';
import { shadows } from '@/theme/shadows';

export default function OrderDetailScreen() {
  const t = useT();
  const colors = useThemeColors();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [order, setOrder] = useState<Order | null>(null);
  const [vendor, setVendor] = useState<Vendor | null>(null);
  const [courier, setCourier] = useState<Courier | null>(null);
  const [loading, setLoading] = useState(true);
  const [reporting, setReporting] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const [cancelling, setCancelling] = useState(false);

  // The courier's position is their phone's GPS, polled on its own below; the
  // order poll only has to catch *status* changes — a pickup, a delivery —
  // which is why eight seconds is plenty.
  const live = useLiveCourierPosition(order);
  const progress = useDeliveryProgress(order, vendor, courier, live);
  const receipt = useOrderReceipt(id);

  // "Votre commande est livrée : vous avez gagné 45 points" (client brief) —
  // there is no push notification pipeline in this prototype (see
  // `account/notifications.tsx`), so this is the honest version of it: a
  // banner that appears the moment *this screen* observes the order cross into
  // `delivered`, not on every visit to an order that already was. `null` on
  // the first render of a freshly loaded order, on purpose — a shopper opening
  // an old, already-delivered order should not be told they just earned points
  // for it again.
  const previousStatusRef = useRef<Order['status'] | null>(null);
  const [pointsEarned, setPointsEarned] = useState<number | null>(null);

  const activeRef = useRef(true);

  const load = useCallback(async () => {
    if (!id) return;
    const found = await ordersApi.getOrderById(id);
    if (!activeRef.current) return;
    setOrder(found ?? null);
    if (!found) return;
    const v = await vendorsApi.getVendorById(found.vendorId);
    if (activeRef.current) setVendor(v ?? null);
    // The order carries its courier's card; `/couriers/me` is the courier's own file.
    if (activeRef.current) setCourier((found.delivery?.courier as Courier | undefined) ?? null);
  }, [id]);

  useEffect(() => {
    activeRef.current = true;
    setLoading(true);
    load().finally(() => {
      if (activeRef.current) setLoading(false);
    });
    return () => {
      activeRef.current = false;
    };
  }, [load]);

  // The one place this app polls. Everywhere else a screen owns the change it
  // is showing; here the change is happening on someone else's phone, and a
  // tracking screen that only updates when you leave and come back is not a
  // tracking screen. Stops the moment the order is finished.
  const polling = Boolean(order && isActiveStatus(order.status));
  const chatUnread = useOrderChatUnread('customer', order?.id, polling && Boolean(order?.delivery));
  useFocusEffect(
    useCallback(() => {
      if (!polling) return;
      const timer = setInterval(() => void load(), 8000);
      return () => clearInterval(timer);
    }, [polling, load])
  );

  useEffect(() => {
    if (!order) return;
    const justDelivered = previousStatusRef.current !== null && previousStatusRef.current !== 'delivered';
    previousStatusRef.current = order.status;
    if (!justDelivered || order.status !== 'delivered') return;
    loyaltyApi.getTransactionForOrder(order.id).then((tx) => {
      if (tx) setPointsEarned(tx.points);
    });
  }, [order]);

  if (!loading && !order) {
    return (
      <SafeAreaView className="flex-1 bg-background" edges={['top', 'bottom']}>
        <BackHeader />
        <EmptyState
          icon={ReceiptText}
          title={t('customer.orderNotFound')}
          description={t('customer.orderDetail.notFoundBody')}
          actionLabel={t('customer.orderDetail.seeOrders')}
          onAction={() => router.replace(routes.customerOrders)}
        />
      </SafeAreaView>
    );
  }



  // Not caught here: the sheet shows the refusal and stays open on what was
  // typed. The photos go up first, then the dispute that names them.
  async function report(reason: DisputeReason, message: string, photos: PickedImage[]) {
    if (!order) return;
    const attachments = await uploadDisputePhotos(order.id, 'customer', photos);
    const updated = await ordersApi.openDispute(order.id, {
      reason,
      message,
      ...(attachments.length ? { attachments } : {}),
    });
    if (updated) setOrder(updated);
    setReporting(false);
  }

  async function addToDispute(message: string, attachments: string[]) {
    if (!order) return;
    setOrder(await ordersApi.addToDispute(order.id, { message, ...(attachments.length ? { attachments } : {}) }));
  }

  // Not caught here either: the sheet shows the refusal and stays open. The
  // usual one is that the shop accepted the order while the sheet was up — so
  // the order is re-read, and the button behind the sheet goes away with it.
  async function cancel(reason: CustomerCancelReason, note: string) {
    if (!order) return;
    try {
      setOrder(await ordersApi.cancelOrder(order.id, { reason, ...(note ? { note } : {}) }));
      setCancelling(false);
    } catch (error) {
      void load();
      throw error;
    }
  }

  // The order is on the road, past its time, and has not come: the shopper
  // says so. The team is told at once; nothing is cancelled by this. A refusal
  // — delivered in the meantime, mostly — is shown in the server's own words.
  function confirmNotReceived() {
    if (!order) return;
    const orderId = order.id;
    dialog.confirm({
      title: t('customer.notReceived.confirmTitle'),
      message: t('customer.notReceived.confirmBody'),
      icon: PackageX,
      tone: 'warning',
      confirmLabel: t('customer.notReceived.confirm'),
      onConfirm: async () => {
        try {
          setOrder(await ordersApi.reportNotReceived(orderId));
        } catch (error) {
          void load();
          dialog.notice({
            title: t('customer.notReceived.failedTitle'),
            message: error instanceof Error ? error.message : undefined,
            tone: 'warning',
          });
        }
      },
    });
  }

  // Not caught here: a refusal (already rated, not delivered) is shown inside
  // the sheet, which stays open so the shopper is not left wondering.
  async function review(input: ReviewInput) {
    if (!order) return;
    const updated = await ordersApi.submitReview(order.id, input);
    if (updated) setOrder(updated);
    setReviewing(false);
  }

  return (
    <SafeAreaView className="flex-1 bg-background" edges={['top', 'bottom']}>
      <BackHeader title={order ? t('common.orderRef', { reference: orderReference(order) }) : t('common.order')} />

      {pointsEarned !== null ? (
        <Reveal className="px-5 pb-1">
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('common.a11y.pointsEarned', { count: pointsEarned })}
            onPress={() => {
              setPointsEarned(null);
              router.push(routes.accountPoints);
            }}
            className="flex-row items-center gap-3 rounded-2xl bg-card p-4 active:opacity-80"
            style={shadows.floating}
          >
            <View className="w-10 h-10 items-center justify-center rounded-full bg-primary/10">
              <Sparkles size={18} color={colors.primary} strokeWidth={2} />
            </View>
            <View className="flex-1">
              <Text variant="caption" weight="bold">
                {t('customer.orderDetail.delivered')}
              </Text>
              <Text variant="caption" tone="muted" className="text-[12px]">
                {t('customer.orderDetail.pointsEarned', { count: pointsEarned })}
              </Text>
            </View>
          </Pressable>
        </Reveal>
      ) : null}

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 24 }}>
        {loading || !order ? (
          <View className="px-5 gap-4">
            <Skeleton height={28} width="45%" />
            <Skeleton height={180} radius={20} />
            <Skeleton height={120} radius={20} />
          </View>
        ) : (
          <View className="px-5 gap-5">
            <View className="flex-row items-center justify-between gap-3">
              <View className="gap-1">
                <Text variant="caption" tone="muted">
                  {t('customer.orderDetail.placedAt', {
                    date: formatDate(order.createdAt),
                    time: formatTime(order.createdAt),
                  })}
                </Text>
                <Text variant="title" weight="bold" className="text-[24px]">
                  {formatCad(order.totalCad)}
                </Text>
              </View>
              {order ? (
                <Badge label={t(orderStatusKey(order.status))} tone={orderStatusTone[order.status]} />
              ) : null}
            </View>

            {/* The map only earns its place once someone is actually driving:
                before a courier accepts there is nothing to watch, and after
                delivery the timeline is the better record. */}
            {progress && progress.phase !== 'delivered' && courier ? (
              <Section title={t('customer.orderDetail.yourCourier')}>
                <View className="gap-3">
                  <View className="h-[200px] rounded-[20px] overflow-hidden">
                    <DeliveryMap
                      pickup={progress.pickup}
                      dropoff={progress.dropoff}
                      courier={progress.position}
                      bearing={progress.bearing}
                      route={progress.leg?.points}
                      progress={progress.progress}
                      variant="card"
                      interactive={false}
                    />
                  </View>
                  <CourierTrackingCard
                    courier={courier}
                    phase={progress.phase}
                    etaMin={progress.etaMin}
                    // Always present in the shopper's view; the fallback only satisfies the type.
                    pin={order.delivery!.pin ?? '····'}
                    onMessage={() => router.push({ pathname: dynamicRoutes.customerChat, params: { id: order.id } })}
                    unread={chatUnread}
                  />
                </View>
              </Section>
            ) : null}

            {/* Its courier broke down and another is collecting it: why the order reads « prête » again. */}
            {order.handover?.pending ? (
              <Section title={t('customer.handover.title')}>
                <View className="flex-row items-start gap-3">
                  <Repeat2 size={18} color={colors.primary} strokeWidth={2} />
                  <Text variant="caption" className="flex-1 text-[13px] leading-[19px]">
                    {t('customer.handover.body')}
                  </Text>
                </View>
              </Section>
            ) : null}

            {/* The courier has it and its time has passed: the shopper can say it has not come — once. */}
            {canReportNotReceived(order) ? (
              <View className="gap-2">
                <Button
                  label={t('customer.notReceived.action')}
                  variant="outline"
                  size="md"
                  fullWidth
                  icon={<PackageX size={17} color={colors.primary} strokeWidth={2.2} />}
                  onPress={confirmNotReceived}
                />
                <Text variant="caption" tone="muted" className="text-center text-[12px] leading-[17px]">
                  {t('customer.notReceived.hint')}
                </Text>
              </View>
            ) : null}
            {order.status === 'out_for_delivery' && order.delivery?.customerReportedAt ? (
              <Section title={t('customer.notReceived.reportedTitle')}>
                <View className="flex-row items-start gap-3">
                  <PackageX size={18} color={colors.destructive} strokeWidth={2} />
                  <Text variant="caption" className="flex-1 text-[13px] leading-[19px]">
                    {t('customer.notReceived.reportedBody')}
                  </Text>
                </View>
              </Section>
            ) : null}

            <Section title={t('common.tracking')}>
              <OrderStatusTimeline order={order} courierName={courier?.fullName} />
            </Section>

            {order.status === 'cancelled' ? (
              <Section title={t('customer.cancel.sectionTitle')}>
                <View className="gap-2">
                  <View className="flex-row items-center gap-2">
                    <CircleX size={16} color={colors.destructive} strokeWidth={2} />
                    <Text variant="caption" weight="bold" className="flex-1">
                      {order.cancellation?.by === 'customer' ? t('customer.cancel.byYou') : t(cancelledByKey(order))}
                    </Text>
                  </View>
                  {cancellationReasonKey(order) ? (
                    <Text variant="caption" tone="muted" className="text-[13px] leading-[19px]">
                      {t(cancellationReasonKey(order)!)}
                      {order.cancellation?.note ? ` — ${order.cancellation.note}` : ''}
                    </Text>
                  ) : null}
                  {/* Said only once it is true: "refunded" when Stripe confirmed it,
                      "in progress" while a paid order waits for it. An order the
                      app cannot tell was paid says nothing about money. */}
                  {order.refund ? (
                    <Text variant="caption" tone="muted" className="text-[13px] leading-[19px]">
                      {t('customer.cancel.refunded', { amount: formatCad(order.refund.amountCad ?? order.totalCad) })}
                    </Text>
                  ) : order.cancellation?.by ? (
                    <Text variant="caption" tone="muted" className="text-[13px] leading-[19px]">
                      {t('customer.cancel.refundPending')}
                    </Text>
                  ) : null}
                </View>
              </Section>
            ) : null}

            {order.review ? (
              <Section title={t('customer.orderDetail.yourReview')}>
                <View className="gap-3">
                  <View className="flex-row items-center justify-between gap-3">
                    <Text variant="caption" weight="semibold" numberOfLines={1} className="flex-1">
                      {vendor?.name ?? t('customer.orderDetail.reviewShop')}
                    </Text>
                    <StarRating value={order.review.vendorRating} size={16} />
                  </View>
                  {order.review.courierRating ? (
                    <View className="flex-row items-center justify-between gap-3">
                      <Text variant="caption" weight="semibold" numberOfLines={1} className="flex-1">
                        {courier?.fullName ?? t('customer.orderDetail.reviewCourier')}
                      </Text>
                      <StarRating value={order.review.courierRating} size={16} />
                    </View>
                  ) : null}
                  {order.review.comment ? (
                    <Text variant="caption" tone="muted" className="text-[13px] leading-[19px]">
                      {order.review.comment}
                    </Text>
                  ) : null}
                </View>
              </Section>
            ) : null}

            {order.dispute ? (
              <Section title={t('customer.orderDetail.issueReported')}>
                <View className="gap-3">
                  <View className="flex-row items-center gap-2">
                    <MessageSquareWarning size={16} color={colors.destructive} strokeWidth={2} />
                    <Text variant="caption" weight="bold" className="flex-1">
                      {t(disputeReasonKey(order.dispute.reason))}
                    </Text>
                    <Badge
                      label={t(disputeStatusKey(order.dispute))}
                      tone={
                        order.dispute.status === 'resolved'
                          ? 'success'
                          : order.dispute.status === 'rejected'
                            ? 'neutral'
                            : 'warning'
                      }
                      size="sm"
                    />
                  </View>

                  {/* The whole thread: what was said on each side, the photos,
                      Sougouba's questions and, in the end, its decision. */}
                  <DisputeThread dispute={order.dispute} viewer="customer" />

                  {/* Until Sougouba decides, the shopper can add to it — and is
                      told plainly when a question is waiting on them. */}
                  {isDisputeSettled(order.dispute) ? null : (
                    <View className="gap-3">
                      <Text
                        variant="caption"
                        tone={order.dispute.waitingOn === 'customer' ? 'primary' : 'muted'}
                        weight={order.dispute.waitingOn === 'customer' ? 'semibold' : 'regular'}
                        className="text-[12px] leading-[17px]"
                      >
                        {order.dispute.waitingOn === 'customer'
                          ? t('domain.disputeThread.waitingOnYou')
                          : order.dispute.status === 'open'
                            ? t('domain.disputeThread.shopInformed')
                            : t('domain.disputeThread.underReview')}
                      </Text>
                      {/* Only with a server that keeps threads: an older one has
                          nowhere to put a second message. */}
                      {order.dispute.messages ? (
                        <DisputeComposer
                          orderId={order.id}
                          side="customer"
                          label={t('domain.disputeThread.composer.label')}
                          allowPhotoOnly
                          onSend={addToDispute}
                        />
                      ) : null}
                    </View>
                  )}
                </View>
              </Section>
            ) : null}

            {vendor ? (
              <Section title={t('customer.orderDetail.shop')}>
                <View className="flex-row items-center gap-3">
                  <View className="w-10 h-10 items-center justify-center rounded-full bg-muted">
                    <Store size={18} color={colors.mutedForeground} strokeWidth={2} />
                  </View>
                  <View className="flex-1">
                    <Text variant="caption" weight="bold" numberOfLines={1}>
                      {vendor.name}
                    </Text>
                    <Text variant="caption" tone="muted" className="text-[12px]">
                      {vendor.neighborhood} · {vendor.city}
                    </Text>
                  </View>
                </View>
              </Section>
            ) : null}

            <Section title={t('common.delivery')}>
              <View className="flex-row items-start gap-3">
                <View className="w-10 h-10 items-center justify-center rounded-full bg-muted">
                  <MapPin size={18} color={colors.mutedForeground} strokeWidth={2} />
                </View>
                <View className="flex-1 gap-0.5">
                  <Text variant="caption" weight="bold">
                    {order.deliveryAddress.label}
                  </Text>
                  <Text variant="caption" tone="muted">
                    {order.deliveryAddress.street}
                  </Text>
                  <Text variant="caption" tone="muted">
                    {order.deliveryAddress.city}, {order.deliveryAddress.postalCode}
                  </Text>
                  {order.deliveryInstructions ? (
                    <Text variant="caption" tone="muted" className="mt-1.5 text-[12px] leading-[17px]">
                      {[
                        order.deliveryInstructions.dropoff === 'door'
                          ? t('common.deliveryInstructions.leaveAtDoor')
                          : t('common.deliveryInstructions.handToCustomer'),
                        order.deliveryInstructions.unit,
                        order.deliveryInstructions.doorCode
                          ? `${t('common.deliveryInstructions.doorCodeLabel')} ${order.deliveryInstructions.doorCode}`
                          : null,
                        order.deliveryInstructions.notes,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </Text>
                  ) : null}
                </View>
              </View>
            </Section>

            <Section title={t('customer.checkout.items', { count: order.items.length })}>
              <View className="gap-3">
                {order.items.map((item) => (
                  <View key={item.productId} className="flex-row items-center justify-between gap-3">
                    <Text variant="caption" numberOfLines={1} className="flex-1">
                      {item.qty} × {item.name}
                    </Text>
                    <Text variant="caption" weight="semibold">
                      {formatCad(item.unitPriceCad * item.qty)}
                    </Text>
                  </View>
                ))}
                <View className="h-px bg-border my-1" />
                <PriceSummary
                  subtotalCad={order.subtotalCad}
                  gstCad={order.gstCad}
                  qstCad={order.qstCad}
                  deliveryFeeCad={order.deliveryFeeCad}
                  pointsDiscountCad={order.pointsDiscountCad}
                  couponDiscountCad={order.couponDiscountCad ?? undefined}
                  couponCode={order.couponCode}
                  totalCad={order.totalCad}
                />
              </View>
            </Section>
            {/* Available from the moment the order exists: it is only ever written once paid. */}
            <View className="gap-2">
              <Button
                label={t('customer.receipt.view')}
                variant="outline"
                size="md"
                fullWidth
                loading={receipt.opening}
                icon={<ReceiptText size={17} color={colors.primary} strokeWidth={2.2} />}
                onPress={() => void receipt.open()}
              />
              {receipt.error ? (
                <Text variant="caption" tone="destructive" className="text-center">
                  {receipt.error}
                </Text>
              ) : null}
            </View>
            {/* While the shop has not answered: what happens if it never does. */}
            {order.status === 'pending' ? (
              <Text variant="caption" tone="muted" className="text-center text-[12px] leading-[17px]">
                {t('customer.cancel.pendingHint')}
              </Text>
            ) : null}
            {canCustomerCancel(order) ? (
              <Button
                label={t('customer.cancel.action')}
                variant="outline"
                size="md"
                fullWidth
                icon={<CircleX size={17} color={colors.primary} strokeWidth={2.2} />}
                onPress={() => setCancelling(true)}
              />
            ) : null}
            {canReview(order) ? (
              <Button
                label={t('customer.orderDetail.rateOrder')}
                variant="primary"
                size="md"
                fullWidth
                icon={<Star size={17} color={colors.primaryForeground} strokeWidth={2.2} />}
                onPress={() => setReviewing(true)}
              />
            ) : null}
            {canOpenDispute(order) ? (
              <Button
                label={t('customer.orderDetail.reportProblem')}
                variant="outline"
                size="md"
                fullWidth
                icon={<MessageSquareWarning size={17} color={colors.primary} strokeWidth={2.2} />}
                onPress={() => setReporting(true)}
              />
            ) : null}
            {/* A cancelled order has no dispute to open: questions about it — the refund, mostly — go to support. */}
            {canAskSupportAbout(order) ? (
              <Button
                label={t('customer.orderDetail.contactSupport')}
                variant="outline"
                size="md"
                fullWidth
                icon={<Headset size={17} color={colors.primary} strokeWidth={2.2} />}
                onPress={() => router.push(routes.accountSupport)}
              />
            ) : null}
          </View>
        )}
      </ScrollView>

      <ReviewSheet
        visible={reviewing}
        vendorName={vendor?.name ?? t('common.genericShop')}
        courierName={order?.delivery ? (courier?.fullName ?? t('customer.orderDetail.reviewCourier')) : undefined}
        onClose={() => setReviewing(false)}
        onSubmit={review}
      />
      <CancelOrderSheet visible={cancelling} onClose={() => setCancelling(false)} onSubmit={cancel} />
      <DisputeSheet
        visible={reporting}
        onClose={() => setReporting(false)}
        onSubmit={report}
      />
    </SafeAreaView>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View className="gap-3">
      <Text variant="label" tone="muted">
        {title}
      </Text>
      <View className="rounded-2xl bg-card p-4">{children}</View>
    </View>
  );
}

/** A ping older than this is a courier whose app went quiet, not a courier standing still. */
const LIVE_MAX_AGE_MS = 2 * 60_000;
/** In step with the courier's 5 s ping. With the 8 s order poll, ~20 a minute against the 40 on `/orders`. */
const LIVE_POLL_MS = 5_000;

/**
 * The courier's real position from their phone's GPS, while the order is on the
 * road. `null` until the first fresh ping — the map then shows the run without
 * a courier marker, rather than one placed somewhere invented.
 */
function useLiveCourierPosition(order: Order | null) {
  const [live, setLive] = useState<{ lat: number; lng: number; heading?: number } | null>(null);
  const onTheRoad = order?.status === 'ready' || order?.status === 'out_for_delivery';
  const orderId = order?.id;

  useEffect(() => {
    if (!onTheRoad || !orderId) {
      setLive(null);
      return;
    }
    let active = true;
    const poll = async () => {
      const ping = await ordersApi.getCourierLocation(orderId).catch(() => null);
      if (!active) return;
      const fresh = ping && Date.now() - Date.parse(ping.recordedAt) < LIVE_MAX_AGE_MS;
      setLive(fresh ? { lat: ping.lat, lng: ping.lng, heading: ping.heading ?? undefined } : null);
    };
    void poll();
    const id = setInterval(poll, LIVE_POLL_MS);
    return () => {
      active = false;
      clearInterval(id);
    };
  }, [onTheRoad, orderId]);

  return live;
}
