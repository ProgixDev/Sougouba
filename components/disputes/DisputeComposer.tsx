import { Send } from 'lucide-react-native';
import { useState } from 'react';
import { View } from 'react-native';

import { Button, Input, Text } from '@/components/ui';
import { ordersApi } from '@/data/api';
import { mediaImageType } from '@/data/api/media';
import { ApiError } from '@/data/http';
import type { ID } from '@/data/types';
import { useThemeColors } from '@/hooks/useColorScheme';
import type { PickedImage } from '@/hooks/useImagePicker';
import { useT } from '@/lib/i18n/useT';

import { DisputePhotoPicker } from './DisputePhotoPicker';

export interface DisputeComposerProps {
  orderId: ID;
  /** Whose side is writing — it decides which route the photos go through. */
  side: 'customer' | 'merchant';
  label: string;
  /** The shopper may answer with a photo alone; the shop always says something. */
  allowPhotoOnly?: boolean;
  /** Sends the message once its photos are in Storage. Throws to keep the draft. */
  onSend: (message: string, attachments: string[]) => Promise<void>;
}

/**
 * Send the photos of a message to Storage, in order, and return their paths.
 * A format the API refuses never got this far (`DisputePhotoPicker`).
 */
export async function uploadDisputePhotos(orderId: ID, side: 'customer' | 'merchant', photos: PickedImage[]): Promise<string[]> {
  const paths: string[] = [];
  for (const photo of photos) {
    const type = mediaImageType(photo);
    if (!type) continue;
    paths.push(await ordersApi.uploadDisputePhoto(orderId, side, photo, type));
  }
  return paths;
}

/**
 * One more message for a dispute's thread: a few words, up to three photos.
 *
 * The photos go up first, then the message that names them — so a message is
 * never in the thread pointing at photos still on the phone. If anything fails
 * the draft stays as it was, words and photos, and says why.
 */
export function DisputeComposer({ orderId, side, label, allowPhotoOnly, onSend }: DisputeComposerProps) {
  const t = useT();
  const colors = useThemeColors();
  const [message, setMessage] = useState('');
  const [photos, setPhotos] = useState<PickedImage[]>([]);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const text = message.trim();
  const ready = text.length > 0 || (Boolean(allowPhotoOnly) && photos.length > 0);

  async function send() {
    if (!ready || sending) return;
    setSending(true);
    setError(null);
    try {
      const attachments = await uploadDisputePhotos(orderId, side, photos);
      await onSend(text, attachments);
      setMessage('');
      setPhotos([]);
    } catch (e) {
      // The server's own sentence when the refusal is ours to fix (« ce litige
      // est clos »); the generic one when something is simply broken.
      setError(e instanceof ApiError && e.isClientError && e.message ? e.message : t('domain.disputeThread.composer.failed'));
    } finally {
      setSending(false);
    }
  }

  return (
    <View className="gap-2.5">
      <Input
        label={label}
        value={message}
        onChangeText={(value) => {
          setMessage(value);
          setError(null);
        }}
        multiline
        autoCapitalize="sentences"
        error={error ?? undefined}
        editable={!sending}
      />
      <DisputePhotoPicker photos={photos} onChange={setPhotos} disabled={sending} />
      <Text variant="caption" tone="muted" className="text-[11px]">
        {t('domain.disputeThread.composer.photosHint')}
      </Text>
      <Button
        label={t('domain.disputeThread.composer.send')}
        variant="primary"
        size="md"
        fullWidth
        disabled={!ready}
        loading={sending}
        icon={<Send size={16} color={colors.primaryForeground} strokeWidth={2.2} />}
        onPress={send}
      />
    </View>
  );
}
