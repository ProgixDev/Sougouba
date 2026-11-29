import { Flag } from 'lucide-react-native';
import { View } from 'react-native';

import { Badge, Text } from '@/components/ui';
import type { ShopIssue } from '@/data/types';
import { useThemeColors } from '@/hooks/useColorScheme';
import { shopIssueKey } from '@/lib/disputes';
import { formatDate, formatTime } from '@/lib/format';
import { useT } from '@/lib/i18n/useT';

/**
 * What the shop reported to Sougouba on this order, and what Sougouba answered.
 *
 * The other half of `DisputeCard`: that one is a customer's complaint the shop
 * answers; this one is the shop's own, which the platform answers. Nothing to
 * type here — one report per order, and the answer comes from the back office.
 */
export function ShopIssueCard({ issue }: { issue: ShopIssue }) {
  const t = useT();
  const colors = useThemeColors();
  const resolved = issue.status === 'resolved';

  return (
    <View className="rounded-[20px] border-[1.5px] border-border bg-card p-4 gap-3.5">
      <View className="flex-row items-center gap-2.5">
        <View className="w-9 h-9 items-center justify-center rounded-full bg-muted">
          <Flag size={17} color={colors.foreground} strokeWidth={2} />
        </View>
        <View className="flex-1 gap-0.5">
          <Text variant="caption" weight="bold">
            {t(shopIssueKey(issue.reason))}
          </Text>
          <Text variant="caption" tone="muted" className="text-[12px]">
            {t('business.orderReport.sentAt', { date: formatDate(issue.at), time: formatTime(issue.at) })}
          </Text>
        </View>
        <Badge
          label={resolved ? t('business.orderReport.resolved') : t('business.orderReport.open')}
          tone={resolved ? 'success' : 'warning'}
          size="sm"
        />
      </View>

      <Text variant="caption" className="text-[13px] leading-[19px]">
        {issue.message}
      </Text>

      {resolved && issue.resolution ? (
        <View className="rounded-2xl bg-muted p-3 gap-1">
          <Text variant="label" tone="muted" className="text-[10px]">
            {t('business.orderReport.answer')}
          </Text>
          <Text variant="caption" className="text-[13px] leading-[19px]">
            {issue.resolution}
          </Text>
        </View>
      ) : (
        <Text variant="caption" tone="muted" className="text-[12px] leading-[18px]">
          {t('business.orderReport.waiting')}
        </Text>
      )}
    </View>
  );
}
