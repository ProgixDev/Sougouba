import { View } from 'react-native';

import { Text } from '@/components/ui';
import type { CourierIssueMessage } from '@/data/types';
import { formatDate, formatTime } from '@/lib/format';
import type { MessageKey } from '@/lib/i18n';
import { useT } from '@/lib/i18n/useT';

/** The lines nobody typed, each said in the app's language rather than as the server stored it. */
const SAID: Record<NonNullable<CourierIssueMessage['kind']>, MessageKey> = {
  absent_wait: 'courier.incident.auto.absentWait',
  left_at_door: 'courier.incident.auto.leftAtDoor',
  handed_over: 'courier.incident.auto.handedOver',
};

/**
 * A courier's incident as a conversation, oldest first: what they reported,
 * what Sougouba and they wrote after it, and how it was closed.
 *
 * The courier's own lines are plain, under « Vous »; Sougouba's are set apart.
 * The last line of a closed incident is an administrator's answer — or, when
 * the incident was a customer who did not answer the door, the delivery that
 * ended it.
 */
export function CourierIssueMessages({ messages }: { messages: CourierIssueMessage[] }) {
  const t = useT();
  return (
    <View className="gap-2.5">
      {messages.map((message) => {
        const mine = message.author === 'courier';
        const byDelivery = message.closing && (message.kind === 'left_at_door' || message.kind === 'handed_over');
        return (
          <View key={message.id} className={mine ? 'gap-1' : 'rounded-2xl bg-muted p-3 gap-1'}>
            <Text variant="label" tone="muted" className="text-[10px]">
              {/* The platform's name is the same in both languages. */}
              {mine
                ? t('courier.incident.you')
                : byDelivery
                  ? t('courier.incident.closedByDelivery')
                  : message.closing
                    ? t('courier.incident.answer')
                    : 'Sougouba'}{' '}
              · {formatDate(message.at)} {formatTime(message.at)}
            </Text>
            <Text variant="caption" className="text-[13px] leading-[19px]">
              {message.kind ? t(SAID[message.kind]) : message.body}
            </Text>
          </View>
        );
      })}
    </View>
  );
}
