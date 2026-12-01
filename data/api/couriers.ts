import { File } from 'expo-file-system';
import { fetch } from 'expo/fetch';

import { t } from '../../lib/i18n';
import type { PickedDocument } from '../../lib/validation/merchant';

import { api, ApiError } from '../http';
import type {
  Courier,
  CourierInsurance,
  CourierStatus,
  ID,
  LatLng,
  VehicleType,
} from '../types';

/**
 * The courier file.
 *
 * ⚠️ Same shape as `vendors.ts`: a courier reads and edits **their own** file
 * through `/couriers/me`, and everything about *other* couriers — the roster,
 * approving one, rewriting a history — is either an administrator's action or
 * has no endpoint at all. The `id` arguments below are kept so the courier
 * screens need no edit, and ignored.
 */

export async function getCourierById(id: ID): Promise<Courier | undefined> {
  const mine = await getMine();
  // A courier may read their own file and nobody else's. Returning undefined
  // rather than throwing keeps every caller's existing branch.
  return mine && mine.id === id ? mine : undefined;
}

export async function getCourierByUserId(_userId: ID): Promise<Courier | undefined> {
  return getMine();
}

/**
 * The API sends the courier's base as flat `baseLat`/`baseLng`; the app reads
 * `courier.base`. Passed through unmapped, `base` was undefined — so going
 * online had no position to send and the dispatcher never saw the courier.
 */
function toCourier(row: Courier & { baseLat?: number; baseLng?: number }): Courier {
  const { baseLat, baseLng, ...rest } = row;
  return baseLat !== undefined && baseLng !== undefined ? { ...rest, base: { lat: baseLat, lng: baseLng } } : row;
}

async function getMine(): Promise<Courier | undefined> {
  try {
    return toCourier(await api<Courier>('/couriers/me'));
  } catch (error) {
    if (error instanceof ApiError && (error.status === 404 || error.status === 401)) return undefined;
    throw error;
  }
}

/**
 * ⚠️ **No endpoint, and there should not be one.** The mock could list every
 * approved courier because it held the table; a shopper or merchant asking the
 * server for the courier roster is asking for a directory of people's names,
 * phone numbers and home areas. The back office has this behind `AdminGuard`
 * (`GET /admin/couriers`).
 *
 * The one legitimate consumer — the tracking map's "who is carrying my order" —
 * gets the courier through the order, not from a roster.
 */
export async function getApprovedCouriers(): Promise<Courier[]> {
  throw new Error(
    'The courier roster is not readable by the app — it is a back-office list. Read the courier off the order instead.'
  );
}

export interface CourierApplication {
  userId: ID;
  fullName: string;
  phone: string;
  vehicle: VehicleType;
  plate?: string;
  licenceNumber?: string;
  insurance?: CourierInsurance;
  city: string;
  postalCode?: string;
  photoUrl?: string;
  /** Storage paths returned by {@link uploadApplicationDocument}. */
  documents?: {
    idDocumentPath?: string;
    licenceDocumentPath?: string;
    insuranceDocumentPath?: string;
  };
}

export type CourierDocumentKind = 'id' | 'licence' | 'insurance';

/**
 * Upload one of the file's documents and return where it landed.
 *
 * The same two hops as a shop's (`vendorsApi.uploadRegistrationDocument`): the
 * API picks the path and signs a one-shot upload URL for it — a courier holds
 * no Storage policy on this bucket, so nothing on the device can overwrite a
 * document once an administrator has read it — then the file goes straight to
 * Storage rather than through the API. `courier_apply` later refuses any path
 * with nothing behind it.
 */
export async function uploadApplicationDocument(kind: CourierDocumentKind, document: PickedDocument): Promise<string> {
  const { path, uploadUrl } = await api<{ path: string; uploadUrl: string }>('/couriers/apply/documents', {
    method: 'POST',
    body: { kind, contentType: document.mimeType },
  });
  const response = await fetch(uploadUrl, {
    method: 'PUT',
    headers: { 'Content-Type': document.mimeType },
    body: new File(document.uri),
  });
  if (!response.ok) {
    throw new ApiError(response.status, t('common.upload.documentFailed'));
  }
  return path;
}

/**
 * A file lands in the queue, not on the road: the API creates it `pending` and
 * it stays there until an administrator decides (CDC addendum v1.1, §04).
 *
 * Banking is not part of the file: Stripe collects it after approval, through
 * {@link startPayoutOnboarding}, and this database holds an account id.
 *
 * No position is sent: the API geocodes the postal code and city itself, for
 * the same reason it re-prices an order — a client-supplied coordinate is a
 * client-supplied delivery fee.
 */
export async function submitApplication(input: CourierApplication): Promise<Courier> {
  return toCourier(await api<Courier>('/couriers/apply', { method: 'POST', body: applicationBody(input) }));
}

