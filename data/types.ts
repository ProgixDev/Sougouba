export type ID = string;

/** The languages the app ships. Declared here because `data/` must not import from `lib/`. */
export type Locale = 'fr' | 'en';

/**
 * A string owned by a back-office or by a merchant, in the languages it has
 * actually been written in.
 *
 * `fr` is required rather than optional because it *is* the fallback; a type
 * that let it be missing would push a `?? '—'` into every read site. A third
 * language is one more union member, not a schema migration — which is why this
 * is a record and not an `nameEn` sitting beside an `nameFr`.
 *
 * Merchant-authored text arrives as `{ fr: 'Épicerie maghrébine' }` and stays
 * that way: the app cannot translate what a shopkeeper typed, and a field shaped
 * to pretend otherwise would be a lie with better types. Read it through
 * `localized()` / `useLocalized()` in `lib/localized.ts`.
 *
 * Note this is deliberately *not* how the closed sets work. `Vertical` and the
 * order-status vocabulary are code, so their words live in the message
 * catalogue; these are rows in a table someone will edit, so a catalogue key
 * would render literally on screen the day a new row appears.
 */
export type LocalizedText = { fr: string } & Partial<Record<Locale, string>>;

export interface NutritionInfo {
  calories: number;
  proteinG: number;
  fatG: number;
  weightG: number;
}

export interface Category {
  id: ID;
  slug: string;
  name: LocalizedText;
  /** Compact one-word label for tight spaces (category circles, chips). */
  shortName: LocalizedText;
  icon: string;
  colorToken: string;
}

/**
 * A point on the map.
 *
 * Lives here rather than in `lib/geo.ts` — where it started — because `data/`
 * must not import from `lib/` (same reason `data/taxes.ts` sits where it does),
 * and couriers, vendors and addresses all traffic in coordinates. `lib/geo.ts`
 * re-exports it, so every existing import still resolves.
 */
export interface LatLng {
  lat: number;
  lng: number;
}

export interface Address {
  id: ID;
  label: string;
  street: string;
  city: string;
  postalCode: string;
  lat: number;
  lng: number;
  isDefault: boolean;
  /** How to reach the door, reused on every order to this address. */
  unit?: string | null;
  doorCode?: string | null;
  deliveryNotes?: string | null;
  dropoff?: DropoffOption;
}

/** `hand`: given to the shopper in person. `door`: left at the door, proved with a photo. */
export type DropoffOption = 'hand' | 'door';

/**
 * How to reach the door, copied onto the order at checkout. `doorCode` is only
 * sent to the shopper and to the courier carrying the run — never the shop.
 */
export interface DeliveryInstructions {
  unit: string | null;
  doorCode?: string | null;
  notes: string | null;
  dropoff: DropoffOption;
}

export interface VendorHours {
  day: number; // 0 = Sunday
  open: string; // "09:00"
  close: string; // "21:00"
  closed?: boolean;
}

/**
 * The two verticals the catalogue is organised around (CDC addendum v1.1, §01).
 * Boulangerie was withdrawn from the v1 scope; the two shops that traded as one
 * now trade as the cafés and pâtisseries they always were.
 */
export type VendorType = 'grocery' | 'restaurant';

/**
 * One shelf, or one course, as the merchant names it.
 *
 * Deliberately not a `Category`: the global category table is a platform
 * taxonomy that search filters across every shop at once, while these are the
 * merchant's own headings on their own page — "Entrées / Plats / Desserts" for a
 * restaurant, "Fruits / Épices / Conserves" for a grocery, worded by whoever
 * runs the shop (CDC addendum v1.1, §01). Ordered as the merchant lists them.
 */
export interface VendorSection {
  id: ID;
  /** The merchant's own heading — single-language in practice. See `LocalizedText`. */
  name: LocalizedText;
}

/**
 * Where a shop sits with the platform.
 *
 * Same three positions a courier's file has, and for the same reason: the CDC
 * puts a human between "someone registered" and "the shop is on the platform"
 * (addendum v1.1, §02). `suspended` is modelled but unreachable from the app —
 * only the back-office is entitled to take a shop offline.
 *
 * `subscription_hold` is a fourth, and nobody's decision: approved, but offline
 * until its monthly subscription is in order. The server moves a shop there
 * and back on the subscription alone.
 *
 * Two more are about the application itself, and the app has to tell them
 * apart to say the right thing to the merchant: `changes_requested` — an
 * administrator read the file and sent it back with something to fix, and the
 * merchant can correct it and send it again — and `rejected`, which is final.
 */
