/**
 * Re-exports the platform's real domain types rather than redefining them —
 * this admin app describes the same shops, couriers and orders the mobile
 * app does, from the same `data/types.ts` source of truth (type-only import,
 * erased at compile time, no runtime coupling to the Expo app).
 */
export type {
  ID,
  Address,
  LatLng,
  Category,
  VendorType,
  VendorHours,
  VendorSection,
  VendorStatus,
  ShopRegistration,
  Vendor,
  Product,
  OrderStatus,
  OrderItem,
  OrderStatusEvent,
  DisputeReason,
  CourierIssueReason,
  DisputeAttachment,
  DisputeAuthor,
  DisputeMessage,
  ShopIssue,
  ShopIssueMessage,
  ShopIssueReason,
  VehicleType,
  CourierStatus,
  CourierInsurance,
  Courier,
  OrderDelivery,
  Order,
  UserRole,
  User,
  LoyaltyReason,
  LoyaltyTransaction,
} from '../../data/types';

// ── Admin-only extensions ───────────────────────────────────────────────────
// The mobile app's `OrderDispute`/`CourierIssue` model only what a shopper and
// a merchant can honestly do (report / reply) — resolution belongs to the
// back-office, which didn't exist until now. These extend the concept for
// this surface only, without touching the shared mobile type.

import type {
  CourierIssueReason,
  CourierStatus,
  DisputeMessage,
  DisputeReason,
  ID,
  LatLng,
  OrderStatus,
  ShopIssueReason,
  UserRole,
  VehicleType,
  VendorStatus,
  VendorType,
} from '../../data/types';

export type AdminDisputeStatus = 'open' | 'answered' | 'resolved' | 'rejected';

/**
 * A dispute, as `GET /admin/disputes` returns it.
 *
 * **Keyed by `orderId`** — the `disputes` table's primary key is the order, so
 * there is no separate `id`; the mock invented one. The resolution note is
 * written into `merchantReply` rather than a `resolutionNote` field of its own,
 * which is why that field is gone too.
 */
export interface AdminDispute {
  orderId: ID;
  reason: DisputeReason;
  message: string;
  status: AdminDisputeStatus;
  openedAt: string;
  merchantReply: string | null;
  answeredAt: string | null;
  resolvedAt: string | null;
  /** Order context, joined server-side so the queue needs no second request. */
  orderTotalCad: number;
  orderStatus: OrderStatus;
  orderCreatedAt: string;
  refundedAt: string | null;
  refundAmountCad: number | null;
  customerName: string | null;
  vendorName: string;
  /** Absent from an API older than the dispute thread, like the four below. */
  vendorId?: ID;
  /** Why it was decided the way it was. Null until it is. */
  resolution?: string | null;
  /** What the decision itself gave back; `refundAmountCad` above is the order's refund, whatever its cause. */
  decisionRefundCad?: number | null;
  /** The side a question was put to and has not answered yet. */
  waitingOn?: 'customer' | 'merchant' | null;
}

/** `GET /admin/disputes/:orderId` — the queue's row, the thread, and what deciding needs in view. */
export interface AdminDisputeDetail extends AdminDispute {
  /** Oldest first; every photo with a signed link. Absent from an older API. */
  messages?: DisputeMessage[];
  /** The order behind the dispute. Null when it could not be read; absent from an older API. */
  context?: {
    items: { name: string; qty: number; unitPriceCad: number }[];
    subtotalCad: number;
    deliveryFeeCad: number;
    totalCad: number;
    courier: { id: ID; fullName: string } | null;
    pickedUpAt: string | null;
    deliveredAt: string | null;
    /** How the courier proved the delivery; `imageUrl` is a signed link to the photo or signature. */
    proof: { method: string; note: string | null; at: string; imageUrl: string | null } | null;
    /** The marks the shopper gave this same order. */
    review: { vendorRating: number; courierRating: number | null; comment: string | null; createdAt: string } | null;
  } | null;
}

export type CourierIssueStatus = 'open' | 'resolved';

