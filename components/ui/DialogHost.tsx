import * as Haptics from 'expo-haptics';
import { CircleAlert, Info, TriangleAlert, type LucideIcon } from 'lucide-react-native';
import { MotiView } from 'moti';
import { useEffect } from 'react';
import { AccessibilityInfo, Keyboard, Modal, Platform, Pressable, View } from 'react-native';
import { FullWindowOverlay } from 'react-native-screens';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useThemeColors } from '@/hooks/useColorScheme';
import { useDialogStore, type DialogEntry, type DialogRequest, type DialogTone } from '@/lib/dialog';
import { useT } from '@/lib/i18n/useT';

import { Button } from './Button';
import { Text } from './Text';

/** The app's scrim: its darkest green, not black — the same as every sheet's. */
const SCRIM = 'rgba(10, 32, 24, 0.45)';

type CardRequest = Exclude<DialogRequest, { kind: 'choice' }>;
type ChoiceRequest = Extract<DialogRequest, { kind: 'choice' }>;

const toneIcon: Record<DialogTone, LucideIcon> = {
  neutral: Info,
  warning: CircleAlert,
  danger: TriangleAlert,
};

const toneBadge: Record<DialogTone, string> = {
  neutral: 'bg-primary/10',
  warning: 'bg-secondary/10',
  danger: 'bg-destructive/10',
};

/**
 * Draws what `dialog` (lib/dialog.ts) is asked for. Mounted once, at the root.
 *
 * ⚠️ On iOS a dialog is often asked for from inside a sheet that is itself a
 * native modal — a photo for a dispute, a document in the shop sign-up — and a
 * second `Modal` from the root cannot be presented over it: UIKit refuses to
 * present from a controller that is already presenting, and the dialog never
 * shows. `FullWindowOverlay` draws in the window itself, above every modal. On
 * Android a `Modal` is a window of its own and stacks over the others.
 */
export function DialogHost() {
  const entry = useDialogStore((s) => s.queue[0]);
  const close = useDialogStore((s) => s.close);

  // A dialog asked for while typing — "add a photo" under a dispute's text box —
  // would open under the keyboard, which sits above every window of the app.
  const entryId = entry?.id;
  useEffect(() => {
    if (entryId !== undefined) Keyboard.dismiss();
  }, [entryId]);

  if (!entry) return null;
  const { request } = entry;

  // Back on Android, and a tap on the scrim: the way out, never the action.
  const dismiss = () => {
    if (entry.busy) return;
    if (request.kind === 'notice') close(entry.id, request.onClose);
    else if (request.kind === 'confirm') close(entry.id, request.onCancel);
    else close(entry.id);
  };

  const content =
    request.kind === 'choice' ? (
      <ChoiceSheet key={entry.id} entry={entry} request={request} onDismiss={dismiss} />
    ) : (
      <AlertCard key={entry.id} entry={entry} request={request} onDismiss={dismiss} />
    );

  if (Platform.OS === 'ios') {
    return <FullWindowOverlay unstable_accessibilityContainerViewIsModal>{content}</FullWindowOverlay>;
  }
  return (
    <Modal visible transparent animationType="none" statusBarTranslucent navigationBarTranslucent onRequestClose={dismiss}>
      {content}
    </Modal>
  );
}

function Scrim({ leaving, onPress, label }: { leaving: boolean; onPress: () => void; label: string }) {
  return (
    <MotiView
      from={{ opacity: 0 }}
      animate={{ opacity: leaving ? 0 : 1 }}
      transition={{ type: 'timing', duration: leaving ? 150 : 180 }}
      style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: SCRIM }}
    >
      <Pressable className="flex-1" accessibilityRole="button" accessibilityLabel={label} onPress={onPress} />
    </MotiView>
  );
}

function isPromise(value: unknown): value is Promise<unknown> {
  return typeof (value as Promise<unknown> | undefined)?.then === 'function';
}

/** Read out once when a dialog appears, as the system's are. */
function useAnnounce(entry: DialogEntry) {
  const { title, message } = entry.request;
  useEffect(() => {
    AccessibilityInfo.announceForAccessibility(message ? `${title}. ${message}` : title);
  }, [entry.id, title, message]);
}

