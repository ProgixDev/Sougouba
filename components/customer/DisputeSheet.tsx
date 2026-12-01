import { MessageSquareWarning } from 'lucide-react-native';
import { MotiView } from 'moti';
import { useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { DisputePhotoPicker } from '@/components/disputes';
import { Button, Chip, Input, Text } from '@/components/ui';
import { ApiError } from '@/data/http';
import type { DisputeReason } from '@/data/types';
import { useThemeColors } from '@/hooks/useColorScheme';
import type { PickedImage } from '@/hooks/useImagePicker';
import { disputeReasonKey, disputeReasons } from '@/lib/disputes';
import { useT } from '@/lib/i18n/useT';

export interface DisputeSheetProps {
  visible: boolean;
  onClose: () => void;
  /** Uploads the photos, then opens the dispute. Throws to keep the sheet open on what was typed. */
  onSubmit: (reason: DisputeReason, message: string, photos: PickedImage[]) => Promise<void>;
}

const MIN_MESSAGE = 10;

/**
 * Reporting a problem on a finished order.
 *
 * A reason *and* a description, because neither alone is enough: the category is
 * what a back-office can sort a queue by, and the sentence is the only thing
 * that tells a merchant which of the eleven items was missing.
 *
 * The submit button stays disabled until both are given rather than validating
 * after the fact — the shopper is already annoyed, and an error message telling
 * them to write more is a worse moment than a button that visibly waits.
 *
 * Photos are offered, not required: a late order has nothing to photograph,
 * and a bruised mango is settled by the picture of it.
 */
export function DisputeSheet({ visible, onClose, onSubmit }: DisputeSheetProps) {
  const t = useT();
  const insets = useSafeAreaInsets();
  const colors = useThemeColors();
  const [reason, setReason] = useState<DisputeReason | null>(null);
  const [message, setMessage] = useState('');
  const [photos, setPhotos] = useState<PickedImage[]>([]);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const ready = reason !== null && message.trim().length >= MIN_MESSAGE;

  function reset() {
    setReason(null);
    setMessage('');
    setPhotos([]);
    setError(null);
  }

  function dismiss() {
    if (sending) return;
    reset();
    onClose();
  }

  async function submit() {
    if (!ready || !reason) return;
    setSending(true);
    setError(null);
    try {
      await onSubmit(reason, message.trim(), photos);
      reset();
    } catch (e) {
      // Kept open on what was typed: a photo that failed to upload should cost
      // a second tap, not the whole description.
      setError(e instanceof ApiError && e.isClientError && e.message ? e.message : t('customer.dispute.failed'));
    } finally {
      setSending(false);
    }
  }

  return (
    <Modal visible={visible} transparent animationType="none" onRequestClose={dismiss}>
      <View className="flex-1 justify-end">
        <MotiView
          from={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ type: 'timing', duration: 180 }}
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            backgroundColor: 'rgba(10, 32, 24, 0.45)',
          }}
        >
          <Pressable className="flex-1" accessibilityLabel={t('common.ui.close', { label: '' })} onPress={dismiss} />
        </MotiView>

        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <MotiView
            from={{ translateY: 400 }}
            animate={{ translateY: 0 }}
            transition={{ type: 'spring', damping: 20, stiffness: 190, mass: 0.9 }}
            className="rounded-t-[28px] bg-card"
          >
            <View className="items-center pt-3 pb-1">
              <View className="h-1 w-10 rounded-full bg-border" />
            </View>

            <ScrollView
              keyboardShouldPersistTaps="handled"
              contentContainerClassName="px-5 pt-3 gap-4"
              style={{ maxHeight: 460 }}
            >
              <View className="flex-row items-center gap-3">
                <View className="w-11 h-11 items-center justify-center rounded-full bg-destructive/10">
                  <MessageSquareWarning size={21} color={colors.destructive} strokeWidth={2} />
                </View>
                <View className="flex-1 gap-0.5">
                  <Text variant="subtitle" weight="bold" className="text-[19px]">
                    {t('customer.dispute.title')}
                  </Text>
                  <Text variant="caption" tone="muted" className="text-[13px]">
                    {t('customer.dispute.note')}
                  </Text>
                </View>
              </View>

              <View className="gap-2.5">
                <Text variant="label" tone="muted">
                  {t('customer.dispute.whatHappened')}
                </Text>
                <View className="flex-row flex-wrap gap-2">
                  {disputeReasons.map((option) => (
                    <Chip
                      key={option}
                      label={t(disputeReasonKey(option))}
                      selected={reason === option}
                      onPress={() => setReason(option)}
                    />
                  ))}
                </View>
              </View>

              <Input
                label={t('customer.dispute.describe')}
                value={message}
                onChangeText={setMessage}
                multiline
                numberOfLines={4}
                autoCapitalize="sentences"
                helperText={t('customer.dispute.describeHint')}
              />

              <View className="gap-2.5 pb-1">
                <Text variant="label" tone="muted">
                  {t('customer.dispute.photos')}
                </Text>
                <DisputePhotoPicker photos={photos} onChange={setPhotos} disabled={sending} />
                <Text variant="caption" tone="muted" className="text-[12px]">
                  {t('customer.dispute.photosHint')}
                </Text>
              </View>

              {error ? (
                <Text variant="caption" tone="destructive" className="text-[13px]">
                  {error}
                </Text>
              ) : null}
            </ScrollView>

            <View className="px-5 pt-4 gap-2" style={{ paddingBottom: insets.bottom + 12 }}>
              <Button
                label={t('customer.dispute.submit')}
                variant="primary"
                size="lg"
                fullWidth
                disabled={!ready}
                loading={sending}
                onPress={submit}
              />
              <Button label={t('common.cancel')} variant="ghost" size="lg" fullWidth onPress={dismiss} />
            </View>
          </MotiView>
        </KeyboardAvoidingView>
      </View>
    </Modal>
  );
}