/** Keyed by `orderId` for the same reason as `AdminDispute`. */
export interface AdminCourierIssue {
  orderId: ID;
  reason: CourierIssueReason;
  message: string;
  at: string;
  status: CourierIssueStatus;
  resolvedAt: string | null;
  /** Order context, joined server-side. */
  orderStatus: OrderStatus;
  deliveryAddressStreet: string;
  deliveryAddressCity: string;
  vendorName: string;
  /** Null when the issue was reported before a courier accepted the run. */
  courierId: ID | null;
  courierName: string | null;
  /** How it was closed: the team's answer, or how the delivery ended. Null while open; absent from an older API. */
  resolution?: string | null;
  /** On an open incident: true when the team wrote last and the courier is to answer. Absent from an older API. */
  awaitingCourier?: boolean;
  /** Opened by the wait at a door nobody answered: `message` is a stored sentence, not the courier's words. */
  automatic?: boolean;
}

/**
 * One line of a courier's incident. `kind` marks a line nobody typed — the wait
 * at the door opening it, the delivery closing it — which a screen says in its
 * own language instead of showing `body`.
 */
export interface CourierIssueMessage {
  id: string;
  author: 'courier' | 'admin';
  body: string;
  at: string;
  closing?: boolean;
  kind?: 'absent_wait' | 'left_at_door' | 'handed_over';
}

/** `GET /admin/courier-issues/:orderId` — the incident, its conversation, the order, and how to reach the people on it. */
export interface AdminCourierIssueDetail extends AdminCourierIssue {
  /** Oldest first: the report, what followed, the closing answer. Absent from an older API. */
  messages?: CourierIssueMessage[];
  /** The wait at the door, when the courier started one: from when the order may be left there. */
  wait?: { startedAt: string; minutes: number; readyAt: string } | null;
  context?: AdminDisputeDetail['context'];
  contacts?: AdminShopIssueDetail['contacts'];
}

/**
 * A problem a shop reported on one of its orders (`GET /admin/shop-issues`).
 * Keyed by `orderId` like a courier's; open or resolved, like a courier's.
 */
export interface AdminShopIssue {
  orderId: ID;
  reason: ShopIssueReason;
  message: string;
  at: string;
  status: CourierIssueStatus;
  /** What the team answered when closing — the conversation's last line. Null while the report is open. */
  resolution: string | null;
  resolvedAt: string | null;
  /** On an open report: true when the team wrote last and the shop is to answer. Absent from an older API. */
  awaitingShop?: boolean;
  /** Order context, joined server-side. */
  orderStatus: OrderStatus;
  customerName: string | null;
  totalCad: number | null;
  vendorId: ID;
  vendorName: string;
  /** Null when no courier had taken the order — often the very thing reported. */
  courierId: ID | null;
  courierName: string | null;
}

/** A way to reach one person on an order. Any field may be missing: not everyone gave a phone. */
export interface OrderContact {
  id: ID | null;
  name: string | null;
  phone: string | null;
  email?: string | null;
}

/** `GET /admin/shop-issues/:orderId` — the report, the order, and how to reach the people on it. */
export interface AdminShopIssueDetail extends AdminShopIssue {
  /** The conversation, oldest first: the report, what followed, the closing answer. Absent from an older API. */
  messages?: import('../../data/types').ShopIssueMessage[];
  /** The same as a dispute's. Null when the order could not be read; absent from an older API. */
  context?: AdminDisputeDetail['context'];
  /** Null when they could not be read; absent from an older API. */
  contacts?: {
    shop: OrderContact & { contactName: string | null };
    customer: OrderContact;
    courier: OrderContact | null;
  } | null;
}

/**
 * A file's status as the back office sees it. The same unions as the mobile
 * app's now: `data/types.ts` used to stop at `'suspended'`, when the app had
 * no reason to tell a refused application from a suspended shop, and these
 * two widened it here. It tells them apart today — a refused applicant and
 * one asked for corrections are shown different screens — so the aliases only
 * keep the names this app already uses.
 *
 * The differences are real: rejected is terminal (a rejected file cannot be
 * approved later), suspended is reversible, and `changes_requested` is a file
 * waiting on its applicant rather than on an administrator.
 */
export type AdminVendorStatus = VendorStatus;
export type AdminCourierStatus = CourierStatus;

/**
 * One row of `GET /admin/orders`.
 *
 * `vendorName` and `courierName` arrive joined server-side — the mock resolved
 * shop names client-side by fetching every vendor, which stops being correct as
 * soon as the list is paginated.
 */
export interface AdminOrderListItem {
  id: ID;
  status: OrderStatus;
  createdAt: string;
  subtotalCad: number;
  totalCad: number;
  customerId: ID;
  customerName: string | null;
  vendorId: ID;
  vendorName: string;
  vendorType: VendorType;
  courierName: string | null;
  refundedAt: string | null;
  refundAmountCad: number | null;
  /** Flags, not embedded objects — the table only needs to know whether to badge the row. */
  hasDispute: boolean;
  hasCourierIssue: boolean;
}

