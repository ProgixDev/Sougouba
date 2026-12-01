import { useFocusEffect } from 'expo-router';
import { Bike, Check, FilePenLine } from 'lucide-react-native';
import { useCallback, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { DocumentField } from '@/components/business/DocumentField';
import { BackHeader, Badge, Button, EmptyState, Input, Skeleton, Text } from '@/components/ui';
import { couriersApi } from '@/data/api';
import type { CourierApplicationFile, CourierChangeRequest, CourierDocumentKind } from '@/data/api/couriers';
import { ApiError } from '@/data/http';
import { useThemeColors } from '@/hooks/useColorScheme';
import {
  changedFileFields,
  fileFieldsOf,
  isInsuranceExpired,
  requiredChangeDocuments,
  type CourierFileField,
  type CourierFileFields,
} from '@/lib/courierFile';
import type { MessageKey } from '@/lib/i18n';
import { useT } from '@/lib/i18n/useT';
import { VEHICLE_KEYS, courierVehicleSchema, isMotorised, type CourierVehicleValues } from '@/lib/validation/courier';
import type { PickedDocument } from '@/lib/validation/merchant';
import { i18nResolver } from '@/lib/validation/resolver';

const FIELD_KEYS: Record<CourierFileField, MessageKey> = {
  fullName: 'courier.vehicleFile.fields.fullName',
  vehicle: 'courier.vehicleFile.fields.vehicle',
  plate: 'courier.vehicleFile.fields.plate',
  licenceNumber: 'courier.vehicleFile.fields.licenceNumber',
  insurerName: 'courier.vehicleFile.fields.insurerName',
  policyNumber: 'courier.vehicleFile.fields.policyNumber',
  insuranceExpiry: 'courier.vehicleFile.fields.insuranceExpiry',
};

const DOCUMENT_KEYS: Record<CourierDocumentKind, { label: MessageKey; hint: MessageKey }> = {
  id: { label: 'courier.signupForm.idDocument', hint: 'courier.signupForm.idDocumentHint' },
  licence: { label: 'courier.signupForm.licenceDocument', hint: 'courier.signupForm.licenceDocumentHint' },
  insurance: { label: 'courier.signupForm.insuranceDocument', hint: 'courier.signupForm.insuranceDocumentHint' },
};

/**
 * The courier's vehicle and papers: what their file says, and the way to ask
 * for it to be changed.
 *
 * A file used to be written once, at registration. Insurance runs out every
 * year, scooters get sold, names get corrected — so a courier asks for the
 * change here, with the papers it calls for, and **goes on delivering on the
 * file as it stands** until Sougouba has looked. Nothing on this screen changes
 * the file by itself: it sends a request, shows the one that is waiting, and
 * shows why the last one was not accepted.
 */
export default function CourierVehicleScreen() {
  const t = useT();
  const colors = useThemeColors();
  // `undefined` while reading; `null` for an account with no file.
  const [file, setFile] = useState<CourierApplicationFile | null | undefined>(undefined);
  // `undefined` from a server that does not take requests yet.
  const [request, setRequest] = useState<CourierChangeRequest | null | undefined>(null);
  const [editing, setEditing] = useState(false);
  const [cancelling, setCancelling] = useState(false);

  const load = useCallback(async () => {
    const [nextFile, nextRequest] = await Promise.all([couriersApi.getApplication(), couriersApi.getChangeRequest()]);
    setFile(nextFile ?? null);
    setRequest(nextRequest);
  }, []);

  // Read again on every return: an administrator may have answered meanwhile.
  useFocusEffect(
    useCallback(() => {
      load().catch(() => setFile((current) => current ?? null));
    }, [load])
  );

  async function cancel() {
    setCancelling(true);
    try {
      await couriersApi.cancelChangeRequest();
    } catch {
      // Already answered, or already gone: the next read says which.
    }
    await load().catch(() => undefined);
    setCancelling(false);
  }

  const pending = request?.status === 'pending' ? request : null;
  const refused = request?.status === 'rejected' ? request : null;

  return (
    <SafeAreaView className="flex-1 bg-background" edges={['top', 'bottom']}>
      <BackHeader title={t('courier.vehicleFile.title')} />

      {file === undefined ? (
        <View className="px-5 gap-4">
          <Skeleton height={150} radius={20} />
          <Skeleton height={220} radius={20} />
        </View>
      ) : file === null ? (
        <View className="flex-1 items-center justify-center">
          <EmptyState icon={Bike} title={t('courier.vehicleFile.noFileTitle')} description={t('courier.vehicleFile.noFileBody')} />
        </View>
      ) : (
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} className="flex-1">
          <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 20, paddingBottom: 40, gap: 20 }}>
            <CurrentFile file={file} />

            {file.status !== 'approved' ? (
              // A file still being read, or sent back, is corrected through registration — not from here.
              <Notice title={t('courier.vehicleFile.notApprovedTitle')} body={t('courier.vehicleFile.notApprovedBody')} />
            ) : request === undefined ? (
              <Notice title={t('courier.vehicleFile.unavailableTitle')} body={t('courier.vehicleFile.unavailableBody')} />
            ) : (
              <>
                {pending ? (
                  <View className="rounded-[20px] border-[1.5px] border-border bg-card p-4 gap-3">
                    <View className="flex-row items-center gap-2.5">
                      <FilePenLine size={17} color={colors.secondary} strokeWidth={2} />
                      <Text variant="caption" weight="bold" className="flex-1">
                        {t('courier.vehicleFile.pendingTitle')}
                      </Text>
                      <Badge label={t('courier.vehicleFile.pendingBadge')} tone="warning" size="sm" />
                    </View>
                    <Text variant="caption" tone="muted" className="text-[13px] leading-[19px]">
                      {t('courier.vehicleFile.pendingBody')}
                    </Text>
                    <Asked request={pending} />
                    {editing ? null : (
                      <View className="gap-2">
                        <Button label={t('courier.vehicleFile.edit')} variant="outline" fullWidth onPress={() => setEditing(true)} />
                        <Button label={t('courier.vehicleFile.cancel')} variant="ghost" fullWidth loading={cancelling} onPress={cancel} />
                      </View>
                    )}
                  </View>
                ) : null}

                {refused ? (
                  <View className="rounded-[20px] border-[1.5px] border-destructive/40 bg-destructive/5 p-4 gap-1.5">
                    <Text variant="caption" weight="bold" tone="destructive">
                      {t('courier.vehicleFile.refusedTitle')}
                    </Text>
                    <Text variant="caption" className="text-[13px] leading-[19px]">
                      {refused.reviewNote || t('courier.vehicleFile.refusedNoReason')}
                    </Text>
                  </View>
                ) : null}

                {!pending || editing ? (
                  <ChangeForm
                    // A fresh form for a fresh starting point: the file, or the request being reworked.
                    key={pending ? `rework-${pending.id}` : 'new'}
                    file={file}
                    initial={pending?.requested}
                    onSent={(sent) => {
                      setRequest(sent);
                      setEditing(false);
                    }}
                  />
                ) : null}
              </>
            )}
          </ScrollView>
        </KeyboardAvoidingView>
      )}
    </SafeAreaView>
  );
}

