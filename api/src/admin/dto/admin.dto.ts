import { z } from 'zod';

import { isTimeZone } from '../../billing/payout-schedule.js';
import { paginationSchema } from '../../catalog/dto/query.dto.js';
import { mediaImageUploadSchema, type MediaImageUploadInput } from '../../catalog/media-paths.js';
import { MAX_CITIES_PER_PROVINCE, PROVINCE_CODES, servedCitiesOf } from '../../geo/provinces.js';
import { PERMISSIONS, type Permission } from '../permissions.js';
import { bothText } from '../../common/i18n/bilingual.js';

/**
 * `GET /admin/orders`.
 *
 * The filters exist so the back office can narrow server-side. The mock the
 * dashboard runs on today fetches every order and filters in a `useMemo` —
 * fine over 250 seeded rows, and wrong the moment the list is paginated, since
 * the client would then be filtering one page and calling it the result.
 */
/**
 * Sort direction for the back-office tables. Every list is paginated in the
 * database, so the sort has to be applied there too — sorting one page in the
 * browser would only order the twenty rows on screen.
 */
const sortDirSchema = z.enum(['asc', 'desc']).optional();

export const orderListQuerySchema = paginationSchema.extend({
  status: z
    .enum(['pending', 'confirmed', 'preparing', 'ready', 'out_for_delivery', 'delivered', 'cancelled'])
    .optional(),
  vendorId: z.string().uuid().optional(),
  /** Matches an order id prefix, the customer's name, or the shop's name. */
  search: z.string().trim().min(1).max(100).optional(),
  sort: z.enum(['created_at', 'total', 'customer']).optional(),
  dir: sortDirSchema,
});

export type OrderListQuery = z.infer<typeof orderListQuerySchema>;

/**
 * `GET /admin/stats/overview`.
 *
 * An enum rather than a bounded number: the three ranges are the three the
 * dashboard offers, and each one costs a full scan of the orders table. Letting
 * a caller ask for 3650 days would be a denial-of-service with a query string.
 */
export const overviewQuerySchema = z.object({
  range: z
    .enum(['7', '30', '90'])
    .default('30')
    .transform((v) => Number(v) as 7 | 30 | 90),
});

export type OverviewQuery = z.infer<typeof overviewQuerySchema>;

export const disputeQuerySchema = paginationSchema.extend({
  status: z.enum(['open', 'answered', 'resolved', 'rejected']).optional(),
  /** Internal — `disputeDetail` narrows the queue query to one order. */
  orderId: z.string().uuid().optional(),
  /** The triage default: everything still waiting on a human. */
  openOnly: z.enum(['true', 'false']).transform((v) => v === 'true').optional(),
  /** By opening date; oldest first unless asked otherwise. */
  dir: sortDirSchema,
});

export type DisputeQuery = z.infer<typeof disputeQuerySchema>;

/**
 * Settling a dispute.
 *
 * `resolved` means the shopper was right (in whole or in part); `rejected`
 * means the order stands as delivered. Both are terminal, and both require a
 * note — a dispute closed with no reasoning is one nobody can defend three
 * months later when the merchant asks why they were charged back.
 */
export const resolveDisputeSchema = z
  .object({
    outcome: z.enum(['resolved', 'rejected'], { message: bothText('Issue requise', 'Outcome required') }),
    note: z.string().trim().min(5, bothText('Expliquez la décision', 'Explain the decision')).max(2000),
    /**
     * Optional refund, in dollars. Absent means "decision recorded, no money
     * moves" — which is a real outcome: a merchant may make it right directly,
     * or the complaint may be upheld without a monetary remedy.
     */
    refundAmountCad: z.number().positive().max(99_999_999.99).optional(),
  })
  .superRefine((values, ctx) => {
    if (values.outcome === 'rejected' && values.refundAmountCad !== undefined) {
      ctx.addIssue({
        code: 'custom',
        path: ['refundAmountCad'],
        message: bothText('Un litige rejeté ne peut pas être remboursé', 'A rejected dispute cannot be refunded'),
      });
    }
  });

export type ResolveDisputeInput = z.infer<typeof resolveDisputeSchema>;

