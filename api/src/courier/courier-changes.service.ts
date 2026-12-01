import { randomUUID } from 'node:crypto';

import { BadRequestException, ConflictException, Inject, Injectable, InternalServerErrorException, Logger, NotFoundException } from '@nestjs/common';
import type { PostgrestError } from '@supabase/supabase-js';

import type { Page } from '../catalog/dto/query.dto.js';
import { REGISTRATION_DOCUMENT_TYPES } from '../catalog/dto/vendor.dto.js';
import { COURIER_DOCUMENTS_BUCKET, removeReplaced } from '../catalog/media-paths.js';
import type { Db } from '../db/client.js';
import { DB } from '../db/db.module.js';
import { one } from '../db/embed.js';
import { NotifyService } from '../notifications/notify.service.js';
import type { CourierChangeRequestInput, CourierDocumentKind, CourierDocumentUploadInput } from './dto/courier.dto.js';
import { type Bilingual, both } from '../common/i18n/bilingual.js';

/**
 * A courier's file after it has been approved (migration 0084).
 *
 * The file is what an administrator cleared: this vehicle, this licence, this
 * insurance, this name. None of it could be changed afterwards — and insurance
 * runs out every year. A courier now asks for the change from the app, with the
 * papers it calls for, and **goes on working on the file as it stands** until
 * the back office has looked: approving writes the request onto the file,
 * refusing leaves it as it was and says why.
 */

/** What a file states and a request can change. `policyNumber`/`insurerName`/`insuranceExpiry` are null for a bike. */
export interface CourierFileFields {
  fullName: string;
  vehicle: 'bike' | 'scooter' | 'car';
  plate: string | null;
  licenceNumber: string | null;
  insurerName: string | null;
  policyNumber: string | null;
  insuranceExpiry: string | null;
}

export type CourierFileField = keyof CourierFileFields;

const FIELDS: CourierFileField[] = ['fullName', 'vehicle', 'plate', 'licenceNumber', 'insurerName', 'policyNumber', 'insuranceExpiry'];

/** How long a signed link to a paper lasts in the back office: the review's time, not a link to keep. */
const DOCUMENT_URL_TTL_SECONDS = 10 * 60;

/** `courier_request_change`, `admin_decide_courier_change`: no courier file, or no such request. */
const NOT_FOUND = 'SGB05';
/** …the file is not approved, or the request is no longer waiting. */
const WRONG_STATE = 'SGB06';
/** …a paper is not this account's upload, or a refusal has no reason. */
const INVALID = '22023';

type RequestRow = {
  id: string;
  courier_id: string;
  status: 'pending' | 'approved' | 'rejected' | 'cancelled';
  full_name: string;
  vehicle: CourierFileFields['vehicle'];
  plate: string | null;
  licence_number: string | null;
  insurer_name: string | null;
  policy_number: string | null;
  insurance_expiry: string | null;
  id_document_path: string | null;
  licence_document_path: string | null;
  insurance_document_path: string | null;
  note: string | null;
  previous: Partial<CourierFileFields> | null;
  created_at: string;
  reviewed_at: string | null;
  review_note: string | null;
};

const COLUMNS =
  'id, courier_id, status, full_name, vehicle, plate, licence_number, insurer_name, policy_number, insurance_expiry, id_document_path, licence_document_path, insurance_document_path, note, previous, created_at, reviewed_at, review_note';

/** Compared the way a person would: « abc 123 » and « ABC 123 » are one plate, and nothing is the same as an empty box. */
function same(a: unknown, b: unknown): boolean {
  const norm = (v: unknown) => (v === null || v === undefined ? '' : String(v).trim().replace(/\s+/g, ' ').toLowerCase());
  return norm(a) === norm(b);
}

