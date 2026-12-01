'use client';
import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { Flag, MapPin, TriangleAlert } from 'lucide-react';
import { Breadcrumbs } from '@/components/layout/Breadcrumbs';
import { Card } from '@/components/ui/Card';
import { Text } from '@/components/ui/Text';
import { StatusBadge } from '@/components/data/StatusBadge';
import { Skeleton } from '@/components/data/Skeleton';
import { Button } from '@/components/ui/Button';
import { SelectField, TextArea } from '@/components/merchant/fields';
import { useToast } from '@/components/Toast';
import { ApiError } from '@/lib/api/client';
import { DisputeCase } from '@/components/merchant/DisputeCase';
import { getMerchantOrder, replyToShopIssue, reportShopIssue, uploadShopIssuePhoto } from '@/lib/api/merchantOrders';
import {
  ShopIssueComposer,
  ShopIssuePhotoPicks,
  ShopIssueThread,
  shopIssueThreadOf,
  uploadPickedPhotos,
  type PickedPhoto,
} from '@/components/orders/ShopIssueThread';
import { useMerchantPortal } from '@/lib/merchantPortal';
import { isDisputeSettled } from '@/lib/disputeThread';
import {
  orderStatusMeta,
  CANCELLED_BY_LABELS,
  CANCEL_REASON_LABELS,
  COURIER_ISSUE_REASON_LABELS,
  SHOP_ISSUE_REASON_LABELS,
} from '@/lib/statusMeta';
import { formatCad, formatDateTime, formatPercent } from '@/lib/format';
import { t, useLocale } from '@/lib/i18n';
import type { Order, ShopIssue, ShopIssueReason } from '@/lib/types';