export type VendorStatus =
  | 'pending'
  | 'changes_requested'
  | 'approved'
  | 'suspended'
  | 'rejected'
  | 'subscription_hold';

/**
 * The paperwork behind a shop, as submitted.
 *
 * The CDC calls for a piece of ID for the person responsible, a business number,
 * and — for restaurants — a valid MAPAQ permit, while noting the list is
 * indicative until the client confirms it. What is modelled here is that shape;
 * the app captures the references, and an administrator reads the documents
 * themselves out of band.
 */
export interface ShopRegistration {
  /** Numéro d'entreprise du Québec, as the registraire prints it. */
  neq: string;
  contactName: string;
  contactPhone: string;
  /** Permis de restauration MAPAQ. Restaurants only. */
  mapaqNumber?: string;
  submittedAt: string;
}

export interface Vendor {
  id: ID;
  slug: string;
  name: string;
  vendorType: VendorType;
  /**
   * The single line under the shop name in a listing: cuisine for a restaurant,
   * trade for a grocery. The CDC calls for a "type de cuisine" on the shop list,
   * and a grocery needs the same slot filled with something true of a grocery.
   */
  specialty: LocalizedText;
  logoUrl: string;
  coverUrl: string;
  categoryIds: ID[];
  city: string;
  neighborhood: string;
  address: Address;
  rating: number;
  reviewCount: number;
  deliveryEtaMin: number;
  isHalalCertified: boolean;
  hours: VendorHours[];
  /** The shop's own headings, in the order it wants them read. */
  sections: VendorSection[];
  ownerId: ID;
  status: VendorStatus;
  /** Absent on shops that predate in-app registration — every seeded shop. */
  registration?: ShopRegistration;
}

export interface Product {
  id: ID;
  vendorId: ID;
  /** Platform taxonomy — what search and the home grid filter on. */
  categoryId: ID;
  /** Which of its own shop's `sections` this sits under. */
  sectionId: ID;
  name: string;
  description: string;
  priceCad: number;
  compareAtPriceCad?: number;
  imageUrl: string;
  /**
   * Optional (client, août 2026): a merchant opts in with a checkbox on the
   * product form. Absent means "not declared" — `NutritionRow` is not rendered
   * at all rather than drawn with holes in it.
   */
  nutrition?: NutritionInfo;
  stockQty: number;
  isAvailable: boolean;
  tags: string[];
  /**
   * Set when the Sougouba team hid the product: shoppers no longer see it.
   * Only present on the merchant's own reads — a shopper never receives one.
   */
  hiddenByAdmin?: { at: string; reason: string | null };
}

export interface CartItem {
  productId: ID;
  vendorId: ID;
  qty: number;
  unitPriceCad: number;
}

export interface Cart {
  vendorId: ID | null;
  items: CartItem[];
}

export type OrderStatus =
  | 'pending'
  | 'confirmed'
  | 'preparing'
  | 'ready'
  | 'out_for_delivery'
  | 'delivered'
  | 'cancelled';

/**
 * Why a shopper opened a dispute (CDC addendum v1.1, §04).
 *
 * A fixed list rather than free text alone: the back-office that will eventually
 * triage these needs to sort them, and "the tomatoes were mouldy" and "il
 * manquait le riz" are the same complaint typed two ways.
 */
export type DisputeReason = 'missing_items' | 'wrong_order' | 'quality' | 'late' | 'other';

/** Who wrote a message in a dispute's thread. `admin` is Sougouba. */
export type DisputeAuthor = 'customer' | 'merchant' | 'admin';

/** One photo of a dispute. `url` is a signed link, null when it could not be issued. */
export interface DisputeAttachment {
  path: string;
  url: string | null;
}

/**
 * One message of a dispute's thread.
 *
 * `request` is Sougouba asking `addressedTo` something before deciding;
 * `decision` is its verdict, and the last message there will be.
 */
export interface DisputeMessage {
  id: ID;
  author: DisputeAuthor;
  kind: 'message' | 'request' | 'decision';
  addressedTo: 'customer' | 'merchant' | null;
  body: string;
  attachments: DisputeAttachment[];
  createdAt: string;
}