/** `GET /admin/orders/:id`. Grouped so the detail page's cards map onto it directly. */
export interface AdminOrderDetail {
  id: ID;
  status: OrderStatus;
  createdAt: string;
  stripePaymentIntentId: string | null;
  customer: { id: ID; fullName: string; avatarUrl: string | null; memberSince: string | null } | null;
  customerName: string | null;
  vendor: {
    id: ID;
    name: string;
    slug: string;
    vendorType: VendorType;
    city: string;
    addressStreet: string;
    addressPostalCode: string;
  };
  items: { id: ID; productId: ID; name: string; qty: number; unitPriceCad: number; lineTotalCad: number }[];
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
  refund: { refundedAt: string; refundAmountCad: number | null; stripeRefundId: string | null; refundReason: string | null } | null;
  /**
   * The shopper's receipt: its number (`R-000123`) and when it was last emailed.
   * Absent from an API older than the receipts feature; `number` is null until
   * migration 0051 is applied, `emailedAt` until an email has gone out.
   */
  receipt?: { number: string | null; emailedAt: string | null };
  /**
   * Who cancelled the order and why; null unless it is cancelled. `by` is null
   * on an order cancelled before this was recorded. `reason` is a code (the
   * shopper's choice, or `no_courier`); `note` is free text — the shopper's
   * words, or the reason a colleague wrote. Absent from an older API.
   */
  cancellation?: {
    at: string | null;
    by: 'customer' | 'merchant' | 'admin' | 'system' | null;
    byName: string | null;
    reason: string | null;
    note: string | null;
    /** What the shop is still owed: cancelled after the courier left with it, the sale kept. Absent from an older API. */
    shopKeepsCad?: number | null;
    /** Recorded against the courier as an order not delivered. */
    courierAtFault?: boolean;
  } | null;
  /** When the customer said the order had not arrived, while it was on the road. Absent from an older API. */
  customerReportedAt?: string | null;
  /** Couriers who held the order and no longer do, oldest first. Absent from an older API. */
  releases?: {
    courier: { id: ID; fullName: string } | null;
    reason: string;
    note: string | null;
    acceptedAt: string;
    pickedUpAt: string | null;
    releasedAt: string;
    /** What the ended run pays: the distance done before a breakdown. Absent from an older API. */
    payCad?: number;
    doneKm?: number | null;
  }[];
  /**
   * The order's courier broke down and another was sent: where the goods were,
   * who had them, and — `pending` — whether they still wait there. Absent from an older API.
   */
  handover?: {
    at: string;
    lat: number | null;
    lng: number | null;
    pending: boolean;
    courier: { id: ID; fullName: string; phone: string | null } | null;
  } | null;
  deliveryAddress: { label: string; street: string; city: string; postalCode: string; lat: number; lng: number };
  /** Copied from the address at checkout; absent from an API older than migration 0050. */
  deliveryInstructions?: { unit: string | null; doorCode: string | null; notes: string | null; dropoff: 'hand' | 'door' };
  statusHistory: { status: OrderStatus; at: string }[];
  delivery: {
    courier: { id: ID; fullName: string; phone: string; vehicle: VehicleType } | null;
    acceptedAt: string;
    pickedUpAt: string | null;
    deliveredAt: string | null;
    pickupEtaMin: number;
    dropoffEtaMin: number;
    distanceKm: number;
    tipCad: number;
    earningsCad: number;
    paidOutAt: string | null;
    /** The courier said they cannot go on — a breakdown, an accident — and where they were. Absent from an older API. */
    handoverRequest?: { at: string; reason: string | null; note: string | null; lat: number | null; lng: number | null } | null;
    proof: { method: string; imagePath: string | null; note: string | null; at: string } | null;
  } | null;
  dispute: {
    reason: DisputeReason;
    message: string;
    openedAt: string;
    status: AdminDisputeStatus;
    merchantReply: string | null;
    answeredAt: string | null;
    resolvedAt: string | null;
  } | null;
  courierIssue: { reason: CourierIssueReason; message: string; at: string; status: CourierIssueStatus; resolvedAt: string | null } | null;
  /** What the shop reported on this order. Absent from an API that does not know about it yet. */
  shopIssue?: {
    reason: ShopIssueReason;
    message: string;
    at: string;
    status: CourierIssueStatus;
    resolution: string | null;
    resolvedAt: string | null;
  } | null;
}

