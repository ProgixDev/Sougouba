import * as Haptics from 'expo-haptics';
import { useCallback, useState } from 'react';
import { CloudOff, ImageOff } from 'lucide-react-native';

import { authApi, couriersApi } from '@/data/api';
import { mediaImageType } from '@/data/api/media';
import type { ID } from '@/data/types';
import { useImagePicker } from '@/hooks/useImagePicker';
import { dialog } from '@/lib/dialog';
import { useT } from '@/lib/i18n/useT';
import { useSessionStore } from '@/store/useSessionStore';

/**
 * Taking or choosing the courier's portrait, and saving it.
 *
 * A courier had no way to set one: the file has carried a `photoUrl` since the
 * first version, the customer's tracking card draws it, and nothing in the app
 * ever wrote it — every shopper was handed their order by a pair of initials.
 *
 * One photo for the whole account. It is uploaded the way a shopper's profile
 * photo is (`POST /me/avatar-upload`, into the account's own folder), and
 * saving it on the courier file also puts it on the account, so the back
 * office, the courier's own screens and the customer all see the same face.
 *
 * Shared by the Profile tab, where the portrait is, and the first-steps card on
 * the map, which asks for it: both open the picker rather than send the
 * courier looking for it.
 */
export function useCourierPhoto(
  courierId: ID | undefined,
  /** Re-reads the courier file once the photo is saved, so the screen shows it. */
  onSaved: () => Promise<void> | void
): { pick: () => void; saving: boolean } {
  const t = useT();
  const { chooseSource } = useImagePicker();
  const updateUser = useSessionStore((s) => s.updateUser);
  const [saving, setSaving] = useState(false);

  const pick = useCallback(() => {
    if (!courierId || saving) return;
    chooseSource({
      title: t('courier.photo.choose'),
      square: true,
      quality: 0.8,
      onPick: async (image) => {
        const contentType = mediaImageType(image);
        if (!contentType) {
          dialog.notice({
            title: t('common.imagePicker.unsupportedTitle'),
            message: t('common.imagePicker.unsupportedBody'),
            icon: ImageOff,
            tone: 'warning',
          });
          return;
        }
        setSaving(true);
        try {
          const path = await authApi.uploadAvatar(image, contentType);
          await couriersApi.updateCourier(courierId, { photoUrl: path });
          // The account's copy of it, which the rest of the app reads.
          updateUser({ avatarUrl: path });
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
          await onSaved();
        } catch {
          dialog.notice({
            title: t('common.imagePicker.uploadFailedTitle'),
            message: t('common.imagePicker.uploadFailed'),
            icon: CloudOff,
            tone: 'warning',
          });
        } finally {
          setSaving(false);
        }
      },
    });
    // `chooseSource` is rebuilt on every render and holds nothing of its own.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [courierId, saving, onSaved, t, updateUser]);

  return { pick, saving };
}
