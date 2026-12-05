import {
  BadRequestException,
  Inject,
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import type { PostgrestError } from '@supabase/supabase-js';

import type { Page } from '../catalog/dto/query.dto.js';
import { containsPattern } from '../common/sql/like.js';
import { orIlike } from '../common/sql/postgrest.js';
import type { Db } from '../db/client.js';
import { camelize } from '../db/case.js';
import { DB } from '../db/db.module.js';
import { one } from '../db/embed.js';
import { unwrap, unwrapRpc } from '../db/unwrap.js';
import { COURIER_DOCUMENTS_BUCKET, MERCHANT_DOCUMENTS_BUCKET } from '../catalog/media-paths.js';
import { insuranceDaysLeft, insuranceStanding } from '../courier/insurance.js';
import { type AdminAction } from './audit.service.js';
import { num, type AdminCourierDetail, type AdminUserDetail, type AdminVendorDetail } from './dto/admin-detail.dto.js';
import type { ReviewDecisionInput, ReviewQuery, UserQuery, VendorReviewQuery } from './dto/admin.dto.js';
import { SubscriptionEnforcementService } from '../billing/subscription-enforcement.service.js';
import { subscriptionStanding } from '../billing/subscription-standing.js';
import { NotifyService } from '../notifications/notify.service.js';
import { both } from '../common/i18n/bilingual.js';

/**
 * Where a file stands. `changes_requested` is the one an administrator puts a
 * file in *without* closing it: it has been read, something has to be fixed,
 * and the next move is the applicant's — who sends it back to `pending`.
 */
export type ApplicationStatus = 'pending' | 'changes_requested' | 'approved' | 'suspended' | 'rejected';

/**
 * A shop has one status more than an application does: approved, but offline
 * until its monthly subscription is in order. No administrator puts a shop
 * there or takes it out — `SubscriptionEnforcementService` does, on the
 * subscription alone.
 */
export type VendorStatus = ApplicationStatus | 'subscription_hold';

/**
 * Where a decision can land. `pending` is absent because nothing returns to it
 * — `ALLOWED_TRANSITIONS` says so at runtime, and this says so at compile time.
 */
export type ReviewDecision = Exclude<ApplicationStatus, 'pending'>;

/** Which audited action each destination is. Keyed so a new status cannot be added without naming its verb. */
export const AUDIT_ACTION_FOR: Record<'vendor' | 'courier', Record<ReviewDecision, AdminAction>> = {
  vendor: {
    approved: 'vendor.approve',
    rejected: 'vendor.reject',
    suspended: 'vendor.suspend',
    changes_requested: 'vendor.request_changes',
  },
  courier: {
    approved: 'courier.approve',
    rejected: 'courier.reject',
    suspended: 'courier.suspend',
    changes_requested: 'courier.request_changes',
  },
};

/**
 * Which decisions are available from where.
 *
 * Stated as a table rather than as `if`s because the interesting cases are the
 * ones it forbids:
 * - **A rejected file cannot be approved.** Rejection is a decision about
 *   paperwork that was found wanting; the way back is a fresh application with
 *   fixed paperwork, not an administrator toggling it later.
 * - **A pending file cannot be suspended.** Suspension takes something away
 *   from someone who had it; a file that never traded gets rejected instead,
 *   and conflating the two is how a merchant ends up reading that a shop they
 *   never opened has been taken offline.
 * - **Approving twice is refused**, not silently accepted — a second approval
 *   would overwrite the reviewer and timestamp of the first, which is the audit
 *   trail.
 * - **Corrections can only be asked of a file in the queue.** That is what
 *   keeps refusal for the cases that deserve it: a blurred photo or a mistyped
 *   number used to cost the applicant their account, because refusal is final
 *   and an account holds one file. While a file waits on its applicant an
 *   administrator can still close it either way — approve it if the answer
 *   came by another road, refuse it if it never comes. Nobody *returns* a file
 *   to `pending` from here: the applicant does, by sending it back.
 */
export const ALLOWED_TRANSITIONS: Record<ApplicationStatus, ApplicationStatus[]> = {
  pending: ['approved', 'changes_requested', 'rejected'],
  changes_requested: ['approved', 'rejected'],
  approved: ['suspended'],
  // Reinstating a suspension is the one reversal that makes sense: the shop
  // traded before, and whatever caused the suspension can be resolved.
  suspended: ['approved'],
  rejected: [],
};

/**
 * The same table for a shop, with the one decision left open on a shop that is
 * offline for its subscription: suspending it. A shop can misbehave whether or
 * not it has paid.
 *
 * It cannot be *approved* out of that state — the way out is the subscription,
 * and an administrator overriding it would be undone at the next pass anyway.
 */
export const VENDOR_TRANSITIONS: Record<VendorStatus, ApplicationStatus[]> = {
  ...ALLOWED_TRANSITIONS,
  subscription_hold: ['suspended'],
};

/** A file's status as it reads inside a sentence, French then English. The French agrees with « dossier ». */
const FILE_STATUS_WORDS: Record<VendorStatus, readonly [fr: string, en: string]> = {
  pending: ['en attente', 'pending'],
  changes_requested: ['à corriger', 'awaiting correction'],
  approved: ['approuvé', 'approved'],
  suspended: ['suspendu', 'suspended'],
  rejected: ['refusé', 'rejected'],
  subscription_hold: ['en attente d’abonnement', 'on subscription hold'],
};

export function assertDecision(
  from: VendorStatus,
  to: ApplicationStatus,
  allowed: Record<string, ApplicationStatus[]> = ALLOWED_TRANSITIONS
): void {
  const [frFrom, enFrom] = FILE_STATUS_WORDS[from] ?? [from, from];
  if (from === to) throw new BadRequestException(both(`Ce dossier est déjà « ${frFrom} »`, `This file is already "${enFrom}"`));
  if (!allowed[from]?.includes(to)) {
    const [frTo, enTo] = FILE_STATUS_WORDS[to] ?? [to, to];
    throw new BadRequestException(
      both(`Un dossier « ${frFrom} » ne peut pas passer à « ${frTo} »`, `A "${enFrom}" file cannot be moved to "${enTo}"`)
    );
  }
}

/** How long a reviewer's link to a registration document stays valid. */
const DOCUMENT_URL_TTL_SECONDS = 10 * 60;

/**
 * The registration queue — CDC addendum §02's human between "someone applied"
 * and "they are on the platform".
 *
 * This replaces `useDemoShopApproval` and `useDemoCourierApproval` in the
 * mobile app, which the mock's own comments describe as "a stand-in for the
 * administrator": they flipped a shop to approved on a timer so a demo could
 * continue. Nothing else in the app ever set these statuses, which is why
 * `suspended` existed with no code path reaching it.
 */
/** Put each account's photo on its row; a row with no photo gets `null`. Order and everything else untouched. */
export function mergeAvatars(items: unknown[], rows: { id: string; avatar_url: string | null }[]): unknown[] {
  const byId = new Map(rows.map((row) => [row.id, row.avatar_url]));
  return items.map((item) => ({ ...(item as object), avatarUrl: byId.get((item as { id: string }).id) ?? null }));
}

@Injectable()
export class ApprovalsService {
  private readonly logger = new Logger(ApprovalsService.name);

  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly notify: NotifyService,
    private readonly enforcement: SubscriptionEnforcementService
  ) {}

  // ── merchants ─────────────────────────────────────────────────────────────

  async listVendors(query: VendorReviewQuery): Promise<Page<unknown>> {
    // `vendors` points at `profiles` twice (`owner_id`, and `reviewed_by` since
    // 0023), so the embed must name its foreign key: a bare `profiles` is
    // ambiguous and PostgREST refuses the whole query (PGRST201).
    let q = this.db
      .from('vendors')
      .select(
        `id, name, slug, vendorType:vendor_type, city,
         addressStreet:address_street, addressPostalCode:address_postal_code,
         status, statusReason:status_reason, reviewedAt:reviewed_at, createdAt:created_at,
         profiles!vendors_owner_id_profiles_id_fk!inner(ownerName:full_name),
         vendor_registrations(legalName:legal_name, neq, contactName:contact_name, contactPhone:contact_phone,
                              mapaqNumber:mapaq_number, submittedAt:submitted_at)`,
        { count: 'exact' }
      );
    if (query.status) q = q.eq('status', query.status);
    // `containsPattern` escapes `%` and `_`, so a search cannot match the whole table.
    if (query.search) q = q.or(orIlike(['name', 'city'], containsPattern(query.search)));

    // Oldest application first by default — a queue is worked from the front.
    // The `id` tiebreak keeps pages stable when two rows share a sort value.
    const column = query.sort === 'name' ? 'name' : query.sort === 'city' ? 'city' : 'created_at';
    const { data, count, error } = await q
      .order(column, { ascending: (query.dir ?? 'asc') === 'asc' })
      .order('id', { ascending: true })
      .range(query.offset, query.offset + query.limit - 1);
    if (error) throw unexpectedDbError(error);

    return {
      // Flattened back to the shape the joins produced, so the dashboard is
      // unaffected by the move.
      items: (data ?? []).map((r: any) => {
        const owner = one<any>(r.profiles);
        // The paperwork the CDC asks an administrator to actually read before
        // deciding. Owner-only under RLS; readable here because the admin has
        // its own policy (`0021`).
        const reg = one<any>(r.vendor_registrations);
        return {
          id: r.id,
          name: r.name,
          slug: r.slug,
          vendorType: r.vendorType,
          city: r.city,
          addressStreet: r.addressStreet,
          addressPostalCode: r.addressPostalCode,
          status: r.status,
          statusReason: r.statusReason,
          reviewedAt: r.reviewedAt,
          createdAt: r.createdAt,
          ownerName: owner?.ownerName ?? null,
          legalName: reg?.legalName ?? null,
          neq: reg?.neq ?? null,
          contactName: reg?.contactName ?? null,
          contactPhone: reg?.contactPhone ?? null,
          mapaqNumber: reg?.mapaqNumber ?? null,
          submittedAt: reg?.submittedAt ?? null,
        };
      }),
      total: count ?? 0,
      limit: query.limit,
      offset: query.offset,
    };
  }

  /**
   * One merchant file, with everything a reviewer needs to decide it.
   *
   * `documents` folds the separate path columns into one array with a `kind`
   * discriminator — that is the shape a documents card renders.
   *
   * Each carries a signed URL into the **private** `merchant-documents`
   * bucket, valid for {@link DOCUMENT_URL_TTL_SECONDS}. Short on purpose: these
   * are identity papers and bank letters, and a URL pasted into a chat should
   * stop working before anyone else opens it. The page re-fetches to renew.
   */
  async vendorDetail(id: string): Promise<AdminVendorDetail> {
    // `profiles` twice — the owner, and whoever reviewed the file — which
    // PostgREST disambiguates by naming the foreign key rather than aliasing
    // the table.
    const fetched = await unwrap<any>(
      this.db
        .from('vendors')
        .select(
          `*,
           owner:profiles!vendors_owner_id_profiles_id_fk(fullName:full_name, avatarUrl:avatar_url, memberSince:member_since),
           reviewer:profiles!vendors_reviewed_by_profiles_id_fk(fullName:full_name),
           registration:vendor_registrations(*)`
        )
        .eq('id', id)
        .maybeSingle()
    );
    if (!fetched) throw new NotFoundException(both('Boutique introuvable', 'Vendor not found'));

    const row = camelize<any>(fetched);
    const owner = one<any>(row.owner);
    // Left, not inner: a pending file has no reviewer yet.
    const reviewer = one<any>(row.reviewer);
    // Left, not inner: `vendor_registrations` is 1:1-optional.
    const reg = one<any>(row.registration);

    const [ownerAuth, hours, sections, categoryRows, stats, subscription, rule] = await Promise.all([
      // `auth.users` is reachable only through this one definer function now —
      // `service_role` holds no SELECT on it. See the migration.
      unwrap<{ id: string; email: string | null }[]>(
        this.db.rpc('admin_auth_users', { p_ids: [row.ownerId] })
      ),
      // `day` is 0 = Sunday, matching JS `Date.getDay()`.
      unwrap<any[]>(
        this.db.from('vendor_hours').select('day, open, close, closed').eq('vendor_id', id).order('day', { ascending: true })
      ),
      unwrap<any[]>(
        this.db
          .from('vendor_sections')
          .select('id, nameFr:name_fr, position')
          .eq('vendor_id', id)
          .order('position', { ascending: true })
          .order('name_fr', { ascending: true })
      ),
      unwrap<any[]>(
        this.db.from('vendor_categories').select('categories!inner(id, slug, nameFr:name_fr)').eq('vendor_id', id)
      ).then((rows) => rows.map((r: any) => one<any>(r.categories)).filter(Boolean)),
      unwrap<Record<string, any>>(this.db.rpc('admin_vendor_stats', { p_vendor_id: id })),
      // The monthly subscription, as last recorded from Stripe. `*`, so this
      // read survives a database that migration 0052 has not reached.
      unwrap<any>(this.db.from('merchant_subscriptions').select('*').eq('vendor_id', id).maybeSingle()),
      this.enforcement.rule(),
    ]);
    // Read, not applied: opening a file must not move the shop it shows.
    const standing = subscriptionStanding(
      rule,
      subscription
        ? {
            status: subscription.status,
            pastDueSince: subscription.past_due_since ?? null,
            freeUntil: subscription.free_until ?? null,
            payoutsReady: subscription.payouts_ready === true,
          }
        : null,
      new Date()
    );

    const base = {
      ...row,
      ownerName: owner?.fullName ?? null,
      ownerEmail: ownerAuth[0]?.email ?? null,
      ownerAvatarUrl: owner?.avatarUrl ?? null,
      ownerMemberSince: owner?.memberSince ?? null,
      reviewerId: row.reviewedBy,
      reviewerName: reviewer?.fullName ?? null,
      neq: reg?.neq ?? null,
      contactName: reg?.contactName ?? null,
      contactPhone: reg?.contactPhone ?? null,
      mapaqNumber: reg?.mapaqNumber ?? null,
      submittedAt: reg?.submittedAt ?? null,
      idDocumentPath: reg?.idDocumentPath ?? null,
      businessNumberDocumentPath: reg?.businessNumberDocumentPath ?? null,
      mapaqDocumentPath: reg?.mapaqDocumentPath ?? null,
    };

    type DocumentKind = 'id' | 'business_number' | 'mapaq' | 'bank';
    const documentPaths = [
      { kind: 'id' as const, path: reg?.idDocumentPath ?? null },
      { kind: 'business_number' as const, path: reg?.businessNumberDocumentPath ?? null },
      { kind: 'mapaq' as const, path: reg?.mapaqDocumentPath ?? null },
      { kind: 'bank' as const, path: reg?.bankDocumentPath ?? null },
    ].filter((d): d is { kind: DocumentKind; path: string } => d.path !== null);

    const signed = documentPaths.length
      ? await this.db.storage
          .from(MERCHANT_DOCUMENTS_BUCKET)
          .createSignedUrls(documentPaths.map((d) => d.path), DOCUMENT_URL_TTL_SECONDS)
      : { data: [], error: null };
    if (signed.error) this.logger.warn(`Could not sign documents for vendor ${id}: ${signed.error.message}`);
    // A file that fails to sign still appears, with no URL — the reviewer
    // should see that a document was submitted and cannot be opened, not that
    // none was submitted.
    const documents = documentPaths.map((d) => ({
      ...d,
      url: signed.data?.find((s) => s.path === d.path && !s.error)?.signedUrl ?? null,
    }));

    return {
      id: base.id,
      slug: base.slug,
      name: base.name,
      vendorType: base.vendorType,
      specialtyFr: base.specialtyFr,
      logoUrl: base.logoUrl,
      coverUrl: base.coverUrl,
      city: base.city,
      neighborhood: base.neighborhood,
      address: {
        street: base.addressStreet,
        city: base.city,
        postalCode: base.addressPostalCode,
        lat: base.addressLat,
        lng: base.addressLng,
      },
      // `numeric(2,1)` arrives as a string like every other numeric column.
      rating: num(base.rating),
      reviewCount: base.reviewCount,
      deliveryEtaMin: base.deliveryEtaMin,
      isHalalCertified: base.isHalalCertified,
      status: base.status,
      statusReason: base.statusReason,
      reviewedAt: base.reviewedAt,
      reviewer: base.reviewerId ? { id: base.reviewerId, fullName: base.reviewerName ?? '—' } : null,
      owner: {
        id: base.ownerId,
        fullName: base.ownerName,
        email: base.ownerEmail,
        avatarUrl: base.ownerAvatarUrl,
        memberSince: base.ownerMemberSince,
      },
      subscription: {
        status: subscription?.status ?? 'inactive',
        // Who bills it: Stripe (web portal), or Apple / Google (bought in the app). Test purchases are flagged.
        source: subscription && subscription.status !== 'inactive' ? (subscription.source ?? 'stripe') : null,
        storeSandbox: subscription?.store_sandbox === true,
        currentPeriodEnd: subscription?.current_period_end ?? null,
        cancelAt: subscription?.cancel_at ?? null,
        priceCad: subscription?.price_cad == null ? null : Number(subscription.price_cad),
        required: rule.required,
        offlineAt: standing.offlineAt,
        // Selling on its free period: `offlineAt` is then that period's end.
        free: standing.free,
        // Why the shop is offline, or would be: its subscription, or no payout account.
        offlineCause: standing.inOrder ? null : standing.cause,
      },
      registration: reg
        ? {
            legalName: reg.legalName ?? null,
            neq: reg.neq ?? null,
            gstNumber: reg.gstNumber ?? null,
            qstNumber: reg.qstNumber ?? null,
            contactName: reg.contactName ?? '',
            contactPhone: reg.contactPhone ?? '',
            mapaqNumber: reg.mapaqNumber ?? null,
            mapaqExpiresOn: reg.mapaqExpiresOn ?? null,
            payoutMethod: reg.payoutMethod ?? null,
            submittedAt: reg.submittedAt ?? null,
            documents,
          }
        : null,
      categories: categoryRows,
      hours,
      sections,
      stats: {
        productCount: stats?.productCount ?? 0,
        orderCount: stats?.orderCount ?? 0,
        revenueCad: stats?.revenueCad ?? 0,
        lastOrderAt: stats?.lastOrderAt ?? null,
        openDisputes: stats?.openDisputes ?? 0,
      },
      createdAt: base.createdAt,
      updatedAt: base.updatedAt,
    };
  }

  async decideVendor(adminId: string, vendorId: string, to: ReviewDecision, input: ReviewDecisionInput) {
    const vendor = await unwrap<{ id: string; status: VendorStatus; name: string } | null>(
      this.db.from('vendors').select('id, status, name').eq('id', vendorId).maybeSingle()
    );
    if (!vendor) throw new NotFoundException(both('Boutique introuvable', 'Vendor not found'));
    assertDecision(vendor.status, to, VENDOR_TRANSITIONS);

    // The decision and its audit entry commit together or not at all — an
    // approval nobody is recorded as having made is the gap `admin_audit_log`
    // exists to close, and an entry for a decision that rolled back is worse.
    // `admin_decide_vendor` also re-checks the status it was given, so two
    // administrators working the same queue cannot both decide one file.
    const updated = await unwrapRpc<Record<string, unknown>>(
      this.db.rpc('admin_decide_vendor', {
        p_admin_id: adminId,
        p_vendor_id: vendorId,
        p_from: vendor.status,
        p_to: to,
        // Cast because the generated RPC types model every argument as
        // non-null. `status_reason` is nullable and an approval with no note
        // attached is a real state, not a missing value to invent one for.
        p_reason: (input.reason ?? null) as string,
        p_action: AUDIT_ACTION_FOR.vendor[to],
        p_label: vendor.name,
      }),
      (error) => {
        if (error.code === DECIDED_BY_SOMEONE_ELSE) throw new BadRequestException(DECIDED_MEANWHILE);
        throw unexpectedDbError(error);
      }
    );

    this.logger.log(`Admin ${adminId} moved vendor ${vendorId} ("${vendor.name}") from ${vendor.status} to ${to}`);
    if (to === 'changes_requested') await this.notify.applicationNeedsChanges('vendor', vendorId);
    if (to === 'rejected') await this.notify.applicationRefused('vendor', vendorId);
    if (to !== 'approved') return camelize(updated);

    // Approved is not yet live when the subscription is required and the shop
    // is given no free period: it is settled straight away rather than left
    // selling until the next pass. Done silently — the approval message below
    // says the same thing, once. With a free period (granted by the approval
    // itself, in the database) the shop is live, and is told until when.
    const { outcome, standing } = await this.enforcement.apply(vendorId, { silent: true });
    const held = outcome === 'held';
    // Offline until it has a payout account, when one is required: a newly
    // approved shop never has one yet — the form only opens after approval.
    const awaitingPayouts = held && standing.cause === 'no_payout_account';
    const awaitingSubscription = held;
    await this.notify.applicationApproved('vendor', vendorId, {
      awaitingSubscription,
      awaitingPayouts,
      freeUntil: standing.free ? standing.offlineAt : null,
    });
    return { ...camelize<Record<string, unknown>>(updated), ...(awaitingSubscription ? { status: 'subscription_hold' } : {}) };
  }

  // ── couriers ──────────────────────────────────────────────────────────────

  async listCouriers(query: ReviewQuery): Promise<Page<unknown>> {
    let q = this.db
      .from('couriers')
      .select(
        `id, fullName:full_name, phone, vehicle, plate, licenceNumber:licence_number, city,
         status, statusReason:status_reason, reviewedAt:reviewed_at, isOnline:is_online,
         deliveryCount:delivery_count, joinedAt:joined_at, photoUrl:photo_url,
         courier_insurance(insurerName:insurer_name, policyNumber:policy_number, insuranceExpiry:expiry),
         account:profiles!couriers_user_id_profiles_id_fk(avatarUrl:avatar_url)`,
        { count: 'exact' }
      );
    if (query.status) q = q.eq('status', query.status);
    if (query.search) q = q.or(orIlike(['full_name', 'city'], containsPattern(query.search)));

    const column = query.sort === 'name' ? 'full_name' : query.sort === 'city' ? 'city' : 'joined_at';
    const { data, count, error } = await q
      .order(column, { ascending: (query.dir ?? 'asc') === 'asc' })
      .order('id', { ascending: true })
      .range(query.offset, query.offset + query.limit - 1);
    if (error) throw unexpectedDbError(error);

    return {
      items: (data ?? []).map((r: any) => {
        // Null for every bike courier by design — the card needs an empty
        // state, not a spinner.
        const ins = one<any>(r.courier_insurance);
        const { courier_insurance: _drop, account, photoUrl, ...rest } = r;
        return {
          ...rest,
          // The courier's portrait, for the list's avatar: the one on the file —
          // what a customer is shown — and the account's when the file has none.
          avatarUrl: photoUrl ?? one<any>(account)?.avatarUrl ?? null,
          insurerName: ins?.insurerName ?? null,
          policyNumber: ins?.policyNumber ?? null,
          insuranceExpiry: ins?.insuranceExpiry ?? null,
        };
      }),
      total: count ?? 0,
      limit: query.limit,
      offset: query.offset,
    };
  }

  /**
   * One courier file, plus what they have actually done.
   *
   * ⚠️ `payout` is a **Stripe Connect account**, not bank details. The mobile
   * app's `CourierPayout` type carries `{ bankId, transit, account }`; this
   * database deliberately holds none of that — `db/schema/courier.ts` says raw
   * bank details are never its to hold, Stripe collects them during Connect
   * onboarding. A payout card must render an account id and an onboarding
   * status.
   *
   * `insurance` is null for every bike courier by design, so the card needs an
   * empty state rather than a spinner.
   *
   * `documents` are the papers attached at registration, each with a signed
   * URL — see `courierDocuments`. Empty for a file that came without any.
   */
  async courierDetail(id: string): Promise<AdminCourierDetail> {
    const fetched = await unwrap<any>(
      this.db
        .from('couriers')
        .select(
          `*,
           account:profiles!couriers_user_id_profiles_id_fk(fullName:full_name, avatarUrl:avatar_url, memberSince:member_since),
           reviewer:profiles!couriers_reviewed_by_profiles_id_fk(fullName:full_name),
           insurance:courier_insurance(*),
           payout:courier_payouts(*)`
        )
        .eq('id', id)
        .maybeSingle()
    );
    if (!fetched) throw new NotFoundException(both('Livreur introuvable', 'Courier not found'));

    const row = camelize<any>(fetched);
    const account = one<any>(row.account);
    const reviewer = one<any>(row.reviewer);
    const insurance = one<any>(row.insurance);
    // ⚠️ A **Stripe Connect account**, not bank details — this database holds
    // no raw bank details by design; Stripe collects them during onboarding.
    const payout = one<any>(row.payout);

    const [accountAuth, stats, documents, lateDeliveries, notDelivered] = await Promise.all([
      unwrap<{ id: string; email: string | null }[]>(this.db.rpc('admin_auth_users', { p_ids: [row.userId] })),
      unwrap<Record<string, any>>(this.db.rpc('admin_courier_stats', { p_courier_id: id })),
      this.courierDocuments(id),
      this.lateDeliveryCount(id),
      this.notDeliveredCount(id),
    ]);

    const base = {
      ...row,
      accountName: account?.fullName ?? null,
      accountEmail: accountAuth[0]?.email ?? null,
      accountAvatarUrl: account?.avatarUrl ?? null,
      accountMemberSince: account?.memberSince ?? null,
      reviewerId: row.reviewedBy,
      reviewerName: reviewer?.fullName ?? null,
      insurerName: insurance?.insurerName ?? null,
      policyNumber: insurance?.policyNumber ?? null,
      insuranceExpiry: insurance?.expiry ?? null,
      stripeConnectAccountId: payout?.stripeConnectAccountId ?? null,
      payoutStatus: payout?.status ?? null,
      payoutUpdatedAt: payout?.updatedAt ?? null,
    };

    return {
      id: base.id,
      userId: base.userId,
      fullName: base.fullName,
      photoUrl: base.photoUrl,
      phone: base.phone,
      vehicle: base.vehicle,
      plate: base.plate,
      licenceNumber: base.licenceNumber,
      city: base.city,
      postalCode: base.postalCode,
      base: { lat: base.baseLat, lng: base.baseLng },
      rating: num(base.rating),
      deliveryCount: base.deliveryCount,
      status: base.status,
      statusReason: base.statusReason,
      reviewedAt: base.reviewedAt,
      reviewer: base.reviewerId ? { id: base.reviewerId, fullName: base.reviewerName ?? '—' } : null,
      isOnline: base.isOnline,
      lastSeenAt: base.lastSeenAt,
      joinedAt: base.joinedAt,
      account: {
        id: base.userId,
        fullName: base.accountName,
        email: base.accountEmail,
        avatarUrl: base.accountAvatarUrl,
        memberSince: base.accountMemberSince,
      },
      insurance: base.insurerName
        ? {
            insurerName: base.insurerName,
            policyNumber: base.policyNumber ?? '',
            // Stored as text in `MM/AAAA`, not a date — see the schema.
            expiry: base.insuranceExpiry ?? '',
          }
        : null,
      payout: base.payoutStatus
        ? {
            stripeConnectAccountId: base.stripeConnectAccountId,
            status: base.payoutStatus,
            updatedAt: base.payoutUpdatedAt,
          }
        : null,
      documents,
      insuranceStanding: insuranceStanding(base.vehicle, base.insuranceExpiry),
      insuranceDaysLeft: base.vehicle === 'bike' ? null : insuranceDaysLeft(base.insuranceExpiry),
      stats: {
        runCount: stats?.runCount ?? 0,
        deliveredCount: stats?.deliveredCount ?? 0,
        earningsTotalCad: stats?.earningsTotalCad ?? 0,
        unpaidCad: stats?.unpaidCad ?? 0,
        tipsTotalCad: stats?.tipsTotalCad ?? 0,
        avgDistanceKm: stats?.avgDistanceKm ?? 0,
        lastDeliveredAt: stats?.lastDeliveredAt ?? null,
        openIssues: stats?.openIssues ?? 0,
        // Deliveries that ran past their estimated arrival far enough for the
        // courier to be reminded or the team told (migration 0086). Left out
        // when it could not be counted: the page then says nothing rather than 0.
        ...(lateDeliveries === null ? {} : { lateDeliveries }),
        // Orders this courier picked up and never delivered, as the back office
        // judged when cancelling them (migration 0087) — not the same thing as
        // being late, and counted apart from it.
        ...(notDelivered === null ? {} : { notDelivered }),
      },
    };
  }

  /**
   * How many of this courier's deliveries were late: those the late-delivery
   * sweep stamped, at either step (`StalledOrdersService.sweepLateDeliveries`).
   * A delivery with an incident open is never stamped, so a customer who did
   * not answer the door is not held against the courier. Null — not 0 — when
   * the count cannot be made, as against a database from before the stamps:
   * a figure that helps judge someone is not invented.
   */
  /**
   * How many orders this courier picked up and did not deliver: the runs a
   * cancellation recorded against them (`delivery_releases.reason =
   * 'not_delivered'`, written only when the back office says the courier is at
   * fault). Null when it cannot be counted, as for the count below.
   */
  private async notDeliveredCount(courierId: string): Promise<number | null> {
    const { count, error } = await this.db
      .from('delivery_releases')
      .select('id', { count: 'exact', head: true })
      .eq('courier_id', courierId)
      .eq('reason', 'not_delivered');
    if (error) return null;
    return count ?? 0;
  }

  private async lateDeliveryCount(courierId: string): Promise<number | null> {
    const { count, error } = await this.db
      .from('order_deliveries')
      .select('order_id', { count: 'exact', head: true })
      .eq('courier_id', courierId)
      .or('delivery_late_reminded_at.not.is.null,delivery_late_alerted_at.not.is.null');
    if (error) return null;
    return count ?? 0;
  }

  /**
   * The papers on a courier's file — ID, and for a motor vehicle the licence
   * and proof of insurance — each with a signed URL into the **private**
   * `courier-documents` bucket, valid for {@link DOCUMENT_URL_TTL_SECONDS}.
   * Short for the reason a shop's are: a URL pasted into a chat should stop
   * working before anyone else opens it. The page re-fetches to renew.
   *
   * Read apart from the courier row, and a failure answers "none" rather than
   * failing the file: a database that migration `0063` has not reached has no
   * such table, and the rest of the file must still open there.
   */
  private async courierDocuments(courierId: string): Promise<AdminCourierDetail['documents']> {
    const { data, error } = await this.db
      .from('courier_documents')
      .select('*')
      .eq('courier_id', courierId)
      .maybeSingle();
    if (error) {
      this.logger.warn(`Could not read the documents of courier ${courierId}: ${error.message}`);
      return [];
    }

    type Kind = AdminCourierDetail['documents'][number]['kind'];
    const paths = [
      { kind: 'id' as const, path: data?.id_document_path ?? null },
      { kind: 'licence' as const, path: data?.licence_document_path ?? null },
      { kind: 'insurance' as const, path: data?.insurance_document_path ?? null },
    ].filter((d): d is { kind: Kind; path: string } => d.path !== null);
    if (paths.length === 0) return [];

    const signed = await this.db.storage
      .from(COURIER_DOCUMENTS_BUCKET)
      .createSignedUrls(paths.map((d) => d.path), DOCUMENT_URL_TTL_SECONDS);
    if (signed.error) this.logger.warn(`Could not sign documents for courier ${courierId}: ${signed.error.message}`);
    // A file that fails to sign still appears, with no URL — the reviewer
    // should see that a document was submitted and cannot be opened, not that
    // none was submitted.
    return paths.map((d) => ({
      ...d,
      url: signed.data?.find((s) => s.path === d.path && !s.error)?.signedUrl ?? null,
    }));
  }

  async decideCourier(adminId: string, courierId: string, to: ReviewDecision, input: ReviewDecisionInput) {
    const courier = await unwrap<{ id: string; status: ApplicationStatus; fullName: string } | null>(
      this.db.from('couriers').select('id, status, fullName:full_name').eq('id', courierId).maybeSingle()
    );
    if (!courier) throw new NotFoundException(both('Livreur introuvable', 'Courier not found'));
    assertDecision(courier.status, to);

    // Same one-transaction guarantee as `decideVendor`. Losing approval also
    // takes them off shift in the same write — otherwise a suspended courier
    // stays in the dispatch pool until they happen to toggle it themselves,
    // which a suspended courier has no reason to do.
    const updated = await unwrapRpc<Record<string, unknown>>(
      this.db.rpc('admin_decide_courier', {
        p_admin_id: adminId,
        p_courier_id: courierId,
        p_from: courier.status,
        p_to: to,
        // Cast because the generated RPC types model every argument as
        // non-null. `status_reason` is nullable and an approval with no note
        // attached is a real state, not a missing value to invent one for.
        p_reason: (input.reason ?? null) as string,
        p_action: AUDIT_ACTION_FOR.courier[to],
        p_label: courier.fullName,
      }),
      (error) => {
        if (error.code === DECIDED_BY_SOMEONE_ELSE) throw new BadRequestException(DECIDED_MEANWHILE);
        throw unexpectedDbError(error);
      }
    );

    this.logger.log(`Admin ${adminId} moved courier ${courierId} ("${courier.fullName}") from ${courier.status} to ${to}`);
    if (to === 'approved') await this.notify.applicationApproved('courier', courierId);
    if (to === 'changes_requested') await this.notify.applicationNeedsChanges('courier', courierId);
    if (to === 'rejected') await this.notify.applicationRefused('courier', courierId);
    return camelize(updated);
  }

  // ── users ─────────────────────────────────────────────────────────────────

  /**
   * The users directory (CDC §04's "supervision"). Read-only — nothing here
   * edits an account.
   *
   * `email` comes from `auth.users` through `authUsersReadonly`, on a **left**
   * join rather than an inner one: a profile whose auth row has gone should
   * still appear in the directory rather than silently vanish from it, since
   * that is exactly the state an administrator would want to notice.
   */
  async listUsers(query: UserQuery) {
    // An RPC because the filter and the count both span `auth.users`, which
    // `service_role` cannot read directly. `containsPattern` is not optional:
    // a bare `%${q}%` with `q = '%'` matches every row and hands over the whole
    // user table. See `common/sql/like.ts`.
    const page = await unwrap<{ items: unknown[]; total: number }>(
      this.db.rpc('admin_list_users', {
        p_role: query.role ?? undefined,
        p_pattern: query.search ? containsPattern(query.search) : undefined,
        p_limit: query.limit,
        p_offset: query.offset,
        p_sort: query.sort,
        p_dir: query.dir,
      })
    );
    return { items: await this.withAvatars(page.items), total: page.total, limit: query.limit, offset: query.offset };
  }

  /**
   * Each listed account's profile photo.
   *
   * Read here, for the one page being shown, rather than added to
   * `admin_list_users`: that function runs with its owner's rights, and a
   * column for a list's avatars is not a reason to redefine it. A miss costs
   * the photos, never the list.
   */
  private async withAvatars(items: unknown[]): Promise<unknown[]> {
    const ids = items.map((item) => (item as { id?: string }).id).filter((id): id is string => typeof id === 'string');
    if (ids.length === 0) return items;

    const { data, error } = await this.db.from('profiles').select('id, avatar_url').in('id', ids);
    if (error) {
      this.logger.warn(`User list served without photos: ${error.message}`);
      return items;
    }
    return mergeAvatars(items, data ?? []);
  }

  /**
   * One account, in full.
   *
   * ⚠️ The most sensitive read on this API: it hands one person's home
   * addresses, lifetime spend and order history to somebody else. That is what
   * a back office is for and it is guarded accordingly — but anyone adding a
   * field here should weigh whether an administrator genuinely needs it.
   */
  async userDetail(id: string): Promise<AdminUserDetail> {
    // `profiles` twice — the account, and whoever referred them. A table that
    // points at itself must be hinted by the *column*: PostgREST does not
    // resolve the self-referencing foreign key by its name (PGRST200, which
    // surfaced as a 500 on every user page), and `!referred_by` also picks the
    // direction — the one referrer, not the people this account referred.
    const fetched = await unwrap<any>(
      this.db
        .from('profiles')
        .select(
          `id, fullName:full_name, avatarUrl:avatar_url, memberSince:member_since, role,
           vendorId:vendor_id, courierId:courier_id, referredById:referred_by,
           referrer:profiles!referred_by(fullName:full_name)`
        )
        .eq('id', id)
        .maybeSingle()
    );
    if (!fetched) throw new NotFoundException(both('Utilisateur introuvable', 'User not found'));
    const base = camelize<any>(fetched);
    const referrer = one<any>(base.referrer);

    const [auth, linkedVendor, linkedCourier, addressRows, activity, recentOrders] = await Promise.all([
      unwrap<any[]>(this.db.rpc('admin_auth_users', { p_ids: [id] })),
      base.vendorId
        ? unwrap<any>(
            this.db
              .from('vendors')
              .select('id, name, slug, status, vendorType:vendor_type')
              .eq('id', base.vendorId)
              .maybeSingle()
          )
        : Promise.resolve(null),
      base.courierId
        ? unwrap<any>(
            this.db
              .from('couriers')
              .select('id, fullName:full_name, status, vehicle, isOnline:is_online')
              .eq('id', base.courierId)
              .maybeSingle()
          )
        : Promise.resolve(null),
      unwrap<any[]>(
        this.db
          .from('addresses')
          .select('id, label, street, city, postalCode:postal_code, lat, lng, isDefault:is_default')
          .eq('profile_id', id)
          .order('is_default', { ascending: false })
      ),
      unwrap<Record<string, any>>(this.db.rpc('admin_user_activity', { p_profile_id: id })),
      // Keeps cancellations, unlike the aggregates — "what happened lately"
      // should show an order that fell through.
      unwrap<any[]>(
        this.db
          .from('orders')
          .select('id, status, totalCad:total_cad, createdAt:created_at, vendors!inner(name)')
          .eq('customer_id', id)
          .order('created_at', { ascending: false })
          .limit(5)
      ),
    ]);

    const authRow = auth[0] ?? {};

    return {
      id: base.id,
      fullName: base.fullName,
      email: authRow.email ?? null,
      avatarUrl: base.avatarUrl,
      memberSince: base.memberSince,
      role: base.role,
      auth: {
        emailConfirmedAt: authRow.email_confirmed_at ?? null,
        lastSignInAt: authRow.last_sign_in_at ?? null,
        phone: authRow.phone ?? null,
        bannedUntil: authRow.banned_until ?? null,
      },
      vendor: linkedVendor ?? null,
      courier: linkedCourier ?? null,
      referredBy: base.referredById ? { id: base.referredById, fullName: referrer?.fullName ?? '—' } : null,
      referralCount: activity.referralCount ?? 0,
      addresses: addressRows,
      activity: {
        orderCount: activity.orderCount ?? 0,
        lifetimeSpendCad: activity.lifetimeSpendCad ?? 0,
        lastOrderAt: activity.lastOrderAt ?? null,
        recentOrders: recentOrders.map((o: any) => ({
          id: o.id,
          status: o.status,
          totalCad: num(o.totalCad),
          createdAt: o.createdAt,
          vendorName: one<any>(o.vendors)?.name ?? null,
        })),
      },
    } as AdminUserDetail;
  }

  /**
   * Block an account, or lift the block — any role but an administrator.
   *
   * The block is Supabase Auth's own ban: a far-future `ban_duration` refuses
   * every new sign-in (email code, Google, Apple) and every token refresh, so
   * the account is out within one access-token lifetime (an hour at most), and
   * the API's checkout refuses it at once. Nothing is deleted: orders, reviews
   * and the account stay as they were, and unblocking restores access.
   *
   * Ban first, audit second, because they cannot share a transaction (the ban
   * is an HTTP call to Auth). If the audit write fails, the ban is put back as
   * it was — an unlogged block is the one outcome this must not leave behind.
   */
  async setUserBlocked(adminId: string, userId: string, blocked: boolean, reason: string | undefined) {
    if (userId === adminId) throw new BadRequestException(both(
      'Vous ne pouvez pas bloquer votre propre compte',
      'You cannot block your own account'
    ));
    const profile = await unwrap<{ fullName: string | null; role: string | null } | null>(
      this.db.from('profiles').select('fullName:full_name, role').eq('id', userId).maybeSingle()
    );
    if (!profile) throw new NotFoundException(both('Utilisateur introuvable', 'User not found'));
    if (profile.role === 'admin') {
      throw new BadRequestException(both(
        'Un compte administrateur ne peut pas être bloqué depuis le tableau de bord',
        'An administrator account cannot be blocked from the dashboard'
      ));
    }

    await this.setBan(userId, blocked);
    try {
      await unwrapRpc<void>(
        this.db.rpc('admin_record_user_block', {
          p_admin_id: adminId,
          p_user_id: userId,
          p_blocked: blocked,
          p_reason: reason ?? '',
          p_label: profile.fullName ?? userId,
        })
      );
    } catch (error) {
      await this.setBan(userId, !blocked).catch((revert: unknown) =>
        this.logger.error(`Could not revert the ban on ${userId} after a failed audit write: ${String(revert)}`)
      );
      throw error;
    }
    return this.userDetail(userId);
  }

  /** ~100 years — Auth has no "forever", and a date nobody alive will reach is the same thing. */
  private async setBan(userId: string, blocked: boolean): Promise<void> {
    const { error } = await this.db.auth.admin.updateUserById(userId, { ban_duration: blocked ? '876000h' : 'none' });
    if (error) {
      this.logger.error(`Auth ban update failed for ${userId}: ${error.message}`);
      throw new InternalServerErrorException(both('Impossible de modifier le blocage de ce compte', 'Could not change the block on this account'));
    }
  }
}

/** `admin_decide_vendor` / `admin_decide_courier` raise this when the status moved under the reviewer. */
const DECIDED_BY_SOMEONE_ELSE = 'SGB06';

/**
 * ⚠️ Never let `error.message` reach the client: PostgREST echoes constraint
 * names, columns and sometimes offending values. The detail goes to the log.
 */
/** Two administrators on one file: the second to decide is told so, rather than overwriting the first. */
const DECIDED_MEANWHILE = both(
  'Ce dossier a été traité par quelqu’un d’autre pendant que vous l’examiniez',
  'This file was decided by someone else while you were reviewing it'
);

function unexpectedDbError(error: PostgrestError): Error {
  console.error('[postgrest]', error.code, error.message, error.details ?? '', error.hint ?? '');
  return new InternalServerErrorException(both('La requête à la base de données a échoué', 'Database request failed'));
}
