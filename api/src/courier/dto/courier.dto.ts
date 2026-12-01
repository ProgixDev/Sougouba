import { z } from 'zod';

import { REGISTRATION_DOCUMENT_TYPES } from '../../catalog/dto/vendor.dto.js';
import { citySchema, postalCodeSchema, refinePostalCodeCity } from '../../geo/address-validation.js';
import { isInsuranceExpired } from '../insurance.js';
import { bothText } from '../../common/i18n/bilingual.js';

const vehicleSchema = z.enum(['bike', 'scooter', 'car'], { message: bothText('Choisissez un véhicule', 'Choose a vehicle') });

/**
 * What a motor vehicle must come with: a plate, a licence, and insurance that
 * has not run out. A bike needs none of it. Shared by a registration and by a
 * change to an approved file — the same vehicle is asked the same things
 * whenever it is declared.
 */
function refineMotorVehicle(
  values: { vehicle: string; plate?: string; licenceNumber?: string; insurerName?: string; insurancePolicy?: string; insuranceExpiry?: string },
  ctx: z.RefinementCtx
): void {
  if (values.vehicle === 'bike') return;
  if (!values.plate || values.plate.length < 4) {
    ctx.addIssue({ code: 'custom', path: ['plate'], message: bothText('Plaque requise', 'Plate required') });
  }
  if (!values.licenceNumber || values.licenceNumber.length < 5) {
    ctx.addIssue({ code: 'custom', path: ['licenceNumber'], message: bothText('Numéro de permis requis', 'Licence number required') });
  }
  if (!values.insurerName || values.insurerName.length < 2) {
    ctx.addIssue({ code: 'custom', path: ['insurerName'], message: bothText('Assureur requis', 'Insurer required') });
  }
  if (!values.insurancePolicy || values.insurancePolicy.length < 4) {
    ctx.addIssue({ code: 'custom', path: ['insurancePolicy'], message: bothText('Numéro de police requis', 'Policy number required') });
  }
  if (!values.insuranceExpiry || !/^(0[1-9]|1[0-2])\/\d{4}$/.test(values.insuranceExpiry)) {
    ctx.addIssue({ code: 'custom', path: ['insuranceExpiry'], message: bothText('Échéance au format MM/AAAA', 'Expiry as MM/YYYY') });
  } else if (isInsuranceExpired(values.insuranceExpiry)) {
    // A policy that lapsed last month is not cover: "03/2027" means the end of March.
    ctx.addIssue({ code: 'custom', path: ['insuranceExpiry'], message: bothText('Cette police est échue', 'This policy has expired') });
  }
}

const documentPathSchema = z.string().trim().min(1).max(300);

/** The papers a courier's file carries: ID for everyone, licence and insurance for a motor vehicle. */
export const COURIER_DOCUMENT_KINDS = ['id', 'licence', 'insurance'] as const;
export type CourierDocumentKind = (typeof COURIER_DOCUMENT_KINDS)[number];

/**
 * Asking for somewhere to upload one of them. Same formats as a shop's
 * registration documents, and for the same reason: an administrator has to be
 * able to open the file in a browser.
 */
export const courierDocumentUploadSchema = z.object({
  kind: z.enum(COURIER_DOCUMENT_KINDS),
  contentType: z.enum(Object.keys(REGISTRATION_DOCUMENT_TYPES) as [keyof typeof REGISTRATION_DOCUMENT_TYPES], {
    message: bothText('Format accepté : PDF, JPEG, PNG ou HEIC', 'Accepted formats: PDF, JPEG, PNG or HEIC'),
  }),
});

export type CourierDocumentUploadInput = z.infer<typeof courierDocumentUploadSchema>;

