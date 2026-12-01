'use client';
import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { Ban, CircleAlert, Flag, MapPin, MessageCircleWarning, PackageX, ReceiptText, Repeat2, RotateCcw, Send, TriangleAlert, Undo2, Wrench } from 'lucide-react';
import { Breadcrumbs } from '@/components/layout/Breadcrumbs';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Text } from '@/components/ui/Text';
import { Badge } from '@/components/ui/Badge';
import { Avatar } from '@/components/insights/Insights';
import { StatusBadge } from '@/components/data/StatusBadge';
import { Skeleton } from '@/components/data/Skeleton';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { Callout } from '@/components/merchant/PortalUi';
import { useToast } from '@/components/Toast';
import { cancelOrder, getOrder, getReceiptUrl, handOverOrder, resendReceipt } from '@/lib/api/orders';
import { useAdmin } from '@/lib/permissions';
import {
  orderStatusMeta,
  CANCELLED_BY_LABELS,
  CANCEL_REASON_LABELS,
  COURIER_ISSUE_REASON_LABELS,
  SHOP_ISSUE_REASON_LABELS,
  DISPUTE_REASON_LABELS,
  HANDOVER_REASON_LABELS,
  RELEASE_REASON_LABELS,
} from '@/lib/statusMeta';
import { cn } from '@/lib/cn';
import { formatCad, formatDateTime, formatNumber } from '@/lib/format';
import { t, useLocale } from '@/lib/i18n';
import type { AdminOrderDetail } from '@/lib/types';