/** One row of `GET /admin/vendors` — the approval queue. */
export interface AdminVendorListItem {
  id: ID;
  name: string;
  slug: string;
  vendorType: VendorType;
  city: string;
  addressStreet: string;
  addressPostalCode: string;
  status: AdminVendorStatus;
  /** Why it was rejected or suspended. Replaces the mock's separate notes map. */
  statusReason: string | null;
  reviewedAt: string | null;
  createdAt: string;
  ownerName: string;
  /** Registration paperwork — null for a shop predating the flow. */
  legalName: string | null;
  neq: string | null;
  contactName: string | null;
  contactPhone: string | null;
  mapaqNumber: string | null;
  submittedAt: string | null;
}

/** `GET /admin/vendors/:id`. */
export interface AdminVendorDetail {
  id: ID;
  slug: string;
  name: string;
  vendorType: VendorType;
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
  status: AdminVendorStatus;
  statusReason: string | null;
  reviewedAt: string | null;
  reviewer: { id: ID; fullName: string } | null;
  owner: { id: ID; fullName: string; email: string | null; avatarUrl: string | null; memberSince: string };
  /**
   * The monthly subscription (CDC addendum §05), as last recorded from Stripe.
   * Absent from an API older than the feature. `priceCad` is what the shop is
   * billed, null until it has subscribed.
   */
  subscription?: {
    status: 'inactive' | 'active' | 'past_due' | 'canceled';
    /**
     * Who bills it: Stripe (the web portal), or Apple / Google (bought in the
     * app, read from RevenueCat). Null while never subscribed; absent from an
     * API older than store purchases, where it was always Stripe.
     */
    source?: 'stripe' | 'app_store' | 'play_store' | null;
    /** Bought in the store with a test account — App Review's or a TestFlight tester's. */
    storeSandbox?: boolean;
    currentPeriodEnd: string | null;
    cancelAt: string | null;
    priceCad: number | null;
    /** True while a shop must be subscribed to sell. Absent before migration 0062. */
    required?: boolean;
    /**
     * When the shop goes offline unless it acts: the end of the grace after a
     * failed renewal, or — when `free` — of its free period.
     */
    offlineAt?: string | null;
    /** True when what keeps the shop selling is its free period: it has not paid, and is not asked to yet. */
    free?: boolean;
    /** Why the shop is offline under the rules in force — its subscription, or no payout account — or null. */
    offlineCause?: 'never_subscribed' | 'past_due' | 'canceled' | 'no_payout_account' | null;
  };
  /** The fields added with the client's 2026-09-27 list are null on files submitted before it. */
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
    submittedAt: string | null;
    /** `url` is signed for ten minutes — reload the page for a fresh one. Null if signing failed. */
    documents: { kind: 'id' | 'business_number' | 'mapaq' | 'bank'; path: string; url: string | null }[];
  } | null;
  categories: { id: ID; slug: string; nameFr: string }[];
  hours: { day: number; open: string; close: string; closed: boolean }[];
  sections: { id: ID; nameFr: string; position: number }[];
  stats: { productCount: number; orderCount: number; revenueCad: number; lastOrderAt: string | null; openDisputes: number };
  createdAt: string;
  updatedAt: string;
}

/** One row of `GET /admin/couriers`. */
export interface AdminCourierListItem {
  id: ID;
  fullName: string;
  /** The courier's own profile photo. Absent from an API that predates it. */
  avatarUrl?: string | null;
  phone: string;
  vehicle: VehicleType;
  plate: string | null;
  licenceNumber: string | null;
  city: string;
  status: AdminCourierStatus;
  statusReason: string | null;
  reviewedAt: string | null;
  isOnline: boolean;
  deliveryCount: number;
  joinedAt: string;
  insurerName: string | null;
  policyNumber: string | null;
  /** Text in `MM/AAAA` form, not a date. */
  insuranceExpiry: string | null;
}

export type CourierDocumentKind = 'id' | 'licence' | 'insurance';

/** What a courier's file states and a change request can move. The three insurance fields are null for a bike. */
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

/**
 * A change a courier asked to their approved file (migration 0084): what the
 * file said when they asked, what they want it to say, which fields differ, and
 * the papers sent with it — each with a signed link valid for ten minutes on
 * the courier's page, without one in the queue. The file is untouched until an
 * administrator approves.
 */
