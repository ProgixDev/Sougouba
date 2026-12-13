import { BadRequestException, Inject, Injectable, InternalServerErrorException, NotFoundException } from '@nestjs/common';
import type { PostgrestError } from '@supabase/supabase-js';

import { diffSettings } from '../admin/audit.service.js';
import type { UpdateSettingsInput } from '../admin/dto/admin.dto.js';
import type { Db, Tables } from '../db/client.js';
import { camelize } from '../db/case.js';
import { DB } from '../db/db.module.js';
import { unwrap, unwrapRpc } from '../db/unwrap.js';
import { DEFAULT_DELIVERY_PRICING, deliveryPricingOf, deliveryTiersJson, deliveryTiersOf, type DeliveryPricing } from '../orders/pricing.js';
import { DEFAULT_LOYALTY_RATES, type LoyaltyRates } from './loyalty-rules.js';
import { both } from '../common/i18n/bilingual.js';
import { absentWaitMinutes, DEFAULT_CUSTOMER_ABSENT_WAIT_MIN } from '../courier/courier-issue-thread.js';
import { servedCitiesOf, servedProvincesOf, type ProvinceCode, type ServedCities } from '../geo/provinces.js';
import { servedArea, type PlaceRow, type ServedAreaProvince } from '../geo/served-area.js';

/** The camelCase shape `camelize` produces from a `platform_settings` row. */
type SettingsRow = Record<string, any>;

/** The column's own default (`0062`). */
const DEFAULT_SUBSCRIPTION_GRACE_DAYS = 7;

/**
 * The admin-editable rates, read from the `platform_settings` singleton.
 *
 * **Deliberately not cached.** A cache here would be a few milliseconds saved
 * on a single-row primary-key lookup that Postgres serves from its own buffer
 * cache anyway, bought at the price of an admin changing the commission rate or
 * ending a double-points day and watching nothing happen for the length of the
 * TTL. If a profile ever shows this read mattering, the fix is to cache it with
 * explicit invalidation on the admin write (Phase 8), not a bare TTL.
 */
@Injectable()
export class SettingsService {
  // No `AuditService`: `settings_update` writes its own audit entry inside the
  // transaction that makes the change.
  constructor(@Inject(DB) private readonly db: Db) {}