/**
 * A dispute raised on a delivered order (CDC addendum v1.1, §04).
 *
 * A case file: the shopper, the shop and Sougouba each add to one thread
 * (`messages`), with photos, and Sougouba decides — `resolved` (the shopper was
 * right, in whole or in part) or `rejected` (the order stands). The app can
 * report and answer; it cannot settle, and offers nothing that implies it can.
 *
 * `message` and `merchantReply` are the first words of each side, kept for
 * builds that read nothing else. `messages`, `resolution`, `refundAmountCad`
 * and `waitingOn` are absent on a server older than the thread.
 */
export interface OrderDispute {
  reason: DisputeReason;
  message: string;
  openedAt: string;
  status: 'open' | 'answered' | 'resolved' | 'rejected';
  merchantReply?: string | null;
  answeredAt?: string | null;
  /** The whole thread, oldest first. Only on an order read on its own. */
  messages?: DisputeMessage[];
  /** Why Sougouba decided what it decided. */
  resolution?: string | null;
  /** What was refunded with the decision, if anything. */
  refundAmountCad?: number | null;
  /** The side Sougouba asked a question that is still unanswered. */
  waitingOn?: 'customer' | 'merchant' | null;
  resolvedAt?: string | null;
}

/**
 * Why a courier flagged a run.
 *
 * A separate list from `DisputeReason`, not a superset of it. A shopper reports
 * what was in the bag; a courier reports what stopped them delivering it, and
 * the two only look similar from far away. Ordered by how often each actually
 * happens, with the escape hatch last.
 */
export type CourierIssueReason =
  | 'customer_absent'
  | 'wrong_address'
  | 'access_problem'
  | 'shop_not_ready'
  | 'order_incomplete'
  /** Opened by « Je ne peux plus livrer », not chosen on the report screen (migration 0089). */
  | 'cannot_deliver'
  | 'other';

/**
 * A problem raised by the courier, addressed to the platform.
 *
 * Deliberately not an `OrderDispute`: that one is a conversation between shopper
 * and merchant and carries a `merchantReply`, which is the wrong shape here.
 * A courier's report goes to whoever arbitrates between the three parties
 * (CDC addendum v1.1, §04) and there is no back-office yet to answer it — so it
 * records what happened and stops there, rather than promising a reply the app
 * cannot deliver.
 *
 * It does not change the order's status. A courier who cannot find the door
 * still has the food, and the run is not over until someone says where it went.
 */
export interface CourierIssue {
  reason: CourierIssueReason;
  message: string;
  at: string;
}

/**
 * One line of a courier's incident, as a conversation with Sougouba.
 *
 * `kind` marks a line nobody typed — the wait at a door nobody answered opening
 * the incident, the delivery closing it. Its `body` is a sentence the server
 * stored; a screen says the line in its own language instead.
 */
export interface CourierIssueMessage {
  id: string;
  author: 'courier' | 'admin';
  body: string;
  at: string;
  /** The closing answer: the last line of a closed incident. */
  closing?: boolean;
  kind?: 'absent_wait' | 'left_at_door' | 'handed_over';
}

/** The incident on a run as its courier reads it: where it stands, whose turn it is, and everything said. */
export interface CourierIncidentIssue {
  reason: CourierIssueReason;
  message: string;
  at: string;
  status: 'open' | 'resolved';
  /** Opened by the wait at the door, not typed by the courier. */
  automatic: boolean;
  /** On an open incident: true when Sougouba wrote last and the courier is to answer. */
  awaitingCourier: boolean;
  resolution: string | null;
  resolvedAt: string | null;
  messages: CourierIssueMessage[];
}

/** The wait at a door nobody opens, by the server's clock: the order may be left there from `readyAt`. */
export interface AbsentWait {
  startedAt: string;
  minutes: number;
  readyAt: string;
}

/** What went wrong on a run, if anything: the incident and its conversation, and the wait at the door. */
export interface CourierIncident {
  issue: CourierIncidentIssue | null;
  wait: AbsentWait | null;
  /**
   * How long a wait at the door is, in minutes: the one running, or — before
   * any — the one the back office has set. For the screen to say what it is
   * about to ask.
   */
  waitMinutes?: number;
}

