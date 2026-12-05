/**
 * Response shapes for the back office's read endpoints, plus the numeric
 * helpers they all share.
 *
 * ── Why the helpers live here ───────────────────────────────────────────────
 *
 * postgres.js hands every `numeric` column back as a **string** — `"42.50"`,
 * not `42.5` — because a JS number cannot hold arbitrary precision and
 * silently rounding money is worse than making the caller decide. `catalog/
 * mappers.ts` makes the same argument at length for the consumer API.
 *
 * The consequence, if a single endpoint forgets: `"31.47" + "12.50"` is
 * `"31.4712.50"`, and a table sorted on the column puts `$9.00` above `$85.00`
 * because it collates as text. Six endpoints convert these, so they convert
 * them through one pair of functions rather than six hand-written `Number()`
 * calls that can each be missed independently.
 */

/** `numeric` → number. For NOT NULL columns. */
export const num = (value: string): number => Number(value);

/** `numeric | null` → `number | null`, keeping the null rather than turning it into 0. */
export const numOrNull = (value: string | null): number | null => (value === null ? null : Number(value));

/**
 * One row of `GET /admin/orders`.
 *
 * `vendorName` and `courierName` are joined server-side on purpose: the list
 * page would otherwise fetch every vendor to resolve names client-side, which
 * is what the mock does today and what stops working the moment the list is
 * paginated.
 *
 * `hasDispute`/`hasCourierIssue` are flags, not embedded objects — the table
 * only needs to know whether to show a warning badge, and both relations are
 * 1:1 on `order_id` so the left joins that produce them cannot fan rows out.
 */
export interface AdminOrderListItem {
  id: string;
  status: string;
  createdAt: Date;
  subtotalCad: number;
  totalCad: number;
  customerId: string;
  customerName: string | null;
  vendorId: string;
  vendorName: string;
  vendorType: string;
  courierName: string | null;
  refundedAt: Date | null;
  refundAmountCad: number | null;
  hasDispute: boolean;
  hasCourierIssue: boolean;
}

/**
 * `GET /admin/orders/:id` — the whole order, grouped so the detail page's
 * cards map onto it one-to-one rather than the client re-assembling a flat row.
 *
 * ⚠️ `order_deliveries.pin` is deliberately **not** here. It is the four digits
 * a shopper reads out to prove delivery happened; putting it in a JSON response
 * the browser caches is a downgrade of the one thing it exists to protect. If
 * an arbitration case ever genuinely needs it, that argues for a separate,
 * audited endpoint — not a field on a routine read.
 */
export interface AdminOrderDetail {
  id: string;
  status: string;
  createdAt: Date;
  stripePaymentIntentId: string | null;

  customer: { id: string; fullName: string; avatarUrl: string | null; memberSince: Date | null } | null;
  /** The checkout-time snapshot, which may differ from the account's current name. */
  customerName: string | null;

  vendor: {
    id: string;
    name: string;
    slug: string;
    vendorType: string;
    city: string;
    addressStreet: string;
    addressPostalCode: string;
  };

  items: { id: string; productId: string; name: string; qty: number; unitPriceCad: number; lineTotalCad: number }[];

  totals: {
    subtotalCad: number;
    gstCad: number;
    qstCad: number;
    deliveryFeeCad: number;
    pointsRedeemed: number | null;
    pointsDiscountCad: number | null;
    couponCode: string | null;
    couponDiscountCad: number | null;
    totalCad: number;
  };

  /** Null when the order was never refunded — not a zeroed object. */
  refund: {
    refundedAt: Date;
    refundAmountCad: number | null;
    stripeRefundId: string | null;
    refundReason: string | null;
  } | null;

  /**
   * The shopper's receipt: its number (`R-000123`) and when it was last emailed.
   * Both null against a database older than `drizzle/0051_order_receipts.sql`,
   * and `emailedAt` null whenever the email has not gone out.
   */
  receipt: { number: string | null; emailedAt: Date | null };

