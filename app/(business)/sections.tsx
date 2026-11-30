import * as Haptics from 'expo-haptics';
import { Check, LayoutList, Pencil, Plus, Store, Trash2, X } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { BackHeader, Button, EmptyState, Input, Skeleton, Text } from '@/components/ui';
import { vendorsApi } from '@/data/api';
import { ApiError } from '@/data/http';
import type { VendorSection } from '@/data/types';
import { useThemeColors } from '@/hooks/useColorScheme';
import { useOwnerVendor } from '@/hooks/useOwnerVendor';
import { dialog } from '@/lib/dialog';
import { useT } from '@/lib/i18n/useT';
import { useLocalized } from '@/lib/localized';

/** The API's own bounds on a shelf's name (`sectionSchema`). */
const MAX_NAME = 40;

/**
 * The shop's own shelves — « rayons » for a grocery, the sections of the menu
 * for a restaurant: add one, rename one, delete an empty one.
 *
 * A shop is given a first set when it registers, and until this screen that set
 * could only be changed on the web portal: a merchant running the shop from the
 * phone could file every product on a shelf but never name a new one (CDC
 * module 02 lists the categories among what the merchant's dashboard manages).
 *
 * The same three writes as the portal's card (`ShopSectionsCard`), on the same
 * routes. A shelf that still holds products is not deleted — a product has to
 * be on a shelf — and the refusal is said in words rather than as an error.
 */
