import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import type { PostgrestError } from '@supabase/supabase-js';
import { randomUUID } from 'node:crypto';

import type { Db } from '../db/client.js';
import { camelize } from '../db/case.js';
import { DB } from '../db/db.module.js';
import { one } from '../db/embed.js';
import { unwrap, unwrapRpc } from '../db/unwrap.js';
import type { ReportCourierIssueInput } from '../admin/dto/admin.dto.js';
import { LoyaltyService } from '../loyalty/loyalty.service.js';
import { NotifyService } from '../notifications/notify.service.js';
import { assertTransition, type OrderStatus, STATUS_MOVED_MEANWHILE } from '../orders/order-status.js';
import { hydrateOrders } from '../orders/order-view.js';
import {
  absentWaitFrom,
  absentWaitLeftMin,
  postCourierIssueMessage,
  readAbsentWait,
  readCourierIssue,
} from './courier-issue-thread.js';
import { courierFare, earningsOnFare, pinMatches } from './courier-pay.js';
import { SettingsService } from '../loyalty/settings.service.js';
import {
  PROOF_PHOTO_TYPES,
  type CompleteDeliveryInput,
  type CourierIssueMessageInput,
  type LocationPingInput,
  type ProofUploadInput,
  type ReleaseRunInput,
  type SignatureInput,
} from './dto/courier.dto.js';
import { both } from '../common/i18n/bilingual.js';

/** Private bucket (migration 0003): only the API's service role reads or writes it. */
const DELIVERY_PROOFS_BUCKET = 'delivery-proofs';

/**
 * The two acts that move an order physically: picking it up, and handing it
 * over. Both belong to the courier carrying it, which is why they are here and
 * not on `PATCH /orders/:id/status` — each also writes a timestamp, a proof, or
 * a payout, and offering a second, evidence-free route to `delivered` would
 * make all of that optional.
 */
