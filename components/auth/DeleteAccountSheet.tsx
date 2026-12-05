import { Trash2 } from 'lucide-react-native';
import { MotiView } from 'moti';
import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button, Input, Text } from '@/components/ui';
import { useThemeColors } from '@/hooks/useColorScheme';
import { useT } from '@/lib/i18n/useT';

export interface DeleteAccountSheetProps {
  visible: boolean;
  deleting: boolean;
  /** Why the last attempt was refused, in the server's own sentence. */
  error: string | null;
  onClose: () => void;
  onConfirm: () => void;
  /**
   * What this account must do itself before it goes — a subscription bought
   * through Apple or Google, which only its owner can cancel. Null otherwise.
   */
  notice?: string | null;
}

/**
 * Whether what was typed is the confirmation word — any case, stray spaces
 * forgiven. `toUpperCase`, not the locale-aware one: on a phone set to Turkish
 * that turns the `i` of "supprimer" into `İ`, and the word would never match.
 */
export function matchesConfirmWord(typed: string, word: string): boolean {
  return typed.trim().toUpperCase() === word.toUpperCase();
}

/**
 * The last step before an account is deleted: the word has to be typed.
 *
 * It was a two-button alert, and the destructive button sat exactly where a
 * thumb lands after tapping the row that opened it — one slip from an account
 * that cannot be brought back. Typing a word cannot be done by accident, and
 * it is the same for the three roles (`useDeleteAccount` hands every profile
 * screen these props).
 *
 * A refusal stays inside the sheet, in the server's words: the usual one is an
 * order still on its way, and that is something to read, not to dismiss.
 */
export function DeleteAccountSheet({ visible, deleting, error, onClose, onConfirm, notice }: DeleteAccountSheetProps) {
  const t = useT();
  const insets = useSafeAreaInsets();
  const colors = useThemeColors();
  const [typed, setTyped] = useState('');
  const word = t('common.deleteAccount.confirmWord');
  const ready = matchesConfirmWord(typed, word);

  // Reopening never starts with the word already there.
  useEffect(() => {
    if (!visible) setTyped('');
  }, [visible]);

  function dismiss() {
    if (!deleting) onClose();
  }

  return (
    <Modal visible={visible} transparent animationType="none" onRequestClose={dismiss}>
      <View className="flex-1 justify-end">
        <MotiView
          from={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ type: 'timing', duration: 180 }}
          style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(10, 32, 24, 0.45)' }]}
        >
          {/* Tapping the scrim keeps the account — never destructive. */}
          <Pressable className="flex-1" accessibilityLabel={t('common.deleteAccount.keep')} onPress={dismiss} />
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
                  <Trash2 size={21} color={colors.destructive} strokeWidth={2} />
                </View>
                <Text variant="subtitle" weight="bold" className="flex-1 text-[19px]">
                  {t('common.deleteAccount.confirmTitle')}
                </Text>
              </View>

              <Text variant="caption" tone="muted" className="text-[13px] leading-[19px]">
                {t('common.deleteAccount.confirmBody')}
              </Text>
              {notice ? (
                <Text variant="caption" tone="destructive" weight="semibold" className="text-[13px] leading-[19px]">
                  {notice}
                </Text>
              ) : null}

              <View className="gap-2.5">
                <Text variant="caption" weight="semibold" className="text-[13px] leading-[19px]">
                  {t('common.deleteAccount.typePrompt', { word })}
                </Text>
                <Input
                  label={t('common.deleteAccount.typeLabel', { word })}
                  value={typed}
                  onChangeText={setTyped}
                  autoCapitalize="characters"
                  autoCorrect={false}
                  spellCheck={false}
                  autoComplete="off"
                  editable={!deleting}
                  returnKeyType="done"
                />
              </View>

              {error ? (
                <View className="gap-0.5">
                  <Text variant="caption" weight="bold" tone="destructive" className="text-[13px]">
                    {t('common.deleteAccount.failedTitle')}
                  </Text>
                  <Text variant="caption" tone="destructive" className="text-[13px] leading-[19px]">
                    {error}
                  </Text>
                </View>
              ) : null}
            </ScrollView>

            <View className="px-5 pt-4 gap-2" style={{ paddingBottom: insets.bottom + 12 }}>
              <Button
                label={t('common.deleteAccount.confirmAction')}
                variant="destructive"
                size="lg"
                fullWidth
                disabled={!ready}
                loading={deleting}
                onPress={onConfirm}
              />
              <Button label={t('common.deleteAccount.keep')} variant="ghost" size="lg" fullWidth onPress={dismiss} />
            </View>
          </MotiView>
        </KeyboardAvoidingView>
      </View>
    </Modal>
  );
}
