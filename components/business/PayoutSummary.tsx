import { View } from 'react-native';

import { Text } from '@/components/ui';
import { useT } from '@/lib/i18n/useT';
import { formatCad, formatPercent } from '@/lib/format';
import { usePlatformPlan } from '@/data/queries';

export interface PayoutSummaryProps {
  /** Goods sold over the selected range, at full price. */
  goodsCad: number;
  /** The shop's own promo codes — it funds them. */
  couponsCad: number;
  commissionCad: number;
  /** TPS and TVQ on the goods, paid to the shop for it to remit. */
  taxesCad: number;
  /** The shop's part of refunds given after delivery. */
  refundsCad: number;
  /** What the shop is paid: the lines above, added up as the payouts add them. */
  payoutCad: number;
  /** "7 jours", "30 jours" — the window these figures cover. */
  rangeLabel: string;
}

/**
 * What the merchant actually takes home.
 *
 * "Recettes" answers how much was sold; it does not answer how much arrives,
 * and with a 12 % commission the gap is not small. Stated as a deduction —
 * sales, minus the cut, equals net — because a merchant checking a payout reads
 * it as arithmetic, and three unrelated figures would leave them doing the
 * subtraction themselves.
 *
 * It adds up the way the payouts do (`api/src/orders/split.ts`), so the total
 * is the money that arrives: the promo codes the shop offered come off, and the
 * TPS and TVQ are added — they are paid to the shop, which remits them. Left
 * out, the card announced 71 $ less than a week's payout.
 *
 * The monthly subscription is named but deliberately not folded into the total:
 * it is a flat monthly charge, so pro-rating it across a 7-day window would
 * invent a number that appears on no invoice.
 */
export function PayoutSummary({ goodsCad, couponsCad, commissionCad, taxesCad, refundsCad, payoutCad, rangeLabel }: PayoutSummaryProps) {
  const t = useT();
  const plan = usePlatformPlan();
  return (
    <View className="rounded-[20px] bg-card p-4 gap-3">
      <Text variant="label" tone="muted" className="text-[10px]">
        {t('business.payout.title', { range: rangeLabel })}
      </Text>

      <View className="gap-2.5">
        <Row label={t('business.payout.sales')} value={formatCad(goodsCad)} />
        {couponsCad > 0 ? <Row label={t('business.payout.coupons')} value={`− ${formatCad(couponsCad)}`} minor /> : null}
        <Row
          label={t('business.payout.commission', { rate: formatPercent(plan.commissionRate) })}
          value={`− ${formatCad(commissionCad)}`}
          minor
        />
        <Row label={t('business.payout.taxes')} value={`+ ${formatCad(taxesCad)}`} minor />
        {refundsCad > 0 ? <Row label={t('business.payout.refunds')} value={`− ${formatCad(refundsCad)}`} minor /> : null}
        <View className="h-px bg-border mt-0.5" />
        <Row label={t('business.payout.share')} value={formatCad(payoutCad)} emphasis />
      </View>

      <View className="gap-1">
        <Text variant="caption" tone="muted" className="text-[12px] leading-[18px]">
          {t('business.payout.taxesNote')}
        </Text>
        <Text variant="caption" tone="muted" className="text-[12px] leading-[18px]">
          {t('business.payout.subscriptionNote', { amount: formatCad(plan.monthlySubscriptionCad) })}
        </Text>
      </View>
    </View>
  );
}

/** One line of a money breakdown — shared with `ShopShareCard`, so an order reads like the period. */
export function PayoutRow(props: { label: string; value: string; minor?: boolean; emphasis?: boolean }) {
  return <Row {...props} />;
}

function Row({
  label,
  value,
  minor = false,
  emphasis = false,
}: {
  label: string;
  value: string;
  minor?: boolean;
  emphasis?: boolean;
}) {
  const t = useT();
  return (
    <View
      accessible
      accessibilityLabel={t('common.ui.labelledValue', { label, value })}
      className="flex-row items-baseline justify-between gap-3"
    >
      <Text
        variant="caption"
        tone={emphasis ? 'default' : 'muted'}
        weight={emphasis ? 'bold' : 'regular'}
        className={minor ? 'text-[13px] flex-1' : 'flex-1'}
      >
        {label}
      </Text>
      {emphasis ? (
        <Text variant="title" weight="bold" className="text-[20px]" style={tabular}>
          {value}
        </Text>
      ) : (
        <Text
          variant="caption"
          weight={minor ? 'regular' : 'semibold'}
          tone={minor ? 'muted' : 'default'}
          className={minor ? 'text-[13px]' : undefined}
          style={tabular}
        >
          {value}
        </Text>
      )}
    </View>
  );
}

/** Matches `components/ui/PriceSummary.tsx`: a right-aligned money column must not wobble. */
const tabular = { fontVariant: ['tabular-nums' as const] };
