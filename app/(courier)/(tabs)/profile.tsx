import { router, useFocusEffect } from 'expo-router';
import {
  Bike,
  Camera,
  Car,
  ChevronRight,
  Landmark,
  LogOut,
  Moon,
  Motorbike,
  Phone,
  Route,
  ShieldCheck,
  Star,
  Sun,
  Trash2,
} from 'lucide-react-native';
import { useCallback } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Switch, View } from 'react-native';

import { DeleteAccountSheet } from '@/components/auth/DeleteAccountSheet';
import { CourierGate, CourierSlabSurface, onCourierSlab } from '@/components/courier';
import { Avatar, LanguageToggle, Reveal, Text } from '@/components/ui';
import { pickupLegNote } from '@/data/deliveryPricing';
import { useDeliveryPricing } from '@/data/queries';
import type { VehicleType } from '@/data/types';
import { useThemeColors } from '@/hooks/useColorScheme';
import { useCourierEarnings } from '@/hooks/useCourierEarnings';
import { useCourierPayouts } from '@/hooks/useCourierPayouts';
import { useCourierPhoto } from '@/hooks/useCourierPhoto';
import { useCourierProfile } from '@/hooks/useCourierProfile';
import { useDeleteAccount } from '@/hooks/useDeleteAccount';
import { useSignOut } from '@/hooks/useSignOut';
import { useTabBarInset } from '@/hooks/useTabBarInset';
import { formatCad, formatMonthYear, formatRating } from '@/lib/format';
import { formatDistance } from '@/lib/geo';
import { useT } from '@/lib/i18n/useT';
import { mediaUrl } from '@/lib/media';
import { routes } from '@/lib/routes';
import { VEHICLE_KEYS } from '@/lib/validation/courier';
import { useSessionStore } from '@/store/useSessionStore';
import { useThemeStore } from '@/store/useThemeStore';
import { shadows } from '@/theme/shadows';
import { mustard, neutral } from '@/theme/tokens';

const VEHICLE_ICONS: Record<VehicleType, typeof Bike> = {
  bike: Bike,
  // `scooter` is the stored value; "Moto" is what it is called everywhere a
  // human reads it (see VEHICLE_KEYS), so the glyph follows the label.
  scooter: Motorbike,
  car: Car,
};

/**
 * The courier's own page.
 *
 * Built as an identity card rather than as a settings list: the merchant and
 * customer profiles are places you go to change something, but a courier's is
 * the record of what they have done — the platform's side of a relationship
 * where they are the one out in the weather. So the run count, the rating and
 * the kilometres are the page, and the switches are underneath it.
 *
 * A new courier has no rating, and the screen says "nouveau" rather than
 * printing "0,0 ★" — a zero here reads as a bad courier, not as an absent one.
 */
