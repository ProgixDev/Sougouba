import { Check, CreditCard, Landmark } from 'lucide-react-native';
import { MotiView } from 'moti';
import { useEffect, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, Switch, View } from 'react-native';

import { Button, CitySelect, Input, SelectField, Text } from '@/components/ui';
import { specialtiesApi } from '@/data/api';
import type { Specialty } from '@/data/api/specialties';
import { selectLocale, useLanguageStore } from '@/store/useLanguageStore';
import { useThemeColors } from '@/hooks/useColorScheme';
import {
  VENDOR_TYPE_LABELS,
  shopAddressSchema,
  shopDocumentsSchemaFor,
  shopIdentitySchema,
  shopPayoutSchemaFor,
  type ShopAddressInput,
  type ShopAddressValues,
  type ShopDocumentsInput,
  type ShopDocumentsOnFile,
  type ShopDocumentsValues,
  type ShopIdentityValues,
  type ShopPayoutInput,
  type ShopPayoutValues,
} from '@/lib/validation/merchant';

import { DeliveryGrid } from './DeliveryGrid';
import { DocumentField } from './DocumentField';
import { i18nResolver } from '@/lib/validation/resolver';
import { useT } from '@/lib/i18n/useT';

export interface ShopSignupValues {
  identity: ShopIdentityValues;
  address: ShopAddressValues;
  documents: ShopDocumentsValues;
  payout: ShopPayoutValues;
}

export interface ShopSignupFormProps {
  /**
   * An application an administrator sent back: the answers it was sent with,
   * and which papers it already carries. The form opens filled in, asks again
   * only for a paper that is not on the file, keeps the shop's type as it is,
   * and its button says "send again".
   */
  correction?: {
    identity: ShopIdentityValues;
    address: ShopAddressInput;
    documents: Omit<ShopDocumentsInput, 'registrationProof' | 'mapaqPermit' | 'idDocument'>;
    payoutMethod: ShopPayoutInput['payoutMethod'];
    onFile: ShopDocumentsOnFile;
  };
  onSubmit: (values: ShopSignupValues) => Promise<void>;
}

/** Keys, not sentences — module scope. See the note in `CourierSignupForm`. */
const STEP_KEYS = ['business', 'address', 'documents', 'payout'] as const;
const LAST_STEP = STEP_KEYS.length - 1;

/**
 * Shop registration, in the app.
 *
 * Same stepped shape as `components/courier/CourierSignupForm.tsx`, on
 * purpose: the two paths off the role gate should not feel like two products.
 * Four steps rather than the courier's three: the client's document list
 * (2026-09-27) made the paperwork step long enough that the bank account
 * earned a step of its own.
 * Each step is its own `useForm` with its own schema, so answers survive going
 * back and errors land where they were made.
 */
