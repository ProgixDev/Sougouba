import { router, useLocalSearchParams } from 'expo-router';
import { Flag } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ShopIssueMessages } from '@/components/business';
import { DisputePhotoPicker } from '@/components/disputes';
import { BackHeader, Button, EmptyState, Input, Skeleton, Text } from '@/components/ui';
import { ordersApi } from '@/data/api';
import { mediaImageType } from '@/data/api/media';
import { ApiError } from '@/data/http';
import type { ID, Order, ShopIssueReason } from '@/data/types';
import { useThemeColors } from '@/hooks/useColorScheme';
import type { PickedImage } from '@/hooks/useImagePicker';
import { canReplyToShopIssue, canReportShopIssue, shopIssueKey, shopIssueReasons } from '@/lib/disputes';
import { useT } from '@/lib/i18n/useT';

/**
 * The shop reports a problem on an order to Sougouba.
 *
 * The courier's report screen, for the shop — with the shop's own reasons
 * (`shopIssueReasons`): the courier who never came, how one behaved, a
 * customer, money it contests. A shop could answer a customer's dispute but had
 * nowhere to open one of its own (CDC addendum v1.1, §04).
 *
 * Sending it changes nothing about the order, and the copy says so: a report
 * button that quietly cancelled an order would be the worst possible surprise.
 *
 * Once reported, and while Sougouba has not closed the report, the same screen
 * is where the shop writes again: the conversation so far, and a message to
 * add to it — an answer to what was asked, or something it forgot to say.
 *
 * Both take up to three photos — the bag as it was left, a receipt, a
 * screenshot. They go up when the report or the message is sent, first, so
 * neither is ever in the back office naming photos still on the phone.
 */

/**
 * Send the photos of a report or of a message to Storage, in order, and return
 * their paths. A format the API refuses never got this far (`DisputePhotoPicker`).
 */
async function uploadPhotos(orderId: ID, photos: PickedImage[]): Promise<string[]> {
  const paths: string[] = [];
  for (const photo of photos) {
    const type = mediaImageType(photo);
    if (!type) continue;
    paths.push(await ordersApi.uploadShopIssuePhoto(orderId, photo, type));
  }
  return paths;
}

export default function BusinessOrderReportScreen() {
  const t = useT();
  const { id } = useLocalSearchParams<{ id: string }>();
  const colors = useThemeColors();

  const [order, setOrder] = useState<Order | null>(null);
  const [loading, setLoading] = useState(true);
  const [reason, setReason] = useState<ShopIssueReason | null>(null);
  const [message, setMessage] = useState('');
  const [photos, setPhotos] = useState<PickedImage[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    ordersApi
      .getOrderById(id)
      .then((found) => {
        if (active) setOrder(found ?? null);
      })
      .catch(() => undefined)
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [id]);

  async function submit() {
    if (!order || !reason || busy) return;
    if (message.trim().length < 5) {
      setError(t('business.orderReport.describe'));
      return;
    }
    setError(null);
    setBusy(true);
    try {
      const attachments = await uploadPhotos(order.id, photos);
      await ordersApi.reportShopIssue(order.id, { reason, message: message.trim(), ...(attachments.length ? { attachments } : {}) });
      // Back to the order, which reads itself again on focus and shows the report.
      router.back();
    } catch (e) {
      // The server's own sentence when the refusal is ours to fix ("already
      // reported"); the generic one when something is simply broken.
      setError(e instanceof ApiError && e.isClientError && e.message ? e.message : t('business.orderReport.failed'));
    } finally {
      setBusy(false);
    }
  }

  /** A message added to the report already made on this order: words, photos, or both. */
  async function reply() {
    if (!order || busy) return;
    if (message.trim().length === 0 && photos.length === 0) {
      setError(t('business.orderReport.replyEmpty'));
      return;
    }
    setError(null);
    setBusy(true);
    try {
      await ordersApi.replyToShopIssue(order.id, message.trim(), await uploadPhotos(order.id, photos));
      // Back to the order, which reads itself again on focus and shows the message.
      router.back();
    } catch (e) {
      // The server's own sentence when the report was closed meanwhile; the generic one otherwise.
      setError(e instanceof ApiError && e.isClientError && e.message ? e.message : t('business.orderReport.replyFailed'));
    } finally {
      setBusy(false);
    }
  }

  const replying = canReplyToShopIssue(order?.shopIssue);

  return (
    <SafeAreaView className="flex-1 bg-background" edges={['top', 'bottom']}>
      <BackHeader title={t(replying ? 'business.orderReport.reply' : 'business.orderReport.title')} />

      {loading ? (
        <View className="px-5 gap-4">
          <Skeleton height={40} radius={12} />
          <Skeleton height={180} radius={20} />
        </View>
      ) : !order ? (
        <View className="flex-1 items-center justify-center">
          <EmptyState
            icon={Flag}
            title={t('business.orderDetail.notFoundTitle')}
            description={t('business.orderDetail.notFoundBody')}
          />
        </View>
      ) : replying && order.shopIssue ? (
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} className="flex-1">
          <ScrollView
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ padding: 20, paddingBottom: 40, gap: 20 }}
          >
            <View className="rounded-[20px] border-[1.5px] border-border bg-card p-4 gap-3">
              <Text variant="caption" weight="bold">
                {t(shopIssueKey(order.shopIssue.reason))}
              </Text>
              <ShopIssueMessages issue={order.shopIssue} />
            </View>

            <Input
              label={t('business.orderReport.yourMessage')}
              value={message}
              onChangeText={(text) => {
                setMessage(text);
                setError(null);
              }}
              multiline
              autoCapitalize="sentences"
              error={error ?? undefined}
            />

            <View className="gap-2">
              <DisputePhotoPicker photos={photos} onChange={setPhotos} disabled={busy} />
              <Text variant="caption" tone="muted" className="text-[11px]">
                {t('business.orderReport.photosHint')}
              </Text>
            </View>

            <Button label={t('business.orderReport.send')} variant="primary" size="lg" fullWidth loading={busy} onPress={reply} />
          </ScrollView>
        </KeyboardAvoidingView>
      ) : !canReportShopIssue(order) ? (
        <View className="flex-1 items-center justify-center">
          <EmptyState
            icon={Flag}
            title={order.shopIssue ? t('business.orderReport.alreadyTitle') : t('business.orderReport.unavailableTitle')}
            description={order.shopIssue ? t('business.orderReport.alreadyBody') : t('business.orderReport.unavailableBody')}
          />
        </View>
      ) : (
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} className="flex-1">
          <ScrollView
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ padding: 20, paddingBottom: 40, gap: 20 }}
          >
            <Text variant="caption" tone="muted" className="text-[13px] leading-[19px]">
              {t('business.orderReport.note')}
            </Text>

            <View className="gap-2.5">
              {shopIssueReasons.map((key) => {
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
                      {t(shopIssueKey(key))}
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

            <Input
              label={t('business.orderReport.whatHappened')}
              value={message}
              onChangeText={(text) => {
                setMessage(text);
                setError(null);
              }}
              multiline
              autoCapitalize="sentences"
              error={error ?? undefined}
              required
            />

            <View className="gap-2">
              <DisputePhotoPicker photos={photos} onChange={setPhotos} disabled={busy} />
              <Text variant="caption" tone="muted" className="text-[11px]">
                {t('business.orderReport.photosHint')}
              </Text>
            </View>

            <Button
              label={t('business.orderReport.submit')}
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