export default function CourierProfileScreen() {
  // `useT` also subscribes to the language, which the locale-formatted
  // earnings, distances and join date on this screen need.
  const t = useT();
  // The rates the back office holds — what a run is actually paid on.
  const pricing = useDeliveryPricing();
  const { rates } = pricing;
  const pickupKey = pickupLegNote(pricing);
  const pickupNote = pickupKey ? ('params' in pickupKey ? t(pickupKey.key, pickupKey.params) : t(pickupKey.key)) : null;
  const tabBarInset = useTabBarInset();
  const colors = useThemeColors();
  const user = useSessionStore((s) => s.user);
  const { confirmSignOut } = useSignOut();
  const { confirmDeleteAccount, sheet: deleteAccountSheet } = useDeleteAccount();
  const preference = useThemeStore((s) => s.preference);
  const setPreference = useThemeStore((s) => s.setPreference);
  const isDark = preference === 'dark';

  const { courier, loading, gate, reload } = useCourierProfile();
  const photo = useCourierPhoto(courier?.id, reload);
  // Summed by the database over the whole history.
  const { allTimeRuns, allTimeKm, allTimeCad } = useCourierEarnings(courier?.id);
  const allTime = { runCount: allTimeRuns, distanceKm: allTimeKm, earningsCad: allTimeCad };
  const payouts = useCourierPayouts(courier?.status === 'approved');
  const reloadPayouts = payouts.reload;

  useFocusEffect(
    useCallback(() => {
      void reload();
      void reloadPayouts();
    }, [reload, reloadPayouts])
  );

  if (loading) return null;
  if (gate) {
    return <CourierGate state={gate} reason={courier?.statusReason} onRefresh={reload} />;
  }
  if (!courier) return null;

  const VehicleIcon = VEHICLE_ICONS[courier.vehicle];
  const rated = courier.deliveryCount > 0 && courier.rating > 0;

  return (
    <View className="flex-1 bg-background">
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: tabBarInset + 28 }}
      >
        {/* The slab, opened up: the same graphite-and-mustard surface the other
            two courier screens carry, tall enough to hold a portrait.
            The avatar sits *inside* it rather than straddling the bottom edge —
            centred on the seam it landed on top of the vehicle and status chips,
            which is the kind of collision that only shows up once there is a
            real name in it. The card below straddles the seam instead: it is a
            rectangle, so it can overlap without covering anything. */}
        <CourierSlabSurface topPadding={16} bottomPadding={56}>
          <View className="items-center gap-3 px-5">
            {/* The portrait is the control: touching it takes or chooses the
                photo the customer is shown at the door. The camera badge says
                so — an avatar alone does not look like something to press. */}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('courier.photo.choose')}
              disabled={photo.saving}
              onPress={photo.pick}
              className="rounded-full active:opacity-80"
              style={{ padding: 4, borderRadius: 999, backgroundColor: onCourierSlab.fill }}
            >
              <Avatar uri={mediaUrl(courier.photoUrl) ?? undefined} fullName={courier.fullName} size={82} />
              <View
                className="absolute bottom-0 right-0 w-8 h-8 rounded-full items-center justify-center"
                style={{ backgroundColor: onCourierSlab.accent }}
              >
                {photo.saving ? (
                  <ActivityIndicator size="small" color={neutral[900]} />
                ) : (
                  <Camera size={16} color={neutral[900]} strokeWidth={2.2} />
                )}
              </View>
            </Pressable>

            <View className="items-center gap-2.5">
              <Text variant="label" style={{ color: onCourierSlab.accent }} className="text-[10px]">
                {t('courier.profile.roleLabel')}
              </Text>
              <Text
                variant="title"
                weight="bold"
                numberOfLines={1}
                style={{ color: onCourierSlab.text }}
                className="text-[24px] leading-[29px]"
              >
                {courier.fullName}
              </Text>
              <View className="flex-row items-center gap-2">
                <View
                  className="flex-row items-center gap-1.5 rounded-full px-2.5 py-1"
                  style={{ backgroundColor: onCourierSlab.fill }}
                >
                  <VehicleIcon size={13} color={onCourierSlab.muted} strokeWidth={2} />
                  <Text
                    variant="caption"
                    weight="semibold"
                    className="text-[11px]"
                    style={{ color: onCourierSlab.muted }}
                  >
                    {t(VEHICLE_KEYS[courier.vehicle])}
                    {courier.plate ? ` · ${courier.plate}` : ''}
                  </Text>
                </View>
                <View
                  className="flex-row items-center gap-1.5 rounded-full px-2.5 py-1"
                  style={{ backgroundColor: onCourierSlab.fill }}
                >
                  <ShieldCheck size={13} color={onCourierSlab.accent} strokeWidth={2.2} />
                  <Text
                    variant="caption"
                    weight="semibold"
                    className="text-[11px]"
                    style={{ color: onCourierSlab.accent }}
                  >
                    {t('courier.profile.approved')}
                  </Text>
                </View>
              </View>
            </View>
          </View>
        </CourierSlabSurface>

        {/* Lifted onto the seam. The shadow is what makes the overlap read as
            one card in front of the header rather than as a header that ends
            in the wrong place. */}
        <View className="px-5 gap-4" style={{ marginTop: -34 }}>
          <Reveal>
            <View className="rounded-[20px] bg-card px-4 py-4 flex-row" style={shadows.floating}>
              <Stat
                // The count in the orders table, not the file's own
                // `deliveryCount`. The two disagree by design — a seeded courier
                // carries months of tenure and only the last few weeks of
                // orders — and the Courses tab one swipe away prints the table's
                // figure. A profile claiming 686 over a history holding 99 is
                // the app contradicting itself in front of the user.
                value={String(allTime.runCount > 0 ? allTime.runCount : courier.deliveryCount)}
                label={t('courier.profile.stats.runs')}
              />
              <Stat
                value={rated ? formatRating(courier.rating) : '—'}
                label={t(rated ? 'courier.profile.stats.rating' : 'courier.profile.stats.newcomer')}
                icon={rated ? Star : undefined}
                divided
              />
              <Stat
                value={formatDistance(allTime.distanceKm)}
                label={t('courier.profile.stats.travelled')}
                divided
              />
            </View>
          </Reveal>

          <Reveal index={1}>
            <View className="rounded-[20px] bg-card p-4 gap-3.5">
              <Text variant="label" tone="muted" className="text-[10px]">
                {t('courier.profile.yourFile')}
              </Text>
              <Row icon={Phone} label={t('courier.profile.phone')} value={courier.phone} colors={colors} />
              <Row icon={Route} label={t('courier.profile.sector')} value={courier.city} colors={colors} />
              {/* Absent on the eight seeded couriers, who predate in-app
                  registration — the rows are not drawn empty. */}
              {courier.insurance ? (
                <Row
                  icon={ShieldCheck}
                  label={t('courier.profile.insurance')}
                  value={t('courier.insuranceLine', {
                    insurer: courier.insurance.insurerName,
                    expiry: courier.insurance.expiry,
                  })}
                  colors={colors}
                />
              ) : null}
              {/* The vehicle and its papers, and the way to ask for them to be
                  changed: a renewed insurance, another vehicle, a corrected
                  name. Says so first when the insurance needs attention — once
                  it has run out, the server refuses the shift. */}
              <FileRow
                label={t('courier.vehicleFile.row')}
                value={
                  courier.insuranceStanding === 'expired'
                    ? t('courier.vehicleFile.insuranceExpired')
                    : courier.insuranceStanding === 'expiring'
                      ? t('courier.vehicleFile.insuranceExpiring')
                      : t(VEHICLE_KEYS[courier.vehicle])
                }
                alert={courier.insuranceStanding === 'expired' || courier.insuranceStanding === 'expiring'}
                onPress={() => router.push(routes.courierVehicle)}
                colors={colors}
              />
              {/* Stripe's status, not a bank number: the account lives with
                  Stripe and this app never holds it. Tappable while there is
                  something left to do there. */}
              <PayoutRow
                label={t('courier.profile.payouts')}
                value={t(`courier.payouts.row.${payouts.state}`)}
                actionable={payouts.state === 'setup' || payouts.state === 'review'}
                busy={payouts.settingUp}
                onPress={payouts.setUp}
                colors={colors}
              />
              {payouts.error ? (
                <Text variant="caption" tone="destructive" className="text-[12px] leading-[18px]">
                  {payouts.error}
                </Text>
              ) : null}
              <Row
                icon={Star}
                label={t('courier.profile.memberSince')}
                value={capitalise(formatMonthYear(courier.joinedAt))}
                colors={colors}
              />
            </View>
          </Reveal>

          <Reveal index={2}>
            <View className="rounded-[20px] bg-card p-4 gap-3">
              <Text variant="label" tone="muted" className="text-[10px]">
                {t('courier.profile.yourPay')}
              </Text>
              <Rate label={t('courier.profile.baseFare')} value={t('courier.baseFarePerRun', { amount: formatCad(rates.baseFareCad) })} />
              <Rate label="Distance" value={t('courier.perKm', { amount: formatCad(rates.perKmCad) })} />
              {rates.perMinCad > 0 ? <Rate label={t('courier.profile.travelTime')} value={t('courier.perMin', { amount: formatCad(rates.perMinCad) })} /> : null}
              <Rate label={t('courier.profile.tips')} value={t('courier.allYours')} />
              {pickupNote ? (
                <Text variant="caption" tone="muted" className="text-[12px] leading-[18px]">
                  {pickupNote}
                </Text>
              ) : null}
              <View className="h-px bg-border mt-0.5" />
              <View className="flex-row items-baseline justify-between">
                <Text variant="caption" weight="bold" className="text-[14px]">
                  {t('courier.profile.lifetimeEarnings')}
                </Text>
                <Text
                  weight="bold"
                  className="text-[19px]"
                  style={{ fontVariant: ['tabular-nums'] }}
                >
                  {formatCad(allTime.earningsCad)}
                </Text>
              </View>
            </View>
          </Reveal>

          <Reveal index={3}>
            <View className="rounded-[20px] bg-card overflow-hidden">
              <View className="flex-row items-center gap-3 p-4">
                <View className="w-9 h-9 items-center justify-center rounded-full bg-muted">
                  {isDark ? (
                    <Moon size={17} color={colors.mutedForeground} strokeWidth={2} />
                  ) : (
                    <Sun size={17} color={colors.mutedForeground} strokeWidth={2} />
                  )}
                </View>
                <Text variant="caption" weight="bold" className="flex-1 text-[14px]">
                  {t('common.preferences.darkMode')}
                </Text>
                <Switch
                  value={isDark}
                  onValueChange={(on) => setPreference(on ? 'dark' : 'light')}
                  trackColor={{ false: colors.border, true: colors.primary }}
                />
              </View>
              <View className="h-px bg-border ml-16" />
              <LanguageToggle />
            </View>
          </Reveal>

          {/* Separated from the card above by a full section gap, not a
              hairline: signing out is not another setting in the same list, and
              the space is what stops a thumb reaching for the theme switch from
              finding it. */}
          <Reveal index={4}>
            <Pressable
              accessibilityRole="button"
              onPress={confirmSignOut}
              className="flex-row items-center gap-3 rounded-[20px] bg-card p-4 active:opacity-80"
            >
              <View className="w-9 h-9 items-center justify-center rounded-full bg-destructive/10">
                <LogOut size={17} color={colors.destructive} strokeWidth={2} />
              </View>
              <View className="flex-1 gap-0.5">
                <Text variant="caption" weight="bold" tone="destructive" className="text-[14px]">
                  {t('courier.profile.signOut')}
                </Text>
                <Text variant="caption" tone="muted" numberOfLines={1} className="text-[12px]">
                  {user?.email}
                </Text>
              </View>
              <ChevronRight size={16} color={colors.mutedForeground} strokeWidth={2} />
            </Pressable>
          </Reveal>

          <Reveal index={5}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('common.deleteAccount.action')}
              onPress={confirmDeleteAccount}
              className="flex-row items-center gap-3 rounded-[20px] bg-card p-4 active:opacity-80"
            >
              <View className="w-9 h-9 items-center justify-center rounded-full bg-destructive/10">
                <Trash2 size={17} color={colors.destructive} strokeWidth={2} />
              </View>
              <Text variant="caption" weight="bold" tone="destructive" className="flex-1 text-[14px]">
                {t('common.deleteAccount.action')}
              </Text>
            </Pressable>
          </Reveal>
        </View>
      </ScrollView>

      <DeleteAccountSheet {...deleteAccountSheet} />
    </View>
  );
}

