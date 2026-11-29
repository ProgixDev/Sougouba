import { Image } from 'expo-image';
import { ImageOff, ImagePlus, X } from 'lucide-react-native';
import { Pressable, View } from 'react-native';

import { Text } from '@/components/ui';
import { mediaImageType } from '@/data/api/media';
import { useThemeColors } from '@/hooks/useColorScheme';
import { useImagePicker, type PickedImage } from '@/hooks/useImagePicker';
import { MAX_DISPUTE_PHOTOS } from '@/lib/disputes';
import { dialog } from '@/lib/dialog';
import { useT } from '@/lib/i18n/useT';

export interface DisputePhotoPickerProps {
  photos: PickedImage[];
  onChange: (photos: PickedImage[]) => void;
  disabled?: boolean;
}

const TILE = 64;

/**
 * The photos going out with one message of a dispute: what was picked, each
 * with a way to take it back, and a tile to add one more until there are three.
 *
 * Only *picks* — the message uploads them when it is sent, so a message
 * abandoned halfway leaves nothing in Storage. A format the API would refuse is
 * stopped here, at the pick.
 */
export function DisputePhotoPicker({ photos, onChange, disabled }: DisputePhotoPickerProps) {
  const t = useT();
  const colors = useThemeColors();
  const { chooseSource } = useImagePicker();

  function add() {
    chooseSource({
      title: t('common.imagePicker.add'),
      quality: 0.7,
      onPick: (image) => {
        if (!mediaImageType(image)) {
          dialog.notice({
            title: t('common.imagePicker.unsupportedTitle'),
            message: t('common.imagePicker.unsupportedBody'),
            icon: ImageOff,
            tone: 'warning',
          });
          return;
        }
        onChange([...photos, image].slice(0, MAX_DISPUTE_PHOTOS));
      },
    });
  }

  return (
    <View className="flex-row flex-wrap gap-2.5">
      {photos.map((photo, index) => (
        <View key={`${photo.uri}-${index}`} style={{ width: TILE, height: TILE }}>
          <Image
            source={{ uri: photo.uri }}
            style={{ width: TILE, height: TILE, borderRadius: 14, backgroundColor: colors.muted }}
            contentFit="cover"
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('common.imagePicker.remove')}
            disabled={disabled}
            hitSlop={8}
            onPress={() => onChange(photos.filter((_, i) => i !== index))}
            className="absolute -top-1.5 -right-1.5 w-6 h-6 rounded-full items-center justify-center bg-foreground"
          >
            <X size={13} color={colors.background} strokeWidth={2.6} />
          </Pressable>
        </View>
      ))}
      {photos.length < MAX_DISPUTE_PHOTOS ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('common.imagePicker.add')}
          disabled={disabled}
          onPress={add}
          className="rounded-[14px] border-[1.5px] border-dashed items-center justify-center gap-0.5"
          style={{ width: TILE, height: TILE, borderColor: colors.borderStrong, opacity: disabled ? 0.5 : 1 }}
        >
          <ImagePlus size={19} color={colors.primary} strokeWidth={1.9} />
          <Text variant="caption" tone="primary" weight="semibold" className="text-[10px]">
            {t('domain.disputeThread.composer.addPhoto')}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}