  /**
   * Who cancelled the order, and why — null unless it is cancelled.
   *
   * `by` is null on an order cancelled before `0054_order_cancellation.sql`:
   * nothing recorded who did it. `reason` is a code (the shopper's choice, or
   * `no_courier` for the system); `note` is free text — the shopper's own
   * words, or the reason staff wrote, which only the back office sees.
   */
  cancellation: {
    at: Date | null;
    by: 'customer' | 'merchant' | 'admin' | 'system' | null;
    /** The account that did it, when it was a person. */
    byName: string | null;
    reason: string | null;
    note: string | null;
    /**
     * What the shop is still owed for it: the order was cancelled after the
     * courier left with it, and the back office said the shop keeps its sale
     * (migration 0087). Null otherwise.
     */
    shopKeepsCad: number | null;
    /** The cancellation was recorded against the courier, as an order not delivered. */
    courierAtFault: boolean;
  } | null;

  /** When the customer said the order had not arrived, while it was on the road. Null: they have not. */
  customerReportedAt: string | null;

  /**
   * Couriers who held this order and no longer do, oldest first. `reason` is
   * the courier's (`vehicle_problem`, `too_far`, `shop_delay`, `personal`,
   * `other`), `not_delivered` when the back office cancelled the order and
   * held it against them, or `order_cancelled` when the cancellation released them;
   * `pickedUpAt` is only ever set in that last case.
   */
  releases: {
    courier: { id: string; fullName: string } | null;
    reason: string;
    note: string | null;
    acceptedAt: Date;
    pickedUpAt: Date | null;
    releasedAt: Date;
    /** What the ended run pays: the distance done before a breakdown (reason `breakdown`). 0 otherwise. */
    payCad: number;
    /** The kilometres done from the shop, on a run a breakdown interrupted. */
    doneKm: number | null;
  }[];

  /**
   * The order's courier broke down and the back office sent another (migration
   * 0088): when, where the goods were then, and who had them. `pending` while
   * the order waits there for its next courier. Null on every other order.
   */
  handover: {
    at: string;
    lat: number | null;
    lng: number | null;
    pending: boolean;
    courier: { id: string; fullName: string; phone: string | null } | null;
  } | null;

  deliveryAddress: {
    label: string;
    street: string;
    city: string;
    postalCode: string;
    lat: number;
    lng: number;
  };

  /** Copied from the address at checkout (`drizzle/0050_delivery_instructions.sql`). */
  deliveryInstructions: {
    unit: string | null;
    doorCode: string | null;
    notes: string | null;
    dropoff: 'hand' | 'door';
  };

  statusHistory: { status: string; at: Date }[];

  delivery: {
    courier: { id: string; fullName: string; phone: string; vehicle: string } | null;
    acceptedAt: Date;
    pickedUpAt: Date | null;
    deliveredAt: Date | null;
    pickupEtaMin: number;
    dropoffEtaMin: number;
    distanceKm: number;
    tipCad: number;
    earningsCad: number;
    paidOutAt: Date | null;
    /**
     * The courier said they cannot go on — a breakdown, an accident — and
     * where they were (migration 0088). Null: they have not. The run is still
     * theirs; the back office sends another courier or cancels.
     */
    handoverRequest: { at: string; reason: string | null; note: string | null; lat: number | null; lng: number | null } | null;
    /** A Storage path in the private `delivery-proofs` bucket — not directly renderable. */
    proof: { method: string; imagePath: string | null; note: string | null; at: Date } | null;
  } | null;

  dispute: {
    reason: string;
    message: string;
    openedAt: Date;
    status: string;
    merchantReply: string | null;
    answeredAt: Date | null;
    resolvedAt: Date | null;
  } | null;

  courierIssue: { reason: string; message: string; at: Date; status: string; resolvedAt: Date | null } | null;

  /** What the shop reported on this order to the platform, if anything (`vendor_issues`). */
  shopIssue: {
    reason: string;
    message: string;
    at: string;
    status: string;
    /** What the platform answered; null while the report is open. */
    resolution: string | null;
    resolvedAt: string | null;
  } | null;
}

/** `GET /admin/vendors/:id` — the merchant file a reviewer decides on. */
export interface AdminVendorDetail {
  id: string;
  slug: string;
  name: string;
  vendorType: string;
  specialtyFr: string;
  logoUrl: string | null;
  coverUrl: string | null;
  city: string;
  neighborhood: string;
  address: { street: string; city: string; postalCode: string; lat: number; lng: number };
  rating: number;
  reviewCount: number;
  deliveryEtaMin: number;
  isHalalCertified: boolean;

  status: string;
  statusReason: string | null;
  reviewedAt: Date | null;
  /** Null on a pending file — nobody has decided it yet. */
  reviewer: { id: string; fullName: string } | null;

