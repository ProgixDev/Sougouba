'use client';
import Link from 'next/link';
import { Star } from 'lucide-react';
import { Card } from '@/components/ui/Card';
import { Text } from '@/components/ui/Text';
import { StatusBadge } from '@/components/data/StatusBadge';
import { orderStatusMeta } from '@/lib/statusMeta';
import { formatCad, formatDateTime } from '@/lib/format';
import { t, useLocale } from '@/lib/i18n';
import type { AdminDisputeDetail, OrderStatus } from '@/lib/types';

/** What a dispute or a shop report is judged against: the order, its delivery, its proof, its marks. */
export type OrderContext = NonNullable<AdminDisputeDetail['context']>;

/**
 * The order behind a dispute or a shop report. `refundedCad` is what was
 * already given back on it, shown under the total so nobody refunds twice;
 * `status` is the order's, for a page that does not show it elsewhere.
 */
export function OrderContextCard({
  context,
  refundedCad,
  status,
}: {
  context: OrderContext;
  refundedCad?: number | null;
  status?: OrderStatus;
}) {
  useLocale();
  const proof = context.proof;
  const meta = status ? orderStatusMeta(status) : null;
  const methods: Record<string, string> = {
    pin: t('disputes.detail.context.proofMethod.pin'),
    photo: t('disputes.detail.context.proofMethod.photo'),
    signature: t('disputes.detail.context.proofMethod.signature'),
  };
  return (
    <Card className="flex flex-col gap-5 p-5" as="section">
      <div>
        <div className="mb-3 flex items-center justify-between gap-3">
          <Text variant="subtitle">{t('disputes.detail.context.title')}</Text>
          {meta && <StatusBadge label={meta.label} tone={meta.tone} />}
        </div>
        <ul className="flex flex-col gap-1.5">
          {context.items.map((item, index) => (
            <li key={`${item.name}-${index}`} className="flex items-baseline justify-between gap-3">
              <Text variant="body">
                {item.qty} × {item.name}
              </Text>
              <Text variant="body" className="tabular">
                {formatCad(item.qty * item.unitPriceCad)}
              </Text>
            </li>
          ))}
        </ul>
        <div className="mt-3 flex flex-col gap-1 border-t border-border pt-3">
          <Line label={t('disputes.detail.context.subtotal')} value={formatCad(context.subtotalCad)} />
          <Line label={t('disputes.detail.context.delivery')} value={formatCad(context.deliveryFeeCad)} />
          <Line label={t('disputes.detail.context.total')} value={formatCad(context.totalCad)} strong />
          {refundedCad !== null && refundedCad !== undefined && (
            <Text variant="caption" className="mt-1 text-destructive">
              {t('disputes.detail.context.alreadyRefunded', { amount: formatCad(refundedCad) })}
            </Text>
          )}
        </div>
      </div>

      <div>
        <Text variant="label" className="mb-1.5">
          {t('disputes.detail.context.courier')}
        </Text>
        {context.courier ? (
          <Link href={`/couriers/${context.courier.id}`} className="font-sans text-[0.875rem] text-primary hover:underline">
            {context.courier.fullName}
          </Link>
        ) : (
          <Text variant="body" tone="muted">
            {t('disputes.detail.context.noCourier')}
          </Text>
        )}
        {context.deliveredAt && (
          <Text variant="caption" tone="muted" className="mt-0.5">
            {t('disputes.detail.context.deliveredAt', { date: formatDateTime(context.deliveredAt) })}
          </Text>
        )}
      </div>

      <div>
        <Text variant="label" className="mb-1.5">
          {t('disputes.detail.context.proof')}
        </Text>
        {proof ? (
          <>
            <Text variant="body">
              {methods[proof.method] ?? proof.method} · {formatDateTime(proof.at)}
            </Text>
            {proof.note && (
              <Text variant="caption" tone="muted" className="mt-0.5">
                {proof.note}
              </Text>
            )}
            {proof.imageUrl && (
              <a href={proof.imageUrl} target="_blank" rel="noreferrer" title={t('disputes.detail.context.proofOpen')} className="mt-2 block w-fit">
                {/* A signed, short-lived link from private Storage: nothing for an image optimiser to cache. */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={proof.imageUrl} alt={t('disputes.detail.context.proof')} className="h-28 w-28 rounded-lg border border-border bg-white object-cover" />
              </a>
            )}
          </>
        ) : (
          <Text variant="body" tone="muted">
            {t('disputes.detail.context.noProof')}
          </Text>
        )}
      </div>

      <div>
        <Text variant="label" className="mb-1.5">
          {t('disputes.detail.context.review')}
        </Text>
        {context.review ? (
          <>
            <Stars label={t('disputes.detail.context.reviewShop')} value={context.review.vendorRating} />
            {context.review.courierRating !== null && <Stars label={t('disputes.detail.context.reviewCourier')} value={context.review.courierRating} />}
            {context.review.comment && (
              <Text variant="caption" tone="muted" className="mt-1">
                « {context.review.comment} »
              </Text>
            )}
          </>
        ) : (
          <Text variant="body" tone="muted">
            {t('disputes.detail.context.noReview')}
          </Text>
        )}
      </div>
    </Card>
  );
}

function Line({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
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

function Stars({ label, value }: { label: string; value: number }) {
  useLocale();
  return (
    <div className="flex items-center justify-between gap-3" title={t('disputes.detail.context.stars', { count: value })}>
      <Text variant="body">{label}</Text>
      <span className="flex items-center gap-0.5" aria-label={t('disputes.detail.context.stars', { count: value })}>
        {[1, 2, 3, 4, 5].map((n) => (
          <Star key={n} size={14} className={n <= value ? 'fill-mustard-500 text-mustard-500' : 'text-border-strong'} />
        ))}
      </span>
    </div>
  );
}
