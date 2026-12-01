import { z } from 'zod';
import { bothText } from '../../common/i18n/bilingual.js';

/**
 * A merchant's own promo code.
 *
 * The merchant creates it because the merchant pays for it: the discount comes
 * off what the shop receives, while the platform's commission is still taken on
 * the full subtotal (see `OrdersService.createPaymentIntent`). So a coupon made
 * here is always scoped to the caller's shop — there is no `vendorId` in the
 * body to aim it anywhere else.
 *
 * `validDays` rather than an end date: the app has no date picker, and "valable
 * 30 jours" is how a shop thinks about a promotion anyway. The API turns it
 * into `ends_at` so the stored rule stays an instant, not a duration.
 */
export const createCouponSchema = z
  .object({
    code: z
      .string()
      .trim()
      .toUpperCase()
      // Letters and digits only: a code is read off a poster and typed on a
      // phone, and `%`/`_` would also be wildcards in the `ilike` that looks it up.
      .regex(/^[A-Z0-9]{3,20}$/, bothText(
        'Le code doit contenir de 3 à 20 lettres ou chiffres, sans espace',
        'The code must be 3 to 20 letters or digits, with no space'
      )),
    discountType: z.enum(['percentage', 'fixed'], { message: bothText('Choisissez un type de réduction', 'Choose a discount type') }),
    discountValue: z.number({ message: bothText('Valeur requise', 'Value required') }).positive(bothText(
      'La valeur doit être supérieure à 0',
      'The value must be greater than 0'
    )),
    /** Total redemptions across all customers. Absent = unlimited. */
    usageLimit: z.number().int(bothText('Nombre entier requis', 'Whole number required')).min(1, bothText('Au moins 1 utilisation', 'At least 1 use')).max(100_000).optional(),
    /** Absent = no expiry; the merchant ends it by deactivating it. */
    validDays: z.number().int(bothText(
      'Nombre entier requis',
      'Whole number required'
    )).min(1, bothText('Au moins 1 jour', 'At least 1 day')).max(365, bothText('Un an au maximum', 'One year at most')).optional(),
  })
  .superRefine((value, ctx) => {
    if (value.discountType === 'percentage') {
      // `couponDiscountFor` reads this as a percent (15 → 15 %). Whole numbers
      // only — nobody advertises "12,5 % de rabais", and 100 % would give the
      // goods away while the shop still owes commission on them.
      if (!Number.isInteger(value.discountValue) || value.discountValue > 90) {
        ctx.addIssue({ code: 'custom', path: ['discountValue'], message: bothText(
          'Le pourcentage doit être un nombre entier de 1 à 90',
          'The percentage must be a whole number from 1 to 90'
        ) });
      }
    } else if (value.discountValue > 500 || Math.round(value.discountValue * 100) !== value.discountValue * 100) {
      ctx.addIssue({ code: 'custom', path: ['discountValue'], message: bothText(
        'Le montant doit être de 0,01 $ à 500 $',
        'The amount must be from $0.01 to $500'
      ) });
    }
  });

export type CreateCouponInput = z.infer<typeof createCouponSchema>;