function Stat({
  value,
  label,
  icon: Icon,
  divided = false,
}: {
  value: string;
  label: string;
  icon?: typeof Star;
  divided?: boolean;
}) {
  return (
    <View className="flex-1 flex-row">
      {divided ? <View className="w-px bg-border my-0.5" /> : null}
      <View className={`flex-1 items-center gap-1 ${divided ? 'pl-2' : 'pr-2'}`}>
        <View className="flex-row items-center gap-1">
          {Icon ? <Icon size={14} color={mustard[500]} fill={mustard[500]} strokeWidth={0} /> : null}
          <Text
            variant="title"
            weight="bold"
            numberOfLines={1}
            className="text-[20px] leading-[24px]"
            style={{ fontVariant: ['tabular-nums'] }}
          >
            {value}
          </Text>
        </View>
        <Text variant="caption" tone="muted" numberOfLines={1} className="text-[11px]">
          {label}
        </Text>
      </View>
    </View>
  );
}

function Row({
  icon: Icon,
  label,
  value,
  colors,
}: {
  icon: typeof Bike;
  label: string;
  value: string;
  colors: { mutedForeground: string };
}) {
  return (
    <View className="flex-row items-center gap-3">
      <Icon size={16} color={colors.mutedForeground} strokeWidth={2} />
      <Text variant="caption" tone="muted" className="flex-1 text-[13px]">
        {label}
      </Text>
      <Text variant="caption" weight="bold" numberOfLines={1} className="text-[13px]">
        {value}
      </Text>
    </View>
  );
}