/**
 * The platform asks one side of a dispute a question before deciding. `to` is
 * whom the dispute then waits on, and who is told; both sides read the
 * question in the thread.
 */
export const askDisputeSchema = z.object({
  to: z.enum(['customer', 'merchant'], { message: bothText('Choisissez à qui poser la question', 'Choose who to ask') }),
  message: z.string().trim().min(5, bothText('Écrivez votre question', 'Write your question')).max(2000),
});

export type AskDisputeInput = z.infer<typeof askDisputeSchema>;

export const courierIssueQuerySchema = paginationSchema.extend({
  status: z.enum(['open', 'resolved']).optional(),
  /** Internal — `courierIssueDetail` narrows the queue query to one order. */
  orderId: z.string().uuid().optional(),
  /** By report date; oldest first unless asked otherwise. */
  dir: sortDirSchema,
});

export type CourierIssueQuery = z.infer<typeof courierIssueQuerySchema>;

export const resolveCourierIssueSchema = z.object({
  note: z.string().trim().min(5, bothText('Expliquez la résolution', 'Explain the resolution')).max(2000),
});

export type ResolveCourierIssueInput = z.infer<typeof resolveCourierIssueSchema>;

/** The back office writes to the courier on their incident, without closing it (migration 0085). */
export const courierIssueReplySchema = z.object({
  body: z
    .string()
    .trim()
    .min(1, bothText('Message vide', 'Empty message'))
    .max(2000, bothText('Message trop long (2000 caractères au plus)', 'Message too long (2000 characters at most)')),
});

export type CourierIssueReplyInput = z.infer<typeof courierIssueReplySchema>;

/** A courier reports what stopped a delivery. Ported from the mock's `reportCourierIssue`. */
export const reportCourierIssueSchema = z.object({
  reason: z.enum(['customer_absent', 'wrong_address', 'access_problem', 'shop_not_ready', 'order_incomplete', 'other'], {
    message: bothText('Choisissez un motif', 'Choose a reason'),
  }),
  message: z.string().trim().min(5, bothText('Décrivez le problème', 'Describe the problem')).max(2000),
});

export type ReportCourierIssueInput = z.infer<typeof reportCourierIssueSchema>;

/**
 * A shop reports a problem on one of its orders (`vendor_issues`, 0068) — the
 * shop's counterpart of a courier's report. The reasons are the ones a shop
 * has no other way to raise: a courier who is late or behaved badly, a
 * customer, or money it contests.
 */
export const reportShopIssueSchema = z.object({
  reason: z.enum(['courier_late', 'courier_conduct', 'customer', 'payment', 'other'], {
    message: bothText('Choisissez un motif', 'Choose a reason'),
  }),
  message: z.string().trim().min(5, bothText('Décrivez le problème', 'Describe the problem')).max(2000),
  /** Photos sent with the report (0083): paths the API issued under this order, three at most. */
  attachments: z.array(z.string().min(1).max(200)).max(3, bothText('3 photos au maximum', '3 photos at most')).optional(),
});

export type ReportShopIssueInput = z.infer<typeof reportShopIssueSchema>;

/** The back office's queue of shop reports: the courier queue's shape. */
export const shopIssueQuerySchema = courierIssueQuerySchema;
export type ShopIssueQuery = CourierIssueQuery;

/** Closing a shop's report takes what closing a courier's does: what was done about it. */
export const resolveShopIssueSchema = resolveCourierIssueSchema;
export type ResolveShopIssueInput = ResolveCourierIssueInput;

/**
 * A message on a shop's report while it is open (`vendor_issue_messages`,
 * 0082) — from the shop that reported, or from the back office. One sentence
 * is a message: « Oui. » answers a question. So is a photo with no words
 * (0083): the bag as it arrived says what happened.
 */
export const shopIssueMessageSchema = z
  .object({
    body: z.string().trim().max(2000).default(''),
    /** Paths the API issued under this order, three at most. */
    attachments: z.array(z.string().min(1).max(200)).max(3, bothText('3 photos au maximum', '3 photos at most')).optional(),
  })
  .refine((v) => v.body.length > 0 || (v.attachments?.length ?? 0) > 0, { message: bothText(
    'Écrivez un message ou joignez une photo',
    'Write a message or attach a photo'
  ), path: ['body'] });

