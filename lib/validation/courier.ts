import { z } from 'zod';

import type { PickedImage } from '@/hooks/useImagePicker';
import type { MessageKey } from '@/lib/i18n';

import { citySchema, postalCodeSchema, refinePostalCodeServed } from './address';
import { pickedDocumentSchema } from './merchant';

/**
 * The courier's file, in three steps.
 *
 * Split into three schemas rather than one so the form can validate each step
 * as it is left, instead of dropping every error at once on the last screen.
 * `courierSchema` is the union the submit path validates against.
 *
 * The document list is indicative and still to be confirmed with the client —
 * the CDC flags the same caveat for merchants. What is modelled here is the
 * shape (identity, vehicle, papers, where the money goes), not the final legal
 * requirements.
 */

/**
 * A portrait as the form holds it: the Storage path of one already saved (`''`
 * for none), or a photo just picked and not uploaded yet — the same shape a
 * shop's cover has (`PhotoValue`).
 */
export type CourierPhoto = string | PickedImage;

export const courierIdentitySchema = z
  .object({
    // Asked for with the name: it is who the customer opens the door to, and
    // what an administrator sets beside the piece of ID. A correction opens
    // with the one on file, which is why a path passes as well as a new photo.
    photo: z
      .custom<CourierPhoto>((value) => typeof value === 'string' || (typeof value === 'object' && value !== null))
      .refine((value) => value !== '', 'validation.courier.photoRequired'),
    fullName: z.string().trim().min(2, 'validation.fullName.required'),
    phone: z
      .string()
      .trim()
      .min(10, 'validation.phone.required')
      // Deliberately loose: Québec numbers get written +1 514…, (514) …, 514-… and
      // all three are the same number. Rejecting a real number over its spacing is
      // a worse failure than accepting a badly formatted one.
      .regex(/^[\d\s()+.-]+$/, 'validation.phone.invalid'),
    city: citySchema,
    postalCode: postalCodeSchema,
  })
  .superRefine(refinePostalCodeServed);
export type CourierIdentityInput = z.input<typeof courierIdentitySchema>;
export type CourierIdentityValues = z.output<typeof courierIdentitySchema>;

export const courierVehicleSchema = z
  .object({
    vehicle: z.enum(['bike', 'scooter', 'car'], { message: 'validation.courier.vehicleRequired' }),
    plate: z.string().trim().optional(),
    licenceNumber: z.string().trim().optional(),
    /** Insurer, policy number and expiry — asked of moto and voiture only. */
    insurerName: z.string().trim().optional(),
    insurancePolicy: z.string().trim().optional(),
    insuranceExpiry: z.string().trim().optional(),
  })
  .superRefine((values, ctx) => {
    if (values.vehicle === 'bike') return;
    // A motorised courier without a plate, a licence or an insurance policy is a
    // file an administrator would send straight back, so the form asks here
    // rather than letting it sit in the queue for a day first. Insurance joined
    // the list at the client's request — it was only ever promised in a helper
    // line that said it would be asked for "à la validation".
    if (!values.plate || values.plate.length < 4) {
      ctx.addIssue({ code: 'custom', path: ['plate'], message: 'validation.courier.plateRequired' });
    }
    if (!values.licenceNumber || values.licenceNumber.length < 5) {
      ctx.addIssue({ code: 'custom', path: ['licenceNumber'], message: 'validation.courier.licenceRequired' });
    }
    if (!values.insurerName || values.insurerName.length < 2) {
      ctx.addIssue({ code: 'custom', path: ['insurerName'], message: 'validation.courier.insurerRequired' });
    }
    if (!values.insurancePolicy || values.insurancePolicy.length < 4) {
      ctx.addIssue({
        code: 'custom',
        path: ['insurancePolicy'],
        message: 'validation.courier.policyRequired',
      });
    }
    if (!values.insuranceExpiry || !/^(0[1-9]|1[0-2])\/\d{4}$/.test(values.insuranceExpiry)) {
      ctx.addIssue({
        code: 'custom',
        path: ['insuranceExpiry'],
        message: 'validation.courier.expiryFormat',
      });
    } else if (isExpired(values.insuranceExpiry)) {
      ctx.addIssue({
        code: 'custom',
        path: ['insuranceExpiry'],
        message: 'validation.courier.policyExpired',
      });
    }
  });