/** What the file says today — the thing a request is measured against. */
function CurrentFile({ file }: { file: CourierApplicationFile }) {
  const t = useT();
  const motor = isMotorised(file.vehicle);
  const expired = motor && isInsuranceExpired(file.insurance?.expiry);
  return (
    <View className="rounded-[20px] bg-card p-4 gap-3">
      <Text variant="label" tone="muted" className="text-[10px]">
        {t('courier.vehicleFile.current')}
      </Text>
      <Line label={t('courier.vehicleFile.fields.fullName')} value={file.fullName} />
      <Line label={t('courier.vehicleFile.fields.vehicle')} value={`${t(VEHICLE_KEYS[file.vehicle])}${motor && file.plate ? ` · ${file.plate}` : ''}`} />
      {motor ? (
        <>
          <Line label={t('courier.vehicleFile.fields.licenceNumber')} value={file.licenceNumber ?? '—'} />
          <Line label={t('courier.vehicleFile.fields.insurerName')} value={file.insurance ? `${file.insurance.insurerName} · ${file.insurance.policyNumber}` : '—'} />
          <View className="flex-row items-center justify-between gap-3">
            <Text variant="caption" tone="muted" className="text-[13px]">
              {t('courier.vehicleFile.fields.insuranceExpiry')}
            </Text>
            <View className="flex-row items-center gap-2">
              <Text variant="caption" weight="bold" className="text-[13px]">
                {file.insurance?.expiry ?? '—'}
              </Text>
              {expired ? <Badge label={t('courier.vehicleFile.expired')} tone="destructive" size="sm" /> : null}
            </View>
          </View>
          {expired ? (
            <Text variant="caption" tone="destructive" className="text-[12px] leading-[18px]">
              {t('courier.vehicleFile.expiredNotice')}
            </Text>
          ) : null}
        </>
      ) : null}
    </View>
  );
}

function Line({ label, value }: { label: string; value: string }) {
  return (
    <View className="flex-row items-center justify-between gap-3">
      <Text variant="caption" tone="muted" className="text-[13px]">
        {label}
      </Text>
      <Text variant="caption" weight="bold" numberOfLines={1} className="flex-shrink text-[13px]">
        {value}
      </Text>
    </View>
  );
}