export default function MerchantOrderDetailPage() {
  useLocale();
  const { id } = useParams<{ id: string }>();
  // The shop's name, for its own lines of a conversation with Sougouba.
  const { vendorName } = useMerchantPortal();
  const [order, setOrder] = useState<Order | null | undefined>(undefined);

  useEffect(() => {
    // Scoped on the server: another shop's order answers 404, like a missing one.
    getMerchantOrder(id)
      .then((o) => setOrder(o ?? null))
      .catch(() => setOrder(null));
  }, [id]);

  if (order === undefined) {
    return (
      <div className="flex flex-col gap-4">
        <Skeleton className="h-6 w-64" />
        <Skeleton className="h-40 rounded-card" />
      </div>
    );
  }
  if (order === null) {
    return <Text variant="title">{t('portal.orders.detail.notFound')}</Text>;
  }

  const meta = orderStatusMeta(order.status);

  return (
    <div className="flex flex-col gap-6">
      <Breadcrumbs items={[{ label: t('nav.merchant.orders'), href: '/merchant/orders' }, { label: `#${order.id.slice(0, 8)}` }]} />

      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
            <Text as="h1" variant="display">
              {t('portal.orders.detail.title', { id: order.id.slice(0, 8) })}
            </Text>
            <StatusBadge label={meta.label} tone={meta.tone} />
          </div>
          <Text variant="body" tone="muted" className="mt-1">
            {order.customerName ?? t('portal.orders.detail.customerFallback')} · {formatDateTime(order.createdAt)}
          </Text>
          {/* Who stopped the order and, when the customer did, why. */}
          {order.status === 'cancelled' && order.cancellation?.by && (
            <Text variant="body" className="mt-2 text-destructive">
              {cancellationLine(
                CANCELLED_BY_LABELS[order.cancellation.by],
                (order.cancellation.by === 'customer' || order.cancellation.by === 'system') && order.cancellation.reason
                  ? CANCEL_REASON_LABELS[order.cancellation.reason] ?? order.cancellation.reason
                  : null,
                order.cancellation.note
              )}
            </Text>
          )}
        </div>
      </div>

      {/* A dispute still open is what the shop came for: before the order itself. */}
      {order.dispute && !isDisputeSettled(order.dispute) && <DisputeCase order={order} onChange={setOrder} />}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card className="p-5 lg:col-span-2">
          <Text variant="subtitle" className="mb-4">
            {t('portal.orders.detail.items.title')}
          </Text>
          <div className="flex flex-col gap-3">
            {order.items.map((item, i) => (
              <div key={i} className="flex items-center justify-between border-b border-border pb-3 last:border-0 last:pb-0">
                <div>
                  <Text variant="body" className="font-medium">
                    {item.name}
                  </Text>
                  <Text variant="caption" tone="muted">
                    {t('portal.orders.detail.items.qtyLine', { qty: item.qty, price: formatCad(item.unitPriceCad) })}
                  </Text>
                </div>
                <Text variant="body" className="tabular font-semibold">
                  {formatCad(item.qty * item.unitPriceCad)}
                </Text>
              </div>
            ))}
          </div>
          <div className="mt-4 flex flex-col gap-1.5 border-t border-border pt-4">
            <Row label={t('portal.orders.detail.totals.subtotal')} value={formatCad(order.subtotalCad)} />
            <Row label={t('portal.orders.detail.totals.gst')} value={formatCad(order.gstCad)} />
            <Row label={t('portal.orders.detail.totals.qst')} value={formatCad(order.qstCad)} />
            <Row label={t('portal.orders.detail.totals.delivery')} value={formatCad(order.deliveryFeeCad)} />
            {/* The discounts the total already has off — without them the lines did not add up. */}
            {order.pointsDiscountCad ? <Row label={t('portal.orders.detail.totals.points')} value={formatCad(-order.pointsDiscountCad)} /> : null}
            {order.couponDiscountCad ? (
              <Row label={t('portal.orders.detail.totals.coupon', { code: order.couponCode ?? '' })} value={formatCad(-order.couponDiscountCad)} />
            ) : null}
            <Row label={t('portal.orders.detail.totals.total')} value={formatCad(order.totalCad)} strong />
          </div>
        </Card>

        <div className="flex flex-col gap-4">
          <ShopShareCard order={order} />
          <Card className="p-5">
            <Text variant="subtitle" className="mb-3">
              {t('portal.orders.detail.deliveryTitle')}
            </Text>
            <div className="flex items-start gap-2.5">
              <MapPin size={15} className="mt-0.5 shrink-0 text-muted-foreground" />
              <Text variant="body">
                {order.deliveryAddress.street}, {order.deliveryAddress.city}
              </Text>
            </div>
          </Card>

          <Card className="p-5">
            <Text variant="subtitle" className="mb-3">
              {t('portal.orders.detail.historyTitle')}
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

      {order.dispute && isDisputeSettled(order.dispute) && <DisputeCase order={order} onChange={setOrder} />}

      {order.courierIssue && (
        <Card className="p-5">
          <div className="mb-3 flex items-center gap-2">
            <TriangleAlert size={17} className="text-destructive" />
            <Text variant="subtitle">{t('portal.orders.detail.courierIssue.title', { reason: COURIER_ISSUE_REASON_LABELS[order.courierIssue.reason] })}</Text>
          </div>
          <ThreadMessage author={t('portal.orders.detail.courierIssue.courier')} at={order.courierIssue.at} message={order.courierIssue.message} />
        </Card>
      )}

      {/* The shop's own word to Sougouba: what it reported and the answer, or —
          once per order — the form to report. `shopIssue` is absent on a server
          older than the feature, and then neither is shown. */}
      {order.shopIssue ? (
        <Card className="p-5">
          <div className="mb-3 flex items-center gap-2">
            <Flag size={17} className="text-muted-foreground" />
            <Text variant="subtitle">
              {t('portal.orders.detail.shopIssue.title', { reason: SHOP_ISSUE_REASON_LABELS[order.shopIssue.reason] ?? order.shopIssue.reason })}
            </Text>
          </div>
          <ShopIssueThread messages={shopIssueThreadOf(order.shopIssue)} shopName={vendorName} viewer="shop" />
          {order.shopIssue.status === 'open' ? (
            // Open: the shop can add to it. A server from before the conversation has no thread to add to.
            order.shopIssue.messages ? (
              <div className="mt-4 border-t border-border pt-4">
                <ShopIssueComposer
                  label={t('shopIssues.thread.shopLabel')}
                  placeholder={t('shopIssues.thread.shopPlaceholder')}
                  hint={order.shopIssue.awaitingShop ? t('shopIssues.thread.shopTurn') : t('shopIssues.thread.shopHint')}
                  upload={(file) => uploadShopIssuePhoto(order.id, file)}
                  onSend={async (body, attachments) => setOrder({ ...order, shopIssue: await replyToShopIssue(order.id, body, attachments) })}
                />
              </div>
            ) : (
              <Text variant="caption" tone="muted" className="mt-3">
                {t('portal.orders.detail.shopIssue.waiting')}
              </Text>
            )
          ) : (
            <Text variant="caption" tone="muted" className="mt-3">
              {t('portal.orders.detail.shopIssue.closed')}
            </Text>
          )}
        </Card>
      ) : order.shopIssue === null ? (
        <ReportForm orderId={order.id} onSent={(shopIssue) => setOrder({ ...order, shopIssue })} />
      ) : null}
    </div>
  );
}