  /**
   * The `numeric` columns come back from Postgres as strings, and every reader
   * of this row wants numbers. One place, so `all()` and `update()` cannot
   * disagree about which fields get converted.
   */
  private rowToSettings(row: SettingsRow) {
    return {
      ...row,
      pointsPerCad: Number(row.pointsPerCad),
      pointsPerCadRedeemed: Number(row.pointsPerCadRedeemed),
      maxRedemptionShare: Number(row.maxRedemptionShare),
      referralMinFirstOrderCad: Number(row.referralMinFirstOrderCad),
      commissionRate: Number(row.commissionRate),
      monthlySubscriptionCad: Number(row.monthlySubscriptionCad),
      // Named, with what they mean when absent: against a database migration
      // `0062` has not reached, the subscription is simply not required.
      subscriptionRequired: row.subscriptionRequired === true,
      subscriptionGraceDays: Number(row.subscriptionGraceDays ?? DEFAULT_SUBSCRIPTION_GRACE_DAYS),
      // The free period a shop is given before it is asked to pay. 0 against a
      // database `0066` has not reached — not the column's default of 30:
      // nothing there grants a free period, and an administrator about to
      // require the subscription must not be told that shops will get one.
      subscriptionTrialDays: Number(row.subscriptionTrialDays ?? 0),
      // Whether a shop must have an active payout account to sell, and a
      // courier to go on shift. Left out — not `false` — against a database
      // `0067` has not reached: the back office shows the switch only when the
      // answer exists, and a switch that saves nothing must not be offered.
      payoutAccountRequired: row.payoutAccountRequired === undefined ? undefined : row.payoutAccountRequired === true,
      // The weekly payout's day and hour (migration 0075). Left out against a
      // database that does not have them: the back office then hides the
      // section, and the scheduler keeps Friday 03:00.
      ...(row.payoutWeekday === undefined ? {} : { payoutWeekday: Number(row.payoutWeekday), payoutTime: String(row.payoutTime) }),
      // The zone that day and hour are read in (migration 0077). Left out
      // against a database without it: the back office hides the choice, and
      // the scheduler keeps Montréal.
      ...(row.payoutTimeZone === undefined ? {} : { payoutTimeZone: String(row.payoutTimeZone) }),
      // The delivery fee bands (migration 0076), the open-ended one's limit as
      // null. Left out against a database without them: the back office hides
      // the editor, and orders are priced on the defaults.
      ...(row.deliveryFeeTiers === undefined ? {} : { deliveryFeeTiers: deliveryTiersJson(deliveryTiersOf(row.deliveryFeeTiers)) }),
      // Which of the two ways the delivery fee is worked out, and the courier's
      // rates (migration 0078). Left out against a database without them: the
      // back office hides the switch, and deliveries are priced on the bands.
      ...(row.deliveryFeeMode === undefined
        ? {}
        : {
            deliveryFeeMode: deliveryPricingOf(row).mode,
            courierBaseFareCad: Number(row.courierBaseFareCad),
            courierPerKmCad: Number(row.courierPerKmCad),
            courierPerMinCad: Number(row.courierPerMinCad),
          }),
      // The most kilometres of a courier's trip to the shop that are paid
      // (migration 0081). Left out against a database without it: the back
      // office hides the field, and the leg is capped at the default.
      ...(row.courierPickupMaxKm === undefined ? {} : { courierPickupMaxKm: Number(row.courierPickupMaxKm) }),
      // How long a courier waits at a door nobody answers (migration 0085).
      // Left out against a database without it: the back office hides the
      // field, and the wait is the default.
      ...(row.customerAbsentWaitMin === undefined ? {} : { customerAbsentWaitMin: Number(row.customerAbsentWaitMin) }),
      // How late a delivery in progress may be before the courier is reminded
      // and before the team is told (migration 0086). Left out against a
      // database without them: the back office hides the section.
      ...(row.deliveryLateRemindMin === undefined
        ? {}
        : { deliveryLateRemindMin: Number(row.deliveryLateRemindMin), deliveryLateAlertMin: Number(row.deliveryLateAlertMin) }),
      // Where an address is accepted (migration 0091). Left out against a
      // database without it: the back office hides the card, and addresses are
      // judged on Québec.
      ...(row.servedProvinces === undefined ? {} : { servedProvinces: servedProvincesOf(row.servedProvinces) }),
      // Per province, the cities it is limited to (migration 0092). Left out
      // against a database without it: the back office hides the city lists.
      ...(row.servedCities === undefined ? {} : { servedCities: servedCitiesOf(row.servedCities) }),
    };
  }

  /**
   * How many minutes a courier waits at a door nobody answers before the order
   * may be left there — what a screen says *before* a wait starts. A wait that
   * has started carries its own figure (`order_deliveries.absent_wait_min`).
   * Never throws: a settings row that cannot be read is not a reason to leave a
   * courier at a door with no figure at all.
   */
  async customerAbsentWaitMin(): Promise<number> {
    try {
      return absentWaitMinutes((await this.readRow())?.customerAbsentWaitMin);
    } catch {
      return DEFAULT_CUSTOMER_ABSENT_WAIT_MIN;
    }
  }

  async loyaltyRates(): Promise<LoyaltyRates> {
    const row = await this.readRow();
    // Falling back to the mobile app's own constants rather than throwing: the
    // row is seeded by the first migration and a missing one is close to
    // impossible, but a marketplace that stops taking orders because a settings
    // row went missing is a worse failure than one that quietly uses the values
    // every client is already running.
    if (!row) return DEFAULT_LOYALTY_RATES;

    return {
      pointsPerCad: Number(row.pointsPerCad),
      pointsPerCadRedeemed: Number(row.pointsPerCadRedeemed),
      maxRedemptionShare: Number(row.maxRedemptionShare),
      pointsExpiryMonths: row.pointsExpiryMonths,
      referralRewardPoints: row.referralRewardPoints,
      referralMinFirstOrderCad: Number(row.referralMinFirstOrderCad),
      doublePointsActive: row.doublePointsActive,
      doublePointsStartsAt: row.doublePointsStartsAt,
      doublePointsEndsAt: row.doublePointsEndsAt,
    };
  }