/**
 * A courier's file. Port of `lib/validation/courier.ts`'s three form steps,
 * flattened into the single request the form submits.
 *
 * **The payout step is deliberately absent.** The mobile form collects a bank
 * transit and account number (`courierPayoutSchema`), and this endpoint refuses
 * to accept them: raw bank details are never this database's to hold. Stripe
 * Connect collects them during onboarding in Phase 7, where they belong — see
 * docs/BACKEND-BUILD-PHASES.md, Phase 7, which flags the mock's plain-text
 * transit/account as unencrypted PII with no real verification. When the mobile
 * app is cut over, that form step is replaced by a Stripe-hosted onboarding
 * link rather than pointed at this endpoint.
 */
export const applyCourierSchema = z
  .object({
    fullName: z.string().trim().min(2, bothText('Nom complet requis', 'Full name required')),
    phone: z
      .string()
      .trim()
      .min(10, bothText('Numéro de téléphone requis', 'Phone number required'))
      // Deliberately loose: Québec numbers get written +1 514…, (514) …, 514-…
      // and all three are the same number. Rejecting a real number over its
      // spacing is a worse failure than accepting a badly formatted one.
      .regex(/^[\d\s()+.-]+$/, bothText('Numéro de téléphone invalide', 'Invalid phone number')),
    city: citySchema,
    postalCode: postalCodeSchema,

    vehicle: vehicleSchema,
    plate: z.string().trim().optional(),
    licenceNumber: z.string().trim().optional(),
    insurerName: z.string().trim().optional(),
    insurancePolicy: z.string().trim().optional(),
    insuranceExpiry: z.string().trim().optional(),

    // Storage paths returned by `POST /couriers/apply/documents`. Optional
    // here, on purpose: a build of the app from before these existed cannot
    // attach anything, and refusing its application would lock every courier
    // on that build out. The current form requires them, the back office shows
    // a file that came without, and `courier_apply` refuses any path that is
    // not this person's own upload.
    idDocumentPath: documentPathSchema.optional(),
    licenceDocumentPath: documentPathSchema.optional(),
    insuranceDocumentPath: documentPathSchema.optional(),

    // The courier's portrait: a path returned by `POST /me/avatar-upload`, in
    // the account's own folder of the avatars bucket. Optional for the same
    // reason as the documents — an older build of the app does not send one.
    photoUrl: documentPathSchema.optional(),
  })
  .superRefine((values, ctx) => {
    refinePostalCodeCity(values, ctx);
    // A motorised courier without a plate, a licence or live insurance is a
    // file an administrator would send straight back, so it is refused here
    // rather than sitting in the queue for a day first.
    refineMotorVehicle(values, ctx);
  });

export type ApplyCourierInput = z.infer<typeof applyCourierSchema>;