export type ShopIssueMessageInput = z.infer<typeof shopIssueMessageSchema>;

/** Asking where to put one photo of a report: its format — what every reader of the thread can draw. */
export const shopIssueUploadSchema = mediaImageUploadSchema;
export type ShopIssueUploadInput = MediaImageUploadInput;

// ── approval queues ─────────────────────────────────────────────────────────

const applicationStatusSchema = z.enum(['pending', 'changes_requested', 'approved', 'suspended', 'rejected']);

export const reviewQuerySchema = paginationSchema.extend({
  status: applicationStatusSchema.optional(),
  /** Matches the shop's (or courier's) name or city. */
  search: z.string().trim().min(1).max(100).optional(),
  /** `date` is the application date: submitted for a shop, joined for a courier. */
  sort: z.enum(['date', 'name', 'city']).optional(),
  dir: sortDirSchema,
});

export type ReviewQuery = z.infer<typeof reviewQuerySchema>;

/** The shop list filters on one status more: approved, but offline for its subscription. */
export const vendorReviewQuerySchema = reviewQuerySchema.extend({
  status: z.enum([...applicationStatusSchema.options, 'subscription_hold']).optional(),
});

export type VendorReviewQuery = z.infer<typeof vendorReviewQuerySchema>;

/**
 * The note behind a decision.
 *
 * Optional on an approval — "yes" needs no explanation — and **required** on a
 * rejection or suspension, enforced at the route rather than here, because the
 * two share this schema and only the destination knows which it is. A merchant
 * told only "rejected" has nothing to fix and nothing to appeal.
 */
export const reviewDecisionSchema = z.object({
  reason: z.string().trim().min(5, bothText('Expliquez la décision', 'Explain the decision')).max(2000).optional(),
});

export type ReviewDecisionInput = z.infer<typeof reviewDecisionSchema>;

/** The back office's queue of changes couriers asked to their approved files (migration 0084): waiting ones unless asked otherwise. */
export const courierChangeQuerySchema = paginationSchema.extend({
  status: z.enum(['pending', 'approved', 'rejected', 'cancelled']).optional(),
});

export type CourierChangeQuery = z.infer<typeof courierChangeQuerySchema>;

export const userQuerySchema = paginationSchema.extend({
  role: z.enum(['customer', 'business', 'courier', 'admin']).optional(),
  /** Matches a name or an email address. */
  search: z.string().trim().min(1).max(100).optional(),
  sort: z.enum(['member_since', 'name', 'last_seen']).optional(),
  dir: sortDirSchema,
});

/**
 * `GET /admin/search?q=` — the back office's typeahead.
 *
 * Two characters minimum, enforced here rather than trusting the client's own
 * guard: a one-character query scans four tables to return noise.
 */
export const adminSearchQuerySchema = z.object({
  q: z.string().trim().min(2, bothText('Au moins 2 caractères', 'At least 2 characters')).max(100),
  perType: z.coerce.number().int().positive().max(10).default(5),
});

export type AdminSearchQuery = z.infer<typeof adminSearchQuerySchema>;

export type UserQuery = z.infer<typeof userQuerySchema>;

// ── platform settings ───────────────────────────────────────────────────────

/**
 * The rates the client brief puts under an administrator's control ("modifier
 * les règles"), plus the CDC's monetization figures.
 *
 * Every field is optional — this is a patch, and an admin turning on a
 * double-points day should not have to resend the commission rate. Each carries
 * the bound its column actually holds, so an impossible value is a 400 rather
 * than a Postgres overflow.
 */