/** `notice` and `confirm`: a card in the middle of the screen. */
function AlertCard({ entry, request, onDismiss }: { entry: DialogEntry; request: CardRequest; onDismiss: () => void }) {
  const t = useT();
  const colors = useThemeColors();
  const close = useDialogStore((s) => s.close);
  const setBusy = useDialogStore((s) => s.setBusy);
  const { busy, leaving } = entry;

  const destructive = request.kind === 'confirm' && Boolean(request.destructive);
  const tone: DialogTone = request.tone ?? (destructive ? 'danger' : 'neutral');
  const Icon = request.icon ?? toneIcon[tone];
  const tint = tone === 'danger' ? colors.destructive : tone === 'warning' ? colors.secondary : colors.primary;

  useAnnounce(entry);
  useEffect(() => {
    // A dialog about something going wrong, or about to, is felt as well as read.
    if (tone !== 'neutral') Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
  }, [entry.id, tone]);

  function confirm() {
    if (request.kind !== 'confirm' || busy || leaving) return;
    const result = request.onConfirm();
    if (!isPromise(result)) {
      close(entry.id);
      return;
    }
    setBusy(entry.id, true);
    // A failure is the caller's to report: the dialog only stops spinning, and
    // the rejection goes on unhandled, as it did from `Alert.alert`.
    const done = () => close(entry.id);
    result.then(done, (error: unknown) => {
      done();
      throw error;
    });
  }

  return (
    <View className="flex-1 items-center justify-center px-7">
      <Scrim leaving={leaving} onPress={onDismiss} label={t('common.ui.close', { label: request.title })} />
      <MotiView
        from={{ opacity: 0, scale: 0.94, translateY: 8 }}
        animate={{ opacity: leaving ? 0 : 1, scale: leaving ? 0.96 : 1, translateY: 0 }}
        transition={{ type: 'timing', duration: leaving ? 150 : 220 }}
        accessibilityViewIsModal
        className="w-full max-w-[400px] rounded-[28px] bg-card p-6 gap-4"
      >
        <View className={`w-14 h-14 items-center justify-center rounded-full ${toneBadge[tone]}`}>
          <Icon size={26} color={tint} strokeWidth={1.9} />
        </View>

        <View className="gap-2">
          <Text variant="subtitle" weight="bold" accessibilityRole="header" className="text-[20px] leading-[26px]">
            {request.title}
          </Text>
          {request.message ? (
            <Text variant="body" tone="muted" className="text-[15px] leading-[22px]">
              {request.message}
            </Text>
          ) : null}
        </View>

        <View className="gap-2 mt-1">
          {request.kind === 'confirm' ? (
            <>
              <Button
                label={request.confirmLabel}
                variant={destructive ? 'destructive' : 'primary'}
                size="lg"
                fullWidth
                loading={busy}
                onPress={confirm}
              />
              <Button
                label={request.cancelLabel ?? t('common.cancel')}
                variant="ghost"
                size="lg"
                fullWidth
                disabled={busy}
                onPress={onDismiss}
              />
            </>
          ) : (
            <Button label={request.actionLabel ?? t('common.ok')} variant="primary" size="lg" fullWidth onPress={onDismiss} />
          )}
        </View>
      </MotiView>
    </View>
  );
}

/** `choose`: a sheet from the bottom, one row per way. */
function ChoiceSheet({
  entry,
  request,
  onDismiss,
}: {
  entry: DialogEntry;
  request: ChoiceRequest;
  onDismiss: () => void;
}) {
  const t = useT();
  const colors = useThemeColors();
  const insets = useSafeAreaInsets();
  const close = useDialogStore((s) => s.close);
  const { leaving } = entry;

  useAnnounce(entry);

  return (
    <View className="flex-1 justify-end">
      <Scrim leaving={leaving} onPress={onDismiss} label={t('common.ui.close', { label: request.title })} />
      <MotiView
        from={{ translateY: 420 }}
        animate={{ translateY: leaving ? 420 : 0 }}
        transition={
          leaving ? { type: 'timing', duration: 170 } : { type: 'spring', damping: 20, stiffness: 190, mass: 0.9 }
        }
        accessibilityViewIsModal
        className="rounded-t-[28px] bg-card"
        style={{ paddingBottom: insets.bottom + 12 }}
      >
        <View className="items-center pt-3 pb-1">
          <View className="h-1 w-10 rounded-full bg-border" />
        </View>

        <View className="px-5 pt-3 gap-4">
          <View className="gap-1">
            <Text variant="subtitle" weight="bold" accessibilityRole="header" className="text-[19px]">
              {request.title}
            </Text>
            {request.message ? (
              <Text variant="caption" tone="muted" className="text-[13px] leading-[19px]">
                {request.message}
              </Text>
            ) : null}
          </View>

          <View className="rounded-2xl bg-background overflow-hidden">
            {request.options.map((option, index) => (
              <ChoiceRow
                key={option.label}
                label={option.label}
                icon={option.icon}
                tint={colors.primary}
                divided={index > 0}
                onPress={() => close(entry.id, option.onPress)}
              />
            ))}
          </View>

          <Button label={request.cancelLabel ?? t('common.cancel')} variant="ghost" size="lg" fullWidth onPress={onDismiss} />
        </View>
      </MotiView>
    </View>
  );
}

function ChoiceRow({
  label,
  icon: Icon,
  tint,
  divided,
  onPress,
}: {
  label: string;
  icon?: LucideIcon;
  tint: string;
  divided: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => {
        Haptics.selectionAsync().catch(() => {});
        onPress();
      }}
      className={`min-h-[60px] flex-row items-center gap-3.5 px-4 active:bg-muted ${divided ? 'border-t border-border' : ''}`}
    >
      {Icon ? (
        <View className="w-10 h-10 items-center justify-center rounded-xl bg-primary/10">
          <Icon size={20} color={tint} strokeWidth={2} />
        </View>
      ) : null}
      <Text variant="body" weight="semibold" className="flex-1">
        {label}
      </Text>
    </Pressable>
  );
}