export default function OrderDetailPage() {
  useLocale();
  const { id } = useParams<{ id: string }>();
  const [order, setOrder] = useState<AdminOrderDetail | null | undefined>(undefined);
  const [openingReceipt, setOpeningReceipt] = useState(false);
  const [resending, setResending] = useState(false);
  const [confirmingCancel, setConfirmingCancel] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  // The two decisions on an order a courier already left with. The shop did
  // its part whatever happened next, so its sale is kept unless unticked; a
  // mark on a courier's file is never a default.
  const [shopKeepsSale, setShopKeepsSale] = useState(true);
  const [courierAtFault, setCourierAtFault] = useState(false);
  const [confirmingHandover, setConfirmingHandover] = useState(false);
  const [handingOver, setHandingOver] = useState(false);
  const toast = useToast();
  const { can } = useAdmin();

  async function openReceipt() {
    // The tab is opened before the request, while this is still the click: a
    // tab opened after an `await` is a pop-up, and browsers block those.
    const tab = window.open('', '_blank');
    if (tab) tab.opener = null;
    setOpeningReceipt(true);
    try {
      const url = await getReceiptUrl(id);
      if (tab) tab.location.href = url;
      else window.location.href = url;
    } catch (error) {
      tab?.close();
      toast('error', error instanceof Error ? error.message : t('orders.detail.receipt.openFailed'));
    } finally {
      setOpeningReceipt(false);
    }
  }

  async function resend() {
    setResending(true);
    try {
      const { sentAt } = await resendReceipt(id);
      setOrder((current) =>
        current ? { ...current, receipt: { number: current.receipt?.number ?? null, emailedAt: sentAt } } : current
      );
      toast('success', t('orders.detail.receipt.resent'));
    } catch (error) {
      toast('error', error instanceof Error ? error.message : t('orders.detail.receipt.sendFailed'));
    } finally {
      setResending(false);
    }
  }

  /**
   * Send another courier for an order whose courier cannot go on. A refusal —
   * nobody knows where the courier is, the order was delivered meanwhile — is
   * shown in the server's own words, and the order is read again either way.
   */
  async function handOver() {
    setHandingOver(true);
    try {
      const outcome = await handOverOrder(id);
      toast('success', t('orders.detail.handover.done', { amount: formatCad(outcome.payCad), km: formatKm(outcome.doneKm) }));
    } catch (error) {
      toast('error', error instanceof Error ? error.message : t('orders.detail.handover.failed'));
    } finally {
      setConfirmingHandover(false);
      setHandingOver(false);
      setOrder((await getOrder(id).catch(() => null)) ?? null);
    }
  }

  /**
   * Cancel the order, with the reason typed in the dialog. Whatever the answer,
   * the order is read again: a refusal usually means it moved (delivered, or
   * cancelled by someone else) and the page should show where it now stands.
   */
  async function cancel(reason?: string) {
    if (!reason) return;
    setCancelling(true);
    try {
      // Only an order whose goods left the shop has them to decide; the server ignores them on any other.
      const decisions = order && goodsLeftTheShop(order) ? { shopKeepsSale, courierAtFault } : {};
      const outcome = await cancelOrder(id, reason, decisions);
      if (outcome.refund === 'failed') {
        toast('error', t('orders.detail.cancel.refundFailed'));
      } else if (outcome.refund === 'refunded') {
        toast('success', t('orders.detail.cancel.refunded', { amount: formatCad(outcome.refundAmountCad ?? 0) }));
      } else {
        toast('success', t('orders.detail.cancel.noRefund'));
      }
      // Asked for and not done: said, so nobody believes the shop is paid when it is not.
      if (decisions.shopKeepsSale && outcome.shopKeepsCad == null) toast('error', t('orders.detail.cancel.saleNotKept'));
    } catch (error) {
      toast('error', error instanceof Error ? error.message : t('orders.detail.cancel.failed'));
    } finally {
      setConfirmingCancel(false);
      setCancelling(false);
      setShopKeepsSale(true);
      setCourierAtFault(false);
      setOrder((await getOrder(id).catch(() => null)) ?? null);
    }
  }

  useEffect(() => {
    let active = true;
    // The vendor is embedded in the detail response now — this used to fire a
    // second, dependent request for the shop's name once the order arrived.
    getOrder(id)
      .then((o) => active && setOrder(o))
      // Null renders "introuvable"; without a rejection path a failed request
      // left the skeleton spinning forever.
      .catch(() => active && setOrder(null));
    return () => {
      active = false;
    };
  }, [id]);

  if (order === undefined) {
    return (
      <div className="mx-auto flex max-w-content flex-col gap-4">
        <Skeleton className="h-6 w-64" />
        <Skeleton className="h-40 rounded-card" />
      </div>
    );
  }
  if (order === null) {
    return (
      <div className="mx-auto max-w-content">
        <Text variant="title">{t('orders.detail.notFound')}</Text>
      </div>
    );
  }

  const meta = orderStatusMeta(order.status);
  // Any step before delivery. A delivered order is refunded, not cancelled.
  const cancellable = order.status !== 'delivered' && order.status !== 'cancelled';
  const onTheRoad = order.status === 'out_for_delivery';
  // On the road — or in the street, with a courier who broke down, waiting for another.
  const goodsOut = goodsLeftTheShop(order);
  const request = onTheRoad ? (order.delivery?.handoverRequest ?? null) : null;
  const waitingHandover = order.handover?.pending ? order.handover : null;
  const refund = refundStateOf(order);

  return (
    <div className="mx-auto flex max-w-content flex-col gap-6">
      <Breadcrumbs items={[{ label: t('orders.list.title'), href: '/orders' }, { label: `#${order.id.slice(0, 8)}` }]} />

      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
            <Text as="h1" variant="display">
              {t('orders.detail.title', { id: order.id.slice(0, 8) })}
            </Text>
            <StatusBadge label={meta.label} tone={meta.tone} />
            {refund === 'missing' ? (
              <Badge tone="destructive" variant="solid">
                {t('orders.detail.refund.badgeMissing')}
              </Badge>
            ) : refund ? (
              <Badge tone="success" variant="solid">
                {refund === 'full' ? t('orders.detail.refund.badge') : t('orders.detail.refund.badgePartial')}
              </Badge>
            ) : null}
          </div>
          <div className="mt-1.5 flex flex-wrap items-center gap-2">
            <Avatar name={order.customerName ?? t('orders.roles.customer')} src={order.customer?.avatarUrl} size={26} />
            <Text variant="body" tone="muted">
              {order.customerName ?? t('orders.roles.customer')} · {order.vendor.name} · {formatDateTime(order.createdAt)}
            </Text>
          </div>
          {/* Absent against an API that predates receipts; the buttons still work without it. */}
          {order.receipt && (
            <Text variant="caption" tone="muted" className="mt-1">
              {order.receipt.number ? t('orders.detail.receipt.numbered', { number: order.receipt.number }) : t('orders.detail.receipt.label')} ·{' '}
              {order.receipt.emailedAt
                ? t('orders.detail.receipt.emailedOn', { date: formatDateTime(order.receipt.emailedAt) })
                : t('orders.detail.receipt.notEmailed')}
            </Text>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={openReceipt} disabled={openingReceipt}>
            <ReceiptText size={15} />
            {t('orders.detail.receipt.pdf')}
          </Button>
          <Button variant="outline" size="sm" onClick={resend} disabled={resending}>
            <Send size={15} />
            {resending ? t('orders.detail.receipt.sending') : t('orders.detail.receipt.resend')}
          </Button>
          {/* With or without the courier having asked in the app: one who phones in is helped the same way. */}
          {onTheRoad && can('courier_issues.resolve') && (
            <Button variant="outline" size="sm" onClick={() => setConfirmingHandover(true)}>
              <Repeat2 size={15} />
              {t('orders.detail.handover.action')}
            </Button>
          )}
          {cancellable && can('orders.refund') && (
            <Button variant="outline" size="sm" className="border-destructive/50 text-destructive" onClick={() => setConfirmingCancel(true)}>
              <Ban size={15} />
              {t('orders.detail.cancel.action')}
            </Button>
          )}
        </div>
      </div>

      {request && (
        <Callout
          tone="danger"
          icon={Wrench}
          title={t('orders.detail.handover.requestTitle', { reason: HANDOVER_REASON_LABELS[request.reason ?? 'other'] ?? request.reason ?? '' })}
        >
          <p>
            {t('orders.detail.handover.requestBody', {
              name: order.delivery?.courier?.fullName ?? t('orders.roles.courier'),
              date: formatDateTime(request.at),
            })}
            {order.delivery?.courier?.phone ? ` ${t('orders.detail.handover.phone', { phone: order.delivery.courier.phone })}` : ''}
          </p>
          {request.note && <p className="mt-1 whitespace-pre-wrap">« {request.note} »</p>}
          <p className="mt-1">
            {request.lat != null && request.lng != null ? (
              <a href={mapLink(request.lat, request.lng)} target="_blank" rel="noreferrer" className="font-semibold text-primary hover:underline">
                {t('orders.detail.handover.seePosition')}
              </a>
            ) : (
              t('orders.detail.handover.noPosition')
            )}
          </p>
          <p className="mt-1">{t('orders.detail.handover.whatToDo')}</p>
        </Callout>
      )}

      {waitingHandover && (
        <Callout tone="warning" icon={Repeat2} title={t('orders.detail.handover.pendingTitle')}>
          <p>
            {t('orders.detail.handover.pendingBody', {
              name: waitingHandover.courier?.fullName ?? t('orders.roles.courier'),
              date: formatDateTime(waitingHandover.at),
            })}
            {waitingHandover.courier?.phone ? ` ${t('orders.detail.handover.phone', { phone: waitingHandover.courier.phone })}` : ''}
          </p>
          <p className="mt-1">
            {order.delivery?.courier
              ? t('orders.detail.handover.taken', { name: order.delivery.courier.fullName })
              : t('orders.detail.handover.searching')}
            {waitingHandover.lat != null && waitingHandover.lng != null && (
              <>
                {' '}
                <a href={mapLink(waitingHandover.lat, waitingHandover.lng)} target="_blank" rel="noreferrer" className="font-semibold text-primary hover:underline">
                  {t('orders.detail.handover.seePosition')}
                </a>
              </>
            )}
          </p>
        </Callout>
      )}

      {order.customerReportedAt && onTheRoad && (
        <Callout tone="danger" icon={PackageX} title={t('orders.detail.notReceived.title')}>
          {t('orders.detail.notReceived.body', { date: formatDateTime(order.customerReportedAt) })}
        </Callout>
      )}

      {refund && <RefundCard order={order} state={refund} />}

      {order.status === 'cancelled' && (
        <Card className="p-5">
          <div className="mb-2 flex items-center gap-2">
            <Ban size={17} className="text-destructive" />
            <Text variant="subtitle">{CANCELLED_BY_LABELS[order.cancellation?.by ?? 'unknown']}</Text>
          </div>
          <dl className="flex flex-col gap-1.5 font-sans text-[0.875rem]">
            {order.cancellation?.at && (
              <div className="flex flex-wrap gap-x-2">
                <dt className="text-muted-foreground">{t('orders.detail.cancellation.on')}</dt>
                <dd>
                  {formatDateTime(order.cancellation.at)}
                  {order.cancellation.byName ? ` · ${order.cancellation.byName}` : ''}
                </dd>
              </div>
            )}
            {order.cancellation?.reason && (
              <div className="flex flex-wrap gap-x-2">
                <dt className="text-muted-foreground">{t('orders.detail.cancellation.reason')}</dt>
                <dd>{CANCEL_REASON_LABELS[order.cancellation.reason] ?? order.cancellation.reason}</dd>
              </div>
            )}
            {order.cancellation?.note && (
              <div className="flex flex-col gap-0.5">
                <dt className="text-muted-foreground">{order.cancellation.by === 'admin' ? t('orders.detail.cancellation.reason') : t('orders.detail.cancellation.customerNote')}</dt>
                <dd className="whitespace-pre-wrap">{order.cancellation.note}</dd>
              </div>
            )}
            {order.cancellation?.shopKeepsCad != null && (
              <div className="flex flex-wrap gap-x-2">
                <dt className="text-muted-foreground">{t('orders.detail.cancellation.shop')}</dt>
                <dd>{t('orders.detail.cancellation.shopKeeps', { amount: formatCad(order.cancellation.shopKeepsCad) })}</dd>
              </div>
            )}
            {order.cancellation?.courierAtFault && (
              <div className="flex flex-wrap gap-x-2">
                <dt className="text-muted-foreground">{t('orders.detail.cancellation.courier')}</dt>
                <dd>{t('orders.detail.cancellation.courierAtFault')}</dd>
              </div>
            )}
            {/* A card payment's refund has its own card above; this says there was none. */}
            {!order.stripePaymentIntentId && (
              <div className="flex flex-wrap gap-x-2">
                <dt className="text-muted-foreground">{t('orders.detail.cancellation.refund')}</dt>
                <dd>{t('orders.detail.cancellation.noCardPayment')}</dd>
              </div>
            )}
          </dl>
        </Card>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card className="p-5 lg:col-span-2">
          <Text variant="subtitle" className="mb-4">
            {t('orders.detail.items.title')}
          </Text>
          <div className="flex flex-col gap-3">
            {order.items.map((item, i) => (
              <div key={i} className="flex items-center justify-between border-b border-border pb-3 last:border-0 last:pb-0">
                <div>
                  <Text variant="body" className="font-medium">
                    {item.name}
                  </Text>
                  <Text variant="caption" tone="muted">
                    {t('orders.detail.items.qtyPrice', { qty: item.qty, price: formatCad(item.unitPriceCad) })}
                  </Text>
                </div>
                <Text variant="body" className="tabular font-semibold">
                  {formatCad(item.lineTotalCad)}
                </Text>
              </div>
            ))}
          </div>
          <div className="mt-4 flex flex-col gap-1.5 border-t border-border pt-4">
            <Row label={t('orders.detail.items.subtotal')} value={formatCad(order.totals.subtotalCad)} />
            <Row label={t('orders.detail.items.gst')} value={formatCad(order.totals.gstCad)} />
            <Row label={t('orders.detail.items.qst')} value={formatCad(order.totals.qstCad)} />
            <Row label={t('orders.detail.items.delivery')} value={formatCad(order.totals.deliveryFeeCad)} />
            {/* The discounts the total already has taken off — without them the lines did not add up. */}
            {(order.totals.pointsDiscountCad ?? 0) > 0 && (
              <Row
                label={t('orders.detail.items.points', { points: order.totals.pointsRedeemed ?? 0 })}
                value={formatCad(-(order.totals.pointsDiscountCad ?? 0))}
              />
            )}
            {order.totals.couponCode && (order.totals.couponDiscountCad ?? 0) > 0 && (
              <Row
                label={t('orders.detail.items.coupon', { code: order.totals.couponCode })}
                value={formatCad(-(order.totals.couponDiscountCad ?? 0))}
              />
            )}
            <Row label={t('orders.detail.items.total')} value={formatCad(order.totals.totalCad)} strong />
            {order.refund && (
              <>
                <Row label={t('orders.detail.items.refunded')} value={formatCad(-refundedCad(order))} tone="success" />
                <Row label={t('orders.detail.items.kept')} value={formatCad(Math.max(order.totals.totalCad - refundedCad(order), 0))} strong />
              </>
            )}
          </div>
        </Card>

        <div className="flex flex-col gap-4">
          <Card className="p-5">
            <Text variant="subtitle" className="mb-3">
              {t('orders.detail.delivery.title')}
            </Text>
            <div className="flex items-start gap-2.5">
              <MapPin size={15} className="mt-0.5 shrink-0 text-muted-foreground" />
              <Text variant="body">
                {order.deliveryAddress.street}, {order.deliveryAddress.city}
              </Text>
            </div>
            {order.deliveryInstructions && (
              <dl className="mt-3 flex flex-col gap-1.5 border-t border-border pt-3 font-sans text-[0.8125rem]">
                <div className="flex justify-between gap-3">
                  <dt className="text-muted-foreground">{t('orders.detail.delivery.dropoff')}</dt>
                  <dd className="font-semibold">{order.deliveryInstructions.dropoff === 'door' ? t('orders.detail.delivery.leaveAtDoor') : t('orders.detail.delivery.inPerson')}</dd>
                </div>
                {order.deliveryInstructions.unit && (
                  <div className="flex justify-between gap-3">
                    <dt className="text-muted-foreground">{t('orders.detail.delivery.unit')}</dt>
                    <dd className="text-right">{order.deliveryInstructions.unit}</dd>
                  </div>
                )}
                {order.deliveryInstructions.doorCode && (
                  <div className="flex justify-between gap-3">
                    <dt className="text-muted-foreground">{t('orders.detail.delivery.doorCode')}</dt>
                    <dd className="font-semibold tabular">{order.deliveryInstructions.doorCode}</dd>
                  </div>
                )}
                {order.deliveryInstructions.notes && (
                  <div className="flex flex-col gap-0.5">
                    <dt className="text-muted-foreground">{t('orders.detail.delivery.instructions')}</dt>
                    <dd className="whitespace-pre-wrap">{order.deliveryInstructions.notes}</dd>
                  </div>
                )}
              </dl>
            )}
          </Card>

          <Card className="p-5">
            <Text variant="subtitle" className="mb-3">
              {t('orders.detail.statusHistory')}
            </Text>
            <ol className="flex flex-col gap-3">
              {order.statusHistory.map((event, i) => {
                const m = orderStatusMeta(event.status);
                return (
                  <li key={i} className="flex items-center justify-between">
                    <StatusBadge label={m.label} tone={m.tone} />
                    <Text variant="caption" tone="muted">
                      {formatDateTime(event.at)}
                    </Text>
                  </li>
                );
              })}
            </ol>
          </Card>
        </div>
      </div>

      {order.releases && order.releases.length > 0 && (
        <Card className="p-5">
          <div className="mb-3 flex items-center gap-2">
            <Undo2 size={17} className="text-muted-foreground" />
            <Text variant="subtitle">{t('orders.detail.releases.title')}</Text>
          </div>
          <ul className="flex flex-col">
            {order.releases.map((release, i) => (
              <li key={i} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b border-border py-2.5 last:border-0 last:pb-0">
                <div>
                  <Text variant="body" className="font-medium">
                    {release.courier ? (
                      <Link href={`/couriers/${release.courier.id}`} className="hover:underline">
                        {release.courier.fullName}
                      </Link>
                    ) : (
                      t('orders.detail.releases.deletedCourier')
                    )}
                  </Text>
                  <Text variant="caption" tone="muted">
                    {release.note
                      ? t('orders.detail.releases.withNote', { summary: releaseSummary(release), note: release.note })
                      : releaseSummary(release)}
                  </Text>
                </div>
                <Text variant="caption" tone="muted">
                  {formatDateTime(release.releasedAt)}
                </Text>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {order.dispute && (
        <Card className="p-5">
          <div className="mb-3 flex items-center gap-2">
            <MessageCircleWarning size={17} className="text-destructive" />
            <Text variant="subtitle">{t('orders.detail.dispute.title', { reason: DISPUTE_REASON_LABELS[order.dispute.reason] ?? order.dispute.reason })}</Text>
          </div>
          <div className="flex flex-col gap-3">
            <ThreadMessage author={t('orders.roles.customer')} at={order.dispute.openedAt} message={order.dispute.message} />
            {order.dispute.merchantReply && (
              <ThreadMessage author={t('orders.roles.merchant')} at={order.dispute.answeredAt!} message={order.dispute.merchantReply} muted />
            )}
          </div>
          <Link href={`/disputes/${order.id}`} className="mt-3 inline-block font-sans text-[0.8125rem] font-semibold text-primary hover:underline">
            {t('orders.detail.dispute.link')}
          </Link>
        </Card>
      )}

      {order.courierIssue && (
        <Card className="p-5">
          <div className="mb-3 flex items-center gap-2">
            <TriangleAlert size={17} className="text-destructive" />
            <Text variant="subtitle">{t('orders.detail.courierIssue.title', { reason: COURIER_ISSUE_REASON_LABELS[order.courierIssue.reason] ?? order.courierIssue.reason })}</Text>
          </div>
          <ThreadMessage author={t('orders.roles.courier')} at={order.courierIssue.at} message={order.courierIssue.message} />
          <Link href={`/courier-issues/${order.id}`} className="mt-3 inline-block font-sans text-[0.8125rem] font-semibold text-primary hover:underline">
            {t('orders.detail.courierIssue.link')}
          </Link>
        </Card>
      )}

      {order.shopIssue && (
        <Card className="p-5">
          <div className="mb-3 flex items-center gap-2">
            <Flag size={17} className="text-destructive" />
            <Text variant="subtitle">{t('orders.detail.shopIssue.title', { reason: SHOP_ISSUE_REASON_LABELS[order.shopIssue.reason] ?? order.shopIssue.reason })}</Text>
          </div>
          <div className="flex flex-col gap-2">
            <ThreadMessage author={t('orders.roles.merchant')} at={order.shopIssue.at} message={order.shopIssue.message} />
            {order.shopIssue.resolution && order.shopIssue.resolvedAt && ( // i18n-ignore: the platform's name, the same in both languages.
              <ThreadMessage author="Sougouba" at={order.shopIssue.resolvedAt} message={order.shopIssue.resolution} muted />
            )}
          </div>
          <Link href={`/shop-issues/${order.id}`} className="mt-3 inline-block font-sans text-[0.8125rem] font-semibold text-primary hover:underline">
            {t('orders.detail.shopIssue.link')}
          </Link>
        </Card>
      )}

      <ConfirmDialog
        open={confirmingCancel}
        title={t('orders.detail.cancel.confirmTitle')}
        description={
          (order.stripePaymentIntentId
            ? t('orders.detail.cancel.willRefund', { amount: formatCad(order.totals.totalCad) })
            : t('orders.detail.cancel.nothingToRefund')) +
          // Goods a courier left with are not in the shop: its stock is not put back.
          ` ${goodsOut ? t('orders.detail.cancel.stockGone') : t('orders.detail.cancel.stockBack')}` +
          (onTheRoad
            ? ` ${t('orders.detail.cancel.courierCarrying')}`
            : waitingHandover
              ? ` ${t('orders.detail.cancel.courierHolding', { name: waitingHandover.courier?.fullName ?? t('orders.roles.courier') })}`
              : order.delivery
                ? ` ${t('orders.detail.cancel.courierAssigned')}`
                : '') +
          ` ${t('orders.detail.cancel.final')}`
        }
        confirmLabel={t('orders.detail.cancel.action')}
        tone="destructive"
        requireReason
        reasonLabel={t('orders.detail.cancel.reasonLabel')}
        busy={cancelling}
        onConfirm={cancel}
        onCancel={() => setConfirmingCancel(false)}
      >
        {goodsOut && (
          <div className="flex flex-col gap-3 rounded-lg border border-border p-3">
            <Decision
              checked={shopKeepsSale}
              onChange={setShopKeepsSale}
              label={t('orders.detail.cancel.keepSale')}
              hint={t('orders.detail.cancel.keepSaleHint')}
            />
            <Decision
              checked={courierAtFault}
              onChange={setCourierAtFault}
              label={t('orders.detail.cancel.atFault')}
              hint={t('orders.detail.cancel.atFaultHint')}
            />
          </div>
        )}
      </ConfirmDialog>

      <ConfirmDialog
        open={confirmingHandover}
        title={t('orders.detail.handover.confirmTitle')}
        description={t('orders.detail.handover.confirmBody', { name: order.delivery?.courier?.fullName ?? t('orders.roles.courier') })}
        confirmLabel={t('orders.detail.handover.action')}
        busy={handingOver}
        onConfirm={handOver}
        onCancel={() => setConfirmingHandover(false)}
      />
    </div>
  );
}

/** The goods are no longer at the shop: a courier is carrying them, or one who broke down is waiting to hand them over. */
function goodsLeftTheShop(order: AdminOrderDetail): boolean {
  return order.status === 'out_for_delivery' || Boolean(order.handover?.pending);
}

/** Kilometres as the back office reads them: one decimal, in the page's language. */
function formatKm(km: number): string {
  return `${formatNumber(km, { maximumFractionDigits: 1 })} km`; // i18n-ignore: the unit, the same in both languages.
}

/** A place, opened in a map. */
function mapLink(lat: number, lng: number): string {
  return `https://www.google.com/maps?q=${lat},${lng}`;
}

/** One of the two things decided when an order on the road is cancelled: a tick, and what it does. */
function Decision({ checked, onChange, label, hint }: { checked: boolean; onChange: (value: boolean) => void; label: string; hint: string }) {
  useLocale();
  return (
    <label className="flex cursor-pointer items-start gap-2.5">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="mt-0.5 h-4 w-4 shrink-0 cursor-pointer accent-forest-600" />
      <span className="flex flex-col gap-0.5">
        <span className="font-sans text-[0.8125rem] font-semibold text-foreground">{label}</span>
        <span className="font-sans text-[0.75rem] leading-snug text-muted-foreground">{hint}</span>
      </span>
    </label>
  );
}

/** What became of one courier's run — the sentence the note, if any, is attached to. */
function releaseSummary(release: NonNullable<AdminOrderDetail['releases']>[number]): string {
  if (release.reason === 'not_delivered') return t('orders.detail.releases.notDelivered');
  // Interrupted by a breakdown, another courier sent: said with what it paid.
  if (release.reason === 'breakdown') {
    return t('orders.detail.releases.breakdown', { amount: formatCad(release.payCad ?? 0), km: formatKm(release.doneKm ?? 0) });
  }
  return release.reason === 'order_cancelled'
    ? release.pickedUpAt
      ? t('orders.detail.releases.cancelledAfterPickup')
      : t('orders.detail.releases.cancelledEnRoute')
    : release.reason === 'no_show'
      ? t('orders.detail.releases.noShow')
      : t('orders.detail.releases.gaveBack', { reason: RELEASE_REASON_LABELS[release.reason] ?? release.reason });
}

function Row({ label, value, strong, tone }: { label: string; value: string; strong?: boolean; tone?: 'success' }) {
  useLocale();
  const green = tone === 'success' ? 'font-semibold text-forest-700 dark:text-forest-300' : '';
  return (
    <div className="flex items-center justify-between">
      <Text variant="body" tone={strong ? 'default' : 'muted'} className={cn(strong && 'font-semibold', green)}>
        {label}
      </Text>
      <Text variant="body" className={cn('tabular', strong && 'font-bold', green)}>
        {value}
      </Text>
    </div>
  );
}

type RefundState = 'full' | 'partial' | 'missing';

/** What the order's refund amounts to; an amount the API left out means the whole of it. */
function refundedCad(order: AdminOrderDetail): number {
  return order.refund?.refundAmountCad ?? order.totals.totalCad;
}

/**
 * Money sent back in full or in part — or owed and not sent: a cancelled card
 * payment the refund never reached. `null` when no money moved back.
 */
function refundStateOf(order: AdminOrderDetail): RefundState | null {
  if (order.refund) return refundedCad(order) >= order.totals.totalCad - 0.005 ? 'full' : 'partial';
  return order.status === 'cancelled' && order.stripePaymentIntentId ? 'missing' : null;
}

/**
 * The refund, in its own card at the top of the order: money going back is what
 * the back office must not have to look for. Green once sent, with the amount
 * large; red when a cancelled card payment was never refunded.
 */
function RefundCard({ order, state }: { order: AdminOrderDetail; state: RefundState }) {
  useLocale();
  const missing = state === 'missing';
  const amount = missing ? order.totals.totalCad : refundedCad(order);
  return (
    <section
      className={cn(
        'flex flex-wrap items-center gap-x-4 gap-y-3 rounded-card border p-5',
        missing
          ? 'border-destructive/30 bg-destructive/5'
          : 'border-forest-200 bg-forest-50 dark:border-forest-800 dark:bg-forest-950/50'
      )}
    >
      <span
        className={cn(
          'flex h-11 w-11 shrink-0 items-center justify-center rounded-full',
          missing ? 'bg-destructive/10 text-destructive' : 'bg-forest-100 text-forest-700 dark:bg-forest-900 dark:text-forest-200'
        )}
      >
        {missing ? <CircleAlert size={20} /> : <RotateCcw size={20} />}
      </span>
      <div className="min-w-0 flex-1">
        <Text variant="subtitle" className={missing ? 'text-destructive' : 'text-forest-800 dark:text-forest-100'}>
          {missing
            ? t('orders.detail.refund.missingTitle')
            : state === 'partial'
              ? t('orders.detail.refund.titlePartial')
              : t('orders.detail.refund.title')}
        </Text>
        {missing ? (
          <Text variant="body" tone="muted" className="mt-0.5">
            {t('orders.detail.refund.missingBody')}
          </Text>
        ) : (
          <>
            <Text variant="body" className="mt-0.5">
              {[formatDateTime(order.refund!.refundedAt), order.refund!.refundReason].filter(Boolean).join(' · ')}
            </Text>
            <Text variant="caption" tone="muted" className="mt-1">
              {t('orders.detail.refund.ofPaid', { total: formatCad(order.totals.totalCad) })}
              {order.refund!.stripeRefundId ? ` · ${order.refund!.stripeRefundId}` : ''}
            </Text>
          </>
        )}
      </div>
      <Text
        variant="title"
        className={cn('tabular text-[1.75rem] leading-none', missing ? 'text-destructive' : 'text-forest-700 dark:text-forest-300')}
      >
        {formatCad(amount)}
      </Text>
    </section>
  );
}

function ThreadMessage({ author, at, message, muted }: { author: string; at: string; message: string; muted?: boolean }) {
  useLocale();
  return (
    <div className={`rounded-lg p-3 ${muted ? 'bg-muted' : 'bg-destructive/5'}`}>
      <div className="mb-1 flex items-center justify-between">
        <Text variant="label">{author}</Text>
        <Text variant="caption" tone="muted">
          {formatDateTime(at)}
        </Text>
      </div>
      {/* Line breaks are the writer's: a report typed in three lines reads in three. */}
      <Text variant="body" className="whitespace-pre-line">
        {message}
      </Text>
    </div>
  );
}