/** The row that opens the courier's vehicle and papers. Its value turns to a warning when the insurance needs attention. */
function FileRow({
  label,
  value,
  alert,
  onPress,
  colors,
}: {
  label: string;
  value: string;
  alert: boolean;
  onPress: () => void;
  colors: { mutedForeground: string; primary: string; destructive: string };
}) {
  const tint = alert ? colors.destructive : colors.primary;
  return (
    <Pressable accessibilityRole="button" onPress={onPress} hitSlop={{ top: 10, bottom: 10 }} className="flex-row items-center gap-3 active:opacity-70">
      <Bike size={16} color={colors.mutedForeground} strokeWidth={2} />
      <Text variant="caption" tone="muted" className="flex-1 text-[13px]">
        {label}
      </Text>
      <Text variant="caption" weight="bold" numberOfLines={1} className="text-[13px]" style={{ color: tint }}>
        {value}
      </Text>
      <ChevronRight size={15} color={tint} strokeWidth={2.2} />
    </Pressable>
  );
}

function PayoutRow({
  label,
  value,
  actionable,
  busy,
  onPress,
  colors,
}: {
  label: string;
  value: string;
  actionable: boolean;
  busy: boolean;
  onPress: () => void;
  colors: { mutedForeground: string; primary: string };
}) {
  const content = (
    <>
      <Landmark size={16} color={colors.mutedForeground} strokeWidth={2} />
      <Text variant="caption" tone="muted" className="flex-1 text-[13px]">
        {label}
      </Text>
      <Text
        variant="caption"
        weight="bold"
        numberOfLines={1}
        className="text-[13px]"
        style={actionable ? { color: colors.primary } : undefined}
      >
        {value}
      </Text>
      {actionable ? (
        busy ? (
          <ActivityIndicator size="small" color={colors.primary} />
        ) : (
          <ChevronRight size={15} color={colors.primary} strokeWidth={2.2} />
        )
      ) : null}
    </>
  );

  if (!actionable) return <View className="flex-row items-center gap-3">{content}</View>;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ busy }}
      disabled={busy}
      onPress={onPress}
      // Taller than the rows around it: this one is a control, and 44 pt is the
      // floor for something a thumb has to hit.
      hitSlop={{ top: 10, bottom: 10 }}
      className="flex-row items-center gap-3 active:opacity-70"
    >
      {content}
    </Pressable>
  );
}

function Rate({ label, value }: { label: string; value: string }) {
  return (
    <View className="flex-row items-baseline justify-between gap-3">
      <Text variant="caption" tone="muted" className="text-[13px]">
        {label}
      </Text>
      <Text variant="caption" weight="bold" className="text-[13px]">
        {value}
      </Text>
    </View>
  );
}

function capitalise(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1);
}
