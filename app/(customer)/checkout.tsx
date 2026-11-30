import { useFocusEffect, router } from 'expo-router';
import { useStripe } from '@stripe/stripe-react-native';
import { ChevronRight, Lock, MapPin, Sparkles, Store, Tag } from 'lucide-react-native';
import { useCallback, useEffect, useState } from 'react';
import { Pressable, ScrollView, Switch, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import {
  DeliveryInstructionsForm,
  instructionsFrom,
  kept,
  UnavailableItemsSheet,
  UnavailableTag,
  type DeliveryInstructionsValue,
} from '@/components/customer';
import { BackHeader, Button, Input, PriceSummary, Text } from '@/components/ui';
import { dialog } from '@/lib/dialog';
import { useT } from '@/lib/i18n/useT';
import { useThemeColors } from '@/hooks/useColorScheme';
import { ordersApi, loyaltyApi } from '@/data/api';
import { DEFAULT_LOYALTY_RATES, maxRedeemablePoints, pointsToDiscountCad } from '@/data/loyalty';
import { roundCad } from '@/data/taxes';
import { useCartDetails } from '@/hooks/useCartDetails';
import { formatCad } from '@/lib/format';
import { dynamicRoutes, routes } from '@/lib/routes';
import { isShopOpen, shopDay, shopStatusLine } from '@/lib/shopHours';
import { useCartStore } from '@/store/useCartStore';
import { useSessionStore } from '@/store/useSessionStore';
import { ApiError } from '@/data/http';

export default function CheckoutScreen() {
  const t = useT();
  const colors = useThemeColors();
  const user = useSessionStore((s) => s.user);
  const clearCart = useCartStore((s) => s.clear);
  const removeItem = useCartStore((s) => s.removeItem);
  const setQty = useCartStore((s) => s.setQty);
  const {
    lines,
    vendor,
    subtotalCad,
    gstCad,
    qstCad,
    deliveryFeeCad,
    deliveryDistanceKm,
    totalCad,
  } = useCartDetails();

  // Every order is paid in the app, through Stripe's payment sheet. Sougouba
  // never holds a card: the sheet collects it, Stripe keeps it, and this screen
  // only ever sees "paid" or "not paid".
  const { initPaymentSheet, presentPaymentSheet } = useStripe();

  const [placing, setPlacing] = useState(false);
  // Lines the shop cannot sell as asked — sold out, short, withdrawn — as the
  // server listed them: tagged in the item list and laid out in a sheet, until
  // the cart no longer asks for more than there is.
  const [refused, setRefused] = useState<ordersApi.RefusedLine[]>([]);
  const [refusedOpen, setRefusedOpen] = useState(false);
  // Refused after Stripe took the money — the API refunded it, and the sheet says so.
  const [refusedAfterPaying, setRefusedAfterPaying] = useState(false);
  useEffect(() => {
    setRefused((current) => {
      const still = current.filter((r) => {
        const line = lines.find(({ item }) => item.productId === r.productId);
        return line !== undefined && (r.withdrawn || line.item.qty > r.available);
      });
      return still.length === current.length ? current : still;
    });
  }, [lines]);
  useEffect(() => {
    if (refused.length === 0) setRefusedOpen(false);
  }, [refused.length]);

  // The shop closed while the cart was waiting. The cart is kept; paying is
  // not offered. The server refuses a closed shop anyway, before any money
  // moves — this only says so before the tap instead of after it.
  const shopClosed = vendor ? !isShopOpen(vendor) : false;

  // One of the shopper's own saved addresses — the API refuses anything else,
  // because it prices the delivery from the geocoded point it stored. An account
  // with none is sent to add one rather than paying for a delivery to nowhere.
  const address = user?.addresses.find((a) => a.isDefault) ?? user?.addresses[0] ?? null;

  // Door code, apartment, note and hand-over, prefilled from the address and
  // re-read when the shopper switches address. Sent with the order, which the
  // API copies and remembers on the address for next time.
  const [instructions, setInstructions] = useState<DeliveryInstructionsValue>(() => instructionsFrom(address));
  useEffect(() => {
    setInstructions(instructionsFrom(address));
    // Keyed on the id: re-prefilling on every render would wipe what is being typed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [address?.id]);

  // Points Sougouba. `redeemablePoints` is a preview only — the same 20 % cap
  // (`maxRedeemablePoints`) is recomputed and enforced for real inside
  // `ordersApi.createOrder`, against the balance the mock backend measures at
  // that moment, not the one this screen fetched a few seconds ago.
  const [pointsBalance, setPointsBalance] = useState(0);
  // The cap and the rate as the back office has them: a preview at the app's
  // own 20 % would promise a discount the server then charges differently.
  const [pointsRates, setPointsRates] = useState(DEFAULT_LOYALTY_RATES);
  const [usePoints, setUsePoints] = useState(false);
  useFocusEffect(
    useCallback(() => {
      if (!user) return;
      let active = true;
      loyaltyApi
        .getBalanceDetail()
        .then((detail) => {
          if (!active) return;
          setPointsBalance(detail.points);
          setPointsRates(detail.rates);
        })
        // A balance that fails to load reads as zero points, not a crash.
        .catch(() => undefined);
      return () => {
        active = false;
      };
    }, [user])
  );
  const redeemablePoints = maxRedeemablePoints(subtotalCad, pointsBalance, pointsRates);
  const pointsDiscountCad = usePoints ? pointsToDiscountCad(redeemablePoints, pointsRates) : 0;

  // A promo code. Nothing about it is decided here: the server says whether the
  // code exists, applies to this shop and is still live, and what it is worth —
  // this screen only asks (`quoteCart`) and shows the answer. The same code is
  // checked again, for real, when the PaymentIntent is priced and when the
  // order is written.
  const [promoOpen, setPromoOpen] = useState(false);
  const [promoInput, setPromoInput] = useState('');
  const [promoError, setPromoError] = useState<string | null>(null);
  const [checkingPromo, setCheckingPromo] = useState(false);
  const [coupon, setCoupon] = useState<{ code: string; discountCad: number } | null>(null);

  // Points and coupon are each worth what they are worth against the original
  // subtotal, and together never more than it — the rule `priceOrder` applies
  // on the server. The coupon line gives way when the two would overlap, so
  // the lines still add up to the total shown.
  const couponDiscountCad = coupon ? roundCad(Math.min(coupon.discountCad, subtotalCad - pointsDiscountCad)) : 0;
  const discountedTotalCad = roundCad(totalCad - pointsDiscountCad - couponDiscountCad);

  function cartFor(couponCode = coupon?.code): ordersApi.Cart | null {
    if (!vendor || !address) return null;
    return {
      vendorId: vendor.id,
      addressId: address.id,
      items: lines.map(({ item }) => ({ productId: item.productId, qty: item.qty })),
      ...(usePoints && redeemablePoints > 0 ? { redeemPoints: redeemablePoints } : {}),
      ...(couponCode ? { couponCode } : {}),
    };
  }

  async function applyPromo() {
    const code = promoInput.trim().toUpperCase();
    const cart = cartFor(code);
    if (!code || !cart) return;
    setPromoError(null);
    setCheckingPromo(true);
    try {
      const quote = await ordersApi.quoteCart(cart);
      if (!quote.couponCode || quote.couponDiscountCad <= 0) {
        setPromoError(t('customer.checkout.promoFailed'));
        return;
      }
      setCoupon({ code: quote.couponCode, discountCad: quote.couponDiscountCad });
      setPromoOpen(false);
      setPromoInput('');
    } catch (caught) {
      // "Ce code promo a expiré" is the server's own sentence — more useful
      // than anything this screen could guess.
      setPromoError(caught instanceof ApiError && caught.isClientError ? caught.message : t('customer.checkout.promoFailed'));
    } finally {
      setCheckingPromo(false);
    }
  }

  async function placeOrder() {
    const cart = cartFor();
    if (!user || !vendor || !address || !cart || lines.length === 0) return;
    setPlacing(true);
    // Set once Stripe has the money: a failure after that is refunded by the
    // API, and the shopper is told so.
    let charged = false;
    try {
      // 1. The server prices the cart and opens a PaymentIntent for exactly that.
      const { clientSecret, paymentIntentId } = await ordersApi.createPaymentIntent(cart);

      // 2. Stripe's own sheet takes the card (and any 3-D Secure step).
      const init = await initPaymentSheet({
        merchantDisplayName: 'Sougouba',
        paymentIntentClientSecret: clientSecret,
        returnURL: 'sougouba://stripe-redirect',
        // Canada, not the phone's region: every Sougouba card is billed to a
        // Quebec delivery address, and the sheet otherwise opened on whatever
        // country the device was set to (a simulator in Algeria, a phone bought
        // abroad) and asked for the wrong postal-code format.
        defaultBillingDetails: {
          name: user.fullName,
          email: user.email,
          address: { country: 'CA', city: address.city, postalCode: address.postalCode, line1: address.street },
        },
        allowsDelayedPaymentMethods: false,
      });
      if (init.error) throw new Error(init.error.message);
      const paid = await presentPaymentSheet();
      if (paid.error) {
        // Closing the sheet is a choice, not a failure — nothing was charged.
        if (paid.error.code !== 'Canceled') {
          dialog.notice({ title: t('customer.checkout.paymentFailedTitle'), message: paid.error.message, tone: 'warning' });
        }
        setPlacing(false);
        return;
      }
      charged = true;

      // 3. Paid: the order is written. If that fails the API refunds in full.
      const order = await ordersApi.placeOrder({ ...cart, paymentIntentId, delivery: instructions });
      clearCart();
      // The API saved these on the address; keep the session's copy in step so
      // the next checkout prefills them without a reload.
      const saved = useSessionStore.getState().user;
      if (saved) {
        useSessionStore.getState().updateUser({
          addresses: saved.addresses.map((a) =>
            a.id === address.id
              ? {
                  ...a,
                  unit: instructions.unit.trim() || null,
                  doorCode: instructions.doorCode.trim() || null,
                  deliveryNotes: instructions.deliveryNotes.trim() || null,
                  dropoff: instructions.dropoff,
                }
              : a
          ),
        });
      }
      // `replace`, not `push`: backing into a checkout for an order that has
      // already been placed would let it be submitted twice.
      router.replace({ pathname: dynamicRoutes.orderConfirmed, params: { id: order.id } });
    } catch (caught) {
      showFailure(caught, charged);
      setPlacing(false);
    }
  }

  /**
   * A failed checkout, never a line of red text under the totals — it was easy
   * to scroll past, the tap seeming to do nothing. Lines the shop cannot sell
   * as asked open their own sheet, which shows each one and fixes the cart in
   * one tap; anything else is a dialog.
   */
  function showFailure(caught: unknown, charged: boolean) {
    const refusedNow = ordersApi.refusedLines(caught);
    if (refusedNow) {
      setRefused(refusedNow);
      setRefusedAfterPaying(charged);
      setRefusedOpen(true);
      return;
    }
    const refunded = charged ? ` ${t('customer.checkout.refunded')}` : '';
    dialog.notice({
      title: t('customer.checkout.failedTitle'),
      message: (caught instanceof ApiError && caught.isClientError ? caught.message : t('customer.checkoutFailed')) + refunded,
      tone: 'warning',
    });
  }

  /** The cart the shop can sell: each refused line down to what is left, or gone — and out of a checkout it emptied. */
  function updateCart() {
    const emptied = lines.every(({ item }) => {
      const r = refused.find((x) => x.productId === item.productId);
      return r !== undefined && kept(r) === 0;
    });
    setRefusedOpen(false);
    for (const r of refused) {
      const keep = kept(r);
      if (keep > 0) setQty(r.productId, keep);
      else removeItem(r.productId);
    }
    if (emptied) router.back();
  }

  const refusedItems = refused.map((r) => {
    const line = lines.find(({ item }) => item.productId === r.productId);
    return { ...r, imageUrl: line?.product.imageUrl, unitPriceCad: line?.item.unitPriceCad ?? 0 };
  });

  return (
    <SafeAreaView className="flex-1 bg-background" edges={['top', 'bottom']}>
      <BackHeader title={t('customer.checkout.title')} />

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 20 }}>
        <View className="px-5 pt-2 gap-5">
          <Section
            title={t('customer.checkout.delivery')}
            actionLabel={t('customer.checkout.edit')}
            onAction={() => router.push(routes.accountAddresses)}
          >
            <View className="flex-row items-start gap-3">
              <View className="w-10 h-10 items-center justify-center rounded-full bg-primary/10">
                <MapPin size={18} color={colors.primary} strokeWidth={2} />
              </View>
              <View className="flex-1 gap-0.5">
                {address ? (
                  <>
                    <Text variant="caption" weight="bold">
                      {address.label}
                    </Text>
                    <Text variant="caption" tone="muted">
                      {address.street}
                    </Text>
                    <Text variant="caption" tone="muted">
                      {address.city}, {address.postalCode}
                    </Text>
                  </>
                ) : (
                  <Text variant="caption" weight="bold">
                    {t('customer.checkout.noAddress')}
                  </Text>
                )}
              </View>
            </View>
          </Section>

          {address ? (
            <Section title={t('common.deliveryInstructions.title')}>
              <DeliveryInstructionsForm value={instructions} onChange={setInstructions} />
            </Section>
          ) : null}

          {vendor ? (
            <Section title={t('customer.checkout.shop')}>
              <View className="flex-row items-center gap-3">
                <View className="w-10 h-10 items-center justify-center rounded-full bg-muted">
                  <Store size={18} color={colors.mutedForeground} strokeWidth={2} />
                </View>
                <View className="flex-1">
                  <Text variant="caption" weight="bold" numberOfLines={1}>
                    {vendor.name}
                  </Text>
                  <Text variant="caption" tone="muted">
                    {t('customer.checkout.deliveryEta', { minutes: vendor.deliveryEtaMin })}
                  </Text>
                </View>
              </View>
            </Section>
          ) : null}

          <Section title={t('customer.checkout.payment')}>
            <View className="flex-row items-center gap-3">
              <View className="w-10 h-10 items-center justify-center rounded-full bg-primary/10">
                <Lock size={18} color={colors.primary} strokeWidth={2} />
              </View>
              <View className="flex-1 gap-0.5">
                <Text variant="caption" weight="bold">
                  {t('customer.checkout.stripeTitle')}
                </Text>
                <Text variant="caption" tone="muted" className="text-[12px] leading-[16px]">
                  {t('customer.checkout.stripeBody')}
                </Text>
              </View>
            </View>
          </Section>

          <Section title={t('customer.checkout.items', { count: lines.length })}>
            <View className="gap-2">
              {lines.map(({ item, product }) => {
                const issue = refused.find((r) => r.productId === item.productId);
                return (
                  <View key={item.productId} className="gap-1.5">
                    <View className="flex-row items-center justify-between gap-3">
                      <Text variant="caption" tone={issue ? 'default' : 'muted'} weight={issue ? 'semibold' : undefined} numberOfLines={1} className="flex-1">
                        {item.qty} × {product.name}
                      </Text>
                      <Text variant="caption" weight="semibold">
                        {formatCad(item.unitPriceCad * item.qty)}
                      </Text>
                    </View>
                    {issue ? <UnavailableTag item={issue} /> : null}
                  </View>
                );
              })}
            </View>
          </Section>

          {pointsBalance > 0 ? (
            <Section title={t('customer.checkout.pointsSection')}>
              <View className="flex-row items-center gap-3">
                <View className="w-10 h-10 items-center justify-center rounded-full bg-primary/10">
                  <Sparkles size={18} color={colors.primary} strokeWidth={2} />
                </View>
                <View className="flex-1 gap-0.5 pr-2">
                  <Text variant="caption" weight="bold">
                    {t('customer.checkout.usePoints')}
                  </Text>
                  <Text variant="caption" tone="muted" className="text-[12px] leading-[16px]">
                    {redeemablePoints > 0
                      ? t('customer.checkout.pointsAvailable', {
                          points: pointsBalance,
                          amount: formatCad(pointsToDiscountCad(redeemablePoints, pointsRates)),
                        })
                      : t('customer.checkout.pointsTooFew', { points: pointsBalance })}
                  </Text>
                </View>
                <Switch
                  value={usePoints}
                  onValueChange={setUsePoints}
                  disabled={redeemablePoints <= 0}
                  trackColor={{ false: colors.border, true: colors.primary }}
                  accessibilityLabel={t('customer.checkout.usePointsA11y')}
                />
              </View>
            </Section>
          ) : null}

          <Section title={t('customer.checkout.promoLabel')}>
            {coupon ? (
              <View className="flex-row items-center gap-3">
                <View className="w-10 h-10 items-center justify-center rounded-full bg-primary/10">
                  <Tag size={18} color={colors.primary} strokeWidth={2} />
                </View>
                <View className="flex-1 gap-0.5">
                  <Text variant="caption" weight="bold">
                    {coupon.code}
                  </Text>
                  <Text variant="caption" tone="primary" className="text-[12px] leading-[16px]">
                    {t('customer.checkout.promoApplied', { amount: formatCad(couponDiscountCad) })}
                  </Text>
                </View>
                <Pressable
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel={t('customer.checkout.promoA11yRemove', { code: coupon.code })}
                  onPress={() => setCoupon(null)}
                  disabled={placing}
                >
                  <Text variant="caption" weight="semibold" tone="muted" className="text-[13px]">
                    {t('customer.checkout.promoRemove')}
                  </Text>
                </Pressable>
              </View>
            ) : promoOpen ? (
              <View className="gap-3">
                <Input
                  label={t('customer.checkout.promoLabel')}
                  icon={Tag}
                  value={promoInput}
                  onChangeText={(text) => {
                    setPromoInput(text);
                    if (promoError) setPromoError(null);
                  }}
                  error={promoError ?? undefined}
                  autoCapitalize="characters"
                  autoCorrect={false}
                  autoComplete="off"
                  autoFocus
                  maxLength={64}
                  returnKeyType="done"
                  onSubmitEditing={applyPromo}
                />
                <Button
                  label={t('customer.checkout.promoApply')}
                  variant="outline"
                  size="sm"
                  loading={checkingPromo}
                  disabled={!promoInput.trim() || !address}
                  onPress={applyPromo}
                />
              </View>
            ) : (
              <Pressable
                accessibilityRole="button"
                onPress={() => setPromoOpen(true)}
                className="flex-row items-center gap-3 active:opacity-70"
              >
                <View className="w-10 h-10 items-center justify-center rounded-full bg-muted">
                  <Tag size={18} color={colors.mutedForeground} strokeWidth={2} />
                </View>
                <Text variant="caption" weight="semibold" className="flex-1">
                  {t('customer.checkout.promoAdd')}
                </Text>
                <ChevronRight size={18} color={colors.mutedForeground} strokeWidth={2} />
              </Pressable>
            )}
          </Section>

          <View className="rounded-2xl bg-card p-4">
            <PriceSummary
              subtotalCad={subtotalCad}
              gstCad={gstCad}
              qstCad={qstCad}
              deliveryFeeCad={deliveryFeeCad}
              deliveryDistanceKm={deliveryDistanceKm}
              pointsDiscountCad={pointsDiscountCad}
              couponDiscountCad={couponDiscountCad}
              couponCode={coupon?.code}
              totalCad={discountedTotalCad}
            />
          </View>

          {shopClosed && vendor ? (
            <View className="rounded-2xl bg-muted px-4 py-3">
              <Text variant="caption" weight="semibold">
                {t('customer.misc.shopClosed')} · {t(shopStatusLine(shopDay(vendor)))}
              </Text>
              <Text variant="caption" tone="muted" className="text-[12px] leading-[17px]">
                {t('customer.checkout.shopClosedBody')}
              </Text>
            </View>
          ) : null}

        </View>
      </ScrollView>

      <View className="px-5 pt-3 border-t border-border bg-card">
        <Button
          label={
            shopClosed
              ? t('customer.misc.shopClosed')
              : !address
                ? t('customer.checkout.addAddress')
                : refused.length > 0
                  ? t('customer.checkout.unavailable.cta', { count: refused.length })
                  : t('customer.checkout.confirm', { total: formatCad(discountedTotalCad) })
          }
          variant="cta"
          size="lg"
          fullWidth
          loading={placing}
          disabled={lines.length === 0 || !vendor || shopClosed}
          onPress={
            !address
              ? () => router.push(routes.accountAddresses)
              : refused.length > 0
                ? () => setRefusedOpen(true)
                : placeOrder
          }
        />
        <Text variant="caption" tone="muted" className="text-center mt-2 mb-1 text-[11px]">
          {t('customer.checkout.securedByStripe')}
        </Text>
      </View>

      <UnavailableItemsSheet
        visible={refusedOpen}
        vendorName={vendor?.name}
        items={refusedItems}
        subtotalCad={subtotalCad}
        refunded={refusedAfterPaying}
        onUpdate={updateCart}
        onClose={() => setRefusedOpen(false)}
      />
    </SafeAreaView>
  );
}

function Section({
  title,
  actionLabel,
  onAction,
  children,
}: {
  title: string;
  actionLabel?: string;
  onAction?: () => void;
  children: React.ReactNode;
}) {
  return (
    <View className="gap-3">
      <View className="flex-row items-center justify-between">
        <Text variant="label" tone="muted">
          {title}
        </Text>
        {actionLabel && onAction ? (
          <Pressable hitSlop={8} accessibilityRole="button" onPress={onAction}>
            <Text variant="caption" weight="semibold" tone="primary" className="text-[13px]">
              {actionLabel}
            </Text>
          </Pressable>
        ) : null}
      </View>
      <View className="rounded-2xl bg-card p-4">{children}</View>
    </View>
  );
}
