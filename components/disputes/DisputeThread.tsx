import { Image } from 'expo-image';
import { CircleHelp, ImageOff, Scale } from 'lucide-react-native';
import { useState } from 'react';
import { Modal, Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Text } from '@/components/ui';
import type { DisputeAttachment, DisputeMessage, OrderDispute } from '@/data/types';
import { useThemeColors } from '@/hooks/useColorScheme';
import { disputeMessagesOf, isDisputeSettled } from '@/lib/disputes';
import { formatCad, formatDate, formatTime } from '@/lib/format';
import type { MessageKey } from '@/lib/i18n';
import { useT } from '@/lib/i18n/useT';

export interface DisputeThreadProps {
  dispute: OrderDispute;
  /** Whose screen this is: their own messages read « Vous », and a question for them stands out. */
  viewer: 'customer' | 'merchant';
}

const THUMB = 72;

/**
 * A dispute's thread, as either side of it reads it: every message in order,
 * with its photos, a question from Sougouba marked as one, and the decision —
 * what was decided, why, and what was refunded — as the last thing in it.
 *
 * One component for the shopper and the shop, because it is one thread: each
 * side reads what the other wrote, as they always did. Only the labels change
 * with who is looking.
 */
export function DisputeThread({ dispute, viewer }: DisputeThreadProps) {
  const t = useT();
  const [viewing, setViewing] = useState<string | null>(null);
  const messages = disputeMessagesOf(dispute);
  const settled = isDisputeSettled(dispute);
  // A decision made before the thread existed has no message of its own.
  const decisionInThread = messages.some((m) => m.kind === 'decision');

  return (
    <View className="gap-2.5">
      {messages.map((message) =>
        message.kind === 'decision' ? (
          <Decision key={message.id} dispute={dispute} explanation={message.body} at={message.createdAt} />
        ) : (
          <Bubble key={message.id} message={message} viewer={viewer} onView={setViewing} />
        )
      )}
      {settled && !decisionInThread ? (
        <Decision dispute={dispute} explanation={dispute.resolution ?? ''} at={dispute.resolvedAt ?? null} />
      ) : null}

      <DisputePhotoViewer uri={viewing} onClose={() => setViewing(null)} label={t('domain.disputeThread.viewPhoto')} />
    </View>
  );
}

function authorKey(message: DisputeMessage, viewer: 'customer' | 'merchant'): MessageKey {
  if (message.author === 'admin') {
    if (message.kind !== 'request') return 'domain.disputeThread.platform';
    if (message.addressedTo === viewer) return 'domain.disputeThread.questionForYou';
    return message.addressedTo === 'merchant'
      ? 'domain.disputeThread.questionForShop'
      : 'domain.disputeThread.questionForCustomer';
  }
  if (message.author === viewer) return 'domain.disputeThread.you';
  return message.author === 'merchant' ? 'domain.disputeThread.shop' : 'domain.disputeThread.customer';
}

function Bubble({
  message,
  viewer,
  onView,
}: {
  message: DisputeMessage;
  viewer: 'customer' | 'merchant';
  onView: (uri: string) => void;
}) {
  const t = useT();
  const colors = useThemeColors();
  const mine = message.author === viewer;
  const question = message.kind === 'request';
  const forMe = question && message.addressedTo === viewer;

  return (
    <View
      className={`rounded-2xl p-3 gap-1.5 ${
        forMe ? 'border-[1.5px] border-primary bg-primary/10' : question ? 'bg-primary/5' : mine ? 'bg-muted' : 'bg-card border border-border'
      }`}
    >
      <View className="flex-row items-center gap-1.5">
        {question ? <CircleHelp size={13} color={colors.primary} strokeWidth={2.2} /> : null}
        <Text variant="label" tone={question ? 'primary' : 'muted'} className="flex-1 text-[10px]">
          {t(authorKey(message, viewer))}
        </Text>
        <Text variant="caption" tone="muted" className="text-[11px]">
          {formatDate(message.createdAt)} · {formatTime(message.createdAt)}
        </Text>
      </View>
      {message.body ? (
        <Text variant="caption" className="text-[13px] leading-[19px]">
          {message.body}
        </Text>
      ) : null}
      {message.attachments.length > 0 ? (
        <View className="flex-row flex-wrap gap-2 pt-0.5">
          {message.attachments.map((photo) => (
            <DisputePhotoThumb key={photo.path} photo={photo} onView={onView} />
          ))}
        </View>
      ) : null}
    </View>
  );
}

