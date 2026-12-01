import { router, useLocalSearchParams } from 'expo-router';
import { DoorClosed, TriangleAlert } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { CourierIssueMessages } from '@/components/courier';
import { BackHeader, Badge, Button, EmptyState, Input, Skeleton, Text } from '@/components/ui';
import { ordersApi } from '@/data/api';
import { ApiError } from '@/data/http';
import type { CourierIncidentIssue, CourierIssueReason, Order } from '@/data/types';
import { useThemeColors } from '@/hooks/useColorScheme';
import { canReportIssue, courierIssueKey, courierIssueReasons } from '@/lib/disputes';
import { useT } from '@/lib/i18n/useT';
import { dynamicRoutes } from '@/lib/routes';

/**
 * Something went wrong on the road.
 *
 * The reason list is the courier's own (`courierIssueReasons`), not the
 * shopper's — a courier does not report "articles manquants", they report that
 * nobody answered the door.
 *
 * Submitting does not end the run: the courier still has the order, and what
 * happens to it is a decision for whoever arbitrates, not for this screen. The
 * copy says so, because a report button that quietly cancelled a delivery would
 * be the worst possible surprise.
 *
 * Once reported, the same screen is the conversation: what was reported, what
 * Sougouba answered — it writes back now, and the courier is told — and, while
 * the incident is open, a box to answer in.
 *
 * One reason is not a report at all. A customer who does not answer the door
 * has a procedure (`absent/[id]`): with the order in hand, picking that reason
 * leads there instead of to a form nobody would read in time.
 */
