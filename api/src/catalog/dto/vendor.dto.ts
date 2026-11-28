import { z } from 'zod';

import { citySchema, postalCodeSchema, refinePostalCodeCity } from '../../geo/address-validation.js';
import { paginationSchema, queryBool } from './query.dto.js';

const vendorTypeSchema = z.enum(['grocery', 'restaurant'], { message: 'Choisissez une catégorie' });

// ── browse ──────────────────────────────────────────────────────────────────

/**
 * The customer-facing shop list. Every filter the mobile app applies over a
 * fully-fetched array (`getVendorsByType`, `getVendorsByCategory`, and the home
 * screen's own city filtering) is a query param here instead.
 */
export const vendorQuerySchema = paginationSchema.extend({
  type: vendorTypeSchema.optional(),
  categoryId: z.uuid().optional(),
  city: z.string().trim().min(1).optional(),
  /** Matches the shop name or its specialty line — the same substring test the mock's search does. */
  q: z.string().trim().min(1).optional(),
  /** Only shops trading right now, by their own posted hours in Montreal time. */
  openNow: queryBool,
  /** Halal-certified shops only. */
  halal: queryBool,
  /** Shops whose posted delivery time is at most this many minutes. */
  maxEtaMin: z.coerce.number().int().positive().max(240).optional(),
  /**
   * The shopper's delivery point. With both set, shops come open first, then
   * nearest (see `vendor_page_nearest`); without, by name.
   */
  /** Exactly these shops (comma-separated, at most 100) — the favourites screen. */
  ids: z
    .string()
    .transform((v) => v.split(',').map((s) => s.trim()).filter(Boolean))
    .pipe(z.array(z.uuid()).max(100))
    .optional(),
  lat: z.coerce.number().min(-90).max(90).optional(),
  lng: z.coerce.number().min(-180).max(180).optional(),
});

export type VendorQuery = z.infer<typeof vendorQuerySchema>;

// ── registration ────────────────────────────────────────────────────────────

/**
 * Port of the three-step `lib/validation/merchant.ts` form in the mobile repo,
 * flattened into the single request the form submits at the end.
 *
 * The mobile schemas take every numeric field as a *string* — a deliberate
 * choice there, because an RN `TextInput` has no number type and holding these
 * as numbers means fighting `NaN` on every keystroke mid-edit. That reasoning
 * is about text inputs, not about JSON, so the rules are ported and the string
 * coercion is not: `deliveryEtaMin` is a number here.
 */
const vendorApplicationObject = z.object({
  name: z.string().trim().min(2, 'Nom de la boutique requis'),
  vendorType: vendorTypeSchema,
  /** An entry of `GET /specialties` for this `vendorType` — no longer free text. */
  specialtyId: z.string().uuid('Choisissez une spécialité'),
  isHalalCertified: z.boolean(),

  street: z.string().trim().min(4, 'Adresse requise'),
  city: citySchema,
  postalCode: postalCodeSchema,
  deliveryEtaMin: z
    .number()
    .int('Délai en minutes')
    .min(10, 'Entre 10 et 180 minutes')
    .max(180, 'Entre 10 et 180 minutes'),

  legalName: z.string().trim().min(2, 'Nom légal de l’entreprise requis'),
  // The registraire prints it as 10 digits; people paste it with spaces.
  // Optional on its own: the client accepts the NEQ *or* a proof of
  // registration, and the refinement below insists on one of the two.
  neq: z
    .string()
    .trim()
    .transform((v) => v.replace(/\s/g, ''))
    .refine((v) => v === '' || /^\d{10}$/.test(v), 'NEQ à 10 chiffres')
    .transform((v) => v || undefined)
    .optional(),
  // Revenu Québec prints them as `123456789 RT0001` and `1234567890 TQ0001`.
  gstNumber: z
    .string()
    .trim()
    .transform((v) => v.replace(/\s/g, '').toUpperCase())
    .refine((v) => /^\d{9}RT\d{4}$/.test(v), 'Numéro de TPS au format 123456789 RT0001'),
  qstNumber: z
    .string()
    .trim()
    .transform((v) => v.replace(/\s/g, '').toUpperCase())
    .refine((v) => /^\d{10}TQ\d{4}$/.test(v), 'Numéro de TVQ au format 1234567890 TQ0001'),
  contactName: z.string().trim().min(2, 'Nom du responsable requis'),
  contactPhone: z
    .string()
    .trim()
    .min(10, 'Téléphone requis')
    .regex(/^[\d\s()+.-]+$/, 'Numéro de téléphone invalide'),
  // Every shop that sells food in Quebec holds one, grocery or restaurant.
  mapaqNumber: z.string().trim().min(4, 'Numéro de permis MAPAQ requis'),
  mapaqExpiresOn: z.iso.date('Date d’expiration du permis MAPAQ invalide'),

  idDocumentPath: z.string().min(1, 'Pièce d’identité du dirigeant requise'),
  businessNumberDocumentPath: z.string().min(1).optional(),
  mapaqDocumentPath: z.string().min(1, 'Copie du permis MAPAQ requise'),

  payoutMethod: z.enum(['stripe', 'bank_document'], { message: 'Choisissez comment recevoir vos paiements' }),
  bankDocumentPath: z.string().min(1).optional(),
});