export const updateSettingsSchema = z
  .object({
    pointsPerCad: z.number().min(0).max(9999.99).optional(),
    pointsPerCadRedeemed: z.number().min(1, bothText('Au moins 1 point par dollar', 'At least 1 point per dollar')).max(9999.99).optional(),
    maxRedemptionShare: z.number().min(0).max(1, bothText('Une part, entre 0 et 1', 'A share, between 0 and 1')).optional(),
    pointsExpiryMonths: z.number().int().min(1).max(120).optional(),
    referralRewardPoints: z.number().int().min(0).max(1_000_000).optional(),
    referralMinFirstOrderCad: z.number().min(0).max(99_999_999.99).optional(),
    doublePointsActive: z.boolean().optional(),
    /** Null clears a bound — an open-ended promotion, or one with no start. */
    doublePointsStartsAt: z.coerce.date().nullable().optional(),
    doublePointsEndsAt: z.coerce.date().nullable().optional(),
    /** CDC §05: 12 % commission + 70 $/month, cumulative. */
    commissionRate: z.number().min(0).max(1, bothText('Un taux, entre 0 et 1', 'A rate, between 0 and 1')).optional(),
    monthlySubscriptionCad: z.number().min(0).max(99_999_999.99).optional(),
    /**
     * Whether a shop must have its subscription in order to sell, and how many
     * days it keeps selling after a renewal fails. Turning the first on gives
     * every live shop the free period below, from that day; with none, every
     * unsubscribed shop goes offline at once — `GET settings/subscription-impact`
     * says how many before anyone does.
     */
    subscriptionRequired: z.boolean().optional(),
    subscriptionGraceDays: z.number().int().min(0).max(60, bothText('60 jours au plus', '60 days at most')).optional(),
    /**
     * The free period: how many days a shop sells before it must be
     * subscribed, counted from its approval. 0 gives none. Changing it applies
     * to shops approved from then on — a date a shop was already told stays.
     */
    subscriptionTrialDays: z.number().int().min(0).max(365, bothText('365 jours au plus', '365 days at most')).optional(),
    /**
     * Whether a shop must have an active Stripe payout account to sell, and a
     * courier to go on shift. Turning it on takes every shop without one
     * offline at once — there is no grace: money taken for a shop that cannot
     * be paid has nowhere to go. `GET settings/subscription-impact` says how many.
     */
    payoutAccountRequired: z.boolean().optional(),
    /**
     * Retention periods, in days. Editable because the privacy policy publishes
     * them: a number the client cannot change without a migration is a number
     * that goes stale and turns a published policy into a lie.
     *
     * Floored at 1, not 0. Zero reads as "delete on sight", which breaks live
     * tracking for the GPS trail and destroys a delivery proof the moment it is
     * created — neither is a retention period, and both are easier to type by
     * accident than to notice afterwards.
     */
    courierLocationRetentionDays: z.number().int().min(1).max(3650).optional(),
    deliveryProofRetentionDays: z.number().int().min(1).max(3650).optional(),
    /**
     * How long a packed order may wait for a courier, in minutes: before staff
     * are told, and before it is cancelled and refunded. 0 on the second one
     * switches the automatic cancellation off. The database refuses a
     * cancellation delay that is not longer than the alert delay; the check
     * below only catches the case where both arrive in the same request.
     */
    noCourierAlertMin: z.number().int().min(1, bothText('Au moins 1 minute', 'At least 1 minute')).max(1440).optional(),
    noCourierCancelMin: z.number().int().min(0).max(1440).optional(),
    /**
     * How long an order may wait for the shop to accept it, in minutes: before
     * the shop is reminded (0 = no reminder), and before the order is cancelled
     * and refunded (0 = never automatically). The cancellation has to come
     * after the reminder; `SettingsService.update` checks the pair.
     */
    shopConfirmRemindMin: z.number().int().min(0).max(120).optional(),
    shopConfirmCancelMin: z.number().int().min(0).max(1440).optional(),
    /**
     * How late a courier may be at the shop, in minutes past the pickup time
     * estimated when they accepted: before they are reminded (0 = no reminder),
     * and before the run is taken back and re-dispatched (0 = never
     * automatically). `SettingsService.update` checks the pair.
     */
    courierLateRemindMin: z.number().int().min(0).max(240).optional(),
    courierLateReleaseMin: z.number().int().min(0).max(1440).optional(),
    /**
     * How late a delivery in progress may be, in minutes past its estimated
     * arrival at the customer: before the courier is reminded (0 = no
     * reminder), and before the team is told (0 = no alert). Nothing is ever
     * cancelled by these. `SettingsService.update` checks the pair.
     */
    deliveryLateRemindMin: z.number().int(bothText('Nombre entier', 'Whole number')).min(0).max(240, bothText('240 minutes au plus', '240 minutes at most')).optional(),
    deliveryLateAlertMin: z.number().int(bothText('Nombre entier', 'Whole number')).min(0).max(1440, bothText('1440 minutes au plus', '1440 minutes at most')).optional(),
    /**
     * How long a courier waits at a door nobody answers, once the customer is
     * told, before the order may be left there (migration 0085). Never 0: a
     * customer is always given the time to come down.
     */
    customerAbsentWaitMin: z
      .number()
      .int(bothText('Nombre entier', 'Whole number'))
      .min(1, bothText('Au moins 1 minute', 'At least 1 minute'))
      .max(30, bothText('30 minutes au plus', '30 minutes at most'))
      .optional(),
    /**
     * The weekly payout's day, 0 Sunday … 6 Saturday, and hour, `HH:MM`
     * (migration 0075), on a clock in `payoutTimeZone` (migration 0077).
     */
    payoutWeekday: z.number().int().min(0).max(6).optional(),
    payoutTime: z
      .string()
      .regex(/^([01]\d|2[0-3]):[0-5]\d$/, bothText('Heure au format HH:MM', 'Time as HH:MM'))
      .optional(),
    /** An IANA zone name the server knows — `America/Montreal`, `Africa/Algiers`. */
    payoutTimeZone: z.string().refine(isTimeZone, bothText('Fuseau horaire inconnu', 'Unknown time zone')).optional(),
    /**
     * The delivery fee bands (migration 0076), nearest first: each up to `maxKm`
     * inclusive, the last open-ended (`maxKm: null`).
     */
    deliveryFeeTiers: z
      .array(
        z.object({
          maxKm: z.number().positive().max(500).nullable(),
          feeCad: z.number().min(0).max(100),
        })
      )
      .min(1, bothText('Au moins une tranche', 'At least one band'))
      .max(10, bothText('Au plus 10 tranches', 'At most 10 bands'))
      .refine((tiers) => tiers.every((t, i) => (i === tiers.length - 1) === (t.maxKm === null)), {
        message: bothText('Seule la dernière tranche est sans limite, et elle doit l’être', 'Only the last band has no limit, and it must have none'),
      })
      .refine((tiers) => tiers.every((t, i) => i === 0 || t.maxKm === null || t.maxKm > (tiers[i - 1].maxKm ?? Infinity)), {
        message: bothText('Les distances doivent aller en croissant', 'Distances must go up'),
      })
      .optional(),
    /**
     * Where an address is accepted (migration 0091): Canada Post's codes, at
     * least one. Replaced whole, like the bands.
     */
    servedProvinces: z
      .array(z.enum(PROVINCE_CODES, { message: bothText('Province inconnue', 'Unknown province') }))
      .min(1, bothText('Au moins une province', 'At least one province'))
      .max(PROVINCE_CODES.length)
      .transform((codes) => PROVINCE_CODES.filter((code) => codes.includes(code)))
      .optional(),
    /**
     * Per province, the cities it is limited to (migration 0092); a province
     * left out or with no cities is served whole. Replaced whole.
     */
    // `partialRecord`, not `record`: with an enum for keys, zod 4's `record`
    // demands every province, and the back office sends only the limited ones.
    servedCities: z
      .partialRecord(
        z.enum(PROVINCE_CODES, { message: bothText('Province inconnue', 'Unknown province') }),
        z
          .array(z.string().trim().min(1, bothText('Ville vide', 'Empty city')).max(80, bothText('Nom de ville trop long', 'City name too long')))
          .max(MAX_CITIES_PER_PROVINCE, bothText(`${MAX_CITIES_PER_PROVINCE} villes au plus par province`, `At most ${MAX_CITIES_PER_PROVINCE} cities per province`))
      )
      .transform((cities) => servedCitiesOf(cities))
      .optional(),
    /**
     * How the delivery fee is worked out (migration 0078): the bands above, or
     * the courier's own fare — then the shopper pays what the courier is paid.
     */
    deliveryFeeMode: z.enum(['bands', 'courier_fare']).optional(),
    /** The courier's fare: a flat part, a part per road kilometre, a part per minute of driving. */
    courierBaseFareCad: z.number().min(0).max(100).optional(),
    courierPerKmCad: z.number().min(0).max(20).optional(),
    courierPerMinCad: z.number().min(0).max(10).optional(),
    /**
     * The most road kilometres of a courier's trip to the shop that are paid
     * (migration 0081); a longer trip pays what this many kilometres pay.
     * 0: that trip is not paid.
     */
    courierPickupMaxKm: z.number().min(0).max(100).optional(),
  })
  .refine((v) => Object.keys(v).length > 0, bothText('Aucun champ à modifier', 'No field to change'))
  .refine(
    (v) => !(v.doublePointsStartsAt && v.doublePointsEndsAt) || v.doublePointsStartsAt < v.doublePointsEndsAt,
    { message: bothText('La fin doit suivre le début', 'The end must come after the start'), path: ['doublePointsEndsAt'] }
  );