  /**
   * Everything a delivery is priced on: which of the two ways, the bands, the
   * courier's rates. The bands and the default rates when the row or its
   * columns cannot be read — an order priced on yesterday's rules is better
   * than no order.
   */
  async deliveryPricing(): Promise<DeliveryPricing> {
    try {
      return deliveryPricingOf(await this.readRow());
    } catch {
      return DEFAULT_DELIVERY_PRICING;
    }
  }

  /**
   * Where Sougouba delivers (migration 0091). Québec when the row or the
   * column cannot be read, like `GeoService.servedProvinces`.
   */
  async servedProvinces(): Promise<ProvinceCode[]> {
    try {
      return servedProvincesOf((await this.readRow())?.servedProvinces);
    } catch {
      return servedProvincesOf(null);
    }
  }

  /** Per province, the cities it is limited to (migration 0092). None when unreadable. */
  async servedCities(): Promise<ServedCities> {
    try {
      return servedCitiesOf((await this.readRow())?.servedCities);
    } catch {
      return {};
    }
  }

  /**
   * The cities where shops and couriers are registered, under each province —
   * what the back office shows in « Zone desservie ». Shown, not enforced.
   */
  async servedArea(): Promise<ServedAreaProvince[]> {
    const shops = (statuses: string[]) =>
      unwrap<PlaceRow[]>(
        this.db
          .from('vendors')
          .select('city, postalCode:address_postal_code')
          .in('status', statuses as never)
      );
    const [live, pending, couriers] = await Promise.all([
      // Offline for its subscription still counts: the shop is there, and back as soon as it pays.
      shops(['approved', 'subscription_hold']),
      shops(['pending', 'changes_requested']),
      unwrap<PlaceRow[]>(this.db.from('couriers').select('city, postalCode:postal_code').eq('status', 'approved')),
    ]);
    return servedArea({ shops: live, pendingShops: pending, couriers });
  }

  /** The whole settings row, for the back office. Includes the monetization figures `loyaltyRates` leaves out. */
  async all() {
    const row = await this.readRow();
    if (!row) throw new NotFoundException(both('Les réglages de la plateforme sont introuvables', 'Platform settings row is missing'));
    return this.rowToSettings(row);
  }

