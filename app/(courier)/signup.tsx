import { router } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { CourierSignupForm, type CourierSignupFormProps, type CourierSignupValues } from '@/components/courier';
import { useT } from '@/lib/i18n/useT';
import { BackHeader, Skeleton, Text } from '@/components/ui';
import { authApi, couriersApi } from '@/data/api';
import type { CourierApplicationFile } from '@/data/api/couriers';
import { mediaImageType } from '@/data/api/media';
import { coordinatesFor } from '@/lib/postalGeo';
import { routes } from '@/lib/routes';
import { isMotorised, type CourierIdentityInput } from '@/lib/validation/courier';
import { useSessionStore } from '@/store/useSessionStore';

/**
 * The livreur's registration file.
 *
 * Unlike a shop, this happens in the app — there is no catalogue to build and no
 * storefront to publish, just a person and a vehicle. What it shares with the
 * merchant path is the ending: the file lands in the admin queue with status
 * `pending` and waits on a human (CDC addendum v1.1, §04).
 *
 * The same screen corrects a file an administrator sent back. It asks the API
 * where the file stands before drawing anything: none is a first application,
 * `changes_requested` opens the form with the answers it was sent with and the
 * administrator's message above it, and sends the result back to the queue.
 *
 * On submit it `replace`s itself with the confirmation screen. `CourierGate`
 * does swap from "complétez votre dossier" to "dossier en attente" on its own
 * (`useCourierProfile` re-reads on focus), but being returned to it without a
 * word reads as a form that failed rather than one that was sent.
 */
export default function CourierSignupScreen() {
  const t = useT();
  const user = useSessionStore((s) => s.user);
  /** Undefined while it is being read; null for an account that has never applied. */
  const [file, setFile] = useState<CourierApplicationFile | null | undefined>(undefined);

  useEffect(() => {
    let active = true;
    couriersApi
      .getApplication()
      .then((found) => active && setFile(found ?? null))
      // Unreadable is treated as "none": the form opens blank, and the API
      // still refuses a second application if there was one after all.
      .catch(() => active && setFile(null));
    return () => {
      active = false;
    };
  }, []);

  const correcting = file?.status === 'changes_requested';
  const correction = useMemo<CourierSignupFormProps['correction']>(() => {
    if (!file || file.status !== 'changes_requested') return undefined;
    return {
      identity: {
        // The portrait already on the file: shown back, and sent again only if replaced.
        photo: file.photoUrl ?? '',
        fullName: file.fullName,
        phone: file.phone,
        city: file.city as CourierIdentityInput['city'],
        postalCode: file.postalCode ?? '',
      },
      vehicle: {
        vehicle: file.vehicle,
        plate: file.plate ?? '',
        licenceNumber: file.licenceNumber ?? '',
        insurerName: file.insurance?.insurerName ?? '',
        insurancePolicy: file.insurance?.policyNumber ?? '',
        insuranceExpiry: file.insurance?.expiry ?? '',
      },
      documents: file.documents,
    };
  }, [file]);

  async function submit(values: CourierSignupValues) {
    if (!user) return;
    const { identity, vehicle, documents } = values;
    // Everything both steps collected. The licence number used to be validated
    // and then dropped on the floor here, and the insurance added at the
    // client's request would have gone the same way. Banking is not asked for
    // at all: Stripe collects it after approval.
    const motorised = isMotorised(vehicle.vehicle);

    // The papers go up first, straight to Storage; the application then names
    // them. Nothing was uploaded while the form was being filled in, so a
    // courier who switched from a car to a bike on the way leaves no licence
    // behind — and a bike's file never carries one. In a correction, a paper
    // that was not picked again is simply not named: the one on file stays.
    const upload = (kind: couriersApi.CourierDocumentKind, picked: typeof documents.idDocument) =>
      picked ? couriersApi.uploadApplicationDocument(kind, picked) : Promise.resolve(undefined);
    const [idDocumentPath, licenceDocumentPath, insuranceDocumentPath, photoUrl] = await Promise.all([
      upload('id', documents.idDocument),
      upload('licence', motorised ? documents.licenceDocument : null),
      upload('insurance', motorised ? documents.insuranceDocument : null),
      // A path is the portrait already on the file; only a photo just picked
      // goes up — the way a shopper's profile photo does, into the account's
      // own folder. `PhotoField` refused any format the API would at the pick.
      typeof identity.photo === 'string'
        ? Promise.resolve(undefined)
        : authApi.uploadAvatar(identity.photo, mediaImageType(identity.photo)!),
    ]);

    await (correcting ? couriersApi.resubmitApplication : couriersApi.submitApplication)({
      userId: user.id,
      fullName: identity.fullName,
      phone: identity.phone,
      vehicle: vehicle.vehicle,
      ...(motorised && vehicle.plate ? { plate: vehicle.plate } : {}),
      ...(motorised && vehicle.licenceNumber ? { licenceNumber: vehicle.licenceNumber } : {}),
      ...(motorised && vehicle.insurerName && vehicle.insurancePolicy && vehicle.insuranceExpiry
        ? {
            insurance: {
              insurerName: vehicle.insurerName,
              policyNumber: vehicle.insurancePolicy,
              expiry: vehicle.insuranceExpiry,
            },
          }
        : {}),
      ...(photoUrl ? { photoUrl } : {}),
      city: identity.city,
      postalCode: identity.postalCode,
      // The postal code is the only location the form asks for, and a courier
      // ranked from `0,0` would be somewhere off the coast of Africa. The same
      // offline geocoder the address book uses turns it into a real centroid.
      base: coordinatesFor(identity.postalCode, identity.city),
      documents: {
        ...(idDocumentPath ? { idDocumentPath } : {}),
        ...(licenceDocumentPath ? { licenceDocumentPath } : {}),
        ...(insuranceDocumentPath ? { insuranceDocumentPath } : {}),
      },
    });
    router.replace(routes.courierSignupConfirmed);
  }

  return (
    <SafeAreaView className="flex-1 bg-background" edges={['top', 'bottom']}>
      <BackHeader title={correcting ? t('courier.signupForm.correctionTitle') : 'Devenir livreur'} />
      {file === undefined ? (
        <View className="px-5 pt-4 gap-3">
          <Skeleton height={58} radius={16} />
          <Skeleton height={58} radius={16} />
          <Skeleton height={58} radius={16} />
        </View>
      ) : (
        <>
          {correcting ? (
            // What was asked, kept in view while it is being answered.
            <View className="mx-5 mb-1 rounded-2xl bg-card p-4 gap-1">
              <Text variant="label" tone="muted" className="text-[10px]">
                {t('courier.signupForm.correctionAsked')}
              </Text>
              <Text variant="caption" className="text-[13px] leading-[19px]">
                {file?.statusReason?.trim() || t('courier.gateCopy.noReason')}
              </Text>
            </View>
          ) : (
            <View className="px-5 pb-1">
              <Text variant="caption" tone="muted" className="text-[13px] leading-[19px]">
                {t('courier.signup.note')}
              </Text>
            </View>
          )}
          <CourierSignupForm defaultFullName={user?.fullName} correction={correction} onSubmit={submit} />
        </>
      )}
    </SafeAreaView>
  );
}
