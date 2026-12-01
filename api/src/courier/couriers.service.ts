import { randomUUID } from 'node:crypto';

import { BadRequestException, ConflictException, HttpException, HttpStatus, Inject, Injectable, InternalServerErrorException, Logger, NotFoundException } from '@nestjs/common';
import type { PostgrestError } from '@supabase/supabase-js';

import { REGISTRATION_DOCUMENT_TYPES } from '../catalog/dto/vendor.dto.js';
import { assertMediaPath, COURIER_DOCUMENTS_BUCKET, removeReplaced } from '../catalog/media-paths.js';
import type { Db } from '../db/client.js';
import { camelize, snakeize } from '../db/case.js';
import { DB } from '../db/db.module.js';
import { unwrap, unwrapRpc } from '../db/unwrap.js';
import { hydrateOrders } from '../orders/order-view.js';
import { GeoService } from '../geo/geo.service.js';
import { AVATARS_BUCKET } from '../me/me.service.js';
import type {
  ApplyCourierInput,
  CourierDocumentUploadInput,
  SetShiftInput,
  UpdateCourierInput,
} from './dto/courier.dto.js';
import { insuranceDaysLeft, insuranceStanding, isInsuranceExpired } from './insurance.js';
import { both } from '../common/i18n/bilingual.js';

/** Postgres's own code for "unique violation". */
const UNIQUE_VIOLATION = '23505';

/**
 * PostgREST reports the constraint in `message`/`details` rather than in a
 * `constraint_name` field the way postgres.js did.
 */
function isUniqueViolation(error: PostgrestError | null, constraint: string): boolean {
  if (!error || error.code !== UNIQUE_VIOLATION) return false;
  return `${error.message} ${error.details ?? ''}`.includes(constraint);
}

/**
 * The document arguments of `courier_apply` — named only when a document was
 * attached. An application without any (an older build of the app) then makes
 * exactly the call it always made, which a database migration `0063` has not
 * reached yet still answers.
 */
function documentArgs(input: ApplyCourierInput) {
  if (!input.idDocumentPath && !input.licenceDocumentPath && !input.insuranceDocumentPath) return {};
  return {
    p_id_document_path: input.idDocumentPath,
    p_licence_document_path: input.licenceDocumentPath,
    p_insurance_document_path: input.insuranceDocumentPath,
  };
}