  /**
   * Change the rules (Phase 8). The singleton row is updated in place — there is
   * exactly one, enforced by a check constraint on `id = 1`.
   *
   * `numeric` columns take strings: handing Drizzle a JS number for a `numeric`
   * is the one conversion this codebase gets wrong in both directions if it is
   * not deliberate about it (see `catalog/mappers.ts`).
   *
   * History is kept in `admin_audit_log`, not here — that ⚠️ is closed. The
   * table records the actor and a `{ field: { from, to } }` diff of what
   * actually moved, in the same transaction as the write, which is why this
   * method now needs to know who is calling it. Orders priced before a change
   * keep their own snapshotted figures, which remains correct: the audit answers
   * "who raised the commission", not "what did this order pay".
   */
  async update(adminId: string, patch: UpdateSettingsInput) {
    // Read before write so the diff describes the row this update overwrites.
    // ⚠️ This read is now *outside* the transaction, where it used to be inside
    // it — PostgREST has no way to read within one. A concurrent administrator
    // saving between these two calls would produce a diff whose `from` names a
    // value that was already gone. The change itself still lands atomically
    // with its audit row; only the recorded "before" can be stale. Narrow, and
    // narrower than losing the entry altogether, but it is a real regression
    // and worth knowing when reading the log.
    const before = await this.readRow();
    if (!before) throw new NotFoundException(both('Les réglages de la plateforme sont introuvables', 'Platform settings row is missing'));

    // The two no-courier delays are checked as a pair, against the row as it
    // will be: either can arrive alone, and the database's own check would
    // answer a bad pair with an anonymous 500.
    const alertMin = patch.noCourierAlertMin ?? Number(before.noCourierAlertMin);
    const cancelMin = patch.noCourierCancelMin ?? Number(before.noCourierCancelMin);
    if (
      (patch.noCourierAlertMin !== undefined || patch.noCourierCancelMin !== undefined) &&
      cancelMin !== 0 &&
      cancelMin <= alertMin
    ) {
      throw new BadRequestException(
        both(
          'Le délai d’annulation automatique doit être plus long que le délai d’alerte (ou 0 pour le désactiver).',
          'The automatic cancellation delay must be longer than the alert delay (or 0 to turn it off).'
        )
      );
    }

    // Same for the shop-answer pair. 0 on either switches that step off.
    const remindMin = patch.shopConfirmRemindMin ?? Number(before.shopConfirmRemindMin);
    const shopCancelMin = patch.shopConfirmCancelMin ?? Number(before.shopConfirmCancelMin);
    if (
      (patch.shopConfirmRemindMin !== undefined || patch.shopConfirmCancelMin !== undefined) &&
      shopCancelMin !== 0 &&
      shopCancelMin <= remindMin
    ) {
      throw new BadRequestException(
        both(
          'Le délai d’annulation d’une commande sans réponse doit être plus long que le délai de rappel (ou 0 pour le désactiver).',
          'The delay before cancelling an unanswered order must be longer than the reminder delay (or 0 to turn it off).'
        )
      );
    }

    // And for a courier late at pickup.
    const lateRemindMin = patch.courierLateRemindMin ?? Number(before.courierLateRemindMin);
    const lateReleaseMin = patch.courierLateReleaseMin ?? Number(before.courierLateReleaseMin);
    if (
      (patch.courierLateRemindMin !== undefined || patch.courierLateReleaseMin !== undefined) &&
      lateReleaseMin !== 0 &&
      lateReleaseMin <= lateRemindMin
    ) {
      throw new BadRequestException(
        both(
          'Le délai avant de retirer une course doit être plus long que le délai de rappel du livreur (ou 0 pour le désactiver).',
          'The delay before taking a run back must be longer than the courier’s reminder delay (or 0 to turn it off).'
        )
      );
    }

    // And for a delivery that is running late: the team is told after the
    // courier was reminded, not before — unless one of the two steps is off.
    // Only when the row has these at all (migration 0086).
    if (patch.deliveryLateRemindMin !== undefined || patch.deliveryLateAlertMin !== undefined) {
      const deliveryRemindMin = patch.deliveryLateRemindMin ?? Number(before.deliveryLateRemindMin ?? 0);
      const deliveryAlertMin = patch.deliveryLateAlertMin ?? Number(before.deliveryLateAlertMin ?? 0);
      if (deliveryRemindMin !== 0 && deliveryAlertMin !== 0 && deliveryAlertMin <= deliveryRemindMin) {
        throw new BadRequestException(
          both(
            'Le délai d’alerte à l’équipe pour une livraison en retard doit être plus long que le délai de rappel du livreur (ou 0 pour désactiver l’un des deux).',
            'The delay before alerting the team about a late delivery must be longer than the courier’s reminder delay (or 0 to turn either off).'
          )
        );
      }
    }

    const updated = await unwrapRpc<Tables<'platform_settings'>>(
      this.db.rpc('settings_update', {
        p_admin_id: adminId,
        // Cast: the generated arg type for a `jsonb` parameter is `Json`,
        // whose object branch does not accept an arbitrary record.
        p_patch: patch as never,
        // Computed here, not in SQL: the comparison has to be numeric, because
        // Postgres returns numeric(4,3) as '0.120' while the JSON body carries
        // 0.12 — a string compare logs a commission change on every untouched
        // save. That rule has its own test.
        p_changes: diffSettings(before as Record<string, unknown>, patch as Record<string, unknown>) as never,
      }),
      (error) => {
        if (error.code === 'SGB05') {
          throw new NotFoundException(both('Les réglages de la plateforme sont introuvables', 'Platform settings row is missing'));
        }
        throw unexpectedDbError(error);
      }
    );

    return this.rowToSettings(camelize<SettingsRow>(updated));
  }

  /** The singleton row — there is exactly one, enforced by a check constraint on `id = 1`. */
  private async readRow(): Promise<SettingsRow | null> {
    const row = await unwrap<Tables<'platform_settings'> | null>(
      this.db.from('platform_settings').select('*').eq('id', 1).maybeSingle()
    );
    return row ? camelize<SettingsRow>(row) : null;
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
