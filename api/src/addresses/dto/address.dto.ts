import { z } from 'zod';

import { citySchema, postalCodeSchema, refinePostalCodeCity } from '../../geo/address-validation.js';
import { bothText } from '../../common/i18n/bilingual.js';

/**
 * How to reach the door — kept on the address, copied onto each order. An
 * empty string clears a field (null in the table); the bounds are the
 * columns' check constraints (`drizzle/0050_delivery_instructions.sql`).
 */
const optionalText = (max: number, message: string) =>
  z
    .string()
    .trim()
    .max(max, message)
    .transform((v) => (v === '' ? null : v))
    .nullable()
    .optional();

export const deliveryDetailsSchema = z.object({
  unit: optionalText(60, bothText('Appartement ou étage : 60 caractères au plus', 'Apartment or floor: 60 characters at most')),
  doorCode: optionalText(30, bothText('Code de porte : 30 caractères au plus', 'Door code: 30 characters at most')),
  deliveryNotes: optionalText(300, bothText('Instructions : 300 caractères au plus', 'Instructions: 300 characters at most')),
  dropoff: z.enum(['hand', 'door'], { message: bothText('Choix de remise invalide', 'Invalid drop-off choice') }).optional(),
});

export type DeliveryDetailsInput = z.infer<typeof deliveryDetailsSchema>;

/** Direct port of `addressSchema` in the mobile repo's `lib/validation/profile.ts`. */
export const createAddressSchema = z
  .object({
    label: z.string().trim().min(1, bothText('Nom requis (ex. Domicile)', 'Name required (e.g. Home)')),
    street: z.string().trim().min(4, bothText('Adresse requise', 'Address required')),
    city: citySchema,
    postalCode: postalCodeSchema,
  })
  .extend(deliveryDetailsSchema.shape)
  .superRefine(refinePostalCodeCity);

export type CreateAddressInput = z.infer<typeof createAddressSchema>;

/**
 * Every field optional (a patch), plus `isDefault` — which doesn't belong on
 * `createAddressSchema` at all: whether a *new* address becomes the default
 * is a server decision (first address ever ⇒ default, matching the mock),
 * never something the client asks for at creation time.
 */
export const updateAddressSchema = z
  .object({
    label: z.string().trim().min(1, bothText('Nom requis (ex. Domicile)', 'Name required (e.g. Home)')).optional(),
    street: z.string().trim().min(4, bothText('Adresse requise', 'Address required')).optional(),
    city: citySchema.optional(),
    postalCode: postalCodeSchema.optional(),
    isDefault: z.boolean().optional(),
  })
  .extend(deliveryDetailsSchema.shape)
  .superRefine((values, ctx) => {
    if (values.city !== undefined && values.postalCode !== undefined) {
      refinePostalCodeCity({ city: values.city, postalCode: values.postalCode }, ctx);
    }
  });

export type UpdateAddressInput = z.infer<typeof updateAddressSchema>;