export default function BusinessSectionsScreen() {
  const t = useT();
  const L = useLocalized();
  const colors = useThemeColors();
  const { vendor, loading, reload } = useOwnerVendor();

  // The list on screen: the shop's, then whatever each write answered — so a
  // new shelf shows at once, without waiting for the shop to be read again.
  const [sections, setSections] = useState<VendorSection[]>([]);
  useEffect(() => {
    if (vendor) setSections(vendor.sections);
  }, [vendor]);

  const [adding, setAdding] = useState('');
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const restaurant = vendor?.vendorType === 'restaurant';
  const words = restaurant ? 'menu' : 'shelves';
  const validName = (name: string) => name.trim().length >= 1 && name.trim().length <= MAX_NAME;

  function failed() {
    dialog.notice({ title: t('business.sections.failedTitle'), message: t('business.sections.failedBody'), tone: 'warning' });
  }

  async function add() {
    if (busy || !validName(adding)) return;
    setBusy(true);
    try {
      const created = await vendorsApi.addSection(adding.trim());
      setSections((current) => [...current, created]);
      setAdding('');
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      void reload();
    } catch {
      failed();
    } finally {
      setBusy(false);
    }
  }

  async function rename() {
    if (busy || !editing || !validName(editing.name)) return;
    setBusy(true);
    try {
      const updated = await vendorsApi.renameSection(editing.id, editing.name.trim());
      setSections((current) => current.map((section) => (section.id === updated.id ? updated : section)));
      setEditing(null);
      void reload();
    } catch {
      failed();
    } finally {
      setBusy(false);
    }
  }

  function confirmRemove(section: VendorSection) {
    const name = L(section.name);
    dialog.confirm({
      title: t('business.sections.removeTitle', { name }),
      message: t(`business.sections.${words}.removeBody`),
      icon: Trash2,
      confirmLabel: t('business.sections.removeAction'),
      destructive: true,
      onConfirm: async () => {
        try {
          await vendorsApi.removeSection(section.id);
          setSections((current) => current.filter((s) => s.id !== section.id));
          void reload();
        } catch (error) {
          // 403: the shelf still holds products. Not a failure — the reason it stays.
          if (error instanceof ApiError && error.status === 403) {
            dialog.notice({
              title: t(`business.sections.${words}.notEmptyTitle`),
              message: t('business.sections.notEmptyBody'),
              icon: LayoutList,
            });
          } else {
            failed();
          }
        }
      },
    });
  }

  const title = t(`business.sections.${words}.title`);

  if (loading && !vendor) {
    return (
      <SafeAreaView className="flex-1 bg-background" edges={['top', 'bottom']}>
        <BackHeader title={t('business.sections.shelves.title')} />
        <View className="px-5 gap-3">
          <Skeleton height={58} radius={16} />
          <Skeleton height={220} radius={20} />
        </View>
      </SafeAreaView>
    );
  }

  if (!vendor) {
    return (
      <SafeAreaView className="flex-1 bg-background" edges={['top', 'bottom']}>
        <BackHeader title={t('business.sections.shelves.title')} />
        <EmptyState icon={Store} title={t('business.sections.shelves.title')} description={t('business.sections.noShop')} />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView className="flex-1 bg-background" edges={['top', 'bottom']}>
      <BackHeader title={title} />
      <KeyboardAvoidingView className="flex-1" behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} contentContainerClassName="px-5 pb-10 gap-5">
          <Text variant="caption" tone="muted" className="text-[13px] leading-[19px]">
            {t(`business.sections.${words}.intro`)}
          </Text>

          <View className="rounded-[20px] bg-card overflow-hidden">
            {sections.length === 0 ? (
              <View className="px-4 py-5">
                <Text variant="body" tone="muted" className="text-[14px] leading-[20px]">
                  {t(`business.sections.${words}.empty`)}
                </Text>
              </View>
            ) : (
              sections.map((section, index) => {
                const name = L(section.name);
                const isEditing = editing?.id === section.id;
                return (
                  <View key={section.id} className={`px-4 ${index > 0 ? 'border-t border-border' : ''}`}>
                    {isEditing ? (
                      <View className="py-3 gap-2">
                        <Input
                          label={t(`business.sections.${words}.nameLabel`)}
                          value={editing.name}
                          onChangeText={(next) => setEditing({ id: section.id, name: next })}
                          maxLength={MAX_NAME}
                          autoFocus
                          autoCapitalize="sentences"
                          returnKeyType="done"
                          onSubmitEditing={() => void rename()}
                        />
                        <View className="flex-row justify-end gap-2">
                          <RowAction label={t('business.sections.cancelRename')} disabled={busy} onPress={() => setEditing(null)}>
                            <X size={18} color={colors.mutedForeground} strokeWidth={2.2} />
                          </RowAction>
                          <RowAction
                            label={t('business.sections.saveName')}
                            disabled={busy || !validName(editing.name)}
                            onPress={() => void rename()}
                            filled
                          >
                            <Check size={18} color={colors.primaryForeground} strokeWidth={2.6} />
                          </RowAction>
                        </View>
                      </View>
                    ) : (
                      <View className="min-h-[56px] flex-row items-center gap-2">
                        <Text variant="body" weight="semibold" numberOfLines={1} className="flex-1 text-[15px]">
                          {name}
                        </Text>
                        <RowAction
                          label={t('business.sections.rename', { name })}
                          disabled={busy}
                          onPress={() => setEditing({ id: section.id, name })}
                        >
                          <Pencil size={17} color={colors.mutedForeground} strokeWidth={2} />
                        </RowAction>
                        <RowAction label={t('business.sections.remove', { name })} disabled={busy} onPress={() => confirmRemove(section)}>
                          <Trash2 size={17} color={colors.mutedForeground} strokeWidth={2} />
                        </RowAction>
                      </View>
                    )}
                  </View>
                );
              })
            )}
          </View>

          <View className="rounded-[20px] bg-card p-4 gap-3">
            <Input
              label={t(`business.sections.${words}.newLabel`)}
              value={adding}
              onChangeText={setAdding}
              maxLength={MAX_NAME}
              autoCapitalize="sentences"
              returnKeyType="done"
              onSubmitEditing={() => void add()}
            />
            <Button
              label={t('business.sections.add')}
              variant="primary"
              size="md"
              fullWidth
              disabled={!validName(adding)}
              loading={busy && adding.length > 0 && editing === null}
              icon={<Plus size={17} color={colors.primaryForeground} strokeWidth={2.4} />}
              onPress={() => void add()}
            />
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

/** A round icon button at the end of a row, 44 pt to the touch. */
function RowAction({
  label,
  onPress,
  disabled,
  filled,
  children,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  filled?: boolean;
  children: React.ReactNode;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: Boolean(disabled) }}
      disabled={disabled}
      hitSlop={4}
      onPress={onPress}
      className={`h-10 w-10 items-center justify-center rounded-full active:opacity-70 ${filled ? 'bg-primary' : 'bg-muted'} ${disabled ? 'opacity-40' : ''}`}
    >
      {children}
    </Pressable>
  );
}
