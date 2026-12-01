import { ConflictException, Inject, Injectable, InternalServerErrorException, Logger, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { PostgrestError } from '@supabase/supabase-js';

import { both } from '../common/i18n/bilingual.js';
import type { Env } from '../config/env.js';
import type { Db } from '../db/client.js';
import { DB } from '../db/db.module.js';
import { one } from '../db/embed.js';
import { unwrap, unwrapRpc } from '../db/unwrap.js';
import { GeoService, type LatLng } from '../geo/geo.service.js';
import { MailService } from '../mail/mail.service.js';
import { orderReference } from '../notifications/messages.js';
import { NotifyService } from '../notifications/notify.service.js';
import { STATUS_MOVED_MEANWHILE } from '../orders/order-status.js';
import type { RequestHandoverInput } from './dto/courier.dto.js';
import { distanceDonePay } from './handover-pay.js';

/** `delivery_request_handover`: no such run for this courier. */
const NO_SUCH_RUN = 'SGB05';
/** `delivery_request_handover`: the order is not in the courier's hands — not picked up yet, or delivered. */
const NOT_CARRIED = 'SGB06';
/** `delivery_request_handover`: the courier has already said so. */
const ALREADY_ASKED = 'SGB18';
/** `admin_delivery_handover`: the order is no longer on the road. */
const STATUS_MOVED = 'SGB04';

/** The reasons, as the team reads them in its alert. */
const REASON_FR: Record<string, string> = { breakdown: 'panne ou crevaison', accident: 'accident', other: 'autre raison' };

/** What a courier still holds for another to collect. */
export interface HeldOrder {
  orderId: string;
  vendorName: string;
  /** When the back office sent another courier. */
  since: string;
  /** The courier who accepted the hand-over, once one has. */
  takenBy: { fullName: string; phone: string | null } | null;
}

/**
 * A courier who breaks down with the order (migration 0088).
 *
 * Before the pickup a run is handed back and dispatch offers it onward
 * (`DeliveryService.release`). After it the goods are in the courier's hands,
 * and until this the only way out was the back office cancelling the order.
 * Groceries are not a hot meal: another courier can come and take them.
 *
 * Two acts, by two people. The courier says they cannot go on (`request`) —
 * nothing moves, the team is told at once. The back office sends another
 * courier (`sendAnotherCourier`): the first run ends, paid for the distance
 * done, and the order goes back to dispatch with the place the goods are as
 * its pickup. Everything after that is the ordinary run of an ordinary offer.
 */
@Injectable()
export class HandoverService {
  private readonly logger = new Logger(HandoverService.name);

  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly geo: GeoService,
    private readonly notify: NotifyService,
    private readonly mail: MailService,
    private readonly config: ConfigService<Env, true>
  ) {}

  /**
   * The courier carrying the order says they cannot deliver it.
   *
   * The run stays theirs — a puncture mended in ten minutes is still their
   * delivery — and a person decides what happens next. That person is told
   * now, not when the delivery has become late enough for the timer to say so.
   */
  async request(courierId: string, orderId: string, input: RequestHandoverInput): Promise<{ requestedAt: string }> {
    const located = input.lat !== undefined && input.lng !== undefined;
    const result = await unwrapRpc<{ requestedAt: string; lat: number | null; lng: number | null }>(
      this.db.rpc('delivery_request_handover', {
        p_order_id: orderId,
        p_courier_id: courierId,
        p_reason: input.reason,
        p_note: (input.note ?? null) as string,
        ...(located ? { p_lat: input.lat, p_lng: input.lng } : {}),
      }),
      (error) => {
        if (error.code === NO_SUCH_RUN) throw new NotFoundException(both('Course introuvable', 'Run not found'));
        if (error.code === NOT_CARRIED) {
          throw new ConflictException(
            both(
              'Vous n’avez pas cette commande en main. Avant le ramassage, rendez simplement la course.',
              'You are not carrying this order. Before the pickup, simply hand the run back.'
            )
          );
        }
        if (error.code === ALREADY_ASKED) {
          throw new ConflictException(
            both('Vous l’avez déjà signalé. L’équipe Sougouba s’en occupe.', 'You have already reported it. The Sougouba team is on it.')
          );
        }
        throw unexpectedDbError(error);
      }
    );

    this.logger.warn(`Courier ${courierId} cannot go on with order ${orderId}: ${input.reason}`);
    await this.alertStaff(orderId, courierId, input, result);
    return { requestedAt: result.requestedAt };
  }

  /**
   * The back office sends another courier.
   *
   * With or without the courier having asked in the app: one who phones in is
   * helped the same way. What it needs is where the goods are — the freshest of
   * what the courier's phone last reported and what it sent with its request.
   * Without either there is no place to send anyone, and it is refused.
   *
   * The two figures are worked out here, on the road as the order's own were:
   * the kilometres done from the shop, which the first courier is paid for
   * (`distanceDonePay`), and the road left to the customer, which the next
   * courier is offered and paid on.
   */
  async sendAnotherCourier(adminId: string, orderId: string) {
    const run = await unwrap<Record<string, any> | null>(
      this.db
        .from('order_deliveries')
        .select(
          `courierId:courier_id, pickedUpAt:picked_up_at, deliveredAt:delivered_at, distanceKm:distance_km,
           earningsCad:earnings_cad, pickupPayCad:pickup_pay_cad,
           requestedAt:handover_requested_at, requestLat:handover_lat, requestLng:handover_lng,
           orders!inner(status, dropoffLat:delivery_address_lat, dropoffLng:delivery_address_lng,
             vendors!inner(shopLat:address_lat, shopLng:address_lng))`
        )
        .eq('order_id', orderId)
        .maybeSingle()
    );
    const order = one<any>(run?.orders);
    const vendor = one<any>(order?.vendors);
    if (!run || !order || !vendor) throw new NotFoundException(both('Aucun livreur n’a cette commande', 'No courier has this order'));
    if (order.status !== 'out_for_delivery' || !run.pickedUpAt || run.deliveredAt) {
      throw new ConflictException(
        both(
          'Cette commande n’est pas en cours de livraison : il n’y a pas de relais à organiser.',
          'This order is not out for delivery: there is no hand-over to arrange.'
        )
      );
    }

    const position = await this.whereTheGoodsAre(orderId, run);
    if (!position) {
      throw new ConflictException(
        both(
          'La position du livreur est inconnue : impossible d’envoyer quelqu’un. Appelez-le ; si la commande ne peut pas être reprise, annulez-la.',
          'The courier’s position is unknown: nobody can be sent. Call them; if the order cannot be taken over, cancel it.'
        )
      );
    }

    const shop = { lat: Number(vendor.shopLat), lng: Number(vendor.shopLng) };
    const customer = { lat: Number(order.dropoffLat), lng: Number(order.dropoffLng) };
    const [done, left] = await Promise.all([this.geo.routeBetween(shop, position), this.geo.routeBetween(position, customer)]);
    const pay = distanceDonePay(
      { earningsCad: Number(run.earningsCad), pickupPayCad: Number(run.pickupPayCad ?? 0), distanceKm: Number(run.distanceKm) },
      done.distanceKm
    );

    await unwrapRpc<Record<string, unknown>>(
      this.db.rpc('admin_delivery_handover', {
        p_admin_id: adminId,
        p_order_id: orderId,
        p_lat: position.lat,
        p_lng: position.lng,
        p_distance_km: left.distanceKm,
        p_duration_min: left.durationMin,
        p_done_km: pay.doneKm,
        p_pay_cad: pay.payCad,
      }),
      (error) => {
        if (error.code === STATUS_MOVED) throw new ConflictException(STATUS_MOVED_MEANWHILE);
        throw unexpectedDbError(error);
      }
    );

    this.logger.warn(
      `Order ${orderId} handed over by admin ${adminId}: courier ${run.courierId} paid ${pay.payCad} CAD for ${pay.doneKm} km done, ` +
        `${left.distanceKm} km left from (${position.lat}, ${position.lng})`
    );
    await this.notify.handoverDecided(orderId, run.courierId);
    return { courierId: run.courierId as string, payCad: pay.payCad, doneKm: pay.doneKm, leftKm: left.distanceKm };
  }

  /**
   * The order this courier still holds for another to collect, if there is
   * one — and who is coming, once somebody accepted. What their app shows
   * where their run used to be: the run is no longer theirs, the bag still is.
   */
  async heldBy(courierId: string): Promise<HeldOrder | null> {
    const { data, error } = await this.db
      .from('orders')
      .select('id, since:handover_at, vendors(name), delivery:order_deliveries(pickedUpAt:picked_up_at, courier:couriers(fullName:full_name, phone))')
      .eq('handover_courier_id', courierId)
      .eq('status', 'ready')
      .not('handover_at', 'is', null)
      .order('handover_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    // Against a database the migration has not reached there is nothing to hold.
    if (error || !data) return null;
    const row = data as Record<string, any>;
    const taker = one<any>(one<any>(row.delivery)?.courier);
    return {
      orderId: row.id,
      vendorName: one<any>(row.vendors)?.name ?? 'Sougouba',
      since: row.since,
      takenBy: taker ? { fullName: taker.fullName, phone: taker.phone ?? null } : null,
    };
  }

  /**
   * Where the goods are: the phone's last position on this run, unless what it
   * sent with its request is more recent — a phone that stopped reporting
   * after the crash still said where it was when the courier asked for help.
   */
  private async whereTheGoodsAre(orderId: string, run: Record<string, any>): Promise<LatLng | null> {
    const { data } = await this.db
      .from('courier_locations')
      .select('lat, lng, recordedAt:recorded_at')
      .eq('order_id', orderId)
      .eq('courier_id', run.courierId)
      .order('recorded_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    const ping = data as { lat: number; lng: number; recordedAt: string } | null;
    const asked = run.requestLat != null && run.requestLng != null ? { lat: Number(run.requestLat), lng: Number(run.requestLng) } : null;
    if (ping && (!asked || !run.requestedAt || Date.parse(ping.recordedAt) >= Date.parse(run.requestedAt))) {
      return { lat: Number(ping.lat), lng: Number(ping.lng) };
    }
    return asked ?? (ping ? { lat: Number(ping.lat), lng: Number(ping.lng) } : null);
  }

  /**
   * One email to whoever watches operations, in French like the other alerts
   * to the team. With no address configured nothing is sent — the back
   * office's list of late deliveries is then the only place it shows. Never
   * throws: the courier's request is recorded whether or not the mail leaves.
   */
  private async alertStaff(
    orderId: string,
    courierId: string,
    input: RequestHandoverInput,
    where: { lat: number | null; lng: number | null }
  ): Promise<void> {
    const to = this.config.get('STAFF_ALERT_EMAIL', { infer: true }) || this.config.get('SUPPORT_EMAIL', { infer: true });
    if (!to) return;
    try {
      const [courier, order] = await Promise.all([
        unwrap<{ fullName: string; phone: string | null } | null>(
          this.db.from('couriers').select('fullName:full_name, phone').eq('id', courierId).maybeSingle()
        ),
        unwrap<Record<string, any> | null>(
          this.db.from('orders').select('customerName:customer_name, vendors(name)').eq('id', orderId).maybeSingle()
        ),
      ]);
      const ref = orderReference(orderId);
      const reason = REASON_FR[input.reason] ?? input.reason;
      const lines = [
        `Le livreur ${courier?.fullName ?? '—'} a la commande ${ref} (${one<any>(order?.vendors)?.name ?? 'Sougouba'}) et ne peut plus la livrer : ${reason}.`,
        input.note ? `Ce qu’il a écrit : ${input.note}` : null,
        courier?.phone ? `Son téléphone : ${courier.phone}` : null,
        where.lat != null && where.lng != null ? `Sa position : https://www.google.com/maps?q=${where.lat},${where.lng}` : 'Sa position est inconnue.',
        '',
        'Ouvrez la commande dans le back-office : « Envoyer un autre livreur » la remet en recherche, à récupérer là où il se trouve. Il est payé pour la distance parcourue.',
        'Si personne ne peut la reprendre, annulez-la : le client est remboursé et la boutique garde sa vente.',
      ].filter((line): line is string => line !== null);
      await this.mail.send({ to, subject: `Commande ${ref} : le livreur ne peut plus livrer (${reason})`, text: lines.join('\n') });
    } catch (error) {
      this.logger.error(`Hand-over request on order ${orderId} recorded, but the team was not emailed: ${String(error)}`);
    }
  }
}

/**
 * ⚠️ Never let `error.message` reach the client: PostgREST echoes constraint
 * names, columns and sometimes offending values. The detail goes to the log.
 */
function unexpectedDbError(error: PostgrestError): Error {
  console.error('[postgrest]', error.code, error.message, error.details ?? '', error.hint ?? '');
  return new InternalServerErrorException(both('La requête à la base de données a échoué', 'Database request failed'));
}
