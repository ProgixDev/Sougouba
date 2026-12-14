import { Check, Landmark } from 'lucide-react-native';
import { MotiView } from 'moti';
import { useMemo, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, View } from 'react-native';

import { DocumentField } from '@/components/business/DocumentField';
import { PhotoField } from '@/components/business/PhotoField';
import { Button, CitySelect, Input, Text } from '@/components/ui';
import { useThemeColors } from '@/hooks/useColorScheme';
import { i18nResolver } from '@/lib/validation/resolver';
import { useT } from '@/lib/i18n/useT';
import {
  VEHICLE_KEYS,
  courierDocumentsSchema,
  courierIdentitySchema,
  courierVehicleSchema,
  isMotorised,
  type CourierDocumentsOnFile,
  type CourierDocumentsValues,
  type CourierIdentityInput,
  type CourierIdentityValues,
  type CourierVehicleValues,
} from '@/lib/validation/courier';

export interface CourierSignupValues {
  identity: CourierIdentityValues;
  vehicle: CourierVehicleValues;
  documents: CourierDocumentsValues;
}

export interface CourierSignupFormProps {
  defaultFullName?: string;
  /**
   * A file an administrator sent back: the answers it was sent with, and which
   * papers it already carries. The form opens filled in, asks again only for a
   * paper that is not on the file, and its button says "send again".
   */
  correction?: {
    identity: CourierIdentityInput;
    vehicle: CourierVehicleValues;
    documents: CourierDocumentsOnFile;
  };
  onSubmit: (values: CourierSignupValues) => Promise<void>;
}

/**
 * Keys, not sentences: this is module scope, so a `t()` here would resolve once
 * at import and freeze the launch language for the life of the process.
 */
const STEP_KEYS = ['identity', 'vehicle', 'documents'] as const;
const LAST_STEP = STEP_KEYS.length - 1;

/**
 * Registration, in three steps rather than one long scroll.
 *
 * Each step is its own `useForm` with its own schema, so leaving a step
 * validates it there and then. One combined form would hold every error until
 * the last screen and then drop eleven of them at once on someone who has
 * already forgotten what they typed on the first.
 *
 * The steps are independent forms, so answers survive going back.
 *
 * The last step is the papers: a piece of ID for everyone, the licence and the
 * proof of insurance for a motor vehicle. They are only *picked* here — the
 * screen uploads them when the whole file is sent — so someone who goes back
 * and switches to a bike leaves nothing behind.
 *
 * No bank step. It used to ask for a transit and account number that the API
 * refuses to store; payouts are set up on Stripe's own form once the file is
 * approved (`useCourierPayouts`), so nobody types banking details into this app.
 */