export type UpdateSettingsInput = z.infer<typeof updateSettingsSchema>;

/**
 * A refund granted outside a dispute — an order cancelled after payment, a
 * merchant who could not fulfil, the sold-out-mid-checkout case
 * `OrdersService.place` logs.
 */
export const refundOrderSchema = z.object({
  /** Absent refunds the whole order total. */
  amountCad: z.number().positive().max(99_999_999.99).optional(),
  reason: z.string().trim().min(5, bothText('Motif requis', 'Reason required')).max(500),
});

export type RefundOrderInput = z.infer<typeof refundOrderSchema>;

/**
 * Staff cancelling an order still in flight. The reason is free text and
 * required: it is what the audit log shows next to the name of who did it, and
 * what the next person reading the order needs in order not to ask again.
 */
export const cancelOrderAdminSchema = z.object({
  reason: z.string().trim().min(5, bothText('Motif requis', 'Reason required')).max(500),
  /**
   * For an order a courier had picked up (migration 0087): the shop keeps its
   * sale — it prepared the order and handed it over — and the courier is
   * recorded as not having delivered it. Ignored for an order nobody had.
   */
  shopKeepsSale: z.boolean().optional(),
  courierAtFault: z.boolean().optional(),
});

export type CancelOrderAdminInput = z.infer<typeof cancelOrderAdminSchema>;