/** One photo of a thread: a tile that opens it — or, with no link, a tile that says a photo is there. Also a shop report's (`ShopIssueCard`). */
export function DisputePhotoThumb({ photo, onView }: { photo: DisputeAttachment; onView: (uri: string) => void }) {
  const t = useT();
  const colors = useThemeColors();
  const url = photo.url;
  // No link: the photo was sent and cannot be shown right now — said, not hidden.
  if (!url) {
    return (
      <View
        accessibilityLabel={t('domain.disputeThread.photoUnavailable')}
        className="rounded-xl items-center justify-center bg-muted"
        style={{ width: THUMB, height: THUMB }}
      >
        <ImageOff size={18} color={colors.mutedForeground} strokeWidth={1.8} />
      </View>
    );
  }
  return (
    <Pressable accessibilityRole="imagebutton" accessibilityLabel={t('domain.disputeThread.viewPhoto')} onPress={() => onView(url)}>
      <Image
        source={{ uri: url }}
        style={{ width: THUMB, height: THUMB, borderRadius: 12, backgroundColor: colors.muted }}
        contentFit="cover"
        transition={120}
      />
    </Pressable>
  );
}

/** What Sougouba decided, why, and what came back with it. The same card for both sides. */
function Decision({ dispute, explanation, at }: { dispute: OrderDispute; explanation: string; at: string | null }) {
  const t = useT();
  const colors = useThemeColors();
  const accepted = dispute.status === 'resolved';
  const refund = dispute.refundAmountCad ?? null;

  return (
    <View className={`rounded-2xl p-3.5 gap-2 border-[1.5px] ${accepted ? 'border-primary/40 bg-primary/5' : 'border-border bg-muted'}`}>
      <View className="flex-row items-center gap-2">
        <Scale size={15} color={accepted ? colors.primary : colors.mutedForeground} strokeWidth={2.1} />
        <Text variant="label" tone={accepted ? 'primary' : 'muted'} className="flex-1 text-[10px]">
          {t('domain.disputeThread.decisionTitle')}
        </Text>
        {at ? (
          <Text variant="caption" tone="muted" className="text-[11px]">
            {formatDate(at)}
          </Text>
        ) : null}
      </View>
      <Text variant="caption" weight="bold" className="text-[14px]">
        {accepted ? t('domain.disputeThread.decisionResolved') : t('domain.disputeThread.decisionRejected')}
        {accepted
          ? ` · ${refund ? t('domain.disputeThread.refund', { amount: formatCad(refund) }) : t('domain.disputeThread.noRefund')}`
          : ''}
      </Text>
      <Text variant="caption" tone={explanation ? 'default' : 'muted'} className="text-[13px] leading-[19px]">
        {explanation || t('domain.disputeThread.noExplanation')}
      </Text>
    </View>
  );
}

/** One photo, as large as the screen allows. A tap anywhere closes it. */
export function DisputePhotoViewer({ uri, onClose, label }: { uri: string | null; onClose: () => void; label: string }) {
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={uri !== null} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        onPress={onClose}
        className="flex-1 items-center justify-center"
        style={{ backgroundColor: 'rgba(0, 0, 0, 0.92)', paddingTop: insets.top, paddingBottom: insets.bottom }}
      >
        {uri ? <Image source={{ uri }} style={{ width: '100%', height: '100%' }} contentFit="contain" /> : null}
      </Pressable>
    </Modal>
  );
}
