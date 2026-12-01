import * as Haptics from 'expo-haptics';
import { useFocusEffect, router } from 'expo-router';
import { Inbox, ShieldCheck } from 'lucide-react-native';
import { useQuery } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';
import { FlatList, RefreshControl, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { CounterHeader, OrderQueueCard, PendingApproval, SubscriptionHoldBanner } from '@/components/business';
import { Chip, EmptyState, ListFooter, Reveal, Skeleton, Text } from '@/components/ui';
import { ordersApi } from '@/data/api';
import type { ID, Order } from '@/data/types';
import { useLiveRefresh } from '@/hooks/useLiveRefresh';
import { usePagedList } from '@/hooks/usePagedList';
import { useOwnerVendor } from '@/hooks/useOwnerVendor';
import { useShopHold } from '@/hooks/useShopHold';
import { useTabBarInset } from '@/hooks/useTabBarInset';
import { customerName } from '@/lib/customerNames';
import { useT } from '@/lib/i18n/useT';
import { formatCad } from '@/lib/format';
import { nextStatusFor } from '@/lib/orderStatus';
import { dynamicRoutes } from '@/lib/routes';

type Filter = 'active' | 'disputes' | 'delivered' | 'cancelled' | 'all';

const FILTERS: Filter[] = [
  'active',
  // Second, not last: a complaint is the other thing in this queue that is
  // waiting on the merchant, and it does not appear under "À traiter" because a
  // disputed order has usually already been delivered.
  'disputes',
  'delivered',
  'cancelled',
  'all',
];

/**
 * The two lists that wait on the merchant, and so the two kept current while
 * the tab is open. The history chips are read when chosen: a delivered order
 * does not need watching, and a merchant who has scrolled far into "Toutes"
 * would have every loaded page fetched again each time.
 */
const WATCHED: Filter[] = ['active', 'disputes'];

export default function BusinessOrdersScreen() {
  const t = useT();
  const tabBarInset = useTabBarInset();
  const { vendor, loading: vendorLoading, gate, onHold, reload } = useOwnerVendor();
  const hold = useShopHold(onHold);
  const [filter, setFilter] = useState<Filter>('active');
  const [advancingId, setAdvancingId] = useState<ID | null>(null);

  // One page at a time, filtered and ordered by the API: the active queue
  // oldest first (it is worked from the front), every other chip newest first.
  const list = usePagedList(
    ['orders', 'vendor', vendor?.id, filter],
    (offset, limit) => ordersApi.getVendorOrdersPage(filter, offset, limit),
    { enabled: !!vendor }
  );
  // The chips' counts and amounts cover the whole shop, not the loaded pages.
  const summary = useQuery({
    queryKey: ['orders', 'vendor', vendor?.id, 'summary'],
    queryFn: ordersApi.getVendorOrderSummary,
    enabled: !!vendor,
  });

  const reloadAll = useCallback(async () => {
    await Promise.all([list.reload(), summary.refetch()]);
  }, [list, summary]);

  const { reload: reloadList } = list;
  const { refetch: refetchSummary } = summary;
  useFocusEffect(
    useCallback(() => {
      void reloadList();
      void refetchSummary();
    }, [reloadList, refetchSummary])
  );

  // While the tab is open, the queue fills by itself: the counts on every chip,
  // and the list when it is one of the two that wait on the shop.
  //
  // The clock asks only whether the queue has moved — one small read — and the
  // counts and the list are fetched when it has. The first time, there is
  // nothing to compare with, so they are fetched: an order placed in the
  // seconds between opening the tab and that first look would otherwise wait
  // for the next change to show. Coming back to the app, or a notification,
  // reads everything: a complaint, say, moves no order and so not the pulse.
  const watched = WATCHED.includes(filter);
  const lastPulse = useRef<string | null>(null);
  useLiveRefresh(
    useCallback(
      async (reason) => {
        if (reason === 'timer') {
          const { signature } = await ordersApi.getVendorOrdersPulse();
          const moved = signature !== lastPulse.current;
          lastPulse.current = signature;
          if (!moved) return;
        }
        await Promise.all([refetchSummary(), watched ? reloadList() : undefined]);
      },
      [refetchSummary, reloadList, watched]
    ),
    { enabled: !!vendor && !gate }
  );

  // A new order that arrived while the merchant was looking: a tap in the
  // hand, for a phone whose notifications are off or whose sound is down.
  // Not on the first count, which is the queue as it was found.
  const waiting = summary.data?.active.count;
  const lastWaiting = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (waiting === undefined) return;
    if (lastWaiting.current !== undefined && waiting > lastWaiting.current) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    }
    lastWaiting.current = waiting;
  }, [waiting]);

  const [refreshing, setRefreshing] = useState(false);
  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await reloadAll();
    setRefreshing(false);
  }, [reloadAll]);

  const advance = useCallback(
    async (order: Order) => {
      // Merchant-scoped: at `ready` this is null, because handing the bag over
      // is the courier's move, not a button the shop can press on their behalf.
      const next = nextStatusFor(order.status, 'merchant');
      if (!next) return;
      setAdvancingId(order.id);
      await ordersApi.updateOrderStatus(order.id, next, new Date().toISOString());
      await reloadAll();
      setAdvancingId(null);
    },
    [reloadAll]
  );

  const counts = (key: Filter) => summary.data?.[key].count ?? 0;
  const visible = list.items;
  const loading = list.loading;
  const visibleTotal = summary.data?.[filter].amountCad ?? 0;

  // A shop that is filed but not cleared is as unusable as no shop at all,
  // and for the merchant it is a different sentence — see `PendingApproval`.
  if (gate) {
    return <PendingApproval state={gate} onRefresh={reload} />;
  }

  return (
    <View className="flex-1 bg-background">
      <CounterHeader title={t('business.metrics.orders')} eyebrow={vendor?.name} />

      {/* Above the queue, not instead of it: orders already received still have to be prepared. */}
      {hold === 'subscription' || hold === 'payouts' ? (
        <View className="pt-4">
          <SubscriptionHoldBanner cause={hold} />
        </View>
      ) : null}

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerClassName="px-5 gap-2 py-4"
        // A row of chips inside a vertical list would scroll away; keeping it
        // pinned means the queue can always be re-filtered from where you are.
        style={{ flexGrow: 0 }}
      >
        {FILTERS.map((key) => {
          const label = t(`business.orderFilters.${key}`);
          return (
            <Chip
              key={key}
              label={counts(key) > 0 ? `${label} (${counts(key)})` : label}
              selected={filter === key}
              onPress={() => setFilter(key)}
            />
          );
        })}
      </ScrollView>

      {vendorLoading || loading ? (
        <View className="px-5 gap-3">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} height={132} radius={20} />
          ))}
        </View>
      ) : (
        <FlatList
          data={visible}
          keyExtractor={(order) => order.id}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{
            paddingHorizontal: 20,
            paddingBottom: tabBarInset + 24,
            gap: 12,
          }}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
          onEndReached={list.loadMore}
          onEndReachedThreshold={0.5}
          ListFooterComponent={<ListFooter loading={list.loadingMore} />}
          ListHeaderComponent={
            visible.length > 0 ? (
              <Text variant="caption" tone="muted" className="text-[12px]">
                {filter === 'disputes'
                  ? t('business.counts.disputes', { count: list.total })
                  : t('business.counts.orders', { count: list.total })}
                {filter !== 'cancelled' && filter !== 'disputes'
                  ? ` · ${formatCad(visibleTotal)}`
                  : ''}
              </Text>
            ) : null
          }
          ListEmptyComponent={
            <EmptyState
              icon={filter === 'disputes' ? ShieldCheck : Inbox}
              title={
                filter === 'active'
                  ? t('business.dashboard.emptyQueueTitle')
                  : filter === 'disputes'
                    ? t('business.queue.noDisputes')
                    : t('business.queue.noOrders')
              }
              description={
                filter === 'active'
                  ? t('business.ordersEmpty.none')
                  : filter === 'disputes'
                    ? t('business.ordersEmpty.noDisputes')
                    : t('business.ordersEmpty.noneForFilter')
              }
            />
          }
          renderItem={({ item, index }) => (
            // The stagger caps at four rows, so a long history does not animate
            // in as a queue — see Reveal.
            <Reveal index={index}>
              <OrderQueueCard
                order={item}
                customerName={customerName(item) ?? t('common.genericCustomer')}
                advancing={advancingId === item.id}
                onAdvance={() => advance(item)}
                onPress={() =>
                  router.push({
                    pathname: dynamicRoutes.businessOrderDetail,
                    params: { id: item.id },
                  })
                }
              />
            </Reveal>
          )}
        />
      )}
    </View>
  );
}
