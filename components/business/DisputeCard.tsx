import { MessageSquareWarning } from 'lucide-react-native';
import { View } from 'react-native';

import { DisputeComposer, DisputeThread } from '@/components/disputes';
import { Badge, Text } from '@/components/ui';
import type { ID, OrderDispute } from '@/data/types';
import { useThemeColors } from '@/hooks/useColorScheme';
import { disputeReasonKey, isDisputeSettled } from '@/lib/disputes';
import { useT } from '@/lib/i18n/useT';
import { formatDate, formatTime } from '@/lib/format';

export interface DisputeCardProps {
  orderId: ID;
  dispute: OrderDispute;
  /** Sends the shop's message once its photos are in Storage. Throws to keep the draft. */
  onReply: (message: string, attachments: string[]) => Promise<void>;
}

/**
 * The shopper's complaint, on the merchant's copy of the order.
 *
 * Rendered above the order's own details rather than below them: a merchant
 * opening a ticket with a complaint on it is opening it *because* of the
 * complaint, and burying that under the delivery address makes them hunt.
 *
 * The whole thread is here — the shopper's words and photos, the shop's own,
 * Sougouba's questions — and, until Sougouba decides, a place to add to it
 * with photos of the shop's own: the packed bag, the receipt. The merchant can
 * answer and nothing more. Deciding who is right, refunding, or closing the
 * case belongs to the platform back-office (CDC addendum v1.1, §04), so this
 * offers no button that would imply otherwise; when the decision comes, it is
 * the last thing in the thread.
 */
export function DisputeCard({ orderId, dispute, onReply }: DisputeCardProps) {
  const t = useT();
  const colors = useThemeColors();
  const settled = isDisputeSettled(dispute);
  const askedOfShop = dispute.waitingOn === 'merchant';
  // A server older than the thread keeps one answer and would write a second
  // over it: there, the shop writes once.
  const canWrite = !settled && (dispute.messages !== undefined || dispute.status === 'open');

  return (
    <View className="rounded-[20px] border-[1.5px] border-destructive/30 bg-card p-4 gap-3.5">
      <View className="flex-row items-center gap-2.5">
        <View className="w-9 h-9 items-center justify-center rounded-full bg-destructive/10">
          <MessageSquareWarning size={18} color={colors.destructive} strokeWidth={2} />
        </View>
        <View className="flex-1 gap-0.5">
          <Text variant="caption" weight="bold">
            {t(disputeReasonKey(dispute.reason))}
          </Text>
          <Text variant="caption" tone="muted" className="text-[12px]">
            {t('business.dispute.reportedAt', {
              date: formatDate(dispute.openedAt),
              time: formatTime(dispute.openedAt),
            })}
          </Text>
        </View>
        {/* Decided: said as what it is — the shopper's claim, accepted or
            refused — in a quiet tone. Neither is good news or bad news in
            general; the decision card below says what it means here. */}
        <Badge
          label={
            dispute.status === 'resolved'
              ? t('domain.disputeThread.decisionResolved')
              : dispute.status === 'rejected'
                ? t('domain.disputeThread.decisionRejected')
                : dispute.status === 'answered' && !askedOfShop
                  ? t('business.disputeStatus.answered')
                  : t('business.disputeStatus.open')
          }
          tone={settled ? 'neutral' : dispute.status === 'answered' && !askedOfShop ? 'success' : 'warning'}
          size="sm"
        />
      </View>

      <DisputeThread dispute={dispute} viewer="merchant" />

      {!canWrite ? null : (
        <View className="gap-2.5">
          <Text
            variant="caption"
            tone={askedOfShop ? 'primary' : 'muted'}
            weight={askedOfShop ? 'semibold' : 'regular'}
            className="text-[12px] leading-[18px]"
          >
            {askedOfShop
              ? t('domain.disputeThread.waitingOnYou')
              : dispute.status === 'open'
                ? t('domain.disputeThread.answerExpected')
                : t('business.dispute.stillOpen')}
          </Text>
          <DisputeComposer
            orderId={orderId}
            side="merchant"
            label={dispute.status === 'open' ? t('business.dispute.reply') : t('domain.disputeThread.composer.label')}
            onSend={onReply}
          />
        </View>
      )}
    </View>
  );
}
