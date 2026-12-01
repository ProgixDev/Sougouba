import type { CourierApplicationFile, CourierDocumentKind } from '@/data/api/couriers';
import type { VehicleType } from '@/data/types';

/**
 * A courier's approved file, and what a change to it calls for.
 *
 * A courier asks for their file to be changed from the app — a renewed
 * insurance, another vehicle, a corrected name — and the back office decides.
 * The form has to ask for the right papers *before* sending, so this mirrors
 * the server's rule (`requiredDocuments` in `api/src/courier/courier-changes.service.ts`).
 * The server's is the one that counts: when the two disagree it refuses, in a
 * sentence the screen shows.
 */
export interface CourierFileFields {
  fullName: string;
  vehicle: VehicleType;
  plate: string | null;
  licenceNumber: string | null;
  insurerName: string | null;
  policyNumber: string | null;
  insuranceExpiry: string | null;
}

export type CourierFileField = keyof CourierFileFields;

const FIELDS: CourierFileField[] = ['fullName', 'vehicle', 'plate', 'licenceNumber', 'insurerName', 'policyNumber', 'insuranceExpiry'];

/** What the file states today. A bike states no plate, licence or insurance. */
export function fileFieldsOf(file: CourierApplicationFile): CourierFileFields {
  const motor = file.vehicle !== 'bike';
  return {
    fullName: file.fullName,
    vehicle: file.vehicle,
    plate: motor ? (file.plate ?? null) : null,
    licenceNumber: motor ? (file.licenceNumber ?? null) : null,
    insurerName: motor ? (file.insurance?.insurerName ?? null) : null,
    policyNumber: motor ? (file.insurance?.policyNumber ?? null) : null,
    insuranceExpiry: motor ? (file.insurance?.expiry ?? null) : null,
  };
}

/** Compared the way a person reads: case and spacing are not a change, and nothing is an empty box. */
function same(a: unknown, b: unknown): boolean {
  const norm = (v: unknown) => (v === null || v === undefined ? '' : String(v).trim().replace(/\s+/g, ' ').toLowerCase());
  return norm(a) === norm(b);
}

export function changedFileFields(before: CourierFileFields, after: CourierFileFields): CourierFileField[] {
  return FIELDS.filter((field) => !same(before[field], after[field]));
}

/**
 * The papers a change must come with: a piece of ID for a new name; a licence
 * for a motor vehicle that is new to the file, or a new licence number; a proof
 * of insurance whenever the vehicle, its plate or anything about the policy
 * moves — a renewal included — and any paper the file never had.
 */
export function requiredChangeDocuments(
  file: CourierFileFields,
  onFile: Record<CourierDocumentKind, boolean>,
  request: CourierFileFields
): CourierDocumentKind[] {
  const changed = new Set(changedFileFields(file, request));
  const needed: CourierDocumentKind[] = [];
  if (changed.has('fullName')) needed.push('id');
  if (request.vehicle !== 'bike') {
    if (file.vehicle === 'bike' || changed.has('licenceNumber') || !onFile.licence) needed.push('licence');
    const insuranceMoved = (['vehicle', 'plate', 'insurerName', 'policyNumber', 'insuranceExpiry'] as const).some((f) => changed.has(f));
    if (insuranceMoved || !onFile.insurance) needed.push('insurance');
  }
  return needed;
}

/**
 * Whether a policy has run out. `MM/YYYY` means the end of that month, so the
 * whole of it is still covered; an expiry that cannot be read counts as run out.
 */
export function isInsuranceExpired(mmYyyy: string | null | undefined, now: Date = new Date()): boolean {
  const match = /^(0[1-9]|1[0-2])\/(\d{4})$/.exec((mmYyyy ?? '').trim());
  if (!match) return true;
  const month = Number(match[1]);
  const year = Number(match[2]);
  return year < now.getFullYear() || (year === now.getFullYear() && month < now.getMonth() + 1);
}