function Notice({ title, body }: { title: string; body: string }) {
  return (
    <View className="rounded-[20px] border border-border p-4 gap-1.5">
      <Text variant="caption" weight="bold">
        {title}
      </Text>
      <Text variant="caption" tone="muted" className="text-[13px] leading-[19px]">
        {body}
      </Text>
    </View>
  );
}

/** What a waiting request asks for: each field it moves, as it would then read. */
function Asked({ request }: { request: CourierChangeRequest }) {
  const t = useT();
  if (request.changed.length === 0) {
    return (
      <Text variant="caption" className="text-[13px]">
        {t('courier.vehicleFile.papersOnly')}
      </Text>
    );
  }
  return (
    <View className="rounded-2xl bg-muted p-3 gap-2">
      {request.changed.map((field) => {
        const value = request.requested[field];
        return (
          <Line
            key={field}
            label={t(FIELD_KEYS[field])}
            value={value === null || value === '' ? '—' : field === 'vehicle' ? t(VEHICLE_KEYS[request.requested.vehicle]) : String(value)}
          />
        );
      })}
    </View>
  );
}

const NO_DOCUMENTS: Record<CourierDocumentKind, PickedDocument | null> = { id: null, licence: null, insurance: null };

/**
 * The request itself: the whole of what the file should say, starting from
 * what it says — or from the request being reworked.
 *
 * The papers asked for follow what was changed, as it is changed
 * (`requiredChangeDocuments`): a renewed policy asks for the new proof of
 * insurance and nothing else; going down to a bike asks for nothing. They are
 * only *picked* here, and go up when the request is sent — first, so a request
 * is never in the back office naming papers still on the phone.
 */
