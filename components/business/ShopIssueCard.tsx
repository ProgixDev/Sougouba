import { Flag } from 'lucide-react-native';
import { useState } from 'react';
import { View } from 'react-native';

import { DisputePhotoThumb, DisputePhotoViewer } from '@/components/disputes';
import { Badge, Button, Text } from '@/components/ui';
import type { ShopIssue } from '@/data/types';
import { useThemeColors } from '@/hooks/useColorScheme';
import { canReplyToShopIssue, shopIssueKey, shopIssueThread } from '@/lib/disputes';
import { formatDate, formatTime } from '@/lib/format';
import { useT } from '@/lib/i18n/useT';

/**
 * What the shop reported to Sougouba on this order, and the conversation that
 * followed: what Sougouba asked or answered, what the shop added, and — once
 * the report is closed — the answer it was closed with.
 *
 * The other half of `DisputeCard`: that one is a customer's complaint the shop
 * answers; this one is the shop's own, which the platform answers. Nothing is
 * typed here: `onReply` opens the screen a message is written on, which has
 * the keyboard's room. It is offered while the report is open.
 */
export function ShopIssueCard({ issue, onReply }: { issue: ShopIssue; onReply?: () => void }) {
  const t = useT();
  const colors = useThemeColors();
  const resolved = issue.status === 'resolved';

  return (
    <View className="rounded-[20px] border-[1.5px] border-border bg-card p-4 gap-3.5">
      <View className="flex-row items-center gap-2.5">
        <View className="w-9 h-9 items-center justify-center rounded-full bg-muted">
          <Flag size={17} color={colors.foreground} strokeWidth={2} />
        </View>
        <View className="flex-1 gap-0.5">
          <Text variant="caption" weight="bold">
            {t(shopIssueKey(issue.reason))}
          </Text>
          <Text variant="caption" tone="muted" className="text-[12px]">
            {t('business.orderReport.sentAt', { date: formatDate(issue.at), time: formatTime(issue.at) })}
          </Text>
        </View>
        <Badge
          label={resolved ? t('business.orderReport.resolved') : t('business.orderReport.open')}
          tone={resolved ? 'success' : 'warning'}
          size="sm"
        />
      </View>

      <ShopIssueMessages issue={issue} />

      {resolved ? null : (
        <>
          <Text variant="caption" tone="muted" className="text-[12px] leading-[18px]">
            {issue.awaitingShop ? t('business.orderReport.yourTurn') : t('business.orderReport.waiting')}
          </Text>
          {onReply && canReplyToShopIssue(issue) ? (
            <Button
              label={t('business.orderReport.reply')}
              variant={issue.awaitingShop ? 'primary' : 'outline'}
              fullWidth
              onPress={onReply}
            />
          ) : null}
        </>
      )}
    </View>
  );
}

/**
 * The conversation itself, oldest first, each line with its photos. The shop's
 * own lines are plain, under « Vous »; Sougouba's are set apart, the way its
 * answer always was. A photo opens as large as the screen allows.
 */
export function ShopIssueMessages({ issue }: { issue: ShopIssue }) {
  const t = useT();
  const [viewing, setViewing] = useState<string | null>(null);
  return (
    <View className="gap-2.5">
      {shopIssueThread(issue).map((message) => {
        const fromShop = message.author === 'shop';
        const photos = message.attachments ?? [];
        return (
          <View key={message.id} className={fromShop ? 'gap-1' : 'rounded-2xl bg-muted p-3 gap-1'}>
            <Text variant="label" tone="muted" className="text-[10px]">
              {/* The platform's name is the same in both languages. */}
              {fromShop ? t('business.orderReport.you') : message.closing ? t('business.orderReport.answer') : 'Sougouba'} · {formatDate(message.at)}{' '}
              {formatTime(message.at)}
            </Text>
            {/* A photo may come with no words. */}
            {message.body ? (
              <Text variant="caption" className="text-[13px] leading-[19px]">
                {message.body}
              </Text>
            ) : null}
            {photos.length > 0 ? (
              <View className="flex-row flex-wrap gap-2 pt-0.5">
                {photos.map((photo) => (
                  <DisputePhotoThumb key={photo.path} photo={photo} onView={setViewing} />
                ))}
              </View>
            ) : null}
          </View>
        );
      })}
      <DisputePhotoViewer uri={viewing} onClose={() => setViewing(null)} label={t('domain.disputeThread.viewPhoto')} />
    </View>
  );
}
