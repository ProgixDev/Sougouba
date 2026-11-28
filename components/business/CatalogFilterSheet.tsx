import { MotiView } from 'moti';
import { useEffect, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Group, SelectChip, ToggleRow } from '@/components/customer/FilterSheet';
import { Button, Text } from '@/components/ui';
import type { ProductPageFilters } from '@/data/api/products';
import type { ID, Vendor } from '@/data/types';
import { useT } from '@/lib/i18n/useT';
import { useLocalized } from '@/lib/localized';

/** At or under this, a product on sale is one to restock — the catalogue's badge and its header count. */
export const LOW_STOCK_THRESHOLD = 20;

export interface CatalogFilters {
  /** One of the shop's own shelves, or null for all of them. */
  sectionId: ID | null;
  /** On sale and at or under `LOW_STOCK_THRESHOLD` — what the header calls "à réapprovisionner". */
  lowStock: boolean;
  /** Carrying a struck-through original price. */
  discounted: boolean;
}

export const emptyCatalogFilters: CatalogFilters = { sectionId: null, lowStock: false, discounted: false };

export function catalogFilterCount(filters: CatalogFilters): number {
  return Number(filters.sectionId !== null) + Number(filters.lowStock) + Number(filters.discounted);
}

/**
 * The same selection, as the API reads it. Every one of these is applied by
 * the database over the whole catalogue, like the search — filtering what
 * has loaded would miss whatever sits on a page not yet fetched.
 */
export function catalogFilterQuery(filters: CatalogFilters): ProductPageFilters {
  return {
    sectionId: filters.sectionId,
    ...(filters.lowStock ? { maxStock: LOW_STOCK_THRESHOLD } : {}),
    onSale: filters.discounted,
  };
}

export interface CatalogFilterSheetProps {
  visible: boolean;
  filters: CatalogFilters;
  vendor: Pick<Vendor, 'sections' | 'vendorType'>;
  /** How many products the draft selection would leave — the button says so. */
  resultCount: number;
  onApply: (filters: CatalogFilters) => void;
  onClose: () => void;
  /** Live preview: the parent recounts as the draft changes. */
  onDraftChange: (filters: CatalogFilters) => void;
}

/**
 * The merchant's catalogue filters: one shelf, what needs restocking, what is
 * discounted.
 *
 * The shopper's `FilterSheet` with a merchant's questions in it, and the same
 * contract — a draft, a button that says what it leaves, nothing committed by
 * closing. It asks nothing about price or sort: this screen is always in the
 * shop's own shelf order, which is the point of it.
 */
export function CatalogFilterSheet({
  visible,
  filters,
  vendor,
  resultCount,
  onApply,
  onClose,
  onDraftChange,
}: CatalogFilterSheetProps) {
  const t = useT();
  const L = useLocalized();
  const insets = useSafeAreaInsets();
  const [draft, setDraft] = useState(filters);

  // Reopening starts from what is actually in effect, not from the last
  // abandoned draft.
  useEffect(() => {
    if (visible) {
      setDraft(filters);
      onDraftChange(filters);
    }
    // `filters` is intentionally read only at open time.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  function update(patch: Partial<CatalogFilters>) {
    const next = { ...draft, ...patch };
    setDraft(next);
    onDraftChange(next);
  }

  return (
    <Modal visible={visible} transparent animationType="none" onRequestClose={onClose}>
      <View className="flex-1 justify-end">
        <MotiView
          from={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ type: 'timing', duration: 180 }}
          style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(10, 32, 24, 0.45)' }]}
        >
          <Pressable className="flex-1" accessibilityLabel={t('business.catalogFilters.close')} onPress={onClose} />
        </MotiView>

        <MotiView
          from={{ translateY: 420 }}
          animate={{ translateY: 0 }}
          transition={{ type: 'spring', damping: 20, stiffness: 190, mass: 0.9 }}
          className="rounded-t-[28px] bg-card overflow-hidden"
          style={{ maxHeight: '86%' }}
        >
          <View className="items-center pt-3 pb-1">
            <View className="h-1 w-10 rounded-full bg-border" />
          </View>

          <View className="flex-row items-center justify-between px-5 pt-2 pb-4">
            <Text variant="subtitle" weight="bold" className="text-[20px]">
              {t('business.catalogFilters.title')}
            </Text>
            {catalogFilterCount(draft) > 0 ? (
              <Pressable hitSlop={8} accessibilityRole="button" onPress={() => update(emptyCatalogFilters)}>
                <Text variant="caption" weight="semibold" tone="secondary">
                  {t('business.catalogFilters.clear')}
                </Text>
              </Pressable>
            ) : null}
          </View>

          <ScrollView showsVerticalScrollIndicator={false} contentContainerClassName="px-5 pb-4 gap-7">
            {/* A shop with one shelf has nothing to choose between. */}
            {vendor.sections.length > 1 ? (
              <Group
                title={
                  vendor.vendorType === 'restaurant' ? t('business.queue.menuSection') : t('business.catalogFilters.shelf')
                }
              >
                <View className="flex-row flex-wrap gap-2">
                  <SelectChip
                    label={t('business.catalogFilters.allShelves')}
                    selected={draft.sectionId === null}
                    onPress={() => update({ sectionId: null })}
                  />
                  {vendor.sections.map((section) => (
                    <SelectChip
                      key={section.id}
                      label={L(section.name)}
                      selected={draft.sectionId === section.id}
                      onPress={() => update({ sectionId: draft.sectionId === section.id ? null : section.id })}
                    />
                  ))}
                </View>
              </Group>
            ) : null}

            <Group title={t('business.catalogFilters.only')}>
              <ToggleRow
                label={t('business.catalogFilters.lowStock')}
                value={draft.lowStock}
                onValueChange={(next) => update({ lowStock: next })}
              />
              <ToggleRow
                label={t('business.catalogFilters.discounted')}
                value={draft.discounted}
                onValueChange={(next) => update({ discounted: next })}
              />
            </Group>
          </ScrollView>

          <View className="px-5 pt-3 border-t border-border" style={{ paddingBottom: insets.bottom + 12 }}>
            <Button
              label={t('business.catalogFilters.applyCta', { count: resultCount })}
              variant="cta"
              size="lg"
              fullWidth
              disabled={resultCount === 0}
              onPress={() => onApply(draft)}
            />
          </View>
        </MotiView>
      </View>
    </Modal>
  );
}
