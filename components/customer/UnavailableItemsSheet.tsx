import { ArrowRight, PackageX } from 'lucide-react-native';
import { ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button, CatalogImage, Text } from '@/components/ui';
import type { RefusedLine } from '@/data/api/orders';
import { useThemeColors } from '@/hooks/useColorScheme';
import { formatCad } from '@/lib/format';
import { useT } from '@/lib/i18n/useT';
import { mustard } from '@/theme/tokens';

import { SheetModal } from './AddressFormSheet';

/** A refused line with what the cart knows of it: the photo and the price. */
export interface UnavailableItem extends RefusedLine {
  imageUrl?: string | null;
  unitPriceCad: number;
}

const THUMB = 56;

/**
 * The shop cannot sell the cart as it stands — some lines sold out, short or
 * withdrawn. Rather than a sentence from the server, each line is shown with
 * its photo and exactly what changes (removed, or 3 → 2), the subtotal before
 * and after, and one button that makes the cart sellable.
 */
export function UnavailableItemsSheet({
  visible,
  vendorName,
  items,
  subtotalCad,
  refunded = false,
  onUpdate,
  onClose,
}: {
  visible: boolean;
  vendorName?: string;
  items: UnavailableItem[];
  /** The cart's subtotal as it stands — the sheet shows it and what it becomes. */
  subtotalCad: number;
  /** Refused after the shopper paid: the API refunded it, and the sheet says so. */
  refunded?: boolean;
  onUpdate: () => void;
  onClose: () => void;
}) {
  const t = useT();
  const colors = useThemeColors();
  const insets = useSafeAreaInsets();

  const removedCad = items.reduce((sum, i) => sum + (i.requested - kept(i)) * i.unitPriceCad, 0);

  return (
    <SheetModal visible={visible} onClose={onClose}>
      <View className="px-5 pt-3 gap-5" style={{ paddingBottom: insets.bottom + 12 }}>
        <View className="gap-3">
          <View className="w-12 h-12 items-center justify-center rounded-full bg-secondary/10">
            <PackageX size={22} color={colors.secondary} strokeWidth={2} />
          </View>
          <View className="gap-1.5">
            <Text variant="title" weight="bold" className="text-[21px] leading-[27px]">
              {vendorName ? t('customer.checkout.unavailable.title', { vendor: vendorName }) : t('customer.checkout.unavailable.titleNoShop')}
            </Text>
            <Text variant="body" tone="muted" className="text-[14px] leading-[20px]">
              {t('customer.checkout.unavailable.body', { count: items.length })}
            </Text>
          </View>
        </View>

        {refunded ? (
          <View className="rounded-2xl bg-primary/10 px-4 py-3">
            <Text variant="caption" weight="semibold" tone="primary" className="text-[13px] leading-[18px]">
              {t('customer.checkout.refunded')}
            </Text>
          </View>
        ) : null}

        <ScrollView style={{ maxHeight: 300 }} contentContainerStyle={{ gap: 10 }} showsVerticalScrollIndicator={false}>
          {items.map((item) => (
            <View key={item.productId} className="flex-row items-center gap-3 rounded-2xl bg-muted/60 p-2.5 pr-4">
              <CatalogImage id={item.productId} path={item.imageUrl} kind="product" height={THUMB} width={THUMB} radius={12} />
              <View className="flex-1 gap-1">
                <Text variant="caption" weight="bold" numberOfLines={2} className="text-[14px] leading-[19px]">
                  {item.name}
                </Text>
                <UnavailableTag item={item} detailed />
              </View>
              <Change item={item} />
            </View>
          ))}
        </ScrollView>

        <View className="flex-row items-center justify-between rounded-2xl border border-border px-4 py-3">
          <Text variant="caption" tone="muted" className="text-[13px]">
            {t('customer.checkout.unavailable.subtotal')}
          </Text>
          <View className="flex-row items-center gap-2">
            <Text variant="caption" tone="muted" className="text-[13px] line-through">
              {formatCad(subtotalCad)}
            </Text>
            <ArrowRight size={13} color={colors.mutedForeground} strokeWidth={2} />
            <Text variant="caption" weight="bold" className="text-[15px]">
              {formatCad(Math.max(subtotalCad - removedCad, 0))}
            </Text>
          </View>
        </View>

        <View className="gap-2">
          <Button label={t('customer.checkout.unavailable.update')} variant="cta" size="lg" fullWidth onPress={onUpdate} />
          <Button label={t('customer.checkout.unavailable.later')} variant="ghost" size="md" fullWidth onPress={onClose} />
        </View>
      </View>
    </SheetModal>
  );
}

/** How many of a refused line the updated cart keeps: what is left, or none. */
export function kept(item: RefusedLine): number {
  return item.withdrawn ? 0 : Math.min(item.available, item.requested);
}

/**
 * What is wrong with a line, as a coloured tag — on the sheet (`detailed`: with
 * the numbers) and under the line in the checkout's item list.
 */
export function UnavailableTag({ item, detailed = false }: { item: RefusedLine; detailed?: boolean }) {
  const t = useT();
  const colors = useThemeColors();
  const short = !item.withdrawn && item.available > 0;
  // Short in the product card's own low-stock colours; gone in red.
  const tag = short
    ? { background: mustard[100], text: mustard[900], dot: mustard[500] }
    : { background: `${colors.destructive}1F`, text: colors.destructive, dot: colors.destructive };
  const label = item.withdrawn
    ? t('customer.checkout.unavailable.withdrawn')
    : short
      ? t('customer.checkout.unavailable.short', { count: item.available })
      : t('customer.checkout.unavailable.soldOut');
  const detail = !detailed
    ? null
    : item.withdrawn
      ? t('customer.checkout.unavailable.withdrawnDetail')
      : short
        ? t('customer.checkout.unavailable.shortDetail', { count: item.requested })
        : t('customer.checkout.unavailable.soldOutDetail');

  return (
    <View className="flex-row flex-wrap items-center gap-x-2 gap-y-1">
      <View className="flex-row items-center gap-1.5 rounded-full px-2 py-0.5" style={{ backgroundColor: tag.background }}>
        <View className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: tag.dot }} />
        <Text variant="caption" weight="bold" className="text-[11.5px]" style={{ color: tag.text }}>
          {label}
        </Text>
      </View>
      {detail ? (
        <Text variant="caption" tone="muted" className="text-[12px]">
          {detail}
        </Text>
      ) : null}
    </View>
  );
}

/** What the update does to the line: its amount gone, or the quantity lowered. */
function Change({ item }: { item: UnavailableItem }) {
  const colors = useThemeColors();
  const keep = kept(item);
  if (keep > 0) {
    return (
      <View className="flex-row items-center gap-1">
        <Text variant="caption" tone="muted" className="text-[13px] line-through">
          {item.requested}
        </Text>
        <ArrowRight size={12} color={colors.mutedForeground} strokeWidth={2} />
        <Text variant="caption" weight="bold" className="text-[14px]">
          {keep}
        </Text>
      </View>
    );
  }
  return (
    <Text variant="caption" weight="semibold" tone="muted" className="text-[13px] line-through">
      {formatCad(item.requested * item.unitPriceCad)}
    </Text>
  );
}
