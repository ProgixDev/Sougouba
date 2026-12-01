'use client';
import { Text } from '@/components/ui/Text';
import { Avatar } from '@/components/insights/Insights';
import { cn } from '@/lib/cn';
import { formatDateTime } from '@/lib/format';
import { t, useLocale } from '@/lib/i18n';
import type { AdminCourierIssue, CourierIssueMessage } from '@/lib/types';

/**
 * The conversation on an incident, as the server sends it — or, from a server
 * older than the conversation (0085), the one end it always had: what the
 * courier wrote.
 */
export function courierIssueThreadOf(issue: Pick<AdminCourierIssue, 'message' | 'at'> & { messages?: CourierIssueMessage[] }): CourierIssueMessage[] {
  if (issue.messages?.length) return issue.messages;
  return [{ id: 'report', author: 'courier', body: issue.message, at: issue.at }];
}

/** A line nobody typed, said in the reader's language rather than as it is stored. */
function said(kind: NonNullable<CourierIssueMessage['kind']>): string {
  if (kind === 'absent_wait') return t('courierIssues.auto.absentWait');
  if (kind === 'left_at_door') return t('courierIssues.auto.leftAtDoor');
  return t('courierIssues.auto.handedOver');
}

/**
 * A courier's incident as a conversation: what the courier first reported,
 * everything they and Sougouba wrote after it, and — once it is closed — how
 * it was closed: an administrator's answer, or the delivery itself, when the
 * incident was a customer who did not answer the door.
 */
export function CourierIssueThread({ messages, courierName }: { messages: CourierIssueMessage[]; courierName: string }) {
  useLocale();
  return (
    <ol className="flex flex-col gap-3" data-courier-issue-thread>
      {messages.map((message) => {
        const fromCourier = message.author === 'courier';
        // Closed by the delivery, not by anyone: the order left at the door, or handed to a customer who turned up.
        const byDelivery = message.closing && (message.kind === 'left_at_door' || message.kind === 'handed_over');
        return (
          <li key={message.id} className="flex items-start gap-3" data-author={message.author} data-kind={message.kind}>
            {fromCourier ? (
              <Avatar name={courierName} size={36} />
            ) : (
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-forest-500 to-forest-700 font-display text-[0.875rem] font-semibold text-white">
                S
              </div>
            )}
            <div className={cn('min-w-0 flex-1 rounded-2xl rounded-tl-md px-4 py-3', fromCourier ? 'bg-muted' : 'bg-forest-50 dark:bg-forest-950')}>
              <div className="mb-1 flex flex-wrap items-baseline justify-between gap-x-3">
                <Text variant="body" className="font-semibold">
                  {/* i18n-ignore: the platform's name, the same in both languages. */}
                  {fromCourier ? courierName : byDelivery ? t('courierIssues.detail.closedByDelivery') : message.closing ? t('courierIssues.detail.answer') : 'Sougouba'}
                </Text>
                <Text variant="caption" tone="muted">
                  {message.closing ? t('courierIssues.detail.resolvedOn', { date: formatDateTime(message.at) }) : formatDateTime(message.at)}
                </Text>
              </div>
              {/* Line breaks are the writer's: a message typed in three lines reads in three. */}
              <Text variant="body" className="whitespace-pre-line [overflow-wrap:anywhere]" data-message-body>
                {message.kind ? said(message.kind) : message.body}
              </Text>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