@Injectable()
export class DeliveryService {
  private readonly logger = new Logger(DeliveryService.name);

  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly loyalty: LoyaltyService,
    private readonly notify: NotifyService,
    private readonly settings: SettingsService
  ) {}

  /** The run this courier is carrying, or a 404. Every method below starts here. */
  private async ownedRun(courierId: string, orderId: string) {
    const row = await unwrap<any | null>(
      this.db
        .from('order_deliveries')
        .select(
          `orderId:order_id, courierId:courier_id, pickedUpAt:picked_up_at,
           deliveredAt:delivered_at, distanceKm:distance_km, dropoffEtaMin:dropoff_eta_min, pin,
           pickupPayCad:pickup_pay_cad,
           orders!inner(status)`
        )
        .eq('order_id', orderId)
        .eq('courier_id', courierId)
        .maybeSingle()
    );
    // A 404 rather than a 403 — an order id you are not carrying should not be
    // confirmed to exist.
    if (!row) throw new NotFoundException(both('Course introuvable', 'Run not found'));
    const { orders: order, ...rest } = row;
    return { ...rest, status: one<any>(order)?.status as OrderStatus };
  }

  /** The courier's fare kept on the order (`orders.courier_fare_cad`), or null when it has none. */
  private async orderFare(orderId: string): Promise<number | null> {
    const { data, error } = await this.db.from('orders').select('fare:courier_fare_cad').eq('id', orderId).maybeSingle();
    if (error || !data) return null;
    const fare = (data as { fare: number | string | null }).fare;
    return fare == null ? null : Number(fare);
  }

  /**
   * The run as the courier's screens read it: the whole order, in the same
   * shape the shopper and the merchant get (`orders/order-view.ts`).
   *
   * ⚠️ Without the PIN (unless the courier is also the order's customer, below). This used to return `ownedRun`'s row, PIN included —
   * but the PIN is the shopper's proof that the bag reached them. A courier who
   * can read it here can close a run from anywhere; `complete` checks it against
   * what the shopper read out, which only means something if this never sends it.
   */
  async run(courierId: string, orderId: string) {
    await this.ownedRun(courierId, orderId);
    const [row, courier] = await Promise.all([
      unwrap<Record<string, unknown>>(this.db.from('orders').select('*').eq('id', orderId).single()),
      unwrap<{ user_id: string }>(this.db.from('couriers').select('user_id').eq('id', courierId).single()),
    ]);
    // The one exception: a courier carrying their *own* order is the shopper
    // too, and the shopper reads the code.
    const ownOrder = row.customer_id === courier.user_id;
    // The door code, unlike the PIN: getting into the building is the courier's job.
    // On a hand-over, who to collect the order from: the courier who has it (migration 0088).
    const [order] = await hydrateOrders(this.db, [row], { revealPin: ownOrder, courierCard: false, revealDoorCode: true, handoverContact: true });
    return order;
  }

  /**
   * The courier has the bag. Paired with the `ready → out_for_delivery`
   * advance, which is checked against the same `STATUS_ACTOR` table the
   * merchant's endpoint uses — so a courier cannot pick up an order the shop
   * has not finished packing.
   */
  async markPickedUp(courierId: string, orderId: string) {
    const run = await this.ownedRun(courierId, orderId);
    if (run.pickedUpAt) throw new ConflictException(both('Cette commande a déjà été récupérée', 'This run is already picked up'));
    assertTransition(run.status, 'out_for_delivery', 'courier');

    // Order status, pickup timestamp and history row together — see
    // `delivery_mark_picked_up`.
    await unwrapRpc<void>(
      this.db.rpc('delivery_mark_picked_up', { p_order_id: orderId, p_from: run.status }),
      (error) => {
        if (error.code === STATUS_MOVED) throw new ConflictException(STATUS_MOVED_MEANWHILE);
        throw unexpectedDbError(error);
      }
    );

    const [view] = await Promise.all([
      this.run(courierId, orderId),
      this.notify.orderStatusChanged(orderId, 'out_for_delivery'),
    ]);
    return view;
  }

  /**
   * The courier gives the run back — a flat tyre, a shop that is nowhere near
   * ready, a run that turned out too far — with the reason why.
   *
   * Before pickup only. Until then nothing has left the shop, and the honest
   * thing for a courier who cannot do the run is to say so early: the order
   * goes straight back to dispatch and the next courier is offered it, instead
   * of a shopper watching a courier who is not coming. Once the bag is in their
   * hands there is nobody to hand it back to; that is `reportIssue`, and a
   * person decides.
   *
   * The courier is not offered this order again: dispatch never offers a run
   * twice to the same courier, and their accepted offer is still on file.
   */
  async release(courierId: string, orderId: string, input: ReleaseRunInput) {
    const run = await this.ownedRun(courierId, orderId);
    if (run.deliveredAt) throw new ConflictException(both('Cette course est déjà terminée.', 'This run is already complete.'));
    if (run.pickedUpAt || run.status !== 'ready') {
      throw new ConflictException(
        both(
          'Vous avez déjà récupéré cette commande : elle ne peut plus être rendue. Signalez un problème à la place.',
          'You have already picked up this order: it can no longer be handed back. Report a problem instead.'
        )
      );
    }

    // The check above is for the message; this is the rule. The delete only
    // matches a run that is still this courier's and still not picked up.
    await unwrapRpc<void>(
      this.db.rpc('delivery_release', {
        p_order_id: orderId,
        p_courier_id: courierId,
        p_reason: input.reason,
        p_note: (input.note ?? null) as string,
      }),
      (error) => {
        if (error.code === NOT_RELEASABLE) throw new ConflictException(both(
          'Cette course ne peut plus être rendue.',
          'This run can no longer be handed back.'
        ));
        throw unexpectedDbError(error);
      }
    );

    this.logger.warn(`Courier ${courierId} handed back order ${orderId}: ${input.reason}`);
    return { released: true as const };
  }

  /**
   * Somewhere to put the photo proof.
   *
   * Same two hops as a merchant's registration documents: the API picks the
   * path and signs a one-shot upload URL, the phone sends the bytes straight to
   * Storage. The path sits under the order id, which is what `complete` checks
   * — a courier cannot close their run with a photo taken for another one.
   */
  async createProofUpload(courierId: string, orderId: string, input: ProofUploadInput) {
    await this.proofableRun(courierId, orderId);
    const path = `${orderId}/photo-${randomUUID()}.${PROOF_PHOTO_TYPES[input.contentType]}`;
    const { data, error } = await this.db.storage.from(DELIVERY_PROOFS_BUCKET).createSignedUploadUrl(path);
    if (error || !data) throw new InternalServerErrorException(both('Impossible de préparer l’envoi du fichier', 'Could not prepare the upload'));
    return { path, uploadUrl: data.signedUrl, contentType: input.contentType };
  }

  /**
   * Store a drawn signature and return its path, for `complete`.
   *
   * The SVG is written here, not on the phone: the strokes are validated as
   * move/line commands and numbers (`signatureSchema`), so the file holds
   * nothing a viewer could execute — which an uploaded SVG could not promise.
   */
  async saveSignature(courierId: string, orderId: string, input: SignatureInput) {
    await this.proofableRun(courierId, orderId);
    const svg =
      `<svg xmlns="http://www.w3.org/2000/svg" width="${input.width}" height="${input.height}" ` +
      `viewBox="0 0 ${input.width} ${input.height}"><rect width="100%" height="100%" fill="#fff"/>` +
      input.paths
        .map(
          (d) =>
            `<path d="${d}" fill="none" stroke="#1f3d2b" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>`
        )
        .join('') +
      '</svg>';
    const path = `${orderId}/signature-${randomUUID()}.svg`;
    const { error } = await this.db.storage
      .from(DELIVERY_PROOFS_BUCKET)
      .upload(path, Buffer.from(svg, 'utf8'), { contentType: 'image/svg+xml', upsert: false });
    if (error) throw new InternalServerErrorException(both('Impossible d’enregistrer la signature', 'Could not store the signature'));
    return { path };
  }

  /** Proof is only taken for a run that has the bag and has not been handed over. */
  private async proofableRun(courierId: string, orderId: string) {
    const run = await this.ownedRun(courierId, orderId);
    if (run.deliveredAt) throw new ConflictException(both('Cette course est déjà terminée', 'This run is already complete'));
    if (!run.pickedUpAt) throw new ConflictException(both('Indiquez d’abord que la commande est récupérée', 'Mark the order picked up first'));
    return run;
  }

  /**
   * The image a photo or signature proof names must be this run's, and must be
   * there. Without the second half, `imagePath: "x"` closes a run with a proof
   * that is a dangling string — the dispute it exists for would open on nothing.
   */
  private async assertProofImage(orderId: string, imagePath: string) {
    if (!imagePath.startsWith(`${orderId}/`) || imagePath.includes('..')) {
      throw new BadRequestException(both('Preuve invalide', 'Invalid proof'));
    }
    // A missing object comes back as `data: false`; any other failure throws.
    let found: boolean;
    try {
      found = (await this.db.storage.from(DELIVERY_PROOFS_BUCKET).exists(imagePath)).data;
    } catch (error) {
      this.logger.error(`Proof lookup failed for ${imagePath}: ${String(error)}`);
      throw new InternalServerErrorException(both('Impossible de vérifier la preuve', 'Could not verify the proof'));
    }
    if (!found) throw new BadRequestException(both("La preuve n'a pas été reçue. Réessayez.", 'The proof was not received. Try again.'));
  }

  /**
   * The run is finished, with evidence.
   *
   * Proof and status land in one transaction on purpose: an order marked
   * delivered with no proof is exactly the state a dispute turns on, and
   * letting the two drift apart would make it reachable by closing a screen at
   * the wrong moment. The mock made the same argument and then discarded the
   * evidence anyway — `ProofCapture` admits the drawn signature "is not
   * persisted… there is no backend to upload it to". Here the path is stored.
   *
   * The PIN, when that is the method, is checked against the **stored** value
   * rather than one derived from the order id. That is the whole point of
   * Phase 5's PIN change: a derived PIN proves only that someone knows the
   * order id, which the merchant, the shopper and every URL already do.
   */
  async complete(courierId: string, orderId: string, input: CompleteDeliveryInput) {
    const run = await this.ownedRun(courierId, orderId);
    if (run.deliveredAt) throw new ConflictException(both('Cette course est déjà terminée', 'This run is already complete'));
    if (!run.pickedUpAt) throw new ConflictException(both('Indiquez d’abord que la commande est récupérée', 'Mark the order picked up first'));
    assertTransition(run.status, 'delivered', 'courier');

    if (input.method === 'pin' && !pinMatches(run.pin, input.pin!)) {
      throw new BadRequestException(both('NIP incorrect', 'Incorrect PIN'));
    }
    if (input.method !== 'pin') await this.assertProofImage(orderId, input.imagePath!);
    // Left at the door: only after the customer was told and the wait is over,
    // by this server's clock — a phone's cannot shorten it.
    if (input.leftAtDoor) await this.assertWaitOver(orderId);

    const now = new Date();
    const tipCad = input.tipCad ?? 0;
    // Frozen here, once, from the fare kept on the order when it was placed —
    // the amount the shopper paid, when the fee is the courier's fare — the leg
    // to the shop as the offer stated it (0 where that leg is not paid,
    // migration 0080), and the tip as it finally landed. An order without a
    // fare (placed before they were kept) is paid on today's rates and the
    // distance recorded at assignment. Never re-derived afterwards: recomputing
    // pay from today's rates would rewrite a courier's history the day a rate
    // changes.
    const fareCad =
      (await this.orderFare(orderId)) ??
      courierFare(Number(run.distanceKm), Number(run.dropoffEtaMin ?? 0), (await this.settings.deliveryPricing()).rates);
    const earningsCad = earningsOnFare(fareCad + Number(run.pickupPayCad ?? 0), tipCad);

    // Status, timestamps, frozen pay, the proof, the history row and the
    // courier's run counter — one transaction. Proof and status must not drift
    // apart: an order marked delivered with no proof is exactly the state a
    // dispute turns on. See `delivery_complete`.
    await unwrapRpc<void>(
      this.db.rpc('delivery_complete', {
        p_order_id: orderId,
        p_courier_id: courierId,
        p_from: run.status,
        p_method: input.method,
        p_image_path: (input.imagePath ?? null) as string,
        p_note: (input.note ?? null) as string,
        p_tip_cad: tipCad,
        p_earnings_cad: earningsCad,
        // Named only when it is so: a database from before 0085 does not know the argument.
        ...(input.leftAtDoor ? { p_left_at_door: true } : {}),
      }),
      (error) => {
        if (error.code === STATUS_MOVED) throw new ConflictException(STATUS_MOVED_MEANWHILE);
        throw unexpectedDbError(error);
      }
    );

    // **The caller Phase 4 was written for.** This is the one place an order
    // actually becomes delivered, and the brief credits points "après livraison
    // réussie" and nowhere earlier. Outside the transaction and deliberately
    // non-fatal: the delivery is a physical fact that has already happened, and
    // a ledger hiccup must not un-deliver it. `creditForDeliveredOrder` is
    // idempotent, so a retry — or Phase 6's backfill — settles it.
    try {
      await this.loyalty.creditForDeliveredOrder(orderId, now);
    } catch (error) {
      this.logger.error(`Order ${orderId} delivered but loyalty credit failed — needs a replay: ${String(error)}`);
    }

    const [view] = await Promise.all([
      this.run(courierId, orderId),
      // Someone who was not there is told where their order is, not only that it is delivered.
      input.leftAtDoor ? this.notify.orderLeftAtDoor(orderId) : this.notify.orderStatusChanged(orderId, 'delivered'),
    ]);
    return view;
  }

  /** The wait at the door must have been started, and be over. */
  private async assertWaitOver(orderId: string) {
    const wait = await readAbsentWait(this.db, orderId);
    if (!wait) {
      throw new ConflictException(
        both(
          'Prévenez d’abord le client et lancez l’attente avant de déposer la commande.',
          'Tell the customer and start the wait before leaving the order.'
        )
      );
    }
    const left = absentWaitLeftMin(wait);
    if (left > 0) {
      throw new ConflictException(
        both(`Attendez encore ${left} min avant de déposer la commande.`, `Wait ${left} more min before leaving the order.`)
      );
    }
  }

  // ── a customer who is not there, and what is said about an incident ────────

  /**
   * The courier is at the door and nobody answers: start the wait.
   *
   * What the big platforms do, and what replaces a report nobody was reading:
   * the customer is told the courier is there and for how long, the wait is
   * kept on the delivery by the database's clock, and once it is over the
   * courier may leave the order at the door with a photo (`complete`,
   * `leftAtDoor`) — paid as for any delivery. No one in the back office has to
   * be awake for any of it; they see it happening, as an incident that the
   * delivery closes by itself.
   *
   * Asked twice, it answers the same wait: the customer is told once.
   */
  async customerAbsent(courierId: string, orderId: string) {
    await this.ownedRun(courierId, orderId);
    const before = await readAbsentWait(this.db, orderId);
    // The length of the wait is the back office's setting at this moment; the
    // database reads it and keeps it on the delivery with the start.
    const started = await unwrapRpc<{ startedAt: string; minutes: number }>(
      this.db.rpc('delivery_customer_absent', { p_order_id: orderId, p_courier_id: courierId }),
      (error) => {
        if (error.code === NOT_AT_THE_DOOR) {
          throw new ConflictException(
            both(
              'Cette commande n’est pas à la porte du client : récupérez-la d’abord, ou elle est déjà livrée.',
              'This order is not at the customer’s door: pick it up first, or it is already delivered.'
            )
          );
        }
        if (error.code === NOT_THIS_COURIERS) throw new NotFoundException(both('Course introuvable', 'Run not found'));
        throw unexpectedDbError(error);
      }
    );
    const wait = absentWaitFrom(started.startedAt, started.minutes);
    if (!before) {
      this.logger.warn(`Courier ${courierId} cannot reach the customer of order ${orderId}: waiting ${wait.minutes} min at the door`);
      await this.notify.courierWaitingAtDoor(orderId, wait.minutes);
    }
    return { issue: await readCourierIssue(this.db, orderId), wait, waitMinutes: wait.minutes };
  }

  /**
   * The incident on this run with its conversation, and the wait at the door
   * if one was started. Both null on a run where nothing went wrong.
   *
   * `waitMinutes` is how long a wait is: the one running, or — before any —
   * the one the back office has set, so the screen can say what it will ask.
   */
  async incident(courierId: string, orderId: string) {
    await this.ownedRun(courierId, orderId);
    const [issue, wait, setting] = await Promise.all([
      readCourierIssue(this.db, orderId),
      readAbsentWait(this.db, orderId),
      this.settings.customerAbsentWaitMin(),
    ]);
    return { issue, wait, waitMinutes: wait?.minutes ?? setting };
  }

  /**
   * The courier adds to the incident they reported — an answer to the back
   * office's question, or what has changed since. It becomes the platform's
   * turn. Refused once the incident is closed.
   */
  async replyToIssue(courierId: string, userId: string, orderId: string, input: CourierIssueMessageInput) {
    await this.ownedRun(courierId, orderId);
    await postCourierIssueMessage(this.db, { orderId, author: 'courier', authorId: userId, body: input.body });
    return this.incident(courierId, orderId);
  }

  /**
   * The courier flags a problem — nobody at the door, a wrong address, a shop
   * that is not ready.
   *
   * Changes nothing else, deliberately: the run stays open, because a courier
   * standing outside a locked building still has someone's dinner and the order
   * is not resolved until it is somewhere. Port of the mock's
   * `reportCourierIssue`, with the status field the mock's `CourierIssue`
   * never had — nothing there could ever close one.
   *
   * One report per order: reopening would overwrite what the courier first
   * said, which is the part an administrator is reading.
   */
  async reportIssue(courierId: string, orderId: string, input: ReportCourierIssueInput) {
    const run = await this.ownedRun(courierId, orderId);
    if (run.deliveredAt) throw new ConflictException(both('Cette course est déjà terminée', 'This run is already complete'));

    // One report per order: reopening would overwrite what the courier first
    // said, which is the part an administrator is reading. The unique violation
    // is what says so.
    const { data, error } = await this.db
      .from('courier_issues')
      .insert({ order_id: orderId, reason: input.reason, message: input.message, status: 'open' })
      .select('*')
      .maybeSingle();
    if (error) {
      if (error.code === UNIQUE_VIOLATION) throw new ConflictException(both(
        'Un problème est déjà signalé sur cette course',
        'An issue is already open on this run'
      ));
      throw unexpectedDbError(error);
    }

    this.logger.warn(`Courier ${courierId} reported "${input.reason}" on order ${orderId}`);
    return camelize(data);
  }

  /**
   * A GPS ping while carrying an order.
   *
   * Append-only rather than an upsert-in-place: the write volume is one row
   * every few seconds per active run, and keeping the trail makes a disputed
   * delivery answerable ("the courier was two streets away at 19:04") in a way
   * a single overwritten position never could.
   *
   * Only accepted while the run is actually in flight — a courier's app that
   * keeps pinging after delivery, or before pickup, is reporting a position
   * nobody is waiting on.
   */
  async recordLocation(courierId: string, orderId: string, input: LocationPingInput) {
    const run = await this.ownedRun(courierId, orderId);
    if (run.deliveredAt) throw new ConflictException(both('Cette course est déjà terminée', 'This run is already complete'));

    // The ping and the heartbeat it implies, together — a courier mid-run is
    // plainly on shift, and requiring a separate keep-alive would age them out
    // of the roster while they are literally driving.
    const recordedAt = await unwrapRpc<string>(
      this.db.rpc('courier_record_location', {
        p_courier_id: courierId,
        p_order_id: orderId,
        p_lat: input.lat,
        p_lng: input.lng,
        p_heading: input.heading,
      })
    );

    return { recordedAt };
  }
}

/** `delivery_mark_picked_up` / `delivery_complete` raise this when the order moved under the courier. */
const STATUS_MOVED = 'SGB04';
/** `delivery_customer_absent`: the order is not picked up yet, or already delivered. */
const NOT_AT_THE_DOOR = 'SGB06';
/** `delivery_customer_absent`: this courier does not carry this order. */
const NOT_THIS_COURIERS = 'SGB05';
/** `delivery_release` raises this when the run is no longer this courier's to hand back. */
const NOT_RELEASABLE = 'SGB12';
/** Postgres's own code for "unique violation". */
const UNIQUE_VIOLATION = '23505';

/**
 * ⚠️ Never let `error.message` reach the client: PostgREST echoes constraint
 * names, columns and sometimes offending values. The detail goes to the log.
 */
function unexpectedDbError(error: PostgrestError): Error {
  console.error('[postgrest]', error.code, error.message, error.details ?? '', error.hint ?? '');
  return new InternalServerErrorException(both('La requête à la base de données a échoué', 'Database request failed'));
}
