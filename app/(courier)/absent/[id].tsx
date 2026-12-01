import { Image } from 'expo-image';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { Camera, DoorClosed, Hourglass, MessageSquare } from 'lucide-react-native';
import { useCallback, useEffect, useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { BackHeader, Button, EmptyState, Skeleton, Text } from '@/components/ui';
import { ordersApi } from '@/data/api';
import { ApiError } from '@/data/http';
import type { AbsentWait, Order } from '@/data/types';
import { useThemeColors } from '@/hooks/useColorScheme';
import { useImagePicker } from '@/hooks/useImagePicker';
import { useT } from '@/lib/i18n/useT';
import { dynamicRoutes } from '@/lib/routes';
import { useDispatchStore } from '@/store/useDispatchStore';

/** How long the wait is said to be when the server has not named its figure — the back office sets the real one. */
const WAIT_MINUTES = 5;

/**
 * Nobody answers the door.
 *
 * What a courier did until now was write a report and stand there, waiting for
 * someone in the back office to read it. The big platforms give the courier a
 * procedure instead, and this is it: write to the customer, tell them and wait
 * a few minutes, then leave the order at the door with a photo. The run is
 * complete and paid; nobody had to be awake to decide.
 *
 * The wait is the server's. It starts when the server says so, the customer is
 * told in the same call, and « Déposer à la porte » is refused until the
 * server's clock says the wait is over — this screen only counts along. A
 * customer who turns up meanwhile hands over their code as on any delivery.
 */
export default function CourierAbsentScreen() {
  const t = useT();
  const colors = useThemeColors();
  const { id } = useLocalSearchParams<{ id: string }>();
  const imagePicker = useImagePicker();
  const setActiveOrder = useDispatchStore((s) => s.setActiveOrder);

  // `undefined` while reading.
  const [order, setOrder] = useState<Order | null | undefined>(undefined);
  // `undefined` from a server that does not know the procedure yet.
  const [wait, setWait] = useState<AbsentWait | null | undefined>(null);
  // The length of a wait as the back office has set it, for the step that announces it.
  const [waitMinutes, setWaitMinutes] = useState(WAIT_MINUTES);
  const [photo, setPhoto] = useState<{ uri: string; mimeType: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const now = useNow(wait ? 1000 : null);

  const load = useCallback(async () => {
    const [found, incident] = await Promise.all([ordersApi.getOrderById(id), ordersApi.getCourierIncident(id)]);
    setOrder(found ?? null);
    setWait(incident === undefined ? undefined : incident.wait);
    if (incident?.waitMinutes) setWaitMinutes(incident.waitMinutes);
  }, [id]);

  // Read again on every return — from the chat, from the camera, from the proof screen.
  useFocusEffect(
    useCallback(() => {
      load().catch(() => setOrder((current) => current ?? null));
    }, [load])
  );

  async function start() {
    if (busy) return;
    setError(null);
    setBusy(true);
    try {
      setWait((await ordersApi.startCustomerAbsentWait(id)).wait);
    } catch (e) {
      // The server's own sentence when the refusal is the courier's to act on; the generic one when something is broken.
      setError(e instanceof ApiError && e.isClientError && e.message ? e.message : t('courier.absent.startFailed'));
    } finally {
      setBusy(false);
    }
  }

  async function takePhoto() {
    // Camera only: this is a picture of the order where it was left, taken now.
    const image = await imagePicker.takePhoto({ quality: 0.6 });
    if (!image) return;
    setError(null);
    setPhoto({ uri: image.uri, mimeType: image.mimeType ?? mimeFromUri(image.uri) });
  }

  async function leave() {
    if (busy) return;
    if (!photo) {
      setError(t('courier.absent.photoRequired'));
      return;
    }
    setError(null);
    setBusy(true);
    try {
      // The photo first, then the run closes on its path — the same two steps as any photo proof.
      const imagePath = await ordersApi.uploadDeliveryPhoto(id, photo.uri, photo.mimeType);
      await ordersApi.completeDelivery(id, { method: 'photo', imagePath, leftAtDoor: true, note: t('courier.absent.note') });
      // The run is over: clear it before leaving, or the missions screen docks a finished delivery.
      setActiveOrder(null);
      router.back();
    } catch (e) {
      // "Attendez encore 2 min…" — the server's clock, not this phone's, has the last word.
      setError(e instanceof ApiError && e.message ? e.message : t('common.genericError'));
    } finally {
      setBusy(false);
    }
  }

  const atTheDoor = order?.status === 'out_for_delivery' && Boolean(order.delivery);
  const leftMs = wait ? Date.parse(wait.readyAt) - now : 0;
  const waitOver = Boolean(wait) && leftMs <= 0;
  const minutes = wait?.minutes ?? waitMinutes;

  return (
    <SafeAreaView className="flex-1 bg-background" edges={['top', 'bottom']}>
      <BackHeader title={t('courier.absent.title')} />

      {order === undefined ? (
        <View className="px-5 gap-4">
          <Skeleton height={90} radius={20} />
          <Skeleton height={160} radius={20} />
        </View>
      ) : !order || !atTheDoor ? (
        <View className="flex-1 items-center justify-center">
          <EmptyState
            icon={DoorClosed}
            title={order ? t('courier.absent.notAtDoorTitle') : t('courier.reportState.notFoundTitle')}
            description={order ? t('courier.absent.notAtDoorBody') : t('courier.delivery.notFound')}
          />
        </View>
      ) : wait === undefined ? (
        <View className="flex-1 items-center justify-center">
          <EmptyState icon={DoorClosed} title={t('courier.absent.unavailableTitle')} description={t('courier.absent.unavailableBody')} />
        </View>
      ) : (
        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ padding: 20, paddingBottom: 40, gap: 16 }}>
          <View className="gap-1">
            <Text variant="subtitle" weight="bold" className="text-[19px]">
              {order.deliveryAddress.street}
            </Text>
            <Text variant="caption" tone="muted" className="text-[13px] leading-[19px]">
              {t('courier.absent.intro')}
            </Text>
          </View>

          {/* 1 — a word to the customer. There is no number to call: the chat is how a courier reaches them. */}
          <Step title={t('courier.absent.step1Title')} body={t('courier.absent.step1Body')} done={Boolean(wait)}>
            <Button
              label={t('courier.absent.message')}
              variant="outline"
              fullWidth
              icon={<MessageSquare size={16} color={colors.foreground} strokeWidth={2} />}
              onPress={() => router.push({ pathname: dynamicRoutes.courierChat, params: { id: order.id } })}
            />
          </Step>

          {/* 2 — the wait, started and counted by the server. */}
          {!wait ? (
            <Step title={t('courier.absent.step2Title', { minutes })} body={t('courier.absent.step2Body')}>
              <Button label={t('courier.absent.start')} variant="primary" size="lg" fullWidth loading={busy} onPress={start} />
            </Step>
          ) : !waitOver ? (
            <View className="rounded-[20px] bg-card p-5 items-center gap-2">
              <Hourglass size={22} color={colors.secondary} strokeWidth={1.8} />
              <Text variant="caption" weight="bold">
                {t('courier.absent.waitingTitle')}
              </Text>
              <Text weight="bold" className="text-[40px] leading-[46px]" style={{ fontVariant: ['tabular-nums'] }} accessibilityLiveRegion="polite">
                {clock(leftMs)}
              </Text>
              <Text variant="caption" tone="muted" className="text-[13px] text-center">
                {t('courier.absent.waitingBody')}
              </Text>
            </View>
          ) : null}

          {/* The customer came after all: the ordinary hand-over, with their code. */}
          {wait ? (
            <Button
              label={t('courier.absent.arrived')}
              variant="outline"
              fullWidth
              onPress={() => router.replace({ pathname: dynamicRoutes.courierProof, params: { id: order.id } })}
            />
          ) : null}

          {/* 3 — the order at the door, and the photo that says so. */}
          {waitOver ? (
            <Step title={t('courier.absent.step3Title')} body={t('courier.absent.step3Body')}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t(photo ? 'courier.proof.retakePhoto' : 'courier.proof.takePhoto')}
                onPress={takePhoto}
                className="h-[220px] rounded-[20px] border-[1.5px] border-dashed border-borderStrong items-center justify-center overflow-hidden bg-background"
              >
                {photo ? (
                  <Image source={{ uri: photo.uri }} style={{ width: '100%', height: '100%' }} contentFit="cover" />
                ) : (
                  <View className="items-center gap-2">
                    <Camera size={26} color={colors.mutedForeground} strokeWidth={1.6} />
                    <Text variant="caption" tone="muted">
                      {t('courier.proof.tapToShoot')}
                    </Text>
                  </View>
                )}
              </Pressable>
              <Button label={t('courier.absent.confirm')} variant="primary" size="lg" fullWidth loading={busy} onPress={leave} />
            </Step>
          ) : null}

          {error ? (
            <Text variant="caption" tone="destructive" className="text-center">
              {error}
            </Text>
          ) : null}
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

/** One step of the procedure: what to do, and the thing to do it with. Dimmed once it is behind. */
function Step({ title, body, done, children }: { title: string; body: string; done?: boolean; children: React.ReactNode }) {
  return (
    <View className="rounded-[20px] bg-card p-4 gap-3" style={done ? { opacity: 0.6 } : undefined}>
      <View className="gap-1">
        <Text variant="caption" weight="bold" className="text-[14px]">
          {title}
        </Text>
        <Text variant="caption" tone="muted" className="text-[13px] leading-[19px]">
          {body}
        </Text>
      </View>
      {children}
    </View>
  );
}

/** The time, once a `everyMs` — or not at all while there is nothing to count. */
function useNow(everyMs: number | null): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (everyMs === null) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), everyMs);
    return () => clearInterval(timer);
  }, [everyMs]);
  return now;
}

/** `4:07` — what is left of the wait. */
function clock(ms: number): string {
  const seconds = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

function mimeFromUri(uri: string): string {
  const ext = uri.split('?')[0].split('.').pop()?.toLowerCase();
  if (ext === 'png') return 'image/png';
  if (ext === 'heic') return 'image/heic';
  return 'image/jpeg';
}
