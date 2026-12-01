import { z } from 'zod';

import { deliveryDetailsSchema } from '../../addresses/dto/address.dto.js';
import { paginationSchema } from '../../catalog/dto/query.dto.js';
import { disputeAttachmentsSchema } from '../dispute-thread.js';
import { ORDER_STATUSES } from '../order-status.js';
import { bothText } from '../../common/i18n/bilingual.js';

/**
 * A cart, as the client describes it — **product ids and quantities only**.
 *
 * There is deliberately no price field anywhere in this schema. The mock's own
 * `createOrder` already recomputed the subtotal rather than accepting one, and
 * the plan generalises it: "price, discount, commission and PIN all come from
 * the server's own state, never an argument the client supplied as fact". A
 * `unitPriceCad` on the wire would be a number worth attacking; one that does
 * not exist is not.
 */
export const cartSchema = z.object({
  vendorId: z.uuid(),
  items: z
    .array(
      z.object({
        productId: z.uuid(),
        qty: z.number().int().min(1, bothText('Quantité minimale 1', 'Minimum quantity 1')).max(99, bothText('Quantité maximale 99', 'Maximum quantity 99')),
      })
    )
    .min(1, bothText('Le panier est vide', 'The cart is empty'))
    .max(100, bothText('Trop de lignes dans le panier', 'Too many lines in the cart')),
  /** One of the shopper's own saved addresses — never a free-text address, which would skip validation and geocoding. */
  addressId: z.uuid(),
  /**
   * What the shopper *asked* to redeem. Clamped server-side against the 20 %
   * cap and their real balance (`priceOrder`), so a large number here is
   * harmless rather than free money.
   */
  redeemPoints: z.number().int().min(0).default(0),
  /**
   * "Appliquer un code promo" at checkout. Validated, priced and marked used
   * server-side — the client never says what a coupon is worth, only which one
   * it typed. Optional; an unknown or expired code is refused with a reason
   * rather than silently ignored, so the shopper knows the discount they were
   * expecting is not coming.
   */
  couponCode: z.string().trim().min(1).max(64).optional(),
});

export type CartInput = z.infer<typeof cartSchema>;

/** The delivery alone: which shop, to which of the shopper's own addresses. */
export const deliveryQuoteSchema = z.object({
  vendorId: z.uuid(),
  addressId: z.uuid(),
});
export type DeliveryQuoteInput = z.infer<typeof deliveryQuoteSchema>;

/**
 * Placing the order. Same cart, plus the intent that paid for it — re-priced
 * from scratch and re-verified against Stripe before anything is written.
 */
export const placeOrderSchema = cartSchema.extend({
  paymentIntentId: z.string().trim().min(1, bothText('Paiement requis', 'Payment required')),
  /**
   * Door code, apartment, note and handover as confirmed at checkout. Omitted
   * fields fall back to the saved address's; an empty string clears one.
   */
  delivery: deliveryDetailsSchema.optional(),
});

export type PlaceOrderInput = z.infer<typeof placeOrderSchema>;

export const orderQuerySchema = paginationSchema.extend({
  status: z.enum(ORDER_STATUSES).optional(),
  /** Merchant queue view: everything not yet delivered or cancelled. */
  activeOnly: z.enum(['true', 'false']).transform((v) => v === 'true').optional(),
  /**
   * Customer name, or a whole order id pasted in. A uuid column cannot be
   * prefix-matched through PostgREST, so a truncated id only matches by name.
   */
  search: z.string().trim().min(1).max(100).optional(),
  /**
   * The merchant tab's chips. `active` lists oldest first (the queue is worked
   * from the front); every other view is newest first. `disputes` is every
   * order that has one, answered or not.
   */
  view: z.enum(['active', 'disputes', 'delivered', 'cancelled', 'all']).optional(),
});

export type OrderQuery = z.infer<typeof orderQuerySchema>;

export const advanceStatusSchema = z.object({
  status: z.enum(ORDER_STATUSES),
});

export type AdvanceStatusInput = z.infer<typeof advanceStatusSchema>;

// ── cancellation ────────────────────────────────────────────────────────────

/**
 * Why a shopper cancels. A list rather than a free field because the back
 * office sorts by it — "ordered by mistake" and "the shop is too slow to
 * answer" are different problems with different owners. `other` asks for a
 * sentence, since on its own it says nothing.
 *
 * Mirrored by the app's `lib/cancellation.ts`; a code added here needs its
 * label there.
 */
export const CUSTOMER_CANCEL_REASONS = [
  'changed_mind',
  'ordered_by_mistake',
  'wrong_address',
  'wrong_items',
  'too_long',
  'other',
] as const;