  owner: { id: string; fullName: string; email: string | null; avatarUrl: string | null; memberSince: Date };

  /**
   * The monthly subscription (CDC addendum §05), as last recorded from Stripe
   * or the store. `inactive` for a shop that never subscribed; `priceCad` is
   * what it is billed, null until it has subscribed.
   */
  subscription: {
    status: 'inactive' | 'active' | 'past_due' | 'canceled';
    /** Who bills it: Stripe (web portal), or Apple / Google (bought in the app). Null while never subscribed. */
    source: 'stripe' | 'app_store' | 'play_store' | null;
    /** Bought in the store with a test account — App Review's or a TestFlight tester's. */
    storeSandbox: boolean;
    currentPeriodEnd: Date | null;
    cancelAt: Date | null;
    priceCad: number | null;
    /** True while a shop must be subscribed to sell. */
    required: boolean;
    /** A failed renewal still within its grace: when the shop goes offline unless it is settled. */
    offlineAt: string | null;
    /** True when what keeps the shop selling is its free period; `offlineAt` is then that period's end. */
    free: boolean;
    /** Why the shop is offline under the rules in force — its subscription, or no payout account — or null. */
    offlineCause: 'never_subscribed' | 'past_due' | 'canceled' | 'no_payout_account' | null;
  };

  /**
   * Null when the shop predates the registration flow. The fields added with
   * the client's 2026-09-27 document list are null on files submitted before it.
   *
   * `documents[].url` is a signed URL into the private `merchant-documents`
   * bucket, valid for ten minutes — null if signing failed.
   */
  registration: {
    legalName: string | null;
    neq: string | null;
    gstNumber: string | null;
    qstNumber: string | null;
    contactName: string;
    contactPhone: string;
    mapaqNumber: string | null;
    /** `YYYY-MM-DD`. */
    mapaqExpiresOn: string | null;
    payoutMethod: 'stripe' | 'bank_document' | null;
    submittedAt: Date | null;
    documents: { kind: 'id' | 'business_number' | 'mapaq' | 'bank'; path: string; url: string | null }[];
  } | null;

  categories: { id: string; slug: string; nameFr: string }[];
  /** `day` is 0 = Sunday, matching JS `Date.getDay()`. */
  hours: { day: number; open: string; close: string; closed: boolean }[];
  sections: { id: string; nameFr: string; position: number }[];

  stats: {
    productCount: number;
    /** Excludes cancelled orders. */
    orderCount: number;
    revenueCad: number;
    lastOrderAt: Date | null;
    openDisputes: number;
  };

  createdAt: Date;
  updatedAt: Date;
}

/** `GET /admin/couriers/:id`. */
export interface AdminCourierDetail {
  id: string;
  userId: string;
  fullName: string;
  photoUrl: string | null;
  phone: string;
  vehicle: string;
  plate: string | null;
  licenceNumber: string | null;
  city: string;
  postalCode: string | null;
  base: { lat: number; lng: number };
  rating: number;
  deliveryCount: number;

  status: string;
  statusReason: string | null;
  reviewedAt: Date | null;
  reviewer: { id: string; fullName: string } | null;
  isOnline: boolean;
  lastSeenAt: Date | null;
  joinedAt: Date;

  account: { id: string; fullName: string; email: string | null; avatarUrl: string | null; memberSince: Date };

  /** Null for a bike courier — the schema does not require insurance for one. */
  insurance: { insurerName: string; policyNumber: string; expiry: string } | null;

  /**
   * The papers attached at registration: ID for every courier, and for a
   * scooter or a car the driving licence and the proof of insurance. Empty on
   * a file submitted before they were asked for, or from a build of the app
   * that could not attach them.
   *
   * `url` is a signed URL into the private `courier-documents` bucket, valid
   * for ten minutes — null if signing failed.
   */
  documents: { kind: 'id' | 'licence' | 'insurance'; path: string; url: string | null }[];

  /**
   * Where the insurance stands today — `none` for a bike — and the days of
   * cover left (negative once run out, null for a bike or an unreadable date).
   * A courier whose insurance has run out cannot go on shift.
   */
  insuranceStanding: 'none' | 'valid' | 'expiring' | 'expired';
  insuranceDaysLeft: number | null;