export const applyVendorSchema = vendorApplicationObject.superRefine((values, ctx) => {
  refinePostalCodeCity(values, ctx);
  if (!values.neq && !values.businessNumberDocumentPath) {
    ctx.addIssue({
      code: 'custom',
      path: ['neq'],
      message: 'Indiquez votre NEQ ou joignez une preuve d’immatriculation',
    });
  }
  // Compared as ISO strings, which sort as dates. An expired permit is a file
  // an administrator would send straight back.
  if (values.mapaqExpiresOn <= new Date().toISOString().slice(0, 10)) {
    ctx.addIssue({ code: 'custom', path: ['mapaqExpiresOn'], message: 'Le permis MAPAQ est expiré' });
  }
  if (values.payoutMethod === 'bank_document' && !values.bankDocumentPath) {
    ctx.addIssue({
      code: 'custom',
      path: ['bankDocumentPath'],
      message: 'Joignez un document officiel de votre banque',
    });
  }
});

export type ApplyVendorInput = z.infer<typeof applyVendorSchema>;

/**
 * The same application, sent again by a merchant an administrator asked to
 * correct it (`PUT /vendors/me/application`).
 *
 * Two differences from the first time, and both are about not asking twice:
 *
 * - **The shop's type is not sent.** Its opening sections were written from it
 *   at registration; a grocery that is really a restaurant is a new file.
 * - **No document is required.** One already on the file stays unless a new
 *   one replaces it — the merchant was asked to fix one thing. What the file
 *   must carry in the end (ID, MAPAQ permit, NEQ or its proof, the bank letter
 *   when that is how they are paid) is checked by `vendor_reapply`, on the
 *   file as it will stand rather than on what this request happens to hold.
 */
export const reapplyVendorSchema = vendorApplicationObject
  .omit({ vendorType: true })
  .extend({
    idDocumentPath: z.string().min(1).optional(),
    mapaqDocumentPath: z.string().min(1).optional(),
  })
  .superRefine((values, ctx) => {
    refinePostalCodeCity(values, ctx);
    if (values.mapaqExpiresOn <= new Date().toISOString().slice(0, 10)) {
      ctx.addIssue({ code: 'custom', path: ['mapaqExpiresOn'], message: 'Le permis MAPAQ est expiré' });
    }
  });

export type ReapplyVendorInput = z.infer<typeof reapplyVendorSchema>;

/**
 * A request for somewhere to put one registration document.
 *
 * The content type is declared up front because the signed URL is issued for
 * a path whose extension the API chooses — the file never names itself.
 */
export const REGISTRATION_DOCUMENT_TYPES = {
  'application/pdf': 'pdf',
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/heic': 'heic',
} as const;

export const documentUploadSchema = z.object({
  kind: z.enum(['id', 'business_number', 'mapaq', 'bank']),
  contentType: z.enum(Object.keys(REGISTRATION_DOCUMENT_TYPES) as [keyof typeof REGISTRATION_DOCUMENT_TYPES], {
    message: 'Format accepté : PDF, JPEG, PNG ou HEIC',
  }),
});

export type DocumentUploadInput = z.infer<typeof documentUploadSchema>;

// ── merchant self-service ───────────────────────────────────────────────────

/**
 * What a merchant may change about their own shop after registration.
 *
 * Deliberately absent: `status` (only Phase 8's admin endpoints set that),
 * `rating`/`reviewCount` (earned, never claimed — the mock is explicit that
 * inventing a reputation "is the kind of lie a marketplace cannot walk back"),
 * `ownerId`, and `slug` (a shop's public URL should not move under everyone who
 * has linked to it; renaming is a support action, not a self-service one).
 */
export const updateVendorSchema = z
  .object({
    name: z.string().trim().min(2, 'Nom de la boutique requis').optional(),
    specialtyFr: z.string().trim().min(3, 'Spécialité requise').max(40, 'Trop long').optional(),
    isHalalCertified: z.boolean().optional(),
    deliveryEtaMin: z.number().int().min(10, 'Entre 10 et 180 minutes').max(180, 'Entre 10 et 180 minutes').optional(),
    /** Storage paths, validated against this vendor's own prefix — see `media-paths.ts`. */
    logoUrl: z.string().trim().optional(),
    coverUrl: z.string().trim().optional(),
    /** The platform categories this shop carries. Replaces the whole set. */
    categoryIds: z.array(z.uuid()).max(20).optional(),
  })
  .refine((v) => Object.keys(v).length > 0, 'Aucun champ à modifier');

export type UpdateVendorInput = z.infer<typeof updateVendorSchema>;

const clockSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Heure au format HH:MM');

/**
 * Opening hours are replaced as a whole week, never patched day by day: a
 * merchant editing their hours is looking at all seven rows at once, and a
 * partial update is how you end up with a shop that is open Tuesday according
 * to one screen and closed according to another.
 */
export const setHoursSchema = z
  .array(
    z
      .object({
        day: z.number().int().min(0).max(6),
        open: clockSchema,
        close: clockSchema,
        closed: z.boolean().default(false),
      })
      .refine((h) => h.closed || h.open < h.close, {
        message: "L'heure de fermeture doit suivre l'heure d'ouverture",
        path: ['close'],
      })
  )
  .length(7, 'Les sept jours de la semaine sont requis')
  .refine((week) => new Set(week.map((h) => h.day)).size === 7, 'Chaque jour doit apparaître une seule fois');

export type SetHoursInput = z.infer<typeof setHoursSchema>;

export const sectionSchema = z.object({
  nameFr: z.string().trim().min(1, 'Nom du rayon requis').max(40, 'Trop long'),
  position: z.number().int().min(0).optional(),
});

export type SectionInput = z.infer<typeof sectionSchema>;