/** The application as the API reads it — the same body the first time and for a correction. */
function applicationBody(input: CourierApplication) {
  return {
    fullName: input.fullName,
    phone: input.phone,
    vehicle: input.vehicle,
    plate: input.plate,
    licenceNumber: input.licenceNumber,
    city: input.city,
    postalCode: input.postalCode,
    photoUrl: input.photoUrl,
    ...(input.insurance
      ? {
          insurerName: input.insurance.insurerName,
          insurancePolicy: input.insurance.policyNumber,
          insuranceExpiry: input.insurance.expiry,
        }
      : {}),
    ...input.documents,
  };
}

/**
 * The file as it was sent, where it stands, and what an administrator said.
 *
 * What the registration screen reads to tell a first application from a
 * correction, and what it fills the form back in with. `documents` says which
 * papers are already on the file — never where — so a courier asked for a
 * sharper licence photo is not made to send their ID again.
 */
export interface CourierApplicationFile {
  status: CourierStatus;
  statusReason: string | null;
  fullName: string;
  phone: string;
  city: string;
  postalCode: string | null;
  vehicle: VehicleType;
  plate: string | null;
  licenceNumber: string | null;
  /** The portrait on the file, as a Storage path — shown back in a correction. */
  photoUrl: string | null;
  insurance: CourierInsurance | null;
  documents: { id: boolean; licence: boolean; insurance: boolean };
}

/** Undefined for an account that has never applied. */
export async function getApplication(): Promise<CourierApplicationFile | undefined> {
  try {
    return await api<CourierApplicationFile>('/couriers/me/application');
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return undefined;
    throw error;
  }
}

/**
 * Sends back a file an administrator asked to have corrected. The whole
 * application again; a document left out is the one already on the file. It
 * returns to the queue — the API refuses this for a file in any other state.
 */
export async function resubmitApplication(input: CourierApplication): Promise<Courier> {
  return toCourier(await api<Courier>('/couriers/me/application', { method: 'PUT', body: applicationBody(input) }));
}


// ── changing an approved file ───────────────────────────────────────────────

/** What a request asks the file to say. The insurance fields are null for a bike. */
export interface CourierChangeFields {
  fullName: string;
  vehicle: VehicleType;
  plate: string | null;
  licenceNumber: string | null;
  insurerName: string | null;
  policyNumber: string | null;
  insuranceExpiry: string | null;
}

/**
 * A change the courier asked to their approved file: waiting, or the last one
 * decided. The file itself is untouched until the back office approves, and
 * the courier goes on working on it meanwhile. `reviewNote` is why a request
 * was refused. `documents` says which papers came with it, never where.
 */
export interface CourierChangeRequest {
  id: ID;
  status: 'pending' | 'approved' | 'rejected';
  createdAt: string;
  reviewedAt: string | null;
  reviewNote: string | null;
  note: string | null;
  requested: CourierChangeFields;
  changed: (keyof CourierChangeFields)[];
  documents: { id: boolean; licence: boolean; insurance: boolean };
}

/**
 * The latest request, or null when there is nothing to show. `undefined` from
 * a server older than the feature: there is then nowhere to send a request,
 * and the screen says so rather than offering a form that cannot be sent.
 */
export async function getChangeRequest(): Promise<CourierChangeRequest | null | undefined> {
  try {
    return (await api<{ request: CourierChangeRequest | null }>('/couriers/me/change-request')).request;
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return undefined;
    throw error;
  }
}

/**
 * Upload a paper that goes with a request — the new licence, the renewed
 * insurance — and return where it landed. The same two hops as a
 * registration's (`uploadApplicationDocument`), through the route an approved
 * file is allowed.
 */
export async function uploadChangeDocument(kind: CourierDocumentKind, document: PickedDocument): Promise<string> {
  const { path, uploadUrl } = await api<{ path: string; uploadUrl: string }>('/couriers/me/change-request/documents', {
    method: 'POST',
    body: { kind, contentType: document.mimeType },
  });
  const response = await fetch(uploadUrl, {
    method: 'PUT',
    headers: { 'Content-Type': document.mimeType },
    body: new File(document.uri),
  });
  if (!response.ok) {
    throw new ApiError(response.status, t('common.upload.documentFailed'));
  }
  return path;
}

/**
 * Asks for the file to be changed. The whole of what it should say; a request
 * already waiting is replaced. Refusals that are the courier's to fix — a
 * missing paper, nothing changed — throw with the server's sentence.
 */
export async function requestChange(input: {
  fullName: string;
  vehicle: VehicleType;
  plate?: string;
  licenceNumber?: string;
  insurerName?: string;
  insurancePolicy?: string;
  insuranceExpiry?: string;
  idDocumentPath?: string;
  licenceDocumentPath?: string;
  insuranceDocumentPath?: string;
  note?: string;
}): Promise<CourierChangeRequest | null> {
  return (await api<{ request: CourierChangeRequest | null }>('/couriers/me/change-request', { method: 'POST', body: input })).request;
}

/** Takes back the request that is waiting. */
export async function cancelChangeRequest(): Promise<void> {
  await api('/couriers/me/change-request', { method: 'DELETE' });
}