/**
 * Why a shop reported an order to the platform.
 *
 * Its own list again: what a shop cannot settle with anyone but Sougouba — the
 * courier who is late or never came, how a courier behaved, a customer, or
 * money it contests. What was in the bag is the shopper's to report
 * (`DisputeReason`), and the shop answers that one where it is.
 */
export type ShopIssueReason = 'courier_late' | 'courier_conduct' | 'customer' | 'payment' | 'other';

/**
 * One line of the conversation on a shop's report: written by the shop, or by
 * Sougouba. The first is the report itself (`id: 'report'`); on a closed
 * report the last is the answer it was closed with (`closing`).
 */
export interface ShopIssueMessage {
  id: string;
  author: 'shop' | 'admin';
  /** May be empty when the message is photos alone. */
  body: string;
  at: string;
  /** Up to three photos, each with a short-lived link. Absent from a server older than the photos. */
  attachments?: DisputeAttachment[];
  closing?: boolean;
}

/**
 * A problem the shop raised on one of its orders, addressed to the platform
 * (CDC addendum v1.1, §04 — disputes « entre consommateurs, commerçants et
 * livreurs »). One per order. While it is open the shop and the back office
 * write to each other on it (`messages`); the back office closes it with a
 * note — `resolution`, the conversation's last line.
 *
 * Only the shop reads it: it may be about the shopper or the courier looking
 * at the same order.
 */
export interface ShopIssue {
  reason: ShopIssueReason;
  message: string;
  at: string;
  status: 'open' | 'resolved';
  /** What Sougouba answered when closing; null while the report is open. */
  resolution: string | null;
  resolvedAt: string | null;
  /**
   * The whole conversation, oldest first: `message`, what followed, then
   * `resolution`. Absent from a server older than the conversation — the two
   * ends are then all there is.
   */
  messages?: ShopIssueMessage[];
  /** On an open report: true when Sougouba wrote last and the shop is to answer. */
  awaitingShop?: boolean;
}

export interface OrderItem {
  productId: ID;
  name: string;
  qty: number;
  unitPriceCad: number;
}

export interface OrderStatusEvent {
  status: OrderStatus;
  at: string;
}

export interface Order {
  id: ID;
  customerId: ID;
  /**
   * Display name captured when the order was placed, for the shop-side queue.
   * Seeded orders leave it unset and resolve through `lib/customerNames.ts`;
   * accounts created in-app are not in that table, so they carry it here.
   */
  customerName?: string;
  vendorId: ID;
  /** The shop's name, joined by the API — so an order list needs no separate shop lookup. */
  vendorName?: string | null;
  items: OrderItem[];
  status: OrderStatus;
  subtotalCad: number;
  /** TPS and TVQ, charged on `subtotalCad` alone — never on the delivery fee. See `data/taxes.ts`. */
  gstCad: number;
  qstCad: number;
  /**
   * What delivery actually cost this shopper, snapshot at checkout.
   *
   * Derived from the distance through `data/deliveryPricing.ts` rather than read
   * off the shop — but stored, not recomputed on read: the grid can be
   * re-priced tomorrow and a receipt must still say what was charged.
   */
  deliveryFeeCad: number;
  /**
   * Points spent at checkout and what they were worth, snapshot the same way
   * `deliveryFeeCad` is: the rules in `data/loyalty.ts` can change tomorrow,
   * but a receipt must still say what was actually redeemed. Both absent on an
   * order that redeemed nothing — not zeroed, so a list can tell "redeemed
   * none" from "redemption didn't exist yet" if that ever matters.
   */
  pointsRedeemed?: number;
  pointsDiscountCad?: number;
  /** The promo code applied at checkout and what it took off — null on an order that used none. */
  couponCode?: string | null;
  couponDiscountCad?: number | null;
  totalCad: number;
  deliveryAddress: Address;
  /** Absent on an order read from before the field existed. */
  deliveryInstructions?: DeliveryInstructions;
  createdAt: string;
  statusHistory: OrderStatusEvent[];
  /** Absent unless the shopper reported a problem. */
  dispute?: OrderDispute;
  /** Absent until a courier accepts the run. */
  delivery?: OrderDelivery;
  /** Absent unless the courier flagged a problem on the road. */
  courierIssue?: CourierIssue;
  /** The shop's own report to the platform. On the shop's reads only; null when it made none. */
  shopIssue?: ShopIssue | null;
  /** Absent until the shopper rates the order. Null-ish for a courier, who is never shown it. */
  review?: OrderReview | null;
  /** Who ended the order early, and why. Null unless it is cancelled. */
  cancellation?: OrderCancellation | null;
  /** Set once money has actually gone back to the shopper — not before. */
  refund?: { amountCad: number | null; at: string } | null;
  /**
   * What the shop is owed for the order, worked out by the server with the
   * payouts' own rule. On the shop's reads only; null on an order from before
   * commissions were recorded.
   */
  shopShare?: ShopShare | null;
  /** Its courier broke down and another was sent. Null otherwise; absent from an older server. */
  handover?: OrderHandover | null;
}