/** What a courier may change about their own file. Not `status`, not `rating`, not `deliveryCount`. */
export const updateCourierSchema = z
  .object({
    // Not the name: it is what a customer is shown at the door and what the ID
    // on file says, so it changes only through a request an administrator
    // approves (`courierChangeRequestSchema`, migration 0084). A name sent
    // here is dropped, as any field this schema does not know is.
    phone: z.string().trim().min(10).regex(/^[\d\s()+.-]+$/, bothText('Numéro de téléphone invalide', 'Invalid phone number')).optional(),
    photoUrl: z.string().trim().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, bothText('Aucun champ à modifier', 'No field to change'));

export type UpdateCourierInput = z.infer<typeof updateCourierSchema>;

/**
 * A change an approved courier asks to their file (migration 0084): the whole
 * of what they want it to say — their name, their vehicle and, for a motor
 * vehicle, its plate, their licence and its insurance — with the papers the
 * change calls for. Nothing on the file moves until the back office approves.
 *
 * The papers are paths from `POST /couriers/me/change-request/documents`.
 * Which of them a given change needs is worked out against the file as it
 * stands (`CourierChangesService.request`), where the sentence is written.
 */
export const courierChangeRequestSchema = z
  .object({
    fullName: z.string().trim().min(2, bothText('Nom complet requis', 'Full name required')).max(120),
    vehicle: vehicleSchema,
    plate: z.string().trim().max(20).optional(),
    licenceNumber: z.string().trim().max(40).optional(),
    insurerName: z.string().trim().max(80).optional(),
    insurancePolicy: z.string().trim().max(60).optional(),
    insuranceExpiry: z.string().trim().optional(),
    idDocumentPath: documentPathSchema.optional(),
    licenceDocumentPath: documentPathSchema.optional(),
    insuranceDocumentPath: documentPathSchema.optional(),
    /** A word to whoever reads it: « j’ai vendu mon scooter ». */
    note: z.string().trim().max(500).optional(),
  })
  .superRefine(refineMotorVehicle);

export type CourierChangeRequestInput = z.infer<typeof courierChangeRequestSchema>;

/**
 * Going on or off shift, with the courier's current position.
 *
 * Position is required when going online: the dispatcher ranks by distance from
 * where the courier actually is, and a stale registration-time base would send
 * runs to where they slept rather than where they are standing.
 */
export const setShiftSchema = z
  .object({
    isOnline: z.boolean(),
    lat: z.number().min(-90).max(90).optional(),
    lng: z.number().min(-180).max(180).optional(),
  })
  .superRefine((values, ctx) => {
    if (!values.isOnline) return;
    if (values.lat === undefined || values.lng === undefined) {
      ctx.addIssue({ code: 'custom', path: ['lat'], message: bothText('Position requise pour passer en ligne', 'Location required to go online') });
    }
  });

export type SetShiftInput = z.infer<typeof setShiftSchema>;

/** A GPS ping while carrying an order. */
export const locationPingSchema = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  /** Degrees clockwise from north, for the arrow on the tracking map. */
  heading: z.number().min(0).max(360).optional(),
});

export type LocationPingInput = z.infer<typeof locationPingSchema>;

export const completeDeliverySchema = z
  .object({
    method: z.enum(['photo', 'signature', 'pin'], { message: bothText('Méthode de preuve requise', 'Proof method required') }),
    /** Required for `pin` — the four digits the shopper reads out. */
    pin: z.string().trim().regex(/^\d{4}$/, bothText('NIP à 4 chiffres', '4-digit PIN')).optional(),
    /**
     * Storage path for `photo` and `signature`. The mock captured both and
     * persisted neither — `ProofCapture`'s own comment says the drawn strokes
     * are "not persisted… there is no backend to upload it to". There is now.
     */
    imagePath: z.string().trim().optional(),
    note: z.string().trim().max(500).optional(),
    tipCad: z.number().min(0).max(1000).optional(),
    /**
     * The customer could not be reached and the order was left at the door,
     * after the wait (`DeliveryService.customerAbsent`). Only with a photo: it
     * is the one proof there is of a delivery nobody received.
     */
    leftAtDoor: z.boolean().optional(),
  })
  .superRefine((values, ctx) => {
    if (values.leftAtDoor && values.method !== 'photo') {
      ctx.addIssue({
        code: 'custom',
        path: ['method'],
        message: bothText('Une commande déposée à la porte se prouve par une photo', 'An order left at the door is proved with a photo'),
      });
    }
    if (values.method === 'pin' && !values.pin) {
      ctx.addIssue({ code: 'custom', path: ['pin'], message: bothText('NIP requis', 'PIN required') });
    }
    // Photo and signature both mean "there is an image"; completing with
    // neither an image nor a PIN would be a delivery with no proof at all,
    // which is exactly the state a dispute turns on.
    if (values.method !== 'pin' && !values.imagePath) {
      ctx.addIssue({ code: 'custom', path: ['imagePath'], message: bothText('Preuve requise', 'Proof required') });
    }
  });

export type CompleteDeliveryInput = z.infer<typeof completeDeliverySchema>;

/** What a camera hands back. HEIC because that is an iPhone's default. */
export const PROOF_PHOTO_TYPES = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/heic': 'heic',
} as const;