export interface AdminCourierChange {
  id: ID;
  courierId: ID;
  courierName: string;
  status: 'pending' | 'approved' | 'rejected' | 'cancelled';
  createdAt: string;
  reviewedAt: string | null;
  /** What the administrator answered: the reason of a refusal. */
  reviewNote: string | null;
  /** The courier's own words, when they had any. */
  note: string | null;
  previous: Partial<CourierFileFields>;
  requested: CourierFileFields;
  changed: CourierFileField[];
  documents: { kind: CourierDocumentKind; url: string | null }[];
}

/** `GET /admin/couriers/:id`. */
export interface AdminCourierDetail {
  id: ID;
  userId: ID;
  fullName: string;
  photoUrl: string | null;
  phone: string;
  vehicle: VehicleType;
  plate: string | null;
  licenceNumber: string | null;
  city: string;
  postalCode: string | null;
  base: LatLng;
  rating: number;
  deliveryCount: number;
  status: AdminCourierStatus;
  statusReason: string | null;
  reviewedAt: string | null;
  reviewer: { id: ID; fullName: string } | null;
  isOnline: boolean;
  lastSeenAt: string | null;
  joinedAt: string;
  account: { id: ID; fullName: string; email: string | null; avatarUrl: string | null; memberSince: string };
  /** Null for a bike courier — insurance is not required for one. */
  insurance: { insurerName: string; policyNumber: string; expiry: string } | null;
  /**
   * Where that insurance stands today (`none` for a bike) and the days of cover
   * left — negative once it has run out, when the courier can no longer go on
   * shift. Absent from an API older than migration 0084.
   */
  insuranceStanding?: 'none' | 'valid' | 'expiring' | 'expired';
  insuranceDaysLeft?: number | null;
  /** The change the courier asked to this file, while one waits. Absent from an older API. */
  changeRequest?: AdminCourierChange | null;
  /**
   * The papers attached at registration: ID for every courier, the driving
   * licence and proof of insurance for a scooter or a car. Empty on a file that
   * came without them; absent from an API that predates them. `url` is a signed
   * link valid for ten minutes — null if signing failed.
   */
  documents?: { kind: CourierDocumentKind; path: string; url: string | null }[];
  /**
   * ⚠️ A Stripe Connect account, **not** bank details. The mobile app's
   * `CourierPayout` (`{ bankId, transit, account }`) has no equivalent here —
   * the database deliberately holds no account numbers.
   */
  payout: { stripeConnectAccountId: string | null; status: string; updatedAt: string | null } | null;
  stats: {
    runCount: number;
    deliveredCount: number;
    earningsTotalCad: number;
    unpaidCad: number;
    tipsTotalCad: number;
    avgDistanceKm: number;
    lastDeliveredAt: string | null;
    openIssues: number;
    /** Deliveries that ran late enough for the courier to be reminded or the team told. Absent from an older API. */
    lateDeliveries?: number;
    /** Orders picked up and never delivered, as judged when they were cancelled. Absent from an older API. */
    notDelivered?: number;
  };
}

/** One row of `GET /admin/users`. */
export interface AdminUserListItem {
  id: ID;
  fullName: string;
  /** From `auth.users`, joined server-side. Null for a phone-only signup. */
  email: string | null;
  role: UserRole | 'admin' | null;
  memberSince: string;
  vendorId: ID | null;
  courierId: ID | null;
  lastSignInAt: string | null;
  /** The profile photo, when the person has set one. Absent from an API that predates it. */
  avatarUrl?: string | null;
}

/** `GET /admin/users/:id`. */
export interface AdminUserDetail {
  id: ID;
  fullName: string;
  email: string | null;
  avatarUrl: string | null;
  memberSince: string;
  role: UserRole | 'admin' | null;
  auth: { emailConfirmedAt: string | null; lastSignInAt: string | null; phone: string | null; bannedUntil: string | null };
  vendor: { id: ID; name: string; slug: string; status: AdminVendorStatus; vendorType: VendorType } | null;
  courier: { id: ID; fullName: string; status: AdminCourierStatus; vehicle: VehicleType; isOnline: boolean } | null;
  referredBy: { id: ID; fullName: string } | null;
  referralCount: number;
  addresses: { id: ID; label: string; street: string; city: string; postalCode: string; lat: number; lng: number; isDefault: boolean }[];
  activity: {
    /** Excludes cancelled orders; `recentOrders` below does not. */
    orderCount: number;
    lifetimeSpendCad: number;
    lastOrderAt: string | null;
    recentOrders: { id: ID; status: OrderStatus; totalCad: number; createdAt: string; vendorName: string }[];
  };
}