const SHOP_ISSUE_REASONS: ShopIssueReason[] = ['courier_late', 'courier_conduct', 'customer', 'payment', 'other'];

/** The shop reports a problem on this order to Sougouba: a reason, a few words, up to three photos, once. */
function ReportForm({ orderId, onSent }: { orderId: string; onSent: (issue: ShopIssue) => void }) {
  useLocale();
  const toast = useToast();
  const [reason, setReason] = useState<ShopIssueReason | ''>('');
  const [message, setMessage] = useState('');
  const [photos, setPhotos] = useState<PickedPhoto[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function send() {
    if (!reason || busy) return;
    if (message.trim().length < 5) {
      setError(t('portal.orders.detail.shopIssue.describe'));
      return;
    }
    setError(null);
    setBusy(true);
    try {
      // The photos go up first, then the report that names them.
      const attachments = await uploadPickedPhotos(photos, (file) => uploadShopIssuePhoto(orderId, file));
      onSent(await reportShopIssue(orderId, { reason, message: message.trim(), ...(attachments.length ? { attachments } : {}) }));
      photos.forEach((p) => URL.revokeObjectURL(p.preview));
      toast('success', t('portal.orders.detail.shopIssue.sent'));
    } catch (e) {
      // The server's own sentence when the refusal is ours to fix ("already reported"); an upload that did not go through says so itself.
      setError(e instanceof ApiError && (e.status === 0 || (e.status >= 400 && e.status < 500)) && e.message ? e.message : t('portal.orders.detail.shopIssue.failed'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="p-5">
      <div className="mb-1 flex items-center gap-2">
        <Flag size={17} className="text-muted-foreground" />
        <Text variant="subtitle">{t('portal.orders.detail.shopIssue.formTitle')}</Text>
      </div>
      <Text variant="caption" tone="muted" className="mb-4 max-w-2xl">
        {t('portal.orders.detail.shopIssue.formNote')}
      </Text>
      <div className="flex max-w-2xl flex-col gap-4">
        <SelectField
          label={t('portal.orders.detail.shopIssue.reason')}
          value={reason}
          onChange={(value) => setReason(value as ShopIssueReason | '')}
          placeholder={t('portal.orders.detail.shopIssue.choose')}
          options={SHOP_ISSUE_REASONS.map((value) => ({ value, label: SHOP_ISSUE_REASON_LABELS[value] }))}
          required
        />
        <TextArea
          label={t('portal.orders.detail.shopIssue.message')}
          value={message}
          onChange={(value) => {
            setMessage(value);
            setError(null);
          }}
          rows={3}
          maxLength={2000}
          error={error ?? undefined}
          required
        />
        <div className="flex flex-col gap-1.5">
          <ShopIssuePhotoPicks photos={photos} onChange={setPhotos} onError={setError} disabled={busy} />
          <Text variant="caption" tone="muted">
            {t('shopIssues.thread.photosHint')}
          </Text>
        </div>
        <div>
          <Button variant="primary" onClick={send} disabled={!reason || busy}>
            {t('portal.orders.detail.shopIssue.send')}
          </Button>
        </div>
      </div>
    </Card>
  );
}

/** Who cancelled, then why and the note when there are any — one message per case, so each language punctuates its own. */
function cancellationLine(who: string, reason: string | null, note: string | null): string {
  if (reason && note) return t('portal.orders.detail.cancelled.reasonNote', { who, reason, note });
  if (reason) return t('portal.orders.detail.cancelled.reason', { who, reason });
  if (note) return t('portal.orders.detail.cancelled.note', { who, note });
  return who;
}

/**
 * What the shop gets from this order, line by line: the server's own figures
 * (`order.shopShare`, worked out with the payouts' rule), so the order and the
 * payout that includes it agree to the cent. The shopper's total above is not
 * the shop's — its promo code comes off, Sougouba's points do not, the
 * commission is on the full price and the taxes come to the shop to remit.
 */
function ShopShareCard({ order }: { order: Order }) {
  useLocale();
  const share = order.shopShare;
  if (!share) return null;
  return (
    <Card className="p-5">
      <Text variant="subtitle" className="mb-3">
        {t('portal.orders.detail.share.title')}
      </Text>
      {order.status === 'cancelled' && !share.saleKept ? (
        <Text variant="body" tone="muted">
          {t('portal.orders.detail.share.cancelled')}
        </Text>
      ) : (
        <>
          <div className="flex flex-col gap-1.5">
            <Row label={t('portal.orders.detail.share.goods')} value={formatCad(order.subtotalCad)} />
            {share.couponCad > 0 && (
              <Row label={t('portal.orders.detail.share.coupon', { code: order.couponCode ?? '' })} value={formatCad(-share.couponCad)} />
            )}
            <Row
              label={t('portal.orders.detail.share.commission', {
                rate: share.commissionRate !== null ? formatPercent(share.commissionRate) : '—',
              })}
              value={formatCad(-share.commissionCad)}
            />
            <Row label={t('portal.orders.detail.share.taxes')} value={`+${formatCad(share.taxesCad)}`} />
            {share.refundWithheldCad > 0 && (
              <Row label={t('portal.orders.detail.share.refunds')} value={formatCad(-share.refundWithheldCad)} />
            )}
          </div>
          <div className="mt-3 flex items-baseline justify-between gap-3 border-t border-border pt-3">
            <Text variant="body" className="font-semibold">
              {t('portal.orders.detail.share.total')}
            </Text>
            <Text variant="title" className="tabular text-forest-700 dark:text-forest-300">
              {formatCad(share.shareCad)}
            </Text>
          </div>
          {/* Cancelled after the courier left with it: the sale stands. */}
          {share.saleKept && (
            <Text variant="caption" className="mt-3 font-semibold text-forest-700 dark:text-forest-300">
              {t('portal.orders.detail.share.saleKept')}
            </Text>
          )}
          <Text variant="caption" tone="muted" className="mt-3">
            {t('portal.orders.detail.share.taxesNote')}
          </Text>
          {order.pointsDiscountCad ? (
            <Text variant="caption" tone="muted" className="mt-1">
              {t('portal.orders.detail.share.pointsNote', { amount: formatCad(order.pointsDiscountCad) })}
            </Text>
          ) : null}
        </>
      )}
    </Card>
  );
}

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  useLocale();
  return (
    <div className="flex items-center justify-between">
      <Text variant="body" tone={strong ? 'default' : 'muted'} className={strong ? 'font-semibold' : ''}>
        {label}
      </Text>
      <Text variant="body" className={`tabular ${strong ? 'font-bold' : ''}`}>
        {value}
      </Text>
    </div>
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