export const cancelOrderSchema = z
  .object({
    reason: z.enum(CUSTOMER_CANCEL_REASONS, { message: bothText('Choisissez un motif', 'Choose a reason') }),
    note: z.string().trim().max(500, bothText('Trop long', 'Too long')).optional(),
  })
  .superRefine((value, ctx) => {
    if (value.reason === 'other' && (value.note ?? '').length < 5) {
      ctx.addIssue({ code: 'custom', path: ['note'], message: bothText('Précisez le motif en quelques mots', 'Give the reason in a few words') });
    }
  });

export type CancelOrderInput = z.infer<typeof cancelOrderSchema>;

// ── disputes ────────────────────────────────────────────────────────────────

export const openDisputeSchema = z.object({
  reason: z.enum(['missing_items', 'wrong_order', 'quality', 'late', 'other'], {
    message: bothText('Choisissez un motif', 'Choose a reason'),
  }),
  message: z.string().trim().min(10, bothText('Décrivez le problème en quelques mots', 'Describe the problem in a few words')).max(2000, bothText('Trop long', 'Too long')),
  /** Photos of the problem: paths from `POST …/dispute/upload`, three at most. */
  attachments: disputeAttachmentsSchema,
});

export type OpenDisputeInput = z.infer<typeof openDisputeSchema>;

/**
 * The shop's message in a dispute's thread. It was one answer, once; it is one
 * message among several now, each with up to three photos. The words stay
 * required — a photo with nothing said about it answers nobody.
 */
export const replyDisputeSchema = z.object({
  message: z.string().trim().min(1, bothText('Réponse requise', 'Answer required')).max(2000, bothText('Trop long', 'Too long')),
  attachments: disputeAttachmentsSchema,
});

export type ReplyDisputeInput = z.infer<typeof replyDisputeSchema>;

/**
 * The shopper adds to their own dispute — an answer to the shop, or to a
 * question from the platform. A photo alone is enough here: « avez-vous une
 * photo ? » is answered by the photo.
 */
export const disputeMessageSchema = z
  .object({
    message: z.string().trim().max(2000, bothText('Trop long', 'Too long')).default(''),
    attachments: disputeAttachmentsSchema,
  })
  .refine((values) => values.message.length > 0 || (values.attachments?.length ?? 0) > 0, {
    path: ['message'],
    message: bothText('Écrivez un message ou ajoutez une photo', 'Write a message or add a photo'),
  });

export type DisputeMessageInput = z.infer<typeof disputeMessageSchema>;

// ── reviews ─────────────────────────────────────────────────────────────────

const stars = (message: string) => z.number({ message }).int(message).min(1, message).max(5, message);

/**
 * The shop is always rated; the courier only if the shopper has something to
 * say about them. Same bounds as the table's check constraints
 * (`drizzle/0036_order_reviews.sql`), stated here so a bad value is a 400 with
 * a sentence rather than a constraint violation and a 500.
 */
export const submitReviewSchema = z.object({
  vendorRating: stars(bothText('Donnez une note de 1 à 5 au commerce', 'Rate the shop from 1 to 5')),
  courierRating: stars(bothText('La note du livreur doit être de 1 à 5', 'The courier’s rating must be from 1 to 5')).optional(),
  comment: z.string().trim().max(1000, bothText('Trop long', 'Too long')).optional(),
});

export type SubmitReviewInput = z.infer<typeof submitReviewSchema>;

/** One chat message. Same bounds as `order_messages.body` (`drizzle/0049_order_messages.sql`). */
export const sendOrderMessageSchema = z.object({
  body: z.string().trim().min(1, bothText('Message vide', 'Empty message')).max(1000, bothText(
    'Message trop long (1000 caractères au plus)',
    'Message too long (1000 characters at most)'
  )),
});

export type SendOrderMessageInput = z.infer<typeof sendOrderMessageSchema>;

// ── receipts ────────────────────────────────────────────────────────────────

/**
 * `GET /orders/:id/receipt-link` — the language the PDF is drawn in, which is
 * whichever the app is showing.
 */
export const receiptLinkQuerySchema = z.object({
  locale: z.enum(['fr', 'en']).default('fr'),
});

export type ReceiptLinkQuery = z.infer<typeof receiptLinkQuerySchema>;

/** `GET /receipts/pdf?token=…` — the signed link itself. Bounded so a junk query string is refused before it is parsed. */
export const receiptDownloadQuerySchema = z.object({
  token: z.string().min(1).max(1024),
});

export type ReceiptDownloadQuery = z.infer<typeof receiptDownloadQuerySchema>;