/** Why a courier with the order in hand cannot go on. The API's list (`HANDOVER_REASONS`); labels in `lib/cancellation.ts`. */
export type HandoverReason = 'breakdown' | 'accident' | 'other';

/**
 * An order whose courier broke down, for which Sougouba sent another: where
 * the goods were handed over, and — `pending` — whether they still wait there
 * for the next courier. `from` is who has them, sent only to the courier
 * coming to collect them.
 */
export interface OrderHandover {
  at: string;
  lat: number | null;
  lng: number | null;
  pending: boolean;
  from?: { fullName: string; phone: string | null };
}

/** What a courier still holds for another to collect, after their run was ended by a breakdown. */
export interface HeldOrder {
  orderId: ID;
  vendorName: string;
  since: string;
  /** The courier who accepted the hand-over, once one has. */
  takenBy: { fullName: string; phone: string | null } | null;
}

/** The shop's part of one order — `api/src/orders/order-view.ts`. */
export interface ShopShare {
  /** The rate the order was placed at (0.12), when recorded. */
  commissionRate: number | null;
  commissionCad: number;
  /** The shop's own promo code: it funds it. */
  couponCad: number;
  /** TPS and TVQ on the goods: paid to the shop, which remits them. */
  taxesCad: number;
  /** The shop's part of a refund given after delivery, taken back from its payouts. */
  refundWithheldCad: number;
  /** What the shop is owed; 0 on a cancelled order — unless its sale was kept. */
  shareCad: number;
  /**
   * The order was cancelled after the courier left with it and the shop keeps
   * the sale: it is paid as a delivered order is. Absent from an older server.
   */
  saleKept?: boolean;
}

/** Everyone who can cancel an order. `system` is the timer that gives up on finding a courier. */
export type CancelActor = 'customer' | 'merchant' | 'admin' | 'system';

/** Why a shopper cancels. The API's list (`CUSTOMER_CANCEL_REASONS`); labels in `lib/cancellation.ts`. */
export type CustomerCancelReason =
  | 'changed_mind'
  | 'ordered_by_mistake'
  | 'wrong_address'
  | 'wrong_items'
  | 'too_long'
  | 'other';

/** Why a courier hands a run back before pickup. The API's list (`RELEASE_REASONS`). */
export type RunReleaseReason = 'vehicle_problem' | 'too_far' | 'shop_delay' | 'personal' | 'other';

export interface OrderCancellation {
  /** Null on an order cancelled before the app recorded who did it. */
  by: CancelActor | null;
  /** A code: the shopper's reason, or `no_courier`. Null when the shop or the Sougouba team cancelled. */
  reason: string | null;
  /** The shopper's own words, when they wrote any. The team's internal reason is never sent. */
  note: string | null;
  at: string | null;
}

/**
 * What the shopper thought, once the order arrived. One per order and never
 * edited. `courierRating` is only present in the shopper's own view — a shop
 * sees its mark and the comment, not what was said about the courier.
 */
export interface OrderReview {
  vendorRating: number;
  courierRating?: number | null;
  comment: string | null;
  createdAt: string;
}

/** How a livreur gets around. Sets the speed the delivery simulation runs at. */
export type VehicleType = 'bike' | 'scooter' | 'car';

/**
 * Where a courier's file stands, mirroring what a merchant account goes
 * through. `suspended` is not reachable from the app: only the platform
 * back-office (CDC addendum v1.1, §04) is entitled to take someone off the
 * road. `changes_requested` is a file sent back with something to fix, which
 * the courier corrects and sends again; `rejected` is final.
 */