/**
 * How the customer's delivery fee is worked out: a fixed fee per band of
 * distance, or the courier's own fare — then the customer pays what the courier
 * is paid.
 */
export type DeliveryFeeMode = 'bands' | 'courier_fare';

/** One delivery fee band: up to `maxKm` road kilometres inclusive (null: no limit), `feeCad`. */
export interface DeliveryFeeTier {
  maxKm: number | null;
  feeCad: number;
}

export interface PlatformSettings {
  commissionRate: number;
  monthlySubscriptionCad: number;
  /**
   * Whether a shop must have its subscription in order to sell, and how many
   * days it keeps selling after a renewal fails. Absent from an API or a
   * database older than migration 0062.
   */
  subscriptionRequired?: boolean;
  subscriptionGraceDays?: number;
  /**
   * The free period: days a shop sells before it must be subscribed, counted
   * from its approval. 0 gives none — and 0 is what an API reports against a
   * database older than migration 0066, where nothing grants one.
   */
  subscriptionTrialDays?: number;
  /**
   * Whether a shop must have an active Stripe payout account to sell, and a
   * courier to go on shift. Absent from an API or a database older than
   * migration 0067.
   */
  payoutAccountRequired?: boolean;
  /**
   * The weekly payout's day (0 Sunday … 6 Saturday) and hour (`HH:MM`, Montréal
   * time). Absent from an API or a database older than migration 0075.
   */
  payoutWeekday?: number;
  payoutTime?: string;
  /**
   * The IANA time zone that day and hour are read in — `America/Montreal`.
   * Absent from an API or a database older than migration 0077.
   */
  payoutTimeZone?: string;
  /**
   * The delivery fee bands, nearest first; the last has `maxKm: null`, no upper
   * limit. Absent from an API or a database older than migration 0076.
   */
  deliveryFeeTiers?: DeliveryFeeTier[];
  /**
   * Which of the two ways the delivery fee is worked out, and the courier's
   * fare: a flat part, a part per road kilometre, a part per minute of driving.
   * Absent from an API or a database older than migration 0078.
   */
  deliveryFeeMode?: DeliveryFeeMode;
  courierBaseFareCad?: number;
  courierPerKmCad?: number;
  courierPerMinCad?: number;
  /**
   * The most road kilometres of a courier's trip to the shop that are paid; a
   * longer trip pays what this many pay, 0 pays none. Absent from an API or a
   * database older than migration 0081.
   */
  courierPickupMaxKm?: number;
  pointsPerCad: number;
  pointsPerCadRedeemed: number;
  maxRedemptionShare: number;
  pointsExpiryMonths: number;
  referralRewardPoints: number;
  referralMinFirstOrderCad: number;
  doublePointsActive: boolean;
  /**
   * How long a packed order may wait for a courier, in minutes: before staff
   * are told, and before it is cancelled and refunded (0 = never automatically).
   * Absent from an API or a database older than migration 0054.
   */
  noCourierAlertMin?: number;
  noCourierCancelMin?: number;
  /**
   * How long an order may wait for the shop to accept it, in minutes: before the
   * shop is reminded (0 = no reminder) and before the order is cancelled and
   * refunded (0 = never automatically). Absent before migration 0055.
   */
  shopConfirmRemindMin?: number;
  shopConfirmCancelMin?: number;
  /**
   * How late a courier may be at the shop, in minutes past the pickup time
   * estimated when they accepted: before they are reminded (0 = no reminder)
   * and before the run is taken back (0 = never). Absent before migration 0056.
   */
  courierLateRemindMin?: number;
  courierLateReleaseMin?: number;
  /** How long a courier waits at a door nobody answers before the order may be left there (1–30). Absent from an older API. */
  customerAbsentWaitMin?: number;
  /** How late a delivery in progress may be before the courier is reminded, and before the team is told. 0 = that step is off. Absent from an older API. */
  deliveryLateRemindMin?: number;
  deliveryLateAlertMin?: number;
  /** Where an address is accepted: Canada Post province codes (`QC`, `ON`…), at least one. Absent from an older API. */
  servedProvinces?: string[];
  /** Per province code, the cities it is limited to; a province absent is served whole. Absent from an older API. */
  servedCities?: Record<string, string[]>;
}