/** What a request asks the file to say. A bike states no plate, licence or insurance, whatever was typed. */
function asked(row: Pick<RequestRow, 'full_name' | 'vehicle' | 'plate' | 'licence_number' | 'insurer_name' | 'policy_number' | 'insurance_expiry'>): CourierFileFields {
  const motor = row.vehicle !== 'bike';
  return {
    fullName: row.full_name,
    vehicle: row.vehicle,
    plate: motor ? row.plate : null,
    licenceNumber: motor ? row.licence_number : null,
    insurerName: motor ? row.insurer_name : null,
    policyNumber: motor ? row.policy_number : null,
    insuranceExpiry: motor ? row.insurance_expiry : null,
  };
}

/** Which fields differ between what a file said and what is asked. */
export function changedFields(before: Partial<CourierFileFields> | null | undefined, after: CourierFileFields): CourierFileField[] {
  return FIELDS.filter((field) => !same(before?.[field], after[field]));
}

/**
 * The papers a change must come with, given the file it is asked of.
 *
 * A new name is a new piece of ID. A motor vehicle that is new to the file, or
 * a different licence number, is a licence to show. And insurance follows the
 * vehicle: a different vehicle, a different plate, or anything about the policy
 * itself, is a proof of insurance to show — as is a renewal, which is a new
 * expiry. A paper the file never had is asked for too.
 */
export function requiredDocuments(
  file: CourierFileFields,
  onFile: Record<CourierDocumentKind, boolean>,
  request: CourierFileFields
): CourierDocumentKind[] {
  const changed = new Set(changedFields(file, request));
  const needed: CourierDocumentKind[] = [];
  if (changed.has('fullName')) needed.push('id');
  if (request.vehicle !== 'bike') {
    const newMotor = file.vehicle === 'bike';
    if (newMotor || changed.has('licenceNumber') || !onFile.licence) needed.push('licence');
    const insuranceMoved = ['vehicle', 'plate', 'insurerName', 'policyNumber', 'insuranceExpiry'].some((f) => changed.has(f as CourierFileField));
    if (insuranceMoved || !onFile.insurance) needed.push('insurance');
  }
  return needed;
}

const MISSING_PAPER: Record<CourierDocumentKind, Bilingual> = {
  id: both('Joignez une pièce d’identité au nouveau nom.', 'Attach a piece of ID in the new name.'),
  licence: both('Joignez une photo de votre permis de conduire.', 'Attach a photo of your driver’s licence.'),
  insurance: both('Joignez votre preuve d’assurance à jour.', 'Attach your current proof of insurance.'),
};