export function ShopSignupForm({ correction, onSubmit }: ShopSignupFormProps) {
  const t = useT();
  const colors = useThemeColors();
  const [step, setStep] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [identity, setIdentity] = useState<ShopIdentityValues | null>(null);
  const [address, setAddress] = useState<ShopAddressValues | null>(null);
  const [documents, setDocuments] = useState<ShopDocumentsValues | null>(null);
  const onFile = correction?.onFile;

  const identityForm = useForm<ShopIdentityValues>({
    resolver: i18nResolver(t, shopIdentitySchema),
    defaultValues: correction?.identity ?? {
      name: '',
      vendorType: 'grocery',
      specialtyId: '',
      isHalalCertified: false,
    },
  });
  const addressForm = useForm<ShopAddressInput, unknown, ShopAddressValues>({
    resolver: i18nResolver(t, shopAddressSchema),
    defaultValues: correction?.address ?? {
      street: '',
      city: 'Montréal',
      postalCode: '',
      deliveryEtaMin: '',
    },
  });
  const documentsForm = useForm<ShopDocumentsInput, unknown, ShopDocumentsValues>({
    // What is already on the file is not asked for again — see `ShopDocumentsOnFile`.
    resolver: i18nResolver(t, shopDocumentsSchemaFor(onFile)),
    defaultValues: {
      legalName: '',
      neq: '',
      gstNumber: '',
      qstNumber: '',
      mapaqNumber: '',
      mapaqExpiry: '',
      contactName: '',
      contactPhone: '',
      ...correction?.documents,
      registrationProof: null,
      mapaqPermit: null,
      idDocument: null,
    },
  });
  const payoutForm = useForm<ShopPayoutInput, unknown, ShopPayoutValues>({
    resolver: i18nResolver(t, shopPayoutSchemaFor(onFile)),
    defaultValues: { payoutMethod: correction?.payoutMethod ?? 'stripe', bankDocument: null },
  });

  const chosenType = identityForm.watch('vendorType');
  const locale = useLanguageStore(selectLocale);

  // The back office's list for the chosen type. Refetched when the type
  // changes, and a choice from the other list is cleared — a restaurant cannot
  // keep "Boucherie halal" because it was picked before switching.
  const [specialties, setSpecialties] = useState<Specialty[] | null>(null);
  const [specialtiesFailed, setSpecialtiesFailed] = useState(false);
  const [specialtiesAttempt, setSpecialtiesAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    setSpecialties(null);
    setSpecialtiesFailed(false);
    specialtiesApi
      .getSpecialties(chosenType)
      .then((list) => {
        if (!active) return;
        setSpecialties(list);
        const current = identityForm.getValues('specialtyId');
        if (current && !list.some((s) => s.id === current)) identityForm.setValue('specialtyId', '');
      })
      .catch(() => {
        if (active) setSpecialtiesFailed(true);
      });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chosenType, specialtiesAttempt]);
  const payoutMethod = payoutForm.watch('payoutMethod');

  async function finish(payout: ShopPayoutValues) {
    if (!identity || !address || !documents) return;
    setFormError(null);
    setSubmitting(true);
    try {
      await onSubmit({ identity, address, documents, payout });
    } catch (error) {
      // The API's messages are written for the merchant — a document that did
      // not upload says so — so they are shown as sent.
      const message = error instanceof Error && error.message ? error.message : null;
      setFormError(message ?? t('business.shopForm.sendFailed'));
      setSubmitting(false);
    }
  }

  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} className="flex-1">
      <ScrollView
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ padding: 20, paddingBottom: 40, gap: 24 }}
      >
        {/* Three segments rather than "Étape 2 sur 3": the same information,
            and it shows how much is left without asking anyone to read it. */}
        <View className="gap-2.5">
          <View className="flex-row gap-1.5">
            {STEP_KEYS.map((title, index) => (
              <MotiView
                key={title}
                className="flex-1 h-1 rounded-full"
                animate={{ backgroundColor: index <= step ? colors.primary : colors.border }}
                transition={{ type: 'timing', duration: 220 }}
              />
            ))}
          </View>
          <Text variant="label" tone="muted" className="text-[10px]">
            {t('common.stepLabel', {
              step: step + 1,
              title: t(`business.shopFormSteps.${STEP_KEYS[step]}`),
            })}
          </Text>
        </View>

        {step === 0 ? (
          <View className="gap-5">
            <Controller
              control={identityForm.control}
              name="name"
              render={({ field: { onChange, onBlur, value } }) => (
                <Input
                  label={t('business.shopForm.name')}
                  value={value}
                  onChangeText={onChange}
                  onBlur={onBlur}
                  error={identityForm.formState.errors.name?.message}
                  required
                />
              )}
            />

            <View className="gap-3">
              <Text variant="label" tone="muted">
                {t('business.shopForm.category')}
              </Text>
              {/* The two verticals the catalogue is organised around (CDC
                  addendum v1.1, §01). Not a free-text field: this is what a
                  shopper filters on. */}
              <Controller
                control={identityForm.control}
                name="vendorType"
                render={({ field: { onChange, value } }) => (
                  <View className="flex-row gap-2.5">
                    {(Object.keys(VENDOR_TYPE_LABELS) as (keyof typeof VENDOR_TYPE_LABELS)[]).map(
                      (key) => {
                        const selected = value === key;
                        return (
                          <Pressable
                            key={key}
                            accessibilityRole="button"
                            accessibilityState={{ selected, disabled: Boolean(correction) }}
                            // Fixed in a correction: the shop's opening sections
                            // were written from its type at registration.
                            disabled={Boolean(correction)}
                            onPress={() => onChange(key)}
                            className={`flex-1 h-14 rounded-2xl border-[1.5px] items-center justify-center flex-row gap-2 ${
                              selected ? 'border-primary bg-primary/10' : 'border-border bg-card'
                            } ${correction && !selected ? 'opacity-40' : ''}`}
                          >
                            <Text variant="caption" weight={selected ? 'bold' : 'medium'}>
                              {t(`domain.vertical.${key}.label`)}
                            </Text>
                            {selected ? (
                              <Check size={14} color={colors.primary} strokeWidth={3} />
                            ) : null}
                          </Pressable>
                        );
                      }
                    )}
                  </View>
                )}
              />
              {correction ? (
                <Text variant="caption" tone="muted" className="text-[12px]">
                  {t('business.gate.typeLocked')}
                </Text>
              ) : null}
            </View>

            <Controller
              control={identityForm.control}
              name="specialtyId"
              render={({ field: { onChange, value } }) =>
                specialtiesFailed ? (
                  <Pressable onPress={() => setSpecialtiesAttempt((n) => n + 1)} className="rounded-2xl bg-card p-4">
                    <Text variant="caption" tone="destructive">
                      {t('business.specialtyLoadError')}
                    </Text>
                  </Pressable>
                ) : (
                  <SelectField
                    label={chosenType === 'restaurant' ? t('business.shopFormSteps.cuisine') : t('business.shopForm.specialty')}
                    placeholder={
                      chosenType === 'restaurant'
                        ? t('business.specialtyChooseRestaurant')
                        : t('business.specialtyChooseGrocery')
                    }
                    options={(specialties ?? []).map((s) => ({
                      value: s.id,
                      label: locale === 'en' ? s.nameEn : s.nameFr,
                    }))}
                    value={value}
                    onChange={onChange}
                    error={identityForm.formState.errors.specialtyId?.message}
                    helperText={t('business.specialtyHelper')}
                    required
                  />
                )
              }
            />

            <Controller
              control={identityForm.control}
              name="isHalalCertified"
              render={({ field: { onChange, value } }) => (
                <View className="flex-row items-center justify-between gap-4 rounded-2xl bg-card p-4">
                  <View className="flex-1 gap-1">
                    <Text variant="caption" weight="bold">
                      {t('business.shopForm.halal')}
                    </Text>
                    <Text variant="caption" tone="muted" className="text-[12px] leading-[18px]">
                      {t('business.shopForm.halalHint')}
                    </Text>
                  </View>
                  <Switch
                    value={value}
                    onValueChange={onChange}
                    trackColor={{ false: colors.border, true: colors.primary }}
                  />
                </View>
              )}
            />
          </View>
        ) : null}

        {step === 1 ? (
          <View className="gap-4">
            <Controller
              control={addressForm.control}
              name="street"
              render={({ field: { onChange, onBlur, value } }) => (
                <Input
                  label={t('business.shopForm.address')}
                  value={value}
                  onChangeText={onChange}
                  onBlur={onBlur}
                  error={addressForm.formState.errors.street?.message}
                  required
                />
              )}
            />
            <Controller
              control={addressForm.control}
              name="city"
              render={({ field: { onChange, value } }) => (
                <CitySelect
                  value={value}
                  onChange={onChange}
                  error={addressForm.formState.errors.city?.message}
                  helperText={t('business.shopForm.cityHint')}
                />
              )}
            />
            <Controller
              control={addressForm.control}
              name="postalCode"
              render={({ field: { onChange, onBlur, value } }) => (
                <Input
                  label={t('business.shopForm.postalCode')}
                  value={value}
                  onChangeText={onChange}
                  onBlur={onBlur}
                  autoCapitalize="characters"
                  error={addressForm.formState.errors.postalCode?.message}
                  required
                  helperText={t('business.shopForm.postalHint')}
                />
              )}
            />
            <Controller
              control={addressForm.control}
              name="deliveryEtaMin"
              render={({ field: { onChange, onBlur, value } }) => (
                <Input
                  label={t('business.shopForm.eta')}
                  value={value}
                  onChangeText={onChange}
                  onBlur={onBlur}
                  keyboardType="number-pad"
                  error={addressForm.formState.errors.deliveryEtaMin?.message}
                  required
                />
              )}
            />
            <DeliveryGrid />
          </View>
        ) : null}

        {step === 2 ? (
          <View className="gap-4">
            <Text variant="caption" tone="muted" className="text-[13px] leading-[19px]">
              {t('business.shopForm.reviewNote')}
            </Text>

            <Text variant="label" tone="muted">
              {t('business.shopForm.sectionCompany')}
            </Text>
            <Controller
              control={documentsForm.control}
              name="legalName"
              render={({ field: { onChange, onBlur, value } }) => (
                <Input
                  label={t('business.shopForm.legalName')}
                  value={value}
                  onChangeText={onChange}
                  onBlur={onBlur}
                  error={documentsForm.formState.errors.legalName?.message}
                  required
                  helperText={t('business.shopForm.legalNameHint')}
                />
              )}
            />
            <Controller
              control={documentsForm.control}
              name="neq"
              render={({ field: { onChange, onBlur, value } }) => (
                <Input
                  label={t('business.shopForm.neq')}
                  value={value}
                  onChangeText={onChange}
                  onBlur={onBlur}
                  keyboardType="number-pad"
                  error={documentsForm.formState.errors.neq?.message}
                  helperText={t('business.shopForm.neqHint')}
                />
              )}
            />
            <Controller
              control={documentsForm.control}
              name="registrationProof"
              render={({ field: { onChange, value } }) => (
                <DocumentField
                  label={t('business.shopForm.registrationProof')}
                  helperText={t(
                    onFile?.businessNumber ? 'business.gate.documentOnFile' : 'business.shopForm.registrationProofHint'
                  )}
                  value={value}
                  onChange={onChange}
                />
              )}
            />
            <Controller
              control={documentsForm.control}
              name="gstNumber"
              render={({ field: { onChange, onBlur, value } }) => (
                <Input
                  label={t('business.shopForm.gst')}
                  value={value}
                  onChangeText={onChange}
                  onBlur={onBlur}
                  autoCapitalize="characters"
                  error={documentsForm.formState.errors.gstNumber?.message}
                  required
                  helperText={t('business.shopForm.gstHint')}
                />
              )}
            />
            <Controller
              control={documentsForm.control}
              name="qstNumber"
              render={({ field: { onChange, onBlur, value } }) => (
                <Input
                  label={t('business.shopForm.qst')}
                  value={value}
                  onChangeText={onChange}
                  onBlur={onBlur}
                  autoCapitalize="characters"
                  error={documentsForm.formState.errors.qstNumber?.message}
                  required
                  helperText={t('business.shopForm.qstHint')}
                />
              )}
            />

            <Text variant="label" tone="muted" className="mt-2">
              {t('business.shopForm.sectionMapaq')}
            </Text>
            <Controller
              control={documentsForm.control}
              name="mapaqNumber"
              render={({ field: { onChange, onBlur, value } }) => (
                <Input
                  label={t('business.shopForm.mapaq')}
                  value={value}
                  onChangeText={onChange}
                  onBlur={onBlur}
                  autoCapitalize="characters"
                  error={documentsForm.formState.errors.mapaqNumber?.message}
                  required
                  helperText={
                    chosenType === 'restaurant'
                      ? t('business.shopForm.mapaqHintRestaurant')
                      : t('business.shopForm.mapaqHint')
                  }
                />
              )}
            />
            <Controller
              control={documentsForm.control}
              name="mapaqExpiry"
              render={({ field: { onChange, onBlur, value } }) => (
                <Input
                  label={t('business.shopForm.mapaqExpiry')}
                  value={value}
                  onChangeText={onChange}
                  onBlur={onBlur}
                  keyboardType="numbers-and-punctuation"
                  error={documentsForm.formState.errors.mapaqExpiry?.message}
                  required
                  helperText={t('business.shopForm.mapaqExpiryHint')}
                />
              )}
            />
            <Controller
              control={documentsForm.control}
              name="mapaqPermit"
              render={({ field: { onChange, value } }) => (
                <DocumentField
                  label={t('business.shopForm.mapaqPermit')}
                  helperText={onFile?.mapaq ? t('business.gate.documentOnFile') : undefined}
                  value={value}
                  onChange={onChange}
                  error={documentsForm.formState.errors.mapaqPermit?.message}
                  required={!onFile?.mapaq}
                />
              )}
            />

            <Text variant="label" tone="muted" className="mt-2">
              {t('business.shopForm.sectionOfficer')}
            </Text>
            <Controller
              control={documentsForm.control}
              name="contactName"
              render={({ field: { onChange, onBlur, value } }) => (
                <Input
                  label={t('business.shopForm.contact')}
                  value={value}
                  onChangeText={onChange}
                  onBlur={onBlur}
                  error={documentsForm.formState.errors.contactName?.message}
                  required
                />
              )}
            />
            <Controller
              control={documentsForm.control}
              name="contactPhone"
              render={({ field: { onChange, onBlur, value } }) => (
                <Input
                  label={t('business.shopForm.contactPhone')}
                  value={value}
                  onChangeText={onChange}
                  onBlur={onBlur}
                  keyboardType="phone-pad"
                  error={documentsForm.formState.errors.contactPhone?.message}
                  required
                />
              )}
            />
            <Controller
              control={documentsForm.control}
              name="idDocument"
              render={({ field: { onChange, value } }) => (
                <DocumentField
                  label={t('business.shopForm.idDocument')}
                  helperText={t(onFile?.id ? 'business.gate.documentOnFile' : 'business.shopForm.idDocumentHint')}
                  value={value}
                  onChange={onChange}
                  error={documentsForm.formState.errors.idDocument?.message}
                  required={!onFile?.id}
                />
              )}
            />
          </View>
        ) : null}

        {step === 3 ? (
          <View className="gap-4">
            <Text variant="caption" tone="muted" className="text-[13px] leading-[19px]">
              {t('business.shopForm.payoutNote')}
            </Text>
            <Controller
              control={payoutForm.control}
              name="payoutMethod"
              render={({ field: { onChange, value } }) => (
                <View className="gap-2.5">
                  {(
                    [
                      { key: 'stripe', icon: CreditCard },
                      { key: 'bank_document', icon: Landmark },
                    ] as const
                  ).map(({ key, icon: Icon }) => {
                    const selected = value === key;
                    return (
                      <Pressable
                        key={key}
                        accessibilityRole="radio"
                        accessibilityState={{ selected }}
                        onPress={() => onChange(key)}
                        className={`rounded-2xl border-[1.5px] p-4 flex-row gap-3 ${
                          selected ? 'border-primary bg-primary/10' : 'border-border bg-card'
                        }`}
                      >
                        <Icon size={20} color={selected ? colors.primary : colors.mutedForeground} strokeWidth={2} />
                        <View className="flex-1 gap-1">
                          <Text variant="caption" weight="bold">
                            {t(`business.shopForm.payout.${key}.title`)}
                          </Text>
                          <Text variant="caption" tone="muted" className="text-[12px] leading-[18px]">
                            {t(`business.shopForm.payout.${key}.body`)}
                          </Text>
                        </View>
                        {selected ? <Check size={16} color={colors.primary} strokeWidth={3} /> : null}
                      </Pressable>
                    );
                  })}
                </View>
              )}
            />
            {payoutMethod === 'bank_document' ? (
              <Controller
                control={payoutForm.control}
                name="bankDocument"
                render={({ field: { onChange, value } }) => (
                  <DocumentField
                    label={t('business.shopForm.bankDocument')}
                    helperText={t(onFile?.bank ? 'business.gate.documentOnFile' : 'business.shopForm.bankDocumentHint')}
                    value={value}
                    onChange={onChange}
                    error={payoutForm.formState.errors.bankDocument?.message}
                    required={!onFile?.bank}
                  />
                )}
              />
            ) : null}
          </View>
        ) : null}

        {formError ? (
          <Text variant="caption" tone="destructive">
            {formError}
          </Text>
        ) : null}

        <View className="gap-2">
          <Button
            label={
              step === LAST_STEP
                ? t(correction ? 'business.gate.resubmit' : 'business.shopFormSteps.submit')
                : t('common.continue')
            }
            variant="primary"
            size="lg"
            fullWidth
            loading={submitting}
            onPress={() => {
              if (step === 0) {
                identityForm.handleSubmit((values) => {
                  setIdentity(values);
                  setStep(1);
                })();
              } else if (step === 1) {
                addressForm.handleSubmit((values) => {
                  setAddress(values);
                  setStep(2);
                })();
              } else if (step === 2) {
                documentsForm.handleSubmit((values) => {
                  setDocuments(values);
                  setStep(3);
                })();
              } else {
                payoutForm.handleSubmit(finish)();
              }
            }}
          />
          {step > 0 ? (
            <Button
              label={t('common.ui.back')}
              variant="ghost"
              size="md"
              fullWidth
              disabled={submitting}
              onPress={() => setStep((s) => s - 1)}
            />
          ) : null}
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