export function CourierSignupForm({ defaultFullName, correction, onSubmit }: CourierSignupFormProps) {
  const t = useT();
  const colors = useThemeColors();
  const [step, setStep] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [identity, setIdentity] = useState<CourierIdentityValues | null>(null);
  const [vehicle, setVehicle] = useState<CourierVehicleValues | null>(null);

  const identityForm = useForm<CourierIdentityInput, unknown, CourierIdentityValues>({
    resolver: i18nResolver(t, courierIdentitySchema),
    // Montréal rather than blank: it is where most of the fleet is, and the
    // selector shows the alternatives anyway.
    defaultValues: correction?.identity ?? {
      photo: '',
      fullName: defaultFullName ?? '',
      phone: '',
      city: 'Montréal',
      postalCode: '',
    },
  });
  const vehicleForm = useForm<CourierVehicleValues>({
    resolver: i18nResolver(t, courierVehicleSchema),
    defaultValues: correction?.vehicle ?? {
      vehicle: 'bike',
      plate: '',
      licenceNumber: '',
      insurerName: '',
      insurancePolicy: '',
      insuranceExpiry: '',
    },
  });
  const chosenVehicle = vehicleForm.watch('vehicle');
  const motorised = isMotorised(chosenVehicle);
  // Rebuilt when the vehicle changes: what a bike must attach is not what a car must.
  const onFile = correction?.documents;
  const documentsResolver = useMemo(
    () => i18nResolver<CourierDocumentsValues>(t, courierDocumentsSchema(motorised, onFile)),
    [t, motorised, onFile]
  );
  const documentsForm = useForm<CourierDocumentsValues>({
    resolver: documentsResolver,
    defaultValues: { idDocument: null, licenceDocument: null, insuranceDocument: null },
  });

  async function finish(documents: CourierDocumentsValues) {
    if (!identity || !vehicle) return;
    setFormError(null);
    setSubmitting(true);
    try {
      await onSubmit({ identity, vehicle, documents });
    } catch {
      setFormError(t('courier.sendFailed'));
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
        {/* Segments rather than "Étape 1 sur 2": the same information,
            and it shows how much is left without asking anyone to read it. */}
        <View className="gap-2.5">
          <View className="flex-row gap-1.5">
            {STEP_KEYS.map((title, index) => (
              <MotiView
                key={title}
                className="flex-1 h-1 rounded-full"
                animate={{ backgroundColor: index <= step ? colors.secondary : colors.border }}
                transition={{ type: 'timing', duration: 220 }}
              />
            ))}
          </View>
          <Text variant="label" tone="muted" className="text-[10px]">
            {t('common.stepLabel', {
              step: step + 1,
              title: t(`courier.signupSteps.${STEP_KEYS[step]}`),
            })}
          </Text>
        </View>

        {step === 0 ? (
          <View className="gap-4">
            {/* First, with the name: the face the customer opens the door to,
                and the one an administrator sets beside the piece of ID. Only
                picked here — the screen uploads it when the file is sent. */}
            <Controller
              control={identityForm.control}
              name="photo"
              render={({ field: { onChange, value } }) => (
                <View className="gap-1.5">
                  <PhotoField
                    label={t('courier.photo.label')}
                    hint={t('courier.photo.hint')}
                    value={value}
                    onChange={onChange}
                    shape="square"
                  />
                  {identityForm.formState.errors.photo?.message ? (
                    <Text variant="caption" tone="destructive" className="text-[12px] px-1">
                      {identityForm.formState.errors.photo.message}
                    </Text>
                  ) : null}
                </View>
              )}
            />
            <Controller
              control={identityForm.control}
              name="fullName"
              render={({ field: { onChange, onBlur, value } }) => (
                <Input
                  label={t('auth.field.fullName')}
                  value={value}
                  onChangeText={onChange}
                  onBlur={onBlur}
                  error={identityForm.formState.errors.fullName?.message}
                  required
                />
              )}
            />
            <Controller
              control={identityForm.control}
              name="phone"
              render={({ field: { onChange, onBlur, value } }) => (
                <Input
                  label={t('courier.signupForm.phone')}
                  value={value}
                  onChangeText={onChange}
                  onBlur={onBlur}
                  keyboardType="phone-pad"
                  error={identityForm.formState.errors.phone?.message}
                  required
                />
              )}
            />
            <Controller
              control={identityForm.control}
              name="city"
              render={({ field: { onChange, value } }) => (
                <CitySelect
                  value={value}
                  onChange={onChange}
                  error={identityForm.formState.errors.city?.message}
                  helperText={t('courier.signupForm.cityHint')}
                  postalCode={identityForm.watch('postalCode')}
                />
              )}
            />
            <Controller
              control={identityForm.control}
              name="postalCode"
              render={({ field: { onChange, onBlur, value } }) => (
                <Input
                  label={t('business.shopForm.postalCode')}
                  value={value}
                  onChangeText={onChange}
                  onBlur={onBlur}
                  autoCapitalize="characters"
                  error={identityForm.formState.errors.postalCode?.message}
                  required
                  helperText={t('courier.signupForm.postalHint')}
                />
              )}
            />
          </View>
        ) : null}

        {step === 1 ? (
          <View className="gap-5">
            <View className="gap-3">
              <Text variant="label" tone="muted">
                {t('courier.signupForm.howDoYouDeliver')}
              </Text>
              <Controller
                control={vehicleForm.control}
                name="vehicle"
                render={({ field: { onChange, value } }) => (
                  <View className="flex-row gap-2.5">
                    {(Object.keys(VEHICLE_KEYS) as (keyof typeof VEHICLE_KEYS)[]).map((key) => {
                      const selected = value === key;
                      return (
                        <Pressable
                          key={key}
                          accessibilityRole="button"
                          accessibilityState={{ selected }}
                          onPress={() => onChange(key)}
                          className={`flex-1 h-14 rounded-2xl border-[1.5px] items-center justify-center flex-row gap-2 ${
                            selected ? 'border-secondary bg-secondary/10' : 'border-border bg-card'
                          }`}
                        >
                          <Text variant="caption" weight={selected ? 'bold' : 'medium'}>
                            {t(VEHICLE_KEYS[key])}
                          </Text>
                          {selected ? (
                            <Check size={14} color={colors.secondary} strokeWidth={3} />
                          ) : null}
                        </Pressable>
                      );
                    })}
                  </View>
                )}
              />
            </View>

            {/* A bike needs neither, and asking for a plate you cannot have is
                how a form teaches someone it was not written for them. */}
            {!motorised ? (
              <View className="rounded-2xl border border-border p-4">
                <Text variant="caption" tone="muted" className="text-[13px] leading-[19px]">
              {t('courier.signupForm.bikeNote')}
                </Text>
              </View>
            ) : (
              <View className="gap-4">
                <Controller
                  control={vehicleForm.control}
                  name="plate"
                  render={({ field: { onChange, onBlur, value } }) => (
                    <Input
                      label={t('courier.signupForm.plate')}
                      value={value ?? ''}
                      onChangeText={onChange}
                      onBlur={onBlur}
                      autoCapitalize="characters"
                      error={vehicleForm.formState.errors.plate?.message}
                      required
                    />
                  )}
                />
                <Controller
                  control={vehicleForm.control}
                  name="licenceNumber"
                  render={({ field: { onChange, onBlur, value } }) => (
                    <Input
                      label={t('courier.signupForm.licence')}
                      value={value ?? ''}
                      onChangeText={onChange}
                      onBlur={onBlur}
                      autoCapitalize="characters"
                      error={vehicleForm.formState.errors.licenceNumber?.message}
                      required
                    />
                  )}
                />

                {/* Asked for here rather than promised for later: a motorised
                    courier without cover is the one file an administrator
                    cannot approve, and finding that out a day later wastes
                    everybody's. */}
                <Text variant="label" tone="muted">
                  {t('courier.signupForm.vehicleInsurance')}
                </Text>
                <Controller
                  control={vehicleForm.control}
                  name="insurerName"
                  render={({ field: { onChange, onBlur, value } }) => (
                    <Input
                      label={t('courier.signupForm.insurer')}
                      value={value ?? ''}
                      onChangeText={onChange}
                      onBlur={onBlur}
                      error={vehicleForm.formState.errors.insurerName?.message}
                      required
                    />
                  )}
                />
                <Controller
                  control={vehicleForm.control}
                  name="insurancePolicy"
                  render={({ field: { onChange, onBlur, value } }) => (
                    <Input
                      label={t('courier.signupForm.policy')}
                      value={value ?? ''}
                      onChangeText={onChange}
                      onBlur={onBlur}
                      autoCapitalize="characters"
                      error={vehicleForm.formState.errors.insurancePolicy?.message}
                      required
                    />
                  )}
                />
                <Controller
                  control={vehicleForm.control}
                  name="insuranceExpiry"
                  render={({ field: { onChange, onBlur, value } }) => (
                    <Input
                      label={t('courier.signupForm.expiry')}
                      value={value ?? ''}
                      onChangeText={onChange}
                      onBlur={onBlur}
                      keyboardType="numbers-and-punctuation"
                      error={vehicleForm.formState.errors.insuranceExpiry?.message}
                      required
                      helperText={t('courier.signupForm.insuranceNote')}
                    />
                  )}
                />
              </View>
            )}
          </View>
        ) : null}

        {step === 2 ? (
          <View className="gap-4">
            <Text variant="caption" tone="muted" className="text-[13px] leading-[19px]">
              {t('courier.signupForm.documentsIntro')}
            </Text>
            <Controller
              control={documentsForm.control}
              name="idDocument"
              render={({ field: { onChange, value } }) => (
                <DocumentField
                  label={t('courier.signupForm.idDocument')}
                  helperText={t(onFile?.id ? 'courier.signupForm.documentOnFile' : 'courier.signupForm.idDocumentHint')}
                  value={value}
                  onChange={onChange}
                  error={documentsForm.formState.errors.idDocument?.message}
                  required={!onFile?.id}
                />
              )}
            />
            {/* A bike has neither to show — the same reason step 2 asks it for no plate. */}
            {motorised ? (
              <>
                <Controller
                  control={documentsForm.control}
                  name="licenceDocument"
                  render={({ field: { onChange, value } }) => (
                    <DocumentField
                      label={t('courier.signupForm.licenceDocument')}
                      helperText={t(
                        onFile?.licence ? 'courier.signupForm.documentOnFile' : 'courier.signupForm.licenceDocumentHint'
                      )}
                      value={value}
                      onChange={onChange}
                      error={documentsForm.formState.errors.licenceDocument?.message}
                      required={!onFile?.licence}
                    />
                  )}
                />
                <Controller
                  control={documentsForm.control}
                  name="insuranceDocument"
                  render={({ field: { onChange, value } }) => (
                    <DocumentField
                      label={t('courier.signupForm.insuranceDocument')}
                      helperText={t(
                        onFile?.insurance ? 'courier.signupForm.documentOnFile' : 'courier.signupForm.insuranceDocumentHint'
                      )}
                      value={value}
                      onChange={onChange}
                      error={documentsForm.formState.errors.insuranceDocument?.message}
                      required={!onFile?.insurance}
                    />
                  )}
                />
              </>
            ) : null}
          </View>
        ) : null}

        {step === LAST_STEP ? (
          <View className="flex-row gap-3 rounded-2xl bg-card p-4">
            <Landmark size={18} color={colors.mutedForeground} strokeWidth={2} />
            <Text variant="caption" tone="muted" className="flex-1 text-[13px] leading-[19px]">
              {t('courier.signupForm.payoutLater')}
            </Text>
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
                ? t(correction ? 'courier.signupForm.resubmit' : 'courier.signupForm.submit')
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
                vehicleForm.handleSubmit((values) => {
                  setVehicle(values);
                  setStep(2);
                })();
              } else {
                documentsForm.handleSubmit(finish)();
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