export type CourierVehicleValues = z.infer<typeof courierVehicleSchema>;

/**
 * A policy that lapsed last month is not cover.
 *
 * Compared at month granularity — an insurer's "03/2027" means the end of
 * March, so the whole of March is still covered.
 */
function isExpired(mmYyyy: string, now = new Date()): boolean {
  const [month, year] = mmYyyy.split('/').map(Number);
  if (year < now.getFullYear()) return true;
  return year === now.getFullYear() && month < now.getMonth() + 1;
}

/**
 * The papers an administrator opens before approving the file: a piece of ID
 * for every courier, and for a scooter or a car the driving licence and the
 * proof of insurance. They used to be "requested during review", by nobody and
 * nowhere — the file reached the back office as typed numbers with nothing to
 * check them against.
 *
 * A function of the vehicle because the step that collects them comes after
 * the one that chooses it: a bike is asked for neither of the last two, and a
 * rule that required them anyway would be a form that cannot be finished.
 *
 * Picked here, uploaded only when the whole application is sent — the same
 * arrangement as a shop's documents (`pickedDocumentSchema`).
 *
 * `onFile` is for a file an administrator sent back to be corrected: a paper
 * it already carries is not asked for again. The courier was told to fix one
 * thing, and the server keeps whatever is not replaced.
 */
export interface CourierDocumentsOnFile {
  id: boolean;
  licence: boolean;
  insurance: boolean;
}

const NOTHING_ON_FILE: CourierDocumentsOnFile = { id: false, licence: false, insurance: false };

export function courierDocumentsSchema(motorised: boolean, onFile: CourierDocumentsOnFile = NOTHING_ON_FILE) {
  return z
    .object({
      idDocument: pickedDocumentSchema.nullable(),
      licenceDocument: pickedDocumentSchema.nullable(),
      insuranceDocument: pickedDocumentSchema.nullable(),
    })
    .superRefine((values, ctx) => {
      if (!values.idDocument && !onFile.id) {
        ctx.addIssue({ code: 'custom', path: ['idDocument'], message: 'validation.courier.idDocumentRequired' });
      }
      if (!motorised) return;
      if (!values.licenceDocument && !onFile.licence) {
        ctx.addIssue({
          code: 'custom',
          path: ['licenceDocument'],
          message: 'validation.courier.licenceDocumentRequired',
        });
      }
      if (!values.insuranceDocument && !onFile.insurance) {
        ctx.addIssue({
          code: 'custom',
          path: ['insuranceDocument'],
          message: 'validation.courier.insuranceDocumentRequired',
        });
      }
    });
}
export type CourierDocumentsValues = z.infer<ReturnType<typeof courierDocumentsSchema>>;

export const courierSchema = z.object({
  identity: courierIdentitySchema,
  vehicle: courierVehicleSchema,
});
export type CourierValues = z.infer<typeof courierSchema>;

/**
 * "Moto", not "Scooter" (client, août 2026).
 *
 * The stored value stays `scooter`: it is the key of `VEHICLE_SPEED_KMH` in
 * `data/delivery.ts` and it sits in every seeded courier row and every
 * persisted application, so renaming it would be a data migration to change a
 * word on a button. What the courier is asked, and what every screen shows, is
 * the label — which now lives in `domain.vehicle.*`, where English can honestly
 * say "Scooter" while French says "Moto".
 */
export const VEHICLE_KEYS: Record<CourierVehicleValues['vehicle'], MessageKey> = {
  bike: 'domain.vehicle.bike',
  scooter: 'domain.vehicle.scooter',
  car: 'domain.vehicle.car',
};

/** Vehicles the platform treats as motorised: plate, licence and insurance. */
export function isMotorised(vehicle: CourierVehicleValues['vehicle']): boolean {
  return vehicle !== 'bike';
}