@Injectable()
export class CourierChangesService {
  private readonly logger = new Logger(CourierChangesService.name);

  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly notify: NotifyService
  ) {}

  // ── the courier's side ────────────────────────────────────────────────────

  /** The file as it stands: what it states, and which papers it carries. */
  private async fileOf(userId: string) {
    const { data, error } = await this.db
      .from('couriers')
      .select(
        `id, status, fullName:full_name, vehicle, plate, licenceNumber:licence_number,
         courier_insurance(insurerName:insurer_name, policyNumber:policy_number, expiry),
         courier_documents(id_document_path, licence_document_path, insurance_document_path)`
      )
      .eq('user_id', userId)
      .maybeSingle();
    if (error) throw unexpectedDbError(error);
    if (!data) throw new NotFoundException(both('Ce compte n’a pas de dossier livreur', 'This account has no courier file'));
    const row = data as Record<string, any>;
    const insurance = one<any>(row.courier_insurance);
    const documents = one<any>(row.courier_documents);
    const fields: CourierFileFields = {
      fullName: row.fullName,
      vehicle: row.vehicle,
      plate: row.plate ?? null,
      licenceNumber: row.licenceNumber ?? null,
      insurerName: insurance?.insurerName ?? null,
      policyNumber: insurance?.policyNumber ?? null,
      insuranceExpiry: insurance?.expiry ?? null,
    };
    return {
      id: row.id as string,
      status: row.status as string,
      fields,
      onFile: {
        id: Boolean(documents?.id_document_path),
        licence: Boolean(documents?.licence_document_path),
        insurance: Boolean(documents?.insurance_document_path),
      } satisfies Record<CourierDocumentKind, boolean>,
    };
  }

  /**
   * Somewhere to upload a paper that goes with a request: a one-shot signed
   * upload in the private bucket, under the account's own folder, named by the
   * API — the arrangement a registration uses (`CouriersService.createDocumentUpload`),
   * for the one moment that one refuses: a file already approved.
   */
  async createDocumentUpload(userId: string, input: CourierDocumentUploadInput) {
    const file = await this.fileOf(userId);
    if (file.status !== 'approved') throw new ConflictException(both(
      'Votre dossier doit être approuvé pour demander une modification.',
      'Your file must be approved before you can ask for a change.'
    ));

    const ext = REGISTRATION_DOCUMENT_TYPES[input.contentType];
    const path = `applications/${userId}/${input.kind}-${randomUUID()}.${ext}`;
    const { data, error } = await this.db.storage.from(COURIER_DOCUMENTS_BUCKET).createSignedUploadUrl(path);
    if (error || !data) throw new InternalServerErrorException(both('Impossible de préparer l’envoi du fichier', 'Could not prepare the upload'));
    return { path, uploadUrl: data.signedUrl, contentType: input.contentType };
  }

  /**
   * The courier's latest request, as their screen reads it: the one waiting,
   * or the last one decided — a refusal is read with its reason until a new
   * request takes its place. Null when there has never been one, and after a
   * cancellation, which leaves nothing to say.
   *
   * Which papers came with it, never where they are: a path into a private
   * bucket is of no use to the phone.
   */
  async latest(userId: string) {
    const file = await this.fileOf(userId);
    const { data, error } = await this.db
      .from('courier_change_requests')
      .select(COLUMNS)
      .eq('courier_id', file.id)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error) throw unexpectedDbError(error);
    const row = data as unknown as RequestRow | null;
    if (!row || row.status === 'cancelled') return null;
    const requested = asked(row);
    return {
      id: row.id,
      status: row.status,
      createdAt: row.created_at,
      reviewedAt: row.reviewed_at,
      reviewNote: row.review_note,
      note: row.note,
      requested,
      // Against the file as it was when asked: an approved request still reads as what it changed.
      changed: changedFields(row.previous, requested),
      documents: {
        id: Boolean(row.id_document_path),
        licence: Boolean(row.licence_document_path),
        insurance: Boolean(row.insurance_document_path),
      },
    };
  }

  /**
   * A courier asks for their file to be changed.
   *
   * Refused here, in a sentence the app shows: a file that is not approved, a
   * request that changes nothing, a change sent without the paper it calls for
   * (`requiredDocuments`). Then the database takes it — a request already
   * waiting gives way — and what that one had uploaded is removed.
   */
  async request(userId: string, input: CourierChangeRequestInput) {
    const file = await this.fileOf(userId);
    if (file.status !== 'approved') throw new ConflictException(both(
      'Votre dossier doit être approuvé pour demander une modification.',
      'Your file must be approved before you can ask for a change.'
    ));

    const requested = asked({
      full_name: input.fullName,
      vehicle: input.vehicle,
      plate: input.plate ?? null,
      licence_number: input.licenceNumber ?? null,
      insurer_name: input.insurerName ?? null,
      policy_number: input.insurancePolicy ?? null,
      insurance_expiry: input.insuranceExpiry ?? null,
    });
    const sent: Record<CourierDocumentKind, string | undefined> = {
      id: input.idDocumentPath,
      licence: requested.vehicle === 'bike' ? undefined : input.licenceDocumentPath,
      insurance: requested.vehicle === 'bike' ? undefined : input.insuranceDocumentPath,
    };

    if (changedFields(file.fields, requested).length === 0 && !sent.id && !sent.licence && !sent.insurance) {
      throw new BadRequestException(both(
        'Rien à modifier : votre dossier indique déjà ces informations.',
        'Nothing to change: your file already says this.'
      ));
    }
    const missing = requiredDocuments(file.fields, file.onFile, requested).find((kind) => !sent[kind]);
    if (missing) throw new BadRequestException(MISSING_PAPER[missing]);

    const { data, error } = await this.db.rpc('courier_request_change', {
      p_user_id: userId,
      p_full_name: requested.fullName,
      p_vehicle: requested.vehicle,
      p_plate: requested.plate as string,
      p_licence_number: requested.licenceNumber as string,
      p_insurer_name: requested.insurerName as string,
      p_policy_number: requested.policyNumber as string,
      p_insurance_expiry: requested.insuranceExpiry as string,
      p_id_document_path: sent.id as string,
      p_licence_document_path: sent.licence as string,
      p_insurance_document_path: sent.insurance as string,
      p_note: (input.note ?? null) as string,
    });
    if (error) {
      if (error.code === NOT_FOUND) throw new NotFoundException(both('Ce compte n’a pas de dossier livreur', 'This account has no courier file'));
      if (error.code === WRONG_STATE) throw new ConflictException(both(
        'Votre dossier doit être approuvé pour demander une modification.',
        'Your file must be approved before you can ask for a change.'
      ));
      if (error.code === INVALID) throw new BadRequestException(both(
        'Un document n’a pas été reçu. Réessayez.',
        'A document was not received. Try again.'
      ));
      throw unexpectedDbError(error);
    }

    // The papers of the request this one replaced were never accepted: gone, best-effort.
    await removeReplaced(this.db, COURIER_DOCUMENTS_BUCKET, (data as { dropped?: string[] } | null)?.dropped ?? null, this.logger);
    this.logger.log(`Courier ${file.id} asked for a change to their file`);
    return this.latest(userId);
  }

  /** The courier takes back the request that is waiting. Its papers go with it. */
  async cancel(userId: string) {
    const { data, error } = await this.db.rpc('courier_cancel_change', { p_user_id: userId });
    if (error) throw unexpectedDbError(error);
    const result = data as { cancelled?: boolean; dropped?: string[] } | null;
    if (!result?.cancelled) throw new NotFoundException(both('Aucune demande en attente', 'No request waiting'));
    await removeReplaced(this.db, COURIER_DOCUMENTS_BUCKET, result.dropped ?? null, this.logger);
    return { cancelled: true as const };
  }

  // ── the back office's side ────────────────────────────────────────────────

  /** A request as the back office reads it: what the file said, what is asked, what differs, and the papers sent. */
  private view(row: RequestRow, extra: { courierName?: string | null; documents?: { kind: CourierDocumentKind; url: string | null }[] } = {}) {
    const requested = asked(row);
    return {
      id: row.id,
      courierId: row.courier_id,
      courierName: extra.courierName ?? row.previous?.fullName ?? requested.fullName,
      status: row.status,
      createdAt: row.created_at,
      reviewedAt: row.reviewed_at,
      reviewNote: row.review_note,
      note: row.note,
      previous: row.previous ?? {},
      requested,
      changed: changedFields(row.previous, requested),
      documents: extra.documents ?? [],
    };
  }

  /** The requests, for the back office's queue: waiting first when not narrowed, oldest first. */
  async list(query: { status?: RequestRow['status']; offset: number; limit: number }): Promise<Page<unknown>> {
    let q = this.db.from('courier_change_requests').select(`${COLUMNS}, couriers!inner(fullName:full_name)`, { count: 'exact' });
    if (query.status) q = q.eq('status', query.status);
    const { data, count, error } = await q
      .order('created_at', { ascending: query.status === 'pending' || !query.status })
      .order('id', { ascending: true })
      .range(query.offset, query.offset + query.limit - 1);
    if (error) throw unexpectedDbError(error);
    return {
      items: ((data ?? []) as unknown as (RequestRow & { couriers: unknown })[]).map((row) => {
        // Which papers came with it — the links are the detail's to sign.
        const sent = (['id', 'licence', 'insurance'] as const).filter((kind) => row[`${kind}_document_path`]);
        return { ...this.view(row, { courierName: one<any>(row.couriers)?.fullName ?? null }), documents: sent.map((kind) => ({ kind, url: null })) };
      }),
      total: count ?? 0,
      limit: query.limit,
      offset: query.offset,
    };
  }

  /** How many are waiting — the badge. Zero against a database the migration has not reached: a badge must not take the back office down. */
  async pendingCount(): Promise<number> {
    const { count, error } = await this.db.from('courier_change_requests').select('id', { count: 'exact', head: true }).eq('status', 'pending');
    return error ? 0 : (count ?? 0);
  }

  /**
   * The request waiting on a courier's file, with a signed link to each paper
   * it sent — or null. Never fails the file it is shown on: a database the
   * migration has not reached has no such table, and the file must still open.
   */
  async pendingFor(courierId: string) {
    const { data, error } = await this.db
      .from('courier_change_requests')
      .select(COLUMNS)
      .eq('courier_id', courierId)
      .eq('status', 'pending')
      .maybeSingle();
    if (error) {
      this.logger.warn(`Could not read the change request of courier ${courierId}: ${error.message}`);
      return null;
    }
    const row = data as unknown as RequestRow | null;
    if (!row) return null;

    const paths = (['id', 'licence', 'insurance'] as const)
      .map((kind) => ({ kind, path: row[`${kind}_document_path`] }))
      .filter((d): d is { kind: CourierDocumentKind; path: string } => d.path !== null);
    let documents: { kind: CourierDocumentKind; url: string | null }[] = [];
    if (paths.length > 0) {
      const signed = await this.db.storage.from(COURIER_DOCUMENTS_BUCKET).createSignedUrls(paths.map((d) => d.path), DOCUMENT_URL_TTL_SECONDS);
      if (signed.error) this.logger.warn(`Could not sign the papers of change request ${row.id}: ${signed.error.message}`);
      // A paper that fails to sign still appears, with no link: sent, and cannot be opened right now.
      documents = paths.map((d) => ({ kind: d.kind, url: signed.data?.find((s) => s.path === d.path && !s.error)?.signedUrl ?? null }));
    }
    return this.view(row, { documents });
  }

  /**
   * An administrator approves or refuses a request.
   *
   * One transaction for the decision, the file and the audit entry
   * (`admin_decide_courier_change`). Afterwards, outside it: the papers that no
   * longer belong anywhere are removed — the ones an approval replaced, or the
   * ones a refusal never accepted — and the courier is told.
   */
  async decide(adminId: string, requestId: string, approve: boolean, note?: string) {
    const { data, error } = await this.db.rpc('admin_decide_courier_change', {
      p_admin_id: adminId,
      p_request_id: requestId,
      p_approve: approve,
      p_note: (note ?? null) as string,
    });
    if (error) {
      if (error.code === NOT_FOUND) throw new NotFoundException(both('Demande introuvable', 'Request not found'));
      if (error.code === WRONG_STATE) throw new ConflictException(both(
        'Cette demande n’est plus en attente : elle a été traitée, annulée ou remplacée.',
        'This request is no longer waiting: it was decided, cancelled or replaced.'
      ));
      if (error.code === INVALID) throw new BadRequestException(both('Indiquez le motif du refus.', 'Give the reason for the refusal.'));
      throw unexpectedDbError(error);
    }
    const result = data as { courierId: string; status: 'approved' | 'rejected'; removed?: string[] };
    await removeReplaced(this.db, COURIER_DOCUMENTS_BUCKET, result.removed ?? null, this.logger);
    this.logger.log(`Admin ${adminId} ${approve ? 'approved' : 'refused'} change request ${requestId} of courier ${result.courierId}`);
    await this.notify.courierChangeDecided(result.courierId, approve);
    return { id: requestId, courierId: result.courierId, status: result.status };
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
