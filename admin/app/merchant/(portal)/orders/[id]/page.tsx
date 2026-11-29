'use client';
import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { Flag, ImagePlus, MapPin, MessageCircleWarning, TriangleAlert, X } from 'lucide-react';
import { Breadcrumbs } from '@/components/layout/Breadcrumbs';
import { Card } from '@/components/ui/Card';
import { Text } from '@/components/ui/Text';
import { StatusBadge } from '@/components/data/StatusBadge';
import { Skeleton } from '@/components/data/Skeleton';
import { Button } from '@/components/ui/Button';
import { SelectField, TextArea } from '@/components/merchant/fields';
import { useToast } from '@/components/Toast';
import { ApiError } from '@/lib/api/client';
import { DisputeThread } from '@/components/disputes/DisputeThread';
import {
  DISPUTE_PHOTO_TYPES,
  getMerchantOrder,
  replyToDispute,
  reportShopIssue,
  uploadDisputePhoto,
} from '@/lib/api/merchantOrders';
import { disputeMessagesOf, isDisputeSettled } from '@/lib/disputeThread';
import {
  orderStatusMeta,
  CANCELLED_BY_LABELS,
  CANCEL_REASON_LABELS,
  COURIER_ISSUE_REASON_LABELS,
  DISPUTE_REASON_LABELS,
  SHOP_ISSUE_REASON_LABELS,
} from '@/lib/statusMeta';
import { formatCad, formatDateTime } from '@/lib/format';
import { t, useLocale } from '@/lib/i18n';
import type { Order, ShopIssue, ShopIssueReason } from '@/lib/types';

export default function MerchantOrderDetailPage() {
  useLocale();
  const { id } = useParams<{ id: string }>();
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
            <Row label={t('portal.orders.detail.totals.total')} value={formatCad(order.totalCad)} strong />
          </div>
        </Card>

        <div className="flex flex-col gap-4">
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

      {order.dispute && (
        <Card className="p-5">
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <MessageCircleWarning size={17} className="text-destructive" />
            <Text variant="subtitle">{t('portal.orders.detail.dispute.title', { reason: DISPUTE_REASON_LABELS[order.dispute.reason] })}</Text>
          </div>
          {/* The whole thread — the customer's words and photos, the shop's own,
              Sougouba's questions and, in the end, its decision. */}
          <DisputeThread
            messages={disputeMessagesOf(order.dispute)}
            viewer="merchant"
            status={order.dispute.status}
            resolution={order.dispute.resolution}
            refundCad={order.dispute.refundAmountCad}
            resolvedAt={order.dispute.resolvedAt}
          />
          {/* Until Sougouba decides, the shop can add to it. Only with a server
              that keeps threads: an older one holds one answer and would write
              a second over it. */}
          {isDisputeSettled(order.dispute) ? null : order.dispute.messages ? (
            <DisputeReply
              orderId={order.id}
              waitingOnShop={order.dispute.waitingOn === 'merchant'}
              firstAnswer={order.dispute.status === 'open'}
              onSent={setOrder}
            />
          ) : (
            <Text variant="caption" tone="muted" className="mt-3">
              {t('portal.orders.detail.dispute.note')}
            </Text>
          )}
        </Card>
      )}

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
          <div className="flex flex-col gap-3">
            <ThreadMessage author={t('portal.orders.detail.shopIssue.you')} at={order.shopIssue.at} message={order.shopIssue.message} muted />
            {order.shopIssue.resolution && order.shopIssue.resolvedAt && ( // i18n-ignore: the platform's name, the same in both languages.
              <ThreadMessage author="Sougouba" at={order.shopIssue.resolvedAt} message={order.shopIssue.resolution} />
            )}
          </div>
          {order.shopIssue.status === 'open' && (
            <Text variant="caption" tone="muted" className="mt-3">
              {t('portal.orders.detail.shopIssue.waiting')}
            </Text>
          )}
        </Card>
      ) : order.shopIssue === null ? (
        <ReportForm orderId={order.id} onSent={(shopIssue) => setOrder({ ...order, shopIssue })} />
      ) : null}
    </div>
  );
}

const MAX_PHOTOS = 3;
const MAX_PHOTO_BYTES = 8 * 1024 * 1024;