// ── audit log ───────────────────────────────────────────────────────────────

/**
 * Reading the trail.
 *
 * `subjectId` without `subjectType` is allowed and useful — uuids are unique
 * across the tables here, so "everything that ever touched this id" answers the
 * question without the reader having to know which kind of thing it is.
 *
 * The dates are coerced rather than parsed as strings: a filter that silently
 * matches nothing because `?since=2026-09-01` arrived as text is worse than a
 * 400.
 */
export const auditQuerySchema = paginationSchema.extend({
  action: z.string().trim().min(1).max(60).optional(),
  subjectType: z.enum(['vendor', 'courier', 'order', 'dispute', 'courier_issue', 'settings', 'user', 'specialty', 'support', 'review', 'coupon', 'product', 'admin_role', 'payout']).optional(),
  subjectId: z.string().uuid().optional(),
  actorId: z.string().uuid().optional(),
  since: z.coerce.date().optional(),
  until: z.coerce.date().optional(),
});

export type AuditQuery = z.infer<typeof auditQuerySchema>;

// ── shop specialties ────────────────────────────────────────────────────────

/** 40: one line under a shop's name — the table's own check (`0033`). */
const specialtyName = z.string().trim().min(2, bothText('Au moins 2 caractères', 'At least 2 characters')).max(40, bothText('40 caractères maximum', '40 characters at most'));