function ChangeForm({ file, initial, onSent }: { file: CourierApplicationFile; initial?: CourierFileFields; onSent: (request: CourierChangeRequest | null) => void }) {
  const t = useT();
  const colors = useThemeColors();
  const current = fileFieldsOf(file);
  const start = initial ?? current;

  const form = useForm<CourierVehicleValues>({
    resolver: i18nResolver(t, courierVehicleSchema),
    defaultValues: {
      vehicle: start.vehicle,
      plate: start.plate ?? '',
      licenceNumber: start.licenceNumber ?? '',
      insurerName: start.insurerName ?? '',
      insurancePolicy: start.policyNumber ?? '',
      insuranceExpiry: start.insuranceExpiry ?? '',
    },
  });
  const [fullName, setFullName] = useState(start.fullName);
  const [nameError, setNameError] = useState<string | null>(null);
  const [documents, setDocuments] = useState(NO_DOCUMENTS);
  const [missing, setMissing] = useState<CourierDocumentKind[]>([]);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const values = form.watch();
  const motor = isMotorised(values.vehicle);
  /** What the form asks the file to say, as it stands right now. */
  const asked: CourierFileFields = {
    fullName,
    vehicle: values.vehicle,
    plate: motor ? (values.plate ?? '') : null,
    licenceNumber: motor ? (values.licenceNumber ?? '') : null,
    insurerName: motor ? (values.insurerName ?? '') : null,
    policyNumber: motor ? (values.insurancePolicy ?? '') : null,
    insuranceExpiry: motor ? (values.insuranceExpiry ?? '') : null,
  };
  const needed = requiredChangeDocuments(current, file.documents, asked);

  async function send(valid: CourierVehicleValues) {
    const name = fullName.trim();
    if (name.length < 2) {
      setNameError(t('courier.vehicleFile.nameRequired'));
      return;
    }
    if (changedFileFields(current, asked).length === 0 && needed.length === 0) {
      setFormError(t('courier.vehicleFile.nothingChanged'));
      return;
    }
    const without = needed.filter((kind) => !documents[kind]);
    setMissing(without);
    if (without.length > 0) return;

    setFormError(null);
    setBusy(true);
    try {
      // The papers first, then the request that names them.
      const paths: Partial<Record<CourierDocumentKind, string>> = {};
      for (const kind of needed) {
        const picked = documents[kind];
        if (picked) paths[kind] = await couriersApi.uploadChangeDocument(kind, picked);
      }
      onSent(
        await couriersApi.requestChange({
          fullName: name,
          vehicle: valid.vehicle,
          ...(isMotorised(valid.vehicle)
            ? {
                plate: valid.plate,
                licenceNumber: valid.licenceNumber,
                insurerName: valid.insurerName,
                insurancePolicy: valid.insurancePolicy,
                insuranceExpiry: valid.insuranceExpiry,
              }
            : {}),
          idDocumentPath: paths.id,
          licenceDocumentPath: paths.licence,
          insuranceDocumentPath: paths.insurance,
          note: note.trim() || undefined,
        })
      );
    } catch (e) {
      // The server's own sentence when the refusal is the courier's to fix; the generic one when something is broken.
      setFormError(e instanceof ApiError && e.isClientError && e.message ? e.message : t('courier.vehicleFile.sendFailed'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <View className="gap-5">
      <View className="gap-1.5">
        <Text variant="subtitle" weight="bold">
          {t('courier.vehicleFile.formTitle')}
        </Text>
        <Text variant="caption" tone="muted" className="text-[13px] leading-[19px]">
          {t('courier.vehicleFile.formIntro')}
        </Text>
      </View>

      <Input
        label={t('courier.vehicleFile.fullName')}
        value={fullName}
        onChangeText={(text) => {
          setFullName(text);
          setNameError(null);
          setFormError(null);
        }}
        autoCapitalize="words"
        error={nameError ?? undefined}
        helperText={t('courier.vehicleFile.nameHint')}
        required
      />

      <View className="gap-3">
        <Text variant="label" tone="muted">
          {t('courier.signupForm.howDoYouDeliver')}
        </Text>
        <Controller
          control={form.control}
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
                    onPress={() => {
                      onChange(key);
                      setFormError(null);
                    }}
                    className={`flex-1 h-14 rounded-2xl border-[1.5px] items-center justify-center flex-row gap-2 ${
                      selected ? 'border-secondary bg-secondary/10' : 'border-border bg-card'
                    }`}
                  >
                    <Text variant="caption" weight={selected ? 'bold' : 'medium'}>
                      {t(VEHICLE_KEYS[key])}
                    </Text>
                    {selected ? <Check size={14} color={colors.secondary} strokeWidth={3} /> : null}
                  </Pressable>
                );
              })}
            </View>
          )}
        />
      </View>

      {!motor ? (
        <View className="rounded-2xl border border-border p-4">
          <Text variant="caption" tone="muted" className="text-[13px] leading-[19px]">
            {t('courier.signupForm.bikeNote')}
          </Text>
        </View>
      ) : (
        <View className="gap-4">
          <Field form={form} name="plate" label={t('courier.signupForm.plate')} capitals />
          <Field form={form} name="licenceNumber" label={t('courier.signupForm.licence')} capitals />
          <Text variant="label" tone="muted">
            {t('courier.signupForm.vehicleInsurance')}
          </Text>
          <Field form={form} name="insurerName" label={t('courier.signupForm.insurer')} />
          <Field form={form} name="insurancePolicy" label={t('courier.signupForm.policy')} capitals />
          <Field form={form} name="insuranceExpiry" label={t('courier.signupForm.expiry')} numeric />
        </View>
      )}

      <View className="gap-3">
        <Text variant="label" tone="muted">
          {t('courier.vehicleFile.documentsTitle')}
        </Text>
        {needed.length === 0 ? (
          <Text variant="caption" tone="muted" className="text-[13px] leading-[19px]">
            {t('courier.vehicleFile.noDocuments')}
          </Text>
        ) : (
          needed.map((kind) => (
            <DocumentField
              key={kind}
              label={t(DOCUMENT_KEYS[kind].label)}
              helperText={t(DOCUMENT_KEYS[kind].hint)}
              value={documents[kind]}
              onChange={(document) => {
                setDocuments((all) => ({ ...all, [kind]: document }));
                setMissing((kinds) => kinds.filter((k) => k !== kind));
              }}
              error={missing.includes(kind) ? t('courier.vehicleFile.missingDocument') : undefined}
              required
            />
          ))
        )}
      </View>

      <Input label={t('courier.vehicleFile.note')} value={note} onChangeText={setNote} multiline autoCapitalize="sentences" />

      {formError ? (
        <Text variant="caption" tone="destructive">
          {formError}
        </Text>
      ) : null}

      <Button label={t('courier.vehicleFile.submit')} variant="primary" size="lg" fullWidth loading={busy} onPress={() => form.handleSubmit(send)()} />
    </View>
  );
}

/** One typed answer of the vehicle form, with its own error under it. */
function Field({
  form,
  name,
  label,
  capitals,
  numeric,
}: {
  form: ReturnType<typeof useForm<CourierVehicleValues>>;
  name: 'plate' | 'licenceNumber' | 'insurerName' | 'insurancePolicy' | 'insuranceExpiry';
  label: string;
  capitals?: boolean;
  numeric?: boolean;
}) {
  return (
    <Controller
      control={form.control}
      name={name}
      render={({ field: { onChange, onBlur, value } }) => (
        <Input
          label={label}
          value={value ?? ''}
          onChangeText={onChange}
          onBlur={onBlur}
          autoCapitalize={capitals ? 'characters' : undefined}
          keyboardType={numeric ? 'numbers-and-punctuation' : undefined}
          error={form.formState.errors[name]?.message}
          required
        />
      )}
    />
  );
}