export type CourierStatus = 'pending' | 'changes_requested' | 'approved' | 'suspended' | 'rejected';

/**
 * A livreur's file — the thing an administrator approves.
 *
 * Separate from `User` for the same reason `Vendor` is: the account is who signs
 * in, the file is what the platform vets, and an order references the file. A
 * courier who changes their email is still the courier on yesterday's delivery.
 */
/**
 * The papers behind a motorised courier.
 *
 * Absent on a bike, and absent on the eight seeded couriers — they predate
 * in-app registration, the same way `Vendor.registration` does. An
 * administrator reads the documents themselves out of band; what the app holds
 * is the references.
 */
export interface CourierInsurance {
  insurerName: string;
  policyNumber: string;
  /** MM/AAAA, as an insurer prints it. */
  expiry: string;
}

export interface Courier {
  id: ID;
  /** The account this file belongs to. */
  userId: ID;
  fullName: string;
  photoUrl?: string;
  phone: string;
  vehicle: VehicleType;
  /** Absent for a bike. */
  plate?: string;
  /** Absent for a bike. */
  licenceNumber?: string;
  /** Absent for a bike. Required of moto and voiture at registration. */
  insurance?: CourierInsurance;
  /**
   * Where that insurance stands today, as the server reads it: `none` for a
   * bike, then `valid`, `expiring` (inside its last thirty days) or `expired` —
   * when the courier can no longer go on shift. Absent from an older server.
   */
  insuranceStanding?: 'none' | 'valid' | 'expiring' | 'expired';
  /** Whole days of cover left; negative once it has run out, null for a bike. */
  insuranceDaysLeft?: number | null;
  city: string;
  postalCode?: string;
  /** Where a courier sits while online and idle — the origin every offer is ranked from. */
  base: LatLng;
  rating: number;
  deliveryCount: number;
  status: CourierStatus;
  /** What an administrator said when they sent the file back, refused it or suspended it. */
  statusReason?: string | null;
  joinedAt: string;
}

/** How the courier proved the order arrived. */
export type ProofMethod = 'photo' | 'signature' | 'pin';

export interface DeliveryProof {
  method: ProofMethod;
  /** Local file URI for a photo; absent for a PIN or a signature. */
  imageUri?: string;
  /** The photo's type as the camera reported it — what the upload is signed for. */
  imageMimeType?: string;
  /** The drawn strokes, with the pad's size, for a signature. */
  signature?: { width: number; height: number; paths: string[] };
  /** The four digits the shopper read out — sent to the server to check, never compared on the phone. */
  pin?: string;
  note?: string;
  at: string;
}

/**
 * The delivery leg of an order, once a courier has accepted it.
 *
 * Written onto the order rather than kept in a table of its own — the same call
 * `Order.dispute` makes, and for the same reason: a delivery has no life
 * independent of the order it delivers, and every screen that shows one already
 * holds the order.
 *
 * Note what is *not* here: the courier's current position. That is derived at
 * read time from `acceptedAt` / `pickedUpAt` against a route regenerated from
 * the order id (`lib/courierRoute.ts`), so a remount, a backgrounded app or a
 * cold start all land on the same point. Storing a moving coordinate would mean
 * the position only advances while some screen happens to be mounted.
 */