export default function CourierReportScreen() {
  const t = useT();
  const { id } = useLocalSearchParams<{ id: string }>();
  const colors = useThemeColors();

  const [order, setOrder] = useState<Order | null>(null);
  const [loading, setLoading] = useState(true);
  const [reason, setReason] = useState<CourierIssueReason | null>(null);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // What was reported on this run, with its conversation. Null when nothing was — or on a server from before the conversation.
  const [issue, setIssue] = useState<CourierIncidentIssue | null>(null);
  const [answer, setAnswer] = useState('');

  useEffect(() => {
    let active = true;
    Promise.all([ordersApi.getOrderById(id), ordersApi.getCourierIncident(id).catch(() => undefined)])
      .then(([found, incident]) => {
        if (!active) return;
        setOrder(found ?? null);
        setIssue(incident?.issue ?? null);
      })
      .catch(() => undefined)
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [id]);

  /** A message added to the incident already reported on this run. */
  async function reply() {
    if (busy) return;
    if (answer.trim().length === 0) {
      setError(t('courier.incident.empty'));
      return;
    }
    setError(null);
    setBusy(true);
    try {
      setIssue((await ordersApi.sendCourierIssueMessage(id, answer.trim())).issue);
      setAnswer('');
    } catch (e) {
      // The server's own sentence when the incident was closed meanwhile; the generic one otherwise.
      setError(e instanceof ApiError && e.isClientError && e.message ? e.message : t('courier.incident.sendFailed'));
    } finally {
      setBusy(false);
    }
  }

  async function submit() {
    if (!order || !reason || busy) return;
    if (message.trim().length < 5) {
      setError(t('courier.reportErrors.describe'));
      return;
    }
    setError(null);
    setBusy(true);
    try {
      const updated = await ordersApi.reportCourierIssue(order.id, {
        reason,
        message: message.trim(),
      });
      if (!updated) {
        setError(t('courier.reportErrors.failed'));
        return;
      }
      router.back();
    } finally {
      setBusy(false);
    }
  }

  const reportable = order ? canReportIssue(order) : false;
  // With the order in hand, a customer who is not there is a procedure to follow, not a report to file.
  const absentProcedure = reason === 'customer_absent' && order?.status === 'out_for_delivery';

  return (
    <SafeAreaView className="flex-1 bg-background" edges={['top', 'bottom']}>
      <BackHeader title={t(issue ? 'courier.incident.title' : 'courier.report.title')} />

      {loading ? (
        <View className="px-5 gap-4">
          <Skeleton height={40} radius={12} />
          <Skeleton height={180} radius={20} />
        </View>
      ) : !order ? (
        <View className="flex-1 items-center justify-center">
          <EmptyState
            icon={TriangleAlert}
            title={t('courier.reportState.notFoundTitle')}
            description={t('courier.delivery.notFound')}
          />
        </View>
      ) : issue ? (
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} className="flex-1">
          <ScrollView
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ padding: 20, paddingBottom: 40, gap: 20 }}
          >
            <View className="rounded-[20px] border-[1.5px] border-border bg-card p-4 gap-3">
              <View className="flex-row items-center gap-2.5">
                <Text variant="caption" weight="bold" className="flex-1">
                  {t(courierIssueKey(issue.reason))}
                </Text>
                <Badge
                  label={issue.status === 'resolved' ? t('courier.incident.resolved') : t('courier.incident.open')}
                  tone={issue.status === 'resolved' ? 'success' : 'warning'}
                  size="sm"
                />
              </View>
              <CourierIssueMessages messages={issue.messages} />
              {issue.status === 'open' && !issue.automatic ? (
                <Text variant="caption" tone="muted" className="text-[12px] leading-[18px]">
                  {issue.awaitingCourier ? t('courier.incident.yourTurn') : t('courier.incident.waiting')}
                </Text>
              ) : null}
            </View>

            {issue.status === 'open' ? (
              <>
                <Input
                  label={t('courier.incident.yourMessage')}
                  value={answer}
                  onChangeText={(text) => {
                    setAnswer(text);
                    setError(null);
                  }}
                  multiline
                  autoCapitalize="sentences"
                  error={error ?? undefined}
                />
                <Button label={t('courier.incident.send')} variant="primary" size="lg" fullWidth loading={busy} onPress={reply} />
              </>
            ) : null}
          </ScrollView>
        </KeyboardAvoidingView>
      ) : !reportable ? (
        <View className="flex-1 items-center justify-center">
          <EmptyState
            icon={TriangleAlert}
            title={order.courierIssue ? t('courier.reportState.alreadyTitle') : t('courier.reportState.nothingTitle')}
            description={
              order.courierIssue
                ? t('courier.reportState.alreadyBody')
                : t('courier.reportState.nothingBody')
            }
          />
        </View>
      ) : (
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          className="flex-1"
        >
          <ScrollView
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ padding: 20, paddingBottom: 40, gap: 20 }}
          >
            <Text variant="caption" tone="muted" className="text-[13px] leading-[19px]">
              {t('courier.report.note')}
            </Text>

            <View className="gap-2.5">
              {courierIssueReasons.map((key) => {
                const label = t(courierIssueKey(key));
                const selected = reason === key;
                return (
                  <Pressable
                    key={key}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    onPress={() => setReason(key)}
                    className={`h-14 rounded-2xl border-[1.5px] px-4 flex-row items-center ${
                      selected ? 'border-primary bg-primary/10' : 'border-border bg-card'
                    }`}
                  >
                    <Text variant="caption" weight={selected ? 'bold' : 'medium'} className="flex-1">
                      {label}
                    </Text>
                    {selected ? (
                      <View className="w-5 h-5 rounded-full bg-primary items-center justify-center">
                        <Text
                          variant="caption"
                          weight="bold"
                          className="text-[11px]"
                          style={{ color: colors.primaryForeground }}
                        >
                          ✓
                        </Text>
                      </View>
                    ) : null}
                  </Pressable>
                );
              })}
            </View>

            {absentProcedure ? (
              <View className="rounded-[20px] bg-card p-4 gap-3">
                <View className="flex-row items-center gap-2.5">
                  <DoorClosed size={18} color={colors.secondary} strokeWidth={2} />
                  <Text variant="caption" weight="bold" className="flex-1 text-[14px]">
                    {t('courier.absent.reportHintTitle')}
                  </Text>
                </View>
                <Text variant="caption" tone="muted" className="text-[13px] leading-[19px]">
                  {t('courier.absent.reportHintBody')}
                </Text>
                <Button
                  label={t('courier.absent.reportHintCta')}
                  variant="primary"
                  size="lg"
                  fullWidth
                  onPress={() => router.replace({ pathname: dynamicRoutes.courierAbsent, params: { id: order.id } })}
                />
              </View>
            ) : (
              <>
                <Input
                  label={t('courier.report.whatHappened')}
                  value={message}
                  onChangeText={(text) => {
                    setMessage(text);
                    setError(null);
                  }}
                  multiline
                  error={error ?? undefined}
                  required
                />

                <Button
                  label={t('courier.report.submit')}
                  variant="primary"
                  size="lg"
                  fullWidth
                  disabled={!reason}
                  loading={busy}
                  onPress={submit}
                />
              </>
            )}
          </ScrollView>
        </KeyboardAvoidingView>
      )}
    </SafeAreaView>
  );
}