/**
 * ⚠️ **Removed.** This wrote a fabricated delivery count and rating onto a
 * courier's own file so a demo would not open on "Nouveau · aucune course".
 * Against a real backend that is inventing a reputation in the database, which
 * `deliveryCount` is not — it is incremented by `delivery_complete`, once, per
 * actual delivery.
 */
export async function recordDemoHistory(_id: ID, _deliveryCount: number): Promise<Courier | undefined> {
  throw new Error('recordDemoHistory wrote a fake reputation and has no equivalent against the real API.');
}

/**
 * ⚠️ **Removed.** Approving a courier is an administrator's decision, audited
 * and guarded — `POST /admin/couriers/:id/approve`. Left throwing so the demo
 * hook that calls it fails at the call site rather than quietly doing nothing.
 */
export async function setCourierStatus(_id: ID, _status: CourierStatus): Promise<Courier | undefined> {
  throw new Error(
    'setCourierStatus is not available to the app — approving a courier is an administrator action in the back office.'
  );
}

/** Editable from the courier's own profile. Identity, rating and status are not. */
export async function updateCourier(
  _id: ID,
  patch: Partial<Pick<Courier, 'phone' | 'vehicle' | 'plate' | 'city' | 'base' | 'photoUrl'>>
): Promise<Courier | undefined> {
  const { base: _base, ...sendable } = patch;
  try {
    return toCourier(await api<Courier>('/couriers/me', { method: 'PATCH', body: sendable }));
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return undefined;
    throw error;
  }
}

// ── shift & dispatch ────────────────────────────────────────────────────────

/**
 * Going on or off shift, as the server sees it.
 *
 * The online switch used to live only in `useDispatchStore`, so the dispatcher —
 * which runs on the server now — never saw anyone online and never offered a
 * run. The API refuses to put a pending or suspended courier online.
 */
export async function setShift(isOnline: boolean, position?: LatLng): Promise<void> {
  // Going online requires a position: the dispatcher ranks couriers from it.
  await api('/couriers/me/shift', { method: 'POST', body: { isOnline, ...(isOnline ? position : {}) } });
}

/** Keep-alive while waiting for work. The server drops a courier it has not heard from in two minutes. */
export async function heartbeat(position?: LatLng): Promise<void> {
  await api('/couriers/me/heartbeat', { method: 'POST', body: position ?? {} });
}

/**
 * Where the courier is while carrying `orderId` — what the shopper's tracking
 * map reads. Also counts as a heartbeat on the server.
 */
export async function pingLocation(orderId: ID, position: LatLng): Promise<void> {
  await api(`/couriers/me/runs/${orderId}/location`, { method: 'POST', body: position });
}

/** Pass on an offer, so the server re-offers the run to the next courier straight away instead of at expiry. */
export async function declineOffer(offerId: ID): Promise<void> {
  await api(`/couriers/me/offers/${offerId}/decline`, { method: 'POST', body: {} });
}

// ── payouts ─────────────────────────────────────────────────────────────────

/**
 * Where the courier stands with Stripe — asked of Stripe by the API, not read
 * from a cached column, because `payoutsEnabled` flips when Stripe finishes its
 * own checks and nothing tells us.
 */
export interface PayoutStatus {
  /** The courier finished Stripe's form (`details_submitted`). */
  onboarded: boolean;
  /** Stripe will actually send money to their bank. */
  payoutsEnabled: boolean;
  /** `not_started` until the first onboarding link is asked for. */
  status: 'not_started' | 'onboarding' | 'active' | string;
  /** True while a courier must have an active payout account to go on shift. Absent from a server older than the rule. */
  required?: boolean;
}

export async function getPayoutStatus(): Promise<PayoutStatus> {
  return api<PayoutStatus>('/couriers/me/stripe/status');
}

/**
 * What has been delivered and not yet paid out — the amount the next weekly
 * transfer carries — and that transfer's day, `yyyy-mm-dd`, as the back office
 * sets it. The day is absent from a server older than that setting.
 */
export async function getPendingPayout(): Promise<{ pendingCad: number; runCount: number; nextPayoutOn?: string; interruptedCad?: number }> {
  return api('/couriers/me/payouts/pending');
}

/**
 * The URL the in-app browser waits for. The API's `/stripe/connect/return`
 * redirects here, so the sheet closes itself when Stripe is done.
 */
export const PAYOUT_RETURN_URL = 'sougouba://payouts-return';

/**
 * A one-time Stripe onboarding link for the courier's Connect account.
 *
 * Both return addresses are the API's own HTTPS route, which bounces to
 * {@link PAYOUT_RETURN_URL}: `refresh` is where Stripe sends a link that
 * expired before it was finished.
 */
export async function startPayoutOnboarding(): Promise<string> {
  const back = `${process.env.EXPO_PUBLIC_API_URL}/stripe/connect/return`;
  const { url } = await api<{ url: string }>('/couriers/me/stripe/onboard', {
    method: 'POST',
    body: { returnUrl: `${back}?state=done`, refreshUrl: `${back}?state=refresh` },
  });
  return url;
}

// ── test phase ──────────────────────────────────────────────────────────────