export interface OrderDelivery {
  courierId: ID;
  /** When the courier accepted — the clock the whole simulation runs against. */
  acceptedAt: string;
  /** Set when the courier confirms pickup at the shop (`ready` -> `out_for_delivery`). */
  pickedUpAt?: string;
  deliveredAt?: string;
  /** Leg durations, frozen at acceptance so the ETA does not drift between renders. */
  pickupEtaMin: number;
  dropoffEtaMin: number;
  /**
   * From when the shopper may say the order has not arrived: the estimated
   * arrival plus the server's delay. Only on the shopper's own order while it
   * is on the road; absent from a server that does not take the report.
   */
  notReceivedFrom?: string;
  /** When the shopper said it had not arrived. The team was told then. */
  customerReportedAt?: string | null;
  /**
   * When the courier carrying the order said they cannot go on — a breakdown,
   * an accident — and why. The run is still theirs: Sougouba sends another
   * courier or cancels the order.
   */
  handoverRequestedAt?: string | null;
  handoverReason?: HandoverReason | null;
  /** Shop -> shopper, in kilometres. What the courier is paid on. */
  distanceKm: number;
  /** Courier -> shop, in road kilometres, when the run was offered. Absent on a run from before it was kept. */
  pickupDistanceKm?: number | null;
  /** What that leg paid, already in `earningsCad`. 0 or absent when it is not paid. */
  pickupPayCad?: number;
  /** How many of its kilometres were paid: all of them up to the server's ceiling, 0 when the leg is not paid. */
  pickupPaidKm?: number;
  /**
   * Four digits the shopper reads out, checked by the server. Only in the
   * shopper's view — and a courier's on their own demonstration run.
   */
  pin?: string;
  proof?: DeliveryProof;
  /**
   * Who is carrying it — sent to the shopper and the shop only, since neither
   * can read another person's courier file. Absent on the courier's own view.
   */
  courier?: Pick<Courier, 'id' | 'fullName' | 'photoUrl' | 'phone' | 'vehicle' | 'plate' | 'rating' | 'deliveryCount'>;
  tipCad: number;
  /** The courier's take for this run. See `lib/courierPay.ts`. */
  earningsCad: number;
}

/**
 * The three sides of the platform. `courier` is the livreur (CDC addendum v1.1,
 * §04, which already counts them among the parties a dispute can involve).
 *
 * Adding to this union is deliberately load-bearing: `homeRouteForRole` in
 * `lib/routes.ts` maps it exhaustively, so a fourth role fails to compile until
 * it has somewhere to land.
 */
export type UserRole = 'customer' | 'business' | 'courier';

export interface User {
  id: ID;
  fullName: string;
  email: string;
  avatarUrl?: string;
  /** ISO date the account was created. Absent on accounts predating the field. */
  memberSince?: string;
  role: UserRole | null;
  /** Set once an administrator links a shop to a merchant account. */
  vendorId?: ID;
  /** Set once an administrator approves a courier's file. Mirror of `vendorId`. */
  courierId?: ID;
  favoriteProductIds: ID[];
  favoriteVendorIds: ID[];
  addresses: Address[];
  /**
   * Id of the customer whose referral code was entered at sign-up. Set once,
   * at account creation, and never rewritten — see `data/loyalty.ts` for what
   * it takes to turn this into a reward.
   */
  referredBy?: ID;
}

/**
 * Why a Points Sougouba balance moved (client brief, août 2026, "Portefeuille
 * Points Sougouba"). `order_refunded` exists for a reversal path nothing in
 * the app can trigger yet — see `reverseForOrder` in `data/api/loyalty.ts`.
 */
export type LoyaltyReason =
  | 'order_delivered'
  | 'referral_referrer'
  | 'referral_referred'
  | 'redeemed'
  | 'order_refunded';

/**
 * One line of a shopper's points ledger. `points` is signed — positive for an
 * earn, negative for a redemption or a reversal — so the balance is always
 * just a sum, the same way `Order.totalCad` is a sum of signed lines rather
 * than a value tracked separately from what produced it.
 */
export interface LoyaltyTransaction {
  id: ID;
  customerId: ID;
  points: number;
  reason: LoyaltyReason;
  /** Absent for a manual adjustment — every earn, redemption and referral traces back to one. */
  orderId?: ID;
  createdAt: string;
  /** Only an earn expires. Absent means the points never age out — a redemption's -100 has no shelf life. */
  expiresAt?: string;
}

/**
 * A promo code a merchant created for their own shop.
 *
 * The merchant funds it: the discount comes off the product subtotal the shop
 * is paid from. `active` is computed by the API from the window and the usage
 * limit, so a list never has to re-derive "would this work right now".
 */
export interface Coupon {
  id: ID;
  code: string;
  discountType: 'percentage' | 'fixed';
  /** A percent (15 → 15 %) or an amount in CAD, depending on `discountType`. */
  discountValue: number;
  usageLimit: number | null;
  usedCount: number;
  startsAt: string | null;
  endsAt: string | null;
  createdAt: string;
  active: boolean;
  /** What the code has done for the shop. Absent against an API from before it was sent. */
  stats?: {
    /** Orders placed with it, cancelled ones left out. */
    orders: number;
    /** The goods those orders sold, at full price. */
    salesCad: number;
    /** What the discount cost the shop. */
    discountCad: number;
  };
}