@Injectable()
export class CouriersService {
  private readonly logger = new Logger(CouriersService.name);

  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly geo: GeoService
  ) {}

  /**
   * Somewhere to upload one of the file's documents, before the file exists.
   *
   * The same arrangement as a shop's (`VendorsService.createDocumentUpload`):
   * the courier's id does not exist until `apply` commits, so documents go
   * under the *account's* id — `applications/<userId>/<kind>-<uuid>.<ext>` —
   * the API picks the whole path, and the one-shot signed upload URL it hands
   * back is the only way a file gets into this bucket. Nothing a courier holds
   * can overwrite or delete a document after an administrator has read it.
   *
   * `courier_apply` then refuses any path outside this account's folder or
   * with no object behind it, in the same transaction as the insert.
   *
   * ⚠️ A courier who uploads and never submits leaves files behind. Bounded by
   * the rate limiter, but nothing purges them yet.
   */
  async createDocumentUpload(userId: string, input: CourierDocumentUploadInput) {
    // Before the file exists, or while an administrator is waiting for it to
    // be corrected — the two moments a courier has something to attach. Not
    // while it is being read, and not once it has been decided.
    const existing = await unwrap<{ id: string; status: string } | null>(
      this.db.from('couriers').select('id, status').eq('user_id', userId).maybeSingle()
    );
    if (existing && existing.status !== 'changes_requested') {
      throw new ConflictException(both('Ce compte a déjà un dossier livreur', 'This account already has a courier file'));
    }

    const ext = REGISTRATION_DOCUMENT_TYPES[input.contentType];
    const path = `applications/${userId}/${input.kind}-${randomUUID()}.${ext}`;
    const { data, error } = await this.db.storage.from(COURIER_DOCUMENTS_BUCKET).createSignedUploadUrl(path);
    if (error || !data) throw new InternalServerErrorException(both('Impossible de préparer l’envoi du fichier', 'Could not prepare the upload'));
    return { path, uploadUrl: data.signedUrl, contentType: input.contentType };
  }

  /**
   * A courier registers.
   *
   * Created `pending` and offered nothing until an administrator clears the
   * file — same gate the CDC puts in front of a shop, and for the same reason:
   * this person will be handed a stranger's dinner and their home address.
   *
   * `rating` and `deliveryCount` start at zero rather than at a flattering
   * default, matching the merchant rule.
   */
  async apply(userId: string, input: ApplyCourierInput) {
    const existing = await unwrap<{ id: string } | null>(
      this.db.from('couriers').select('id').eq('user_id', userId).maybeSingle()
    );
    if (existing) throw new ConflictException(both('Ce compte a déjà un dossier livreur', 'This account already has a courier file'));
    // Refused before anything is written: a portrait that is not this
    // account's own upload must not cost them a file that then exists without it.
    if (input.photoUrl) assertMediaPath(input.photoUrl, AVATARS_BUCKET, userId, 'photoUrl');

    // The base is the courier's declared home area — the origin a dispatch
    // offer is ranked from until they go on shift and send a real position.
    const { lat, lng } = await this.geo.coordinatesFor(input.postalCode, input.city);

    // Courier row, insurance if motorised, and the profile pointer, together.
    // A courier file with no insurance row is one a reviewer would reject for
    // paperwork the applicant actually submitted.
    const courierId = await unwrapRpc<string>(
      this.db.rpc('courier_apply', {
        p_user_id: userId,
        p_full_name: input.fullName,
        p_phone: input.phone,
        p_vehicle: input.vehicle,
        p_plate: (input.plate ?? null) as string,
        p_licence_number: (input.licenceNumber ?? null) as string,
        p_city: input.city,
        p_postal_code: input.postalCode,
        p_base_lat: lat,
        p_base_lng: lng,
        p_insurer_name: input.insurerName,
        p_policy_number: input.insurancePolicy,
        p_insurance_expiry: input.insuranceExpiry,
        ...documentArgs(input),
      }),
      (error) => {
        // The pre-check above is a friendly fast path, not the guarantee — two
        // taps a moment apart both pass it. `couriers_user_id_unique` is what
        // holds the rule.
        if (isUniqueViolation(error, 'couriers_user_id_unique')) {
          throw new ConflictException(both('Ce compte a déjà un dossier livreur', 'This account already has a courier file'));
        }
        // `courier_apply`'s own check: a document path outside this account's
        // folder, or with nothing uploaded behind it.
        if (error.code === '22023' && error.message.startsWith('document_not_found:')) {
          throw new BadRequestException(both(
            'Un document joint est introuvable — ajoutez-le de nouveau',
            'An attached document could not be found — add it again'
          ));
        }
        throw unexpectedDbError(error);
      }
    );

    if (input.photoUrl) await this.setPhoto(userId, courierId, input.photoUrl);
    return this.byId(courierId);
  }

  /**
   * The courier's portrait, in the two places it is read from: the courier
   * file, which is what a shopper is shown on the tracking screen, and the
   * account, which is what the back office and the courier's own app show.
   * One photo — so the face an administrator approved is the face a customer
   * opens the door to.
   *
   * Outside `courier_apply`'s transaction, deliberately: the file is complete
   * without it, and a portrait is the one part a courier can add afterwards.
   */
  private async setPhoto(userId: string, courierId: string, path: string | null) {
    await unwrap(this.db.from('couriers').update({ photo_url: path }).eq('id', courierId));
    await unwrap(
      this.db.from('profiles').update({ avatar_url: path, updated_at: new Date().toISOString() }).eq('id', userId)
    );
  }

  /**
   * The file as its applicant sent it, with where it stands and what an
   * administrator said — what the app shows a courier who is waiting, was
   * asked to correct something, or was refused, and what it fills the form
   * back in with for a correction.
   *
   * `documents` says which papers are on the file, never where: a path into a
   * private bucket is of no use to the device, and a courier who is asked for
   * a sharper licence photo needs to know only that the ID need not be sent
   * again.
   */
  async application(userId: string) {
    const courier = await unwrap<{
      id: string;
      status: string;
      statusReason: string | null;
      fullName: string;
      phone: string;
      city: string;
      postalCode: string | null;
      vehicle: string;
      plate: string | null;
      licenceNumber: string | null;
      /** A path in the public avatars bucket — the form shows it back in a correction. */
      photoUrl: string | null;
    } | null>(
      this.db
        .from('couriers')
        .select(
          'id, status, statusReason:status_reason, fullName:full_name, phone, city, postalCode:postal_code, vehicle, plate, licenceNumber:licence_number, photoUrl:photo_url'
        )
        .eq('user_id', userId)
        .maybeSingle()
    );
    if (!courier) throw new NotFoundException(both('Ce compte n’a pas de dossier livreur', 'This account has no courier file'));

    const [insurance, documents] = await Promise.all([
      unwrap<{ insurerName: string; policyNumber: string; expiry: string } | null>(
        this.db
          .from('courier_insurance')
          .select('insurerName:insurer_name, policyNumber:policy_number, expiry')
          .eq('courier_id', courier.id)
          .maybeSingle()
      ),
      unwrap<{
        id_document_path: string | null;
        licence_document_path: string | null;
        insurance_document_path: string | null;
      } | null>(this.db.from('courier_documents').select('*').eq('courier_id', courier.id).maybeSingle()),
    ]);

    const { id: _id, ...file } = courier;
    return {
      ...file,
      insurance,
      documents: {
        id: Boolean(documents?.id_document_path),
        licence: Boolean(documents?.licence_document_path),
        insurance: Boolean(documents?.insurance_document_path),
      },
    };
  }

  /**
   * A courier sends back the file an administrator asked them to correct.
   *
   * The whole application again, through the same schema as the first time —
   * a correction is not a smaller thing to get right than a registration. What
   * differs is in `courier_reapply`: only a file waiting for corrections takes
   * it, a document that is not sent again is kept, and the file returns to the
   * queue as `pending` with the administrator's message still on it.
   *
   * The documents a correction replaced are removed afterwards, outside the
   * transaction: Storage will not delete from SQL, and a blurred licence left
   * behind is a lesser problem than a correction that fails for it.
   */
  async reapply(userId: string, input: ApplyCourierInput) {
    if (input.photoUrl) assertMediaPath(input.photoUrl, AVATARS_BUCKET, userId, 'photoUrl');
    const { lat, lng } = await this.geo.coordinatesFor(input.postalCode, input.city);

    const result = await unwrapRpc<{ id: string; replaced: string[] }>(
      this.db.rpc('courier_reapply', {
        p_user_id: userId,
        p_full_name: input.fullName,
        p_phone: input.phone,
        p_vehicle: input.vehicle,
        p_plate: (input.plate ?? null) as string,
        p_licence_number: (input.licenceNumber ?? null) as string,
        p_city: input.city,
        p_postal_code: input.postalCode,
        p_base_lat: lat,
        p_base_lng: lng,
        p_insurer_name: input.insurerName,
        p_policy_number: input.insurancePolicy,
        p_insurance_expiry: input.insuranceExpiry,
        p_id_document_path: input.idDocumentPath,
        p_licence_document_path: input.licenceDocumentPath,
        p_insurance_document_path: input.insuranceDocumentPath,
      }),
      (error) => {
        if (error.code === 'SGB05') throw new NotFoundException(both('Ce compte n’a pas de dossier livreur', 'This account has no courier file'));
        // Sent twice, or sent after an administrator closed the file meanwhile.
        if (error.code === 'SGB06') throw new ConflictException(both(
          'Ce dossier n’attend pas de correction',
          'This file is not waiting for a correction'
        ));
        if (error.code === '22023' && error.message.startsWith('document_not_found:')) {
          throw new BadRequestException(both(
            'Un document joint est introuvable — ajoutez-le de nouveau',
            'An attached document could not be found — add it again'
          ));
        }
        throw unexpectedDbError(error);
      }
    );

    await removeReplaced(this.db, COURIER_DOCUMENTS_BUCKET, result.replaced, this.logger);
    // Only when a new portrait was sent: the one on the file stays otherwise.
    if (input.photoUrl) await this.setPhoto(userId, result.id, input.photoUrl);
    return this.byId(result.id);
  }

  /** The courier's own file, at any status — how a pending applicant watches their queue position. */
  async mine(userId: string) {
    const row = await unwrap<{ id: string } | null>(
      this.db.from('couriers').select('id').eq('user_id', userId).maybeSingle()
    );
    if (!row) throw new NotFoundException(both('Ce compte n’a pas de dossier livreur', 'This account has no courier file'));
    return this.byId(row.id);
  }

  private async byId(courierId: string) {
    const courier = await unwrap<Record<string, unknown> | null>(
      this.db.from('couriers').select('*').eq('id', courierId).maybeSingle()
    );
    if (!courier) throw new NotFoundException(both('Livreur introuvable', 'Courier not found'));

    // The policy as the file states it — not what the reminders noted beside it.
    const insurance = await unwrap<{ courierId: string; insurerName: string; policyNumber: string; expiry: string } | null>(
      this.db
        .from('courier_insurance')
        .select('courierId:courier_id, insurerName:insurer_name, policyNumber:policy_number, expiry')
        .eq('courier_id', courierId)
        .maybeSingle()
    );

    return {
      ...camelize<Record<string, unknown>>(courier),
      rating: Number(courier.rating),
      insurance,
      // Where the insurance stands today — `none` for a bike — and the days of
      // cover left, so the app can say « expire dans 12 jours » and why a
      // shift was refused without working out a month's end itself.
      insuranceStanding: insuranceStanding(String(courier.vehicle), insurance?.expiry),
      insuranceDaysLeft: courier.vehicle === 'bike' ? null : insuranceDaysLeft(insurance?.expiry),
    };
  }

  /** The id behind the token, and the ownership check every courier route reuses. */
  async courierIdFor(userId: string): Promise<string> {
    const row = await unwrap<{ id: string } | null>(
      this.db.from('couriers').select('id').eq('user_id', userId).maybeSingle()
    );
    if (!row) throw new NotFoundException(both('Ce compte n’a pas de dossier livreur', 'This account has no courier file'));
    return row.id;
  }

  async update(userId: string, patch: UpdateCourierInput) {
    const courierId = await this.courierIdFor(userId);
    const { photoUrl, ...rest } = patch;

    // The portrait is a reference, like a shop's cover: it used to be saved as
    // whatever string arrived, so a courier could point their face at any
    // file — or any address. It must be this account's own upload now
    // (`POST /me/avatar-upload`), and `''` removes it.
    const photo = photoUrl === undefined ? undefined : assertMediaPath(photoUrl, AVATARS_BUCKET, userId, 'photoUrl') || null;

    if (Object.keys(rest).length > 0) {
      // Cast: `snakeize` returns an open record, and the generated Update type
      // is a closed set of columns. The patch is already validated by
      // `UpdateCourierInput`, which is the narrower guarantee of the two.
      await unwrap(this.db.from('couriers').update(snakeize(rest) as never).eq('id', courierId));
    }
    if (photo !== undefined) await this.setPhoto(userId, courierId, photo);
    return this.byId(courierId);
  }

  /**
   * Going on or off shift.
   *
   * Going online writes the courier's current position over their base, because
   * that is what the dispatcher ranks from — a courier standing downtown should
   * be offered downtown runs, not runs near where they registered.
   *
   * Only an **approved** courier can go online. A pending or suspended file
   * flipping the switch would put someone the platform has not cleared into the
   * dispatch pool.
   */
  async setShift(userId: string, input: SetShiftInput) {
    const courierId = await this.courierIdFor(userId);
    const courier = await unwrap<{ status: string; vehicle: string }>(
      this.db.from('couriers').select('status, vehicle').eq('id', courierId).single()
    );

    if (input.isOnline && courier.status !== 'approved') {
      throw new ConflictException(
        courier.status === 'pending'
          ? both('Votre dossier est encore en cours de validation', 'Your file is still being reviewed')
          : both('Votre compte livreur est suspendu', 'Your courier account is suspended')
      );
    }

    // No shift on a motor vehicle whose insurance has run out — the one part
    // of an approved file that goes stale by itself. The courier renews it
    // from their profile (a change request, migration 0084); a bike has none
    // to show. A motor vehicle with no policy on file at all is refused the
    // same way: that is a file to complete, not one to send onto the road.
    if (input.isOnline && courier.vehicle !== 'bike') {
      const insurance = await unwrap<{ expiry: string } | null>(
        this.db.from('courier_insurance').select('expiry').eq('courier_id', courierId).maybeSingle()
      );
      if (isInsuranceExpired(insurance?.expiry)) {
        throw new ConflictException(both(
          'Votre assurance est échue. Envoyez la nouvelle depuis votre profil pour vous remettre en service.',
          'Your insurance has expired. Send the new one from your profile to go back on shift.'
        ));
      }
    }

    // No shift without somewhere to be paid, while that is required: a courier
    // who delivers with no payout account is owed money that cannot be sent.
    // Its own status, so the app can tell this refusal from the others and
    // open Stripe's form rather than show a sentence.
    if (input.isOnline && (await this.payoutAccountMissing(courierId))) {
      throw new HttpException(both(
        'Configurez vos versements avant de vous mettre en service',
        'Set up your payouts before going on shift'
      ), HttpStatus.PRECONDITION_REQUIRED);
    }

    await unwrap(
      this.db
        .from('couriers')
        .update({
          is_online: input.isOnline,
          last_seen_at: new Date().toISOString(),
          ...(input.isOnline && input.lat !== undefined && input.lng !== undefined
            ? { base_lat: input.lat, base_lng: input.lng }
            : {}),
        })
        .eq('id', courierId)
    );

    return this.byId(courierId);
  }

  /**
   * Whether a payout account is required and this courier has none that
   * Stripe will pay into.
   *
   * Read from what `ConnectService.courierStatus` last wrote down — this
   * module has no way to ask Stripe. The courier's app reads that status on
   * its first-steps card and again when refused here, so what is written is
   * fresh by the time it matters. `*`, so a database that migration `0067` has
   * not reached simply has no such rule.
   */
  private async payoutAccountMissing(courierId: string): Promise<boolean> {
    const settings = await unwrap<Record<string, unknown> | null>(
      this.db.from('platform_settings').select('*').eq('id', 1).maybeSingle()
    );
    if (settings?.payout_account_required !== true) return false;
    const payout = await unwrap<{ status: string } | null>(
      this.db.from('courier_payouts').select('status').eq('courier_id', courierId).maybeSingle()
    );
    return payout?.status !== 'active';
  }

  /**
   * Keep-alive. Separate from a location ping because a courier waiting for
   * work is not carrying an order and has no `courier_locations` row to write —
   * without this, an idle courier would age out of the roster in two minutes
   * and stop being offered anything.
   */
  async heartbeat(userId: string, position?: { lat: number; lng: number }) {
    const courierId = await this.courierIdFor(userId);
    await unwrap(
      this.db
        .from('couriers')
        .update({
          last_seen_at: new Date().toISOString(),
          ...(position ? { base_lat: position.lat, base_lng: position.lng } : {}),
        })
        .eq('id', courierId)
    );
    return { ok: true as const };
  }

  /**
   * A courier's finished runs, newest first — the SQL port of the client-side
   * reduce in `lib/courierAnalytics.ts`'s `summariseRuns`.
   *
   * Every figure comes from `order_deliveries.earnings_cad`, **frozen when the
   * run completed**, never re-derived from today's rates. Re-deriving would
   * silently rewrite a courier's history the day a rate changes, which is the
   * one thing an earnings screen must never do.
   */
  async earnings(userId: string, days: number) {
    const courierId = await this.courierIdFor(userId);
    const since = new Date();
    since.setHours(0, 0, 0, 0);
    since.setDate(since.getDate() - (days - 1));

    // One call. The day buckets are grouped in Montreal time, which is the
    // part that cannot move client-side: a run delivered at 20:00 Montreal is
    // 00:00 UTC the next day, and bucketing in UTC would shift a courier's
    // whole evening onto tomorrow's bar. See `courier_earnings`.
    const totals = await unwrap<{
      earningsCad: number;
      tipsCad: number;
      distanceKm: number;
      runCount: number;
      buckets: { date: string; earningsCad: number; distanceKm: number; runCount: number }[];
    }>(this.db.rpc('courier_earnings', { p_courier_id: courierId, p_since: since.toISOString() }));

    const runCount = totals.runCount ?? 0;
    const earningsCad = totals.earningsCad ?? 0;

    return {
      days,
      earningsCad,
      tipsCad: totals.tipsCad ?? 0,
      distanceKm: totals.distanceKm ?? 0,
      runCount,
      avgPerRunCad: runCount > 0 ? Math.round((earningsCad / runCount) * 100) / 100 : 0,
      // Empty days are filled in by the client, which knows the window it asked
      // for. Emitting them here would mean generating a date series in SQL to
      // ship rows that are all zero.
      buckets: totals.buckets ?? [],
    };
  }

  /**
   * Everything this courier has carried, newest first — as whole orders, in the
   * shape every other order endpoint answers with (`orders/order-view.ts`), PIN
   * withheld. This used to be a hand-picked join keyed `orderId` with the run's
   * money at the top level; the app reads `order.id` and `order.delivery`, so
   * history listed nothing and earnings summed to zero.
   */
  async runs(userId: string, query: { limit: number; offset: number; paged?: boolean; deliveredOnly?: boolean }) {
    const { limit, offset } = query;
    const courierId = await this.courierIdFor(userId);
    let q = this.db.from('order_deliveries').select('order_id', { count: 'exact' }).eq('courier_id', courierId);
    if (query.deliveredOnly) q = q.not('delivered_at', 'is', null);
    const { data, count, error } = await q
      .order('accepted_at', { ascending: false })
      // Two runs accepted in the same instant would otherwise swap between
      // requests, and a page boundary would repeat one and drop the other.
      .order('order_id', { ascending: false })
      .range(offset, offset + limit - 1);
    if (error) throw new InternalServerErrorException(both('La requête à la base de données a échoué', 'Database request failed'));
    const runs = data ?? [];

    let items: Awaited<ReturnType<typeof hydrateOrders>> = [];
    if (runs.length > 0) {
      const ids = runs.map((r) => r.order_id);
      const rows = await unwrap<Record<string, unknown>[]>(this.db.from('orders').select('*').in('id', ids));
      const byId = new Map((await hydrateOrders(this.db, rows, { revealPin: false, courierCard: false })).map((o) => [o.id, o]));
      // `in` does not keep order; the run list's does.
      items = ids.map((id) => byId.get(id)).filter((o) => o !== undefined);
    }
    // The bare array is what builds already installed expect; `paged` opts in.
    return query.paged ? { items, total: count ?? 0, limit, offset } : items;
  }

  /**
   * The live position for one order's tracking map — the latest ping only.
   *
   * Replaces `lib/courierRoute.ts`'s simulation, which computed a position as a
   * pure function of elapsed time along a generated zig-zag. Nothing here is
   * derived: if the courier's app has not pinged, there is no position, and the
   * map says so rather than animating a courier who may not be moving.
   */
  async latestLocationForOrder(orderId: string) {
    const ping = await unwrap<{ lat: number; lng: number; heading: number | null; recordedAt: string } | null>(
      this.db
        .from('courier_locations')
        .select('lat, lng, heading, recordedAt:recorded_at')
        .eq('order_id', orderId)
        .order('recorded_at', { ascending: false })
        .limit(1)
        .maybeSingle()
    );
    return ping ?? null;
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