/** The shop's next message in a dispute: a few words, up to three photos — the packed bag, the receipt. */
function DisputeReply({
  orderId,
  waitingOnShop,
  firstAnswer,
  onSent,
}: {
  orderId: string;
  waitingOnShop: boolean;
  firstAnswer: boolean;
  onSent: (order: Order) => void;
}) {
  useLocale();
  const toast = useToast();
  const [message, setMessage] = useState('');
  const [photos, setPhotos] = useState<{ file: File; preview: string }[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function pick(files: FileList | null) {
    if (!files) return;
    const picked = [...files];
    if (picked.some((f) => !(DISPUTE_PHOTO_TYPES as readonly string[]).includes(f.type) || f.size > MAX_PHOTO_BYTES)) {
      setError(t('portal.orders.detail.dispute.badPhoto'));
      return;
    }
    if (photos.length + picked.length > MAX_PHOTOS) {
      setError(t('portal.orders.detail.dispute.tooMany'));
      return;
    }
    setError(null);
    setPhotos([...photos, ...picked.map((file) => ({ file, preview: URL.createObjectURL(file) }))]);
  }

  function remove(index: number) {
    URL.revokeObjectURL(photos[index].preview);
    setPhotos(photos.filter((_, i) => i !== index));
  }

  async function send() {
    if (busy || message.trim().length === 0) return;
    setBusy(true);
    setError(null);
    try {
      // The photos go up first, then the message that names them.
      const attachments: string[] = [];
      for (const photo of photos) attachments.push(await uploadDisputePhoto(orderId, photo.file));
      onSent(await replyToDispute(orderId, message.trim(), attachments));
      photos.forEach((p) => URL.revokeObjectURL(p.preview));
      setMessage('');
      setPhotos([]);
      toast('success', t('portal.orders.detail.dispute.sent'));
    } catch (e) {
      setError(e instanceof ApiError && e.status >= 400 && e.status < 500 && e.message ? e.message : t('portal.orders.detail.dispute.failed'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-4 flex max-w-2xl flex-col gap-3 border-t border-border pt-4" data-dispute-reply>
      <Text variant="caption" tone={waitingOnShop ? 'default' : 'muted'} className={waitingOnShop ? 'font-semibold text-primary' : ''}>
        {waitingOnShop
          ? t('portal.orders.detail.dispute.waitingOnYou')
          : firstAnswer
            ? t('portal.orders.detail.dispute.answerExpected')
            : t('portal.orders.detail.dispute.stillOpen')}
      </Text>
      <TextArea
        label={t('portal.orders.detail.dispute.reply')}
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
      {photos.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {photos.map((photo, index) => (
            <span key={photo.preview} className="relative">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={photo.preview} alt="" className="h-20 w-20 rounded-lg border border-border object-cover" />
              <button
                type="button"
                aria-label={t('portal.orders.detail.dispute.removePhoto')}
                onClick={() => remove(index)}
                disabled={busy}
                className="absolute -right-1.5 -top-1.5 flex h-6 w-6 cursor-pointer items-center justify-center rounded-full bg-foreground text-background"
              >
                <X size={13} />
              </button>
            </span>
          ))}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-3">
        {photos.length < MAX_PHOTOS && (
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-full border-[1.5px] border-border-strong px-4 py-2 font-sans text-[0.8125rem] font-semibold text-foreground hover:bg-muted">
            <ImagePlus size={15} />
            {t('portal.orders.detail.dispute.addPhotos')}
            <input
              type="file"
              accept={DISPUTE_PHOTO_TYPES.join(',')}
              multiple
              className="sr-only"
              disabled={busy}
              onChange={(e) => {
                pick(e.target.files);
                // The same file can be picked again after being removed.
                e.target.value = '';
              }}
            />
          </label>
        )}
        <Button variant="primary" onClick={send} disabled={busy || message.trim().length === 0}>
          {busy ? t('common.states.wait') : t('portal.orders.detail.dispute.send')}
        </Button>
      </div>
      <Text variant="caption" tone="muted">
        {t('portal.orders.detail.dispute.photosHint')}
      </Text>
    </div>
  );
}

const SHOP_ISSUE_REASONS: ShopIssueReason[] = ['courier_late', 'courier_conduct', 'customer', 'payment', 'other'];

/** The shop reports a problem on this order to Sougouba: a reason, a few words, once. */
function ReportForm({ orderId, onSent }: { orderId: string; onSent: (issue: ShopIssue) => void }) {
  useLocale();
  const toast = useToast();
  const [reason, setReason] = useState<ShopIssueReason | ''>('');
  const [message, setMessage] = useState('');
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
      onSent(await reportShopIssue(orderId, { reason, message: message.trim() }));
      toast('success', t('portal.orders.detail.shopIssue.sent'));
    } catch (e) {
      // The server's own sentence when the refusal is ours to fix ("already reported").
      setError(e instanceof ApiError && e.status >= 400 && e.status < 500 && e.message ? e.message : t('portal.orders.detail.shopIssue.failed'));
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