export const createSpecialtySchema = z.object({
  vendorType: z.enum(['grocery', 'restaurant']),
  nameFr: specialtyName,
  nameEn: specialtyName,
  position: z.number().int().min(0).max(10_000).optional(),
});

export type CreateSpecialtyInput = z.infer<typeof createSpecialtySchema>;

/** The type is not editable: a shop's specialty must stay in its own list. */
export const updateSpecialtySchema = z
  .object({
    nameFr: specialtyName.optional(),
    nameEn: specialtyName.optional(),
    position: z.number().int().min(0).max(10_000).optional(),
    isActive: z.boolean().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, bothText('Aucun champ à modifier', 'No field to change'));

export type UpdateSpecialtyInput = z.infer<typeof updateSpecialtySchema>;

// ── support inbox ───────────────────────────────────────────────────────────

/** `escalated` is the inbox; `closed` the resolved ones; `all` both (never the assistant-only `open`). */
export const supportQuerySchema = paginationSchema.extend({
  status: z.enum(['escalated', 'closed', 'all']).default('escalated'),
});

export type SupportQuery = z.infer<typeof supportQuerySchema>;

export const supportReplySchema = z.object({
  content: z.string().trim().min(1, bothText('Message vide', 'Empty message')).max(2000, bothText(
    'Message trop long (2000 caractères au plus)',
    'Message too long (2000 characters at most)'
  )),
});

export type SupportReplyInput = z.infer<typeof supportReplySchema>;

// ── moderation: reviews, coupons, products ──────────────────────────────────

export const adminReviewQuerySchema = paginationSchema.extend({
  /** `low` is 2 stars or fewer for the shop — where abuse and real problems both show up first. */
  filter: z.enum(['all', 'with_comment', 'low', 'hidden', 'removed']).default('all'),
});

export type AdminReviewQuery = z.infer<typeof adminReviewQuerySchema>;

export const moderateReviewSchema = z.object({
  action: z.enum(['hide_comment', 'show_comment', 'remove', 'restore']),
  reason: z.string().trim().max(1000).optional(),
});

export type ModerateReviewInput = z.infer<typeof moderateReviewSchema>;

export const adminCouponQuerySchema = paginationSchema.extend({
  status: z.enum(['active', 'ended', 'all']).default('all'),
  search: z.string().trim().min(1).max(40).optional(),
});

export type AdminCouponQuery = z.infer<typeof adminCouponQuerySchema>;

export const adminProductQuerySchema = paginationSchema.extend({
  search: z.string().trim().min(1).max(100).optional(),
  hidden: z.enum(['all', 'only']).default('all'),
});

export type AdminProductQuery = z.infer<typeof adminProductQuerySchema>;

// ── administrator accounts ──────────────────────────────────────────────────

export const createAdminSchema = z.object({
  // Trimmed and lowered before the format check — a pasted address often carries a space.
  email: z.string().trim().toLowerCase().pipe(z.email(bothText('Courriel invalide', 'Invalid email'))),
  fullName: z.string().trim().min(2, bothText('Nom requis', 'Name required')).max(80, bothText('Nom trop long', 'Name too long')),
  roleId: z.uuid(bothText('Choisissez un rôle', 'Choose a role')),
});

export type CreateAdminInput = z.infer<typeof createAdminSchema>;

export const setAdminRoleSchema = z.object({ roleId: z.uuid(bothText('Choisissez un rôle', 'Choose a role')) });

export type SetAdminRoleInput = z.infer<typeof setAdminRoleSchema>;

/** A custom role. Its permissions must come from the catalogue — anything else is refused, not stored. */
export const adminRoleSchema = z.object({
  name: z.string().trim().min(2, bothText('Nom requis', 'Name required')).max(40, bothText('Nom trop long', 'Name too long')),
  description: z.string().trim().max(300, bothText('Description trop longue', 'Description too long')).optional(),
  permissions: z
    .array(z.enum(PERMISSIONS as [Permission, ...Permission[]], { message: bothText('Permission inconnue', 'Unknown permission') }))
    .min(1, bothText('Cochez au moins une permission', 'Tick at least one permission')),
});

export type AdminRoleInput = z.infer<typeof adminRoleSchema>;
