import { router, useLocalSearchParams } from 'expo-router';
import { Wrench } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { BackHeader, Button, EmptyState, Input, Skeleton, Text } from '@/components/ui';
import { ordersApi } from '@/data/api';
import type { HandoverReason, Order } from '@/data/types';
import { useThemeColors } from '@/hooks/useColorScheme';
import { useOwnPosition } from '@/hooks/useOwnPosition';
import { canRequestHandover, handoverReasonKey, handoverReasons } from '@/lib/cancellation';
import { useT } from '@/lib/i18n/useT';

const MIN_NOTE = 5;

/**
 * With the order in hand and no way to deliver it — a breakdown, an accident.
 *
 * The sibling of the release screen, for after the pickup. There the run goes
 * straight to the next courier, because nothing has left the shop. Here the
 * goods are in this courier's hands: saying so tells Sougouba at once, who
 * sends another courier to collect them where this one stands — or cancels the
 * order. The run stays this courier's until then, and is paid for the distance
 * done.
 *
 * A reason is asked for; a sentence only for "other". The phone's position
 * goes with it when there is one: it is where the next courier is sent.
 */
export default function CourierBreakdownScreen() {
  const t = useT();
  const { id } = useLocalSearchParams<{ id: string }>();
  const colors = useThemeColors();

  const [order, setOrder] = useState<Order | null>(null);
  const [loading, setLoading] = useState(true);
  const [reason, setReason] = useState<HandoverReason | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const position = useOwnPosition(true);

  useEffect(() => {
    let active = true;
    ordersApi.getOrderById(id).then((found) => {
      if (!active) return;
      setOrder(found ?? null);
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [id]);

  async function submit() {
    if (!order || !reason || busy) return;
    if (reason === 'other' && note.trim().length < MIN_NOTE) {
      setError(t('courier.breakdown.detailsRequired'));
      return;
    }
    setError(null);
    setBusy(true);
    try {
      await ordersApi.requestHandover(order.id, {
        reason,
        ...(note.trim() ? { note: note.trim() } : {}),
        // Without a fix the server takes the last position this phone reported on the run.
        ...(position ? { lat: position.lat, lng: position.lng } : {}),
      });
      // Back to the run: it is still this courier's, and now says Sougouba knows.
      router.back();
    } catch (cause) {
      setError(cause instanceof Error && cause.message ? cause.message : t('courier.breakdown.failed'));
      setBusy(false);
    }
  }

  return (
    <SafeAreaView className="flex-1 bg-background" edges={['top', 'bottom']}>
      <BackHeader title={t('courier.breakdown.title')} />

      {loading ? (
        <View className="px-5 gap-4">
          <Skeleton height={40} radius={12} />
          <Skeleton height={180} radius={20} />
        </View>
      ) : !order ? (
        <View className="flex-1 items-center justify-center">
          <EmptyState icon={Wrench} title={t('courier.reportState.notFoundTitle')} description={t('courier.delivery.notFound')} />
        </View>
      ) : !canRequestHandover(order) ? (
        <View className="flex-1 items-center justify-center">
          <EmptyState icon={Wrench} title={t('courier.breakdown.notCarryingTitle')} description={t('courier.breakdown.notCarryingBody')} />
        </View>
      ) : (
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} className="flex-1">
          <ScrollView
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ padding: 20, paddingBottom: 40, gap: 20 }}
          >
            <Text variant="caption" tone="muted" className="text-[13px] leading-[19px]">
              {t('courier.breakdown.note')}
            </Text>

            <View className="gap-2.5">
              <Text variant="label" tone="muted">
                {t('courier.breakdown.why')}
              </Text>
              {handoverReasons.map((key) => {
                const selected = reason === key;
                return (
                  <Pressable
                    key={key}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    onPress={() => {
                      setReason(key);
                      setError(null);
                    }}
                    className={`h-14 rounded-2xl border-[1.5px] px-4 flex-row items-center ${
                      selected ? 'border-primary bg-primary/10' : 'border-border bg-card'
                    }`}
                  >
                    <Text variant="caption" weight={selected ? 'bold' : 'medium'} className="flex-1">
                      {t(handoverReasonKey(key))}
                    </Text>
                    {selected ? (
                      <View className="w-5 h-5 rounded-full bg-primary items-center justify-center">
                        <Text variant="caption" weight="bold" className="text-[11px]" style={{ color: colors.primaryForeground }}>
                          ✓
                        </Text>
                      </View>
                    ) : null}
                  </Pressable>
                );
              })}
            </View>

            <Input
              label={t('courier.breakdown.details')}
              value={note}
              onChangeText={(text) => {
                setNote(text);
                setError(null);
              }}
              multiline
              maxLength={500}
              error={error ?? undefined}
              required={reason === 'other'}
            />

            <Button
              label={t('courier.breakdown.submit')}
              variant="primary"
              size="lg"
              fullWidth
              disabled={!reason}
              loading={busy}
              onPress={submit}
            />
          </ScrollView>
        </KeyboardAvoidingView>
      )}
    </SafeAreaView>
  );
}
