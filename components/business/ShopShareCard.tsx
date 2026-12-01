import { View } from 'react-native';

import { Text } from '@/components/ui';
import type { Order } from '@/data/types';
import { formatCad, formatPercent } from '@/lib/format';
import { useT } from '@/lib/i18n/useT';

import { PayoutRow } from './PayoutSummary';

/**
 * What the shop gets from one order, line by line — the figures the server
 * worked out with the payouts' own rule (`order.shopShare`), so the order and
 * the payout that includes it agree to the cent.
 *
 * The shopper's total is not the shop's: their promo code comes off the shop's
 * part (it funds it), Sougouba's points do not (Sougouba does), the commission
 * is on the goods at full price, and the TPS/TVQ come to the shop to be
 * remitted. Each is a line here, so nothing has to be worked out by hand.
 */
export function ShopShareCard({ order }: { order: Order }) {
  const t = useT();
  const share = order.shopShare;
  if (!share) return null;

  // Cancelled after the courier left with it: the sale stands, and is shown as any other.
  if (order.status === 'cancelled' && !share.saleKept) {
    return (
      <Text variant="caption" tone="muted" className="text-[13px] leading-[19px]">
        {t('business.share.cancelled')}
      </Text>
    );
  }

  return (
    <View className="gap-2.5">
      <PayoutRow label={t('business.share.goods')} value={formatCad(order.subtotalCad)} />
      {share.couponCad > 0 ? (
        <PayoutRow
          label={order.couponCode ? t('business.share.couponNamed', { code: order.couponCode }) : t('business.payout.coupons')}
          value={`− ${formatCad(share.couponCad)}`}
          minor
        />
      ) : null}
      <PayoutRow
        label={
          share.commissionRate !== null
            ? t('business.payout.commission', { rate: formatPercent(share.commissionRate) })
            : t('business.share.commission')
        }
        value={`− ${formatCad(share.commissionCad)}`}
        minor
      />
      <PayoutRow label={t('business.payout.taxes')} value={`+ ${formatCad(share.taxesCad)}`} minor />
      {share.refundWithheldCad > 0 ? (
        <PayoutRow label={t('business.payout.refunds')} value={`− ${formatCad(share.refundWithheldCad)}`} minor />
      ) : null}
      <View className="h-px bg-border mt-0.5" />
      <PayoutRow label={t('business.payout.share')} value={formatCad(share.shareCad)} emphasis />
      {share.saleKept ? (
        <Text variant="caption" tone="muted" className="text-[12px] leading-[18px]">
          {t('business.share.saleKept')}
        </Text>
      ) : null}
      {order.pointsDiscountCad ? (
        <Text variant="caption" tone="muted" className="text-[12px] leading-[18px]">
          {t('business.share.pointsNote', { amount: formatCad(order.pointsDiscountCad) })}
        </Text>
      ) : null}
    </View>
  );
}