  /**
   * ⚠️ A Stripe Connect account, **not** bank details. This database
   * deliberately holds no account or transit numbers; Stripe collects them
   * during Connect onboarding.
   */
  // `updatedAt` is NOT NULL on the table but arrives nullable through the left
  // join, and narrowing on a sibling field is not something TS can follow —
  // typed as it actually is rather than asserted away.
  payout: { stripeConnectAccountId: string | null; status: string; updatedAt: Date | null } | null;

  stats: {
    runCount: number;
    deliveredCount: number;
    earningsTotalCad: number;
    /** Delivered but not yet paid out — the figure a payout run settles. */
    unpaidCad: number;
    tipsTotalCad: number;
    avgDistanceKm: number;
    lastDeliveredAt: Date | null;
    openIssues: number;
  };
}

/**
 * One `GET /admin/search?q=` hit.
 *
 * No `href`: route shapes are the dashboard's business, and it already maps
 * `type` to a path in one place.
 */
export interface AdminSearchResult {
  type: 'vendor' | 'courier' | 'order' | 'user';
  id: string;
  label: string;
  sublabel: string;
}

/**
 * `GET /admin/users/:id`.
 *
 * ⚠️ The most sensitive read on this API — see `ApprovalsService.userDetail`.
 */
export interface AdminUserDetail {
  id: string;
  fullName: string;
  /** Null for a phone-only signup, or if the auth row has gone. */
  email: string | null;
  avatarUrl: string | null;
  memberSince: Date;
  /** Null until the account picks one — `profiles.role` starts unset. */
  role: string | null;

  auth: {
    emailConfirmedAt: Date | null;
    lastSignInAt: Date | null;
    phone: string | null;
    bannedUntil: Date | null;
  };

  vendor: { id: string; name: string; slug: string; status: string; vendorType: string } | null;
  courier: { id: string; fullName: string; status: string; vehicle: string; isOnline: boolean } | null;
  referredBy: { id: string; fullName: string } | null;
  referralCount: number;

  addresses: {
    id: string;
    label: string;
    street: string;
    city: string;
    postalCode: string;
    lat: number;
    lng: number;
    isDefault: boolean;
  }[];

  activity: {
    /** Excludes cancelled orders; the `recentOrders` list below does not. */
    orderCount: number;
    lifetimeSpendCad: number;
    lastOrderAt: Date | null;
    recentOrders: { id: string; status: string; totalCad: number; createdAt: Date; vendorName: string }[];
  };
}

/**
 * `GET /admin/stats/overview?range=7|30|90`.
 *
 * `ordersByVertical` carries the raw enum values `'grocery' | 'restaurant'`,
 * **not** French labels. The dashboard's mock bakes `'Épicerie'`/`'Restaurant'`
 * into the payload today; the API stays language-neutral, and
 * `admin/lib/statusMeta.ts` already owns every other French label in that app.
 *
 * `queues` nests the whole `stats()` row rather than hand-picking the six
 * counts the dashboard uses. It is a superset, `GET /admin/stats` returns the
 * identical shape, and one implementation means the two endpoints cannot drift
 * apart.
 */
export interface AdminOverviewStats {
  range: 7 | 30 | 90;
  /** ISO bounds of the window, so the chart can label the period it is showing. */
  from: string;
  to: string;

  gmvCad: number;
  gmvDeltaPct: number;
  orderCount: number;
  orderDeltaPct: number;
  /** `sum(subtotal) × commissionRate` — taxes and the delivery fee excluded, as the mock has it. */
  commissionRevenueCad: number;
  /**
   * Exposed separately rather than netted out of `gmvCad`. GMV counts a
   * refunded order at full value, matching both the mock and `GET
   * /admin/orders`; silently netting refunds would make the headline disagree
   * with the list underneath it.
   */
  refundedCad: number;
  averageOrderValueCad: number;

  /** Exactly `range` entries, oldest first, with empty days present as zeros. */
  series: { date: string; gmv: number; orders: number }[];
  topVendors: { vendorId: string; name: string; vendorType: string; revenueCad: number; orderCount: number }[];
  /** Always both verticals, so the chart does not change shape between ranges. */
  ordersByVertical: { vertical: 'grocery' | 'restaurant'; orders: number }[];

  queues: {
    vendorsPending: number;
    vendorsApproved: number;
    couriersPending: number;
    couriersApproved: number;
    couriersOnline: number;
    ordersToday: number;
    ordersActive: number;
    ordersUnassigned: number;
    disputesOpen: number;
    courierIssuesOpen: number;
    customers: number;
  };
}
