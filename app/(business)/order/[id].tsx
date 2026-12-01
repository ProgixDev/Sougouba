import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { Bike, Car, ChevronRight, CircleX, Clock3, Flag, MapPin, Receipt, Truck, User } from 'lucide-react-native';
import { useCallback, useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { DisputeCard, ShopIssueCard, ShopShareCard } from '@/components/business';
import { OrderStatusTimeline } from '@/components/customer';
import { useThemeColors } from '@/hooks/useColorScheme';
import { Badge, BackHeader, Button, EmptyState, PriceSummary, Skeleton, StarRating, Text } from '@/components/ui';
import { ordersApi } from '@/data/api';
import type { Courier, Order } from '@/data/types';
import { customerName } from '@/lib/customerNames';
import { dialog } from '@/lib/dialog';
import { useT } from '@/lib/i18n/useT';
import { canMerchantCancel, cancellationReasonKey, cancelledByKey } from '@/lib/cancellation';
import { canReportShopIssue, courierIssueKey } from '@/lib/disputes';
import { formatCad, formatDate, formatTime } from '@/lib/format';
import {
  advanceActionKey,
  isActiveStatus,
  nextStatusFor,
  orderStatusKey,
  orderStatusTone,
} from '@/lib/orderStatus';
import { dynamicRoutes, routes } from '@/lib/routes';
import { orderReference } from '@/lib/orderRef';

export default function BusinessOrderDetailScreen() {
  const t = useT();
  const colors = useThemeColors();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [order, setOrder] = useState<Order | null>(null);
  const [courier, setCourier] = useState<Courier | null>(null);
  const [loading, setLoading] = useState(true);
  const [updating, setUpdating] = useState(false);

  // Read each time the screen comes to the front, not once: coming back from
  // the report screen must show the report that was just sent, and an order
  // left open on the counter should not go stale behind another screen.
  useFocusEffect(
    useCallback(() => {
      if (!id) return;
      let active = true;
      ordersApi
        .getOrderById(id)
        .then(async (found) => {
          if (!active) return;
          setOrder(found ?? null);
          // Who is carrying it. The shop cannot act on the courier, but "en
          // attente d'un livreur" and "Moussa est en route" are different answers
          // to the customer standing at the counter asking where their order is.
          setCourier((found?.delivery?.courier as Courier | undefined) ?? null);
        })
        // A re-read that fails leaves what is on screen; the first one falls
        // through to "not found".
        .catch(() => undefined)
        .finally(() => {
          if (active) setLoading(false);
        });
      return () => {
        active = false;
      };
    }, [id])
  );

  async function reply(message: string, attachments: string[]) {
    if (!order) return;
    // The timestamp is the server's now — a client-supplied one is how a
    // dispute thread ends up out of order.
    const updated = await ordersApi.replyToDispute(order.id, message, attachments);
    if (updated) setOrder(updated);
  }

  /**
   * Move the order, and whatever the server answers leave the screen usable.
   * A refusal means the order is not where this screen thought it was — the
   * customer cancelled, another phone of the shop moved it — so it is said in
   * the server's own words and the order is read again.
   */
  async function setStatus(status: Order['status']) {
    if (!order) return;
    setUpdating(true);
    try {
      const updated = await ordersApi.updateOrderStatus(order.id, status, new Date().toISOString());
      setOrder(updated ?? order);
    } catch (error) {
      const fresh = await ordersApi.getOrderById(order.id).catch(() => undefined);
      if (fresh) setOrder(fresh);
      dialog.notice({
        title: t('business.orderDetail.statusRefused'),
        message: error instanceof Error ? error.message : undefined,
        tone: 'warning',
      });
    } finally {
      setUpdating(false);
    }
  }

  async function advance() {
    if (!order) return;
    const next = nextStatusFor(order.status, 'merchant');
    if (next) await setStatus(next);
  }

  function confirmCancel() {
    if (!order) return;
    // Cancelling is irreversible in this model — there is no transition back
    // onto the happy path — so it gets a confirmation.
    dialog.confirm({
      title: t('business.queue.cancelTitle'),
      message: t('business.confirmations.cancelBody'),
      icon: CircleX,
      confirmLabel: t('business.orderDetail.cancelOrder'),
      cancelLabel: t('common.ui.back'),
      destructive: true,
      onConfirm: () => setStatus('cancelled'),
    });
  }

  if (!loading && !order) {
    return (
      <SafeAreaView className="flex-1 bg-background" edges={['top', 'bottom']}>
        <BackHeader />
        <EmptyState
          icon={Receipt}
          title={t('business.orderDetail.notFoundTitle')}
          description={t('business.orderDetail.notFoundBody')}
          actionLabel={t('business.orderDetail.seeOrders')}
          onAction={() => router.replace(routes.businessOrders)}
        />
      </SafeAreaView>
    );
  }

  // Null once the order is packed — see `STATUS_ACTOR` in lib/orderStatus.ts.
  const actionKey =
    order && nextStatusFor(order.status, 'merchant') ? advanceActionKey(order.status) : null;
  const actionLabel = actionKey ? t(actionKey) : null;

  return (
    <SafeAreaView className="flex-1 bg-background" edges={['top', 'bottom']}>
      <BackHeader title={order ? t('common.orderRef', { reference: orderReference(order) }) : t('common.order')} />

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 20 }}>
        {loading || !order ? (
          <View className="px-5 gap-4">
            <Skeleton height={28} width="45%" />
            <Skeleton height={180} radius={20} />
          </View>
        ) : (
          <View className="px-5 gap-5">
            <View className="flex-row items-center justify-between gap-3">
              <View className="gap-1">
                <Text variant="caption" tone="muted">
                  {t('common.dateAtTime', {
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

            {order.dispute ? <DisputeCard orderId={order.id} dispute={order.dispute} onReply={reply} /> : null}

            {/* Who stopped it and, when the shopper did, why — so the shop is
                not left guessing whether to keep preparing. */}
            {order.status === 'cancelled' && order.cancellation?.by ? (
              <Section title={t(orderStatusKey('cancelled'))}>
                <View className="gap-1.5">
                  <Text variant="caption" weight="bold">
                    {t(cancelledByKey(order))}
                  </Text>
                  {cancellationReasonKey(order) ? (
                    <Text variant="caption" tone="muted" className="text-[13px] leading-[19px]">
                      {t(cancellationReasonKey(order)!)}
                      {order.cancellation.note ? ` — ${order.cancellation.note}` : ''}
                    </Text>
                  ) : null}
                </View>
              </Section>
            ) : null}

            {order.review ? (
              <Section title={t('business.orderDetail.customerReview')}>
                <View className="gap-2">
                  <StarRating value={order.review.vendorRating} size={18} />
                  {order.review.comment ? (
                    <Text variant="caption" tone="muted" className="text-[13px] leading-[19px]">
                      {order.review.comment}
                    </Text>
                  ) : null}
                </View>
              </Section>
            ) : null}

            <Section title={t('business.metrics.customer')}>
              <View className="flex-row items-center gap-3">
                <View className="w-10 h-10 items-center justify-center rounded-full bg-muted">
                  <User size={18} color={colors.mutedForeground} strokeWidth={2} />
                </View>
                <Text variant="caption" weight="bold" className="flex-1" numberOfLines={1}>
                  {customerName(order) ?? t('common.genericCustomer')}
                </Text>
              </View>
            </Section>

            <Section title={t('business.orderDetail.deliveryAddress')}>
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
                </View>
              </View>
            </Section>

            <Section title={t('business.orderDetail.toPrepare')}>
              <View className="gap-3">
                {order.items.map((item) => (
                  <View key={item.productId} className="flex-row items-center gap-3">
                    <View className="w-7 h-7 items-center justify-center rounded-md bg-primary/10">
                      <Text variant="caption" weight="bold" tone="primary" className="text-[12px]">
                        {item.qty}
                      </Text>
                    </View>
                    <Text variant="caption" weight="medium" numberOfLines={1} className="flex-1">
                      {item.name}
                    </Text>
                    <Text variant="caption" tone="muted">
                      {formatCad(item.unitPriceCad * item.qty)}
                    </Text>
                  </View>
                ))}
                <View className="h-px bg-border my-1" />
                {/* What the shopper paid — the discounts included, or the lines did not add up to the total. */}
                <PriceSummary
                  subtotalCad={order.subtotalCad}
                  gstCad={order.gstCad}
                  qstCad={order.qstCad}
                  deliveryFeeCad={order.deliveryFeeCad}
                  pointsDiscountCad={order.pointsDiscountCad ?? undefined}
                  couponDiscountCad={order.couponDiscountCad ?? undefined}
                  couponCode={order.couponCode}
                  totalCad={order.totalCad}
                />
              </View>
            </Section>

            {order.shopShare ? (
              <Section title={t('business.share.title')}>
                <ShopShareCard order={order} />
              </Section>
            ) : null}

            {order.delivery && courier ? (
              <Section title={t('business.orderDetail.courier')}>
                <View className="flex-row items-center gap-3">
                  <View className="w-10 h-10 rounded-full bg-secondary/10 items-center justify-center">
                    {courier.vehicle === 'bike' ? (
                      <Bike size={18} color={colors.secondary} strokeWidth={2} />
                    ) : courier.vehicle === 'car' ? (
                      <Car size={18} color={colors.secondary} strokeWidth={2} />
                    ) : (
                      <Truck size={18} color={colors.secondary} strokeWidth={2} />
                    )}
                  </View>
                  <View className="flex-1 gap-0.5">
                    <Text variant="caption" weight="bold" className="text-[15px]">
                      {courier.fullName}
                    </Text>
                    <Text variant="caption" tone="muted" className="text-[12px]">
                      {order.delivery.pickedUpAt
                        ? t('business.confirmations.pickedUp')
                        : t('business.queue.courierEta', { minutes: order.delivery.pickupEtaMin })}
                    </Text>
                  </View>
                  {courier.plate ? (
                    <Text variant="caption" tone="muted" className="text-[12px]">
                      {courier.plate}
                    </Text>
                  ) : null}
                </View>
              </Section>
            ) : null}

            {order.courierIssue ? (
              <Section title={t('business.orderDetail.reportedByCourier')}>
                <View className="gap-1.5">
                  <Text variant="caption" weight="bold" tone="destructive">
                    {t(courierIssueKey(order.courierIssue.reason))}
                  </Text>
                  <Text variant="caption" tone="muted" className="text-[13px] leading-[19px]">
                    {order.courierIssue.message}
                  </Text>
                </View>
              </Section>
            ) : null}

            <Section title={t('common.tracking')}>
              <OrderStatusTimeline order={order} courierName={courier?.fullName} />
            </Section>

            {/* The shop's own word to Sougouba: what it reported and the answer,
                or — once per order — the way to report. Last on the screen: it
                is the exception, not the order. */}
            {order.shopIssue ? (
              <View className="gap-3">
                <Text variant="label" tone="muted">
                  {t('business.orderReport.cardTitle')}
                </Text>
                {/* A message is written on the report's own screen, which has the keyboard's room. */}
                <ShopIssueCard
                  issue={order.shopIssue}
                  onReply={() => router.push({ pathname: dynamicRoutes.businessOrderReport, params: { id: order.id } })}
                />
              </View>
            ) : canReportShopIssue(order) ? (
              <Pressable
                accessibilityRole="button"
                onPress={() => router.push({ pathname: dynamicRoutes.businessOrderReport, params: { id: order.id } })}
                className="flex-row items-center gap-3 rounded-2xl border border-border p-4 active:bg-muted"
              >
                <Flag size={16} color={colors.mutedForeground} strokeWidth={2} />
                <View className="flex-1 gap-0.5">
                  <Text variant="caption" weight="medium" className="text-[13px]">
                    {t('business.orderDetail.reportAction')}
                  </Text>
                  <Text variant="caption" tone="muted" className="text-[11px] leading-[15px]">
                    {t('business.orderDetail.reportHint')}
                  </Text>
                </View>
                <ChevronRight size={16} color={colors.mutedForeground} strokeWidth={2} />
              </Pressable>
            ) : null}
          </View>
        )}
      </ScrollView>

      {order && isActiveStatus(order.status) ? (
        <View className="px-5 pt-3 border-t border-border bg-card gap-2">
          {actionLabel ? (
            <Button
              label={actionLabel}
              variant="primary"
              size="lg"
              fullWidth
              loading={updating}
              onPress={advance}
            />
          ) : (
            // No button once the bag is packed — the next two steps belong to
            // the courier. Saying what is being waited on keeps the footer from
            // reading as a screen that lost its primary action.
            <View className="flex-row items-center justify-center gap-2 h-14">
              {order.delivery ? (
                <Bike size={16} color={colors.mutedForeground} strokeWidth={2} />
              ) : (
                <Clock3 size={16} color={colors.mutedForeground} strokeWidth={2} />
              )}
              <Text variant="caption" tone="muted">
                {/* Back to « prête » after a breakdown: the bag is not on this counter. */}
                {order.handover?.pending
                  ? t('business.queue.handover')
                  : order.delivery
                    ? t('business.queue.delivering')
                    : t('business.queue.awaitingCourier')}
              </Text>
            </View>
          )}
          {canMerchantCancel(order) ? (
            <Button
              label={t('business.orderDetail.cancelOrder')}
              variant="ghost"
              size="md"
              fullWidth
              disabled={updating}
              onPress={confirmCancel}
            />
          ) : (
            // Packed: a courier is coming for it or has it, and the shop can no
            // longer end it alone. Said here, where the button was — with the
            // way to the people who can.
            <View className="gap-1 pb-1">
              <Text variant="caption" tone="muted" className="text-center text-[12px] leading-[17px]">
                {t('business.orderDetail.cannotCancel')}
              </Text>
              {order.shopIssue !== undefined ? (
                <Button
                  label={order.shopIssue ? t('business.orderDetail.seeReport') : t('business.orderDetail.reportAction')}
                  variant="ghost"
                  size="md"
                  fullWidth
                  disabled={updating}
                  onPress={() => router.push({ pathname: dynamicRoutes.businessOrderReport, params: { id: order.id } })}
                />
              ) : null}
            </View>
          )}
        </View>
      ) : null}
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
