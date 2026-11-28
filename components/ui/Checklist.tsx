import { Check, ChevronRight, type LucideIcon } from 'lucide-react-native';
import { ActivityIndicator, Pressable, View } from 'react-native';

import { useThemeColors } from '@/hooks/useColorScheme';

import { Text } from './Text';

export interface ChecklistItem {
  key: string;
  icon: LucideIcon;
  title: string;
  /** One line under the title of an item still to do: why it matters. */
  hint: string;
  done: boolean;
  /** What a screen reader says for a ticked row — "‹title› : terminé". */
  doneLabel: string;
  onPress: () => void;
  /** The row's action is under way — a form being opened, say. It spins and ignores taps. */
  busy?: boolean;
  /** Why the last attempt failed. Shown in place of the hint. */
  error?: string | null;
}

export interface ChecklistProps {
  title: string;
  /** "1 sur 3" — written by the caller, in its own words. */
  progress: string;
  items: ChecklistItem[];
  /** Outer shape and margins: the card sits in a scrolling page for a shop, in the map's dock for a courier. */
  className?: string;
}

/**
 * A short list of things to do once, each ticking off as it is done.
 *
 * A list rather than a banner: the steps are separate screens, done in any
 * order and over several sittings, so each one is its own row that ticks off
 * and stays visible — what is done says as much as what is left.
 *
 * It holds no state and decides nothing: whoever renders it knows what is
 * done, and stops rendering it once nothing is left. A shop's and a courier's
 * first steps are different lists drawn the same way
 * (`components/business/GettingStartedCard.tsx`,
 * `components/courier/CourierSetupCard.tsx`).
 */
export function Checklist({ title, progress, items, className = 'rounded-[20px]' }: ChecklistProps) {
  return (
    <View className={`bg-card overflow-hidden ${className}`}>
      <View className="flex-row items-baseline justify-between gap-3 px-4 pt-4 pb-1">
        <Text variant="caption" weight="bold" className="text-[14px]">
          {title}
        </Text>
        <Text variant="caption" tone="muted" className="text-[12px]" style={{ fontVariant: ['tabular-nums'] }}>
          {progress}
        </Text>
      </View>
      {items.map((item, index) => (
        <View key={item.key}>
          {index > 0 ? <View className="h-px bg-border ml-16" /> : null}
          <Row item={item} />
        </View>
      ))}
    </View>
  );
}

function Row({ item }: { item: ChecklistItem }) {
  const colors = useThemeColors();
  const { icon: Icon } = item;

  if (item.done) {
    return (
      <View className="flex-row items-center gap-3 p-4" accessible accessibilityRole="text" accessibilityLabel={item.doneLabel}>
        <View className="w-9 h-9 items-center justify-center rounded-full" style={{ backgroundColor: `${colors.primary}14` }}>
          <Check size={17} color={colors.primary} strokeWidth={2.4} />
        </View>
        <Text variant="caption" tone="muted" className="flex-1">
          {item.title}
        </Text>
      </View>
    );
  }

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={item.title}
      accessibilityHint={item.hint}
      accessibilityState={{ busy: Boolean(item.busy) }}
      disabled={item.busy}
      onPress={item.onPress}
      className="flex-row items-center gap-3 p-4 active:bg-muted"
    >
      <View className="w-9 h-9 items-center justify-center rounded-full bg-muted">
        <Icon size={17} color={colors.mutedForeground} strokeWidth={2} />
      </View>
      <View className="flex-1 gap-0.5">
        <Text variant="caption" weight="semibold">
          {item.title}
        </Text>
        <Text variant="caption" tone={item.error ? 'destructive' : 'muted'} className="text-[12px] leading-[18px]">
          {item.error || item.hint}
        </Text>
      </View>
      {item.busy ? (
        <ActivityIndicator size="small" color={colors.mutedForeground} />
      ) : (
        <ChevronRight size={17} color={colors.mutedForeground} strokeWidth={2} />
      )}
    </Pressable>
  );
}