/** A signed upload URL for the photo proof — asked for once the courier has taken the picture. */
export const proofUploadSchema = z.object({
  contentType: z.enum(Object.keys(PROOF_PHOTO_TYPES) as [keyof typeof PROOF_PHOTO_TYPES], {
    message: bothText('Format accepté : JPEG, PNG ou HEIC', 'Accepted formats: JPEG, PNG or HEIC'),
  }),
});

export type ProofUploadInput = z.infer<typeof proofUploadSchema>;

/** `M x y L x y L x y…` — one point, then straight segments. Unambiguous, so it cannot backtrack. */
const POINT = String.raw`-?\d+(?:\.\d+)? -?\d+(?:\.\d+)?`;
const SIGNATURE_PATH = new RegExp(`^M${POINT}(?: L${POINT})*$`);

/**
 * A drawn signature, as the strokes the pad recorded.
 *
 * Sent as path data rather than as a file because the phone has no way to
 * rasterise the pad, and an SVG the device wrote is markup the back office
 * would then open. The API writes the SVG itself, from strokes that can only
 * contain move/line commands and numbers — nothing in them can become a tag.
 */
export const signatureSchema = z.object({
  width: z.number().positive().max(4000),
  height: z.number().positive().max(4000),
  paths: z
    .array(z.string().max(20_000).regex(SIGNATURE_PATH, bothText('Tracé invalide', 'Invalid signature drawing')))
    .min(1, bothText('Signature requise', 'Signature required'))
    .max(200),
});

export type SignatureInput = z.infer<typeof signatureSchema>;

// ── handing a run back ──────────────────────────────────────────────────────

/**
 * Why a courier gives a run back before pickup. `order_cancelled` also exists
 * in `delivery_releases.reason`, but it is written by the cancellation path and
 * is not something a courier can claim.
 *
 * Mirrored by the app's `lib/cancellation.ts`.
 */
export const RELEASE_REASONS = ['vehicle_problem', 'too_far', 'shop_delay', 'personal', 'other'] as const;

export const releaseRunSchema = z
  .object({
    reason: z.enum(RELEASE_REASONS, { message: bothText('Choisissez un motif', 'Choose a reason') }),
    note: z.string().trim().max(500, bothText('Trop long', 'Too long')).optional(),
  })
  .superRefine((value, ctx) => {
    if (value.reason === 'other' && (value.note ?? '').length < 5) {
      ctx.addIssue({ code: 'custom', path: ['note'], message: bothText('Précisez le motif en quelques mots', 'Give the reason in a few words') });
    }
  });

export type ReleaseRunInput = z.infer<typeof releaseRunSchema>;

/**
 * Why a courier who has the order cannot go on (migration 0088). Not the
 * reasons for handing a run back: by now the goods are in their hands, and
 * « too far » is no longer an answer.
 */
export const HANDOVER_REASONS = ['breakdown', 'accident', 'other'] as const;

export const requestHandoverSchema = z
  .object({
    reason: z.enum(HANDOVER_REASONS, { message: bothText('Choisissez un motif', 'Choose a reason') }),
    note: z.string().trim().max(500, bothText('Trop long', 'Too long')).optional(),
    // Where the phone says it is. Both or neither; without them the last position reported on the run is used.
    lat: z.number().min(-90).max(90).optional(),
    lng: z.number().min(-180).max(180).optional(),
  })
  .superRefine((value, ctx) => {
    if (value.reason === 'other' && (value.note ?? '').length < 5) {
      ctx.addIssue({ code: 'custom', path: ['note'], message: bothText('Précisez le motif en quelques mots', 'Give the reason in a few words') });
    }
  });

export type RequestHandoverInput = z.infer<typeof requestHandoverSchema>;

/** A courier's message on the incident they reported, while it is open (migration 0085). */
export const courierIssueMessageSchema = z.object({
  body: z
    .string()
    .trim()
    .min(1, bothText('Message vide', 'Empty message'))
    .max(2000, bothText('Message trop long (2000 caractères au plus)', 'Message too long (2000 characters at most)')),
});

export type CourierIssueMessageInput = z.infer<typeof courierIssueMessageSchema>;
