import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';

import type { Db } from '../db/client.js';
import type { NotifyService } from '../notifications/notify.service.js';
import { changedFields, CourierChangesService, requiredDocuments, type CourierFileFields } from './courier-changes.service.js';
import { courierChangeRequestSchema, updateCourierSchema } from './dto/courier.dto.js';

const NEXT_YEAR = `12/${new Date().getFullYear() + 1}`;
const IN_TWO_YEARS = `12/${new Date().getFullYear() + 2}`;

/** An approved scooter courier's file, with all three papers on it. */
const SCOOTER: CourierFileFields = {
  fullName: 'Mohamed K.',
  vehicle: 'scooter',
  plate: 'ABC 123',
  licenceNumber: 'L1234-567890-01',
  insurerName: 'Intact',
  policyNumber: 'POL-1',
  insuranceExpiry: NEXT_YEAR,
};
const BIKE: CourierFileFields = { fullName: 'Awa N.', vehicle: 'bike', plate: null, licenceNumber: null, insurerName: null, policyNumber: null, insuranceExpiry: null };
const ALL_PAPERS = { id: true, licence: true, insurance: true };

describe('what a change to a courier’s file changes', () => {
  it('compares the way a person reads: case and spacing are not a change, and nothing is an empty box', () => {
    expect(changedFields(SCOOTER, { ...SCOOTER, plate: 'abc  123 ', fullName: ' mohamed k. ' })).toEqual([]);
    expect(changedFields({ ...BIKE, plate: null }, { ...BIKE, plate: '' as unknown as null })).toEqual([]);
    expect(changedFields(SCOOTER, { ...SCOOTER, insuranceExpiry: IN_TWO_YEARS })).toEqual(['insuranceExpiry']);
  });

  it('names every field a new vehicle moves', () => {
    expect(changedFields(SCOOTER, BIKE)).toEqual(['fullName', 'vehicle', 'plate', 'licenceNumber', 'insurerName', 'policyNumber', 'insuranceExpiry']);
  });
});

describe('the papers a change must come with', () => {
  it('asks a renewed insurance for the new proof of insurance, and nothing else', () => {
    expect(requiredDocuments(SCOOTER, ALL_PAPERS, { ...SCOOTER, insuranceExpiry: IN_TWO_YEARS })).toEqual(['insurance']);
    expect(requiredDocuments(SCOOTER, ALL_PAPERS, { ...SCOOTER, policyNumber: 'POL-2' })).toEqual(['insurance']);
  });

  it('asks a new name for a piece of ID', () => {
    expect(requiredDocuments(SCOOTER, ALL_PAPERS, { ...SCOOTER, fullName: 'Mohamed Kaba' })).toEqual(['id']);
  });

  it('asks nothing of a courier who goes down to a bike', () => {
    expect(requiredDocuments(SCOOTER, ALL_PAPERS, { ...BIKE, fullName: SCOOTER.fullName })).toEqual([]);
  });

  it('asks a bike that becomes a scooter for a licence and insurance', () => {
    expect(requiredDocuments(BIKE, { id: true, licence: false, insurance: false }, { ...SCOOTER, fullName: BIKE.fullName })).toEqual(['licence', 'insurance']);
  });

  it('asks a scooter that becomes a car for the car’s insurance — the licence on file still stands', () => {
    expect(requiredDocuments(SCOOTER, ALL_PAPERS, { ...SCOOTER, vehicle: 'car', plate: 'CAR 999' })).toEqual(['insurance']);
  });

  it('asks a new plate for insurance, and a new licence number for the licence', () => {
    expect(requiredDocuments(SCOOTER, ALL_PAPERS, { ...SCOOTER, plate: 'XYZ 789' })).toEqual(['insurance']);
    expect(requiredDocuments(SCOOTER, ALL_PAPERS, { ...SCOOTER, licenceNumber: 'L9999-000000-09' })).toEqual(['licence']);
  });

  it('asks for a paper the file never had, whatever the change', () => {
    expect(requiredDocuments(SCOOTER, { id: true, licence: false, insurance: false }, { ...SCOOTER, fullName: 'Mohamed Kaba' })).toEqual(['id', 'licence', 'insurance']);
  });
});

describe('what a courier may send', () => {
  const renew = { fullName: 'Mohamed K.', vehicle: 'scooter', plate: 'ABC 123', licenceNumber: 'L1234-567890-01', insurerName: 'Intact', insurancePolicy: 'POL-2', insuranceExpiry: IN_TWO_YEARS };

  it('is a whole file: a motor vehicle with its plate, licence and insurance that has not run out', () => {
    expect(courierChangeRequestSchema.safeParse(renew).success).toBe(true);
    expect(courierChangeRequestSchema.safeParse({ fullName: 'Awa N.', vehicle: 'bike' }).success).toBe(true);
    expect(courierChangeRequestSchema.safeParse({ ...renew, plate: '' }).success).toBe(false);
    expect(courierChangeRequestSchema.safeParse({ ...renew, insuranceExpiry: '01/2020' }).success).toBe(false);
    expect(courierChangeRequestSchema.safeParse({ ...renew, insuranceExpiry: '2028-01' }).success).toBe(false);
    expect(courierChangeRequestSchema.safeParse({ ...renew, vehicle: 'truck' }).success).toBe(false);
  });

  it('no longer includes the name in what a courier changes freely', () => {
    // Dropped, as any field the schema does not know: alone, it leaves nothing to change.
    expect(updateCourierSchema.safeParse({ fullName: 'Quelqu’un d’autre' }).success).toBe(false);
    const parsed = updateCourierSchema.safeParse({ fullName: 'Quelqu’un d’autre', phone: '514 555 0100' });
    expect(parsed.success && parsed.data).toEqual({ phone: '514 555 0100' });
  });
});

/**
 * A database with one courier file, their change requests, and Storage — as
 * far as the service uses them.
 */
function world(
  setup: {
    file?: CourierFileFields;
    status?: string;
    onFile?: { id?: boolean; licence?: boolean; insurance?: boolean };
    requests?: Record<string, unknown>[];
    rpc?: { data: unknown; error: { code: string; message: string } | null };
    unsignable?: string[];
    hasTable?: boolean;
  } = {}
) {
  const file = setup.file ?? SCOOTER;
  const papers = { id: true, licence: true, insurance: true, ...(setup.onFile ?? {}) };
  const removed: string[] = [];
  const rpc = vi.fn(async (_name: string, _args?: Record<string, unknown>) => setup.rpc ?? { data: { id: 'request-1', dropped: [] }, error: null });
  const from = (table: string) => {
    const filters: Record<string, unknown> = {};
    const q: any = {
      select: () => q,
      eq: (column: string, value: unknown) => ((filters[column] = value), q),
      order: () => q,
      limit: () => q,
      maybeSingle: async () => {
        if (table === 'couriers') {
          return {
            data: {
              id: 'courier-1',
              status: setup.status ?? 'approved',
              fullName: file.fullName,
              vehicle: file.vehicle,
              plate: file.plate,
              licenceNumber: file.licenceNumber,
              courier_insurance: file.insurerName ? { insurerName: file.insurerName, policyNumber: file.policyNumber, expiry: file.insuranceExpiry } : null,
              courier_documents: {
                id_document_path: papers.id ? 'applications/user-1/id-old.jpg' : null,
                licence_document_path: papers.licence ? 'applications/user-1/licence-old.jpg' : null,
                insurance_document_path: papers.insurance ? 'applications/user-1/insurance-old.jpg' : null,
              },
            },
            error: null,
          };
        }
        if (setup.hasTable === false) return { data: null, error: { code: 'PGRST205', message: 'Could not find the table' } };
        const rows = (setup.requests ?? []).filter((r) => (filters.status ? r.status === filters.status : true));
        return { data: rows[0] ?? null, error: null };
      },
    };
    return q;
  };
  const storage = {
    from: () => ({
      remove: async (paths: string[]) => (removed.push(...paths), { error: null }),
      createSignedUrls: async (paths: string[]) => ({
        data: paths.map((path) => (setup.unsignable?.includes(path) ? { path, signedUrl: null, error: 'x' } : { path, signedUrl: `https://storage.test/${path}?signed`, error: null })),
        error: null,
      }),
      createSignedUploadUrl: async (path: string) => ({ data: { signedUrl: `https://storage.test/upload/${path}` }, error: null }),
    }),
  };
  const courierChangeDecided = vi.fn(async () => undefined);
  const service = new CourierChangesService({ from, rpc, storage } as unknown as Db, { courierChangeDecided } as unknown as NotifyService);
  vi.spyOn((service as unknown as { logger: { log: () => void; warn: () => void } }).logger, 'log').mockImplementation(() => undefined);
  vi.spyOn((service as unknown as { logger: { log: () => void; warn: () => void } }).logger, 'warn').mockImplementation(() => undefined);
  return { service, rpc, removed, courierChangeDecided };
}

const NEW_INSURANCE = 'applications/user-1/insurance-new.jpg';
const renewal = { fullName: SCOOTER.fullName, vehicle: 'scooter' as const, plate: 'ABC 123', licenceNumber: SCOOTER.licenceNumber!, insurerName: 'Intact', insurancePolicy: 'POL-2', insuranceExpiry: IN_TWO_YEARS };

describe('a courier asking for their file to be changed', () => {
  it('sends the whole request to the database, with the paper the change calls for', async () => {
    const w = world();
    await w.service.request('user-1', { ...renewal, insuranceDocumentPath: NEW_INSURANCE, note: 'Assurance renouvelée' });
    expect(w.rpc).toHaveBeenCalledWith('courier_request_change', {
      p_user_id: 'user-1',
      p_full_name: 'Mohamed K.',
      p_vehicle: 'scooter',
      p_plate: 'ABC 123',
      p_licence_number: 'L1234-567890-01',
      p_insurer_name: 'Intact',
      p_policy_number: 'POL-2',
      p_insurance_expiry: IN_TWO_YEARS,
      p_id_document_path: undefined,
      p_licence_document_path: undefined,
      p_insurance_document_path: NEW_INSURANCE,
      p_note: 'Assurance renouvelée',
    });
  });

  it('is refused without the paper, in a sentence that says which', async () => {
    const w = world();
    await expect(w.service.request('user-1', renewal)).rejects.toThrow('preuve d’assurance');
    await expect(w.service.request('user-1', { ...renewal, insurancePolicy: 'POL-1', insuranceExpiry: NEXT_YEAR, fullName: 'Mohamed Kaba' })).rejects.toThrow('pièce d’identité');
    expect(w.rpc).not.toHaveBeenCalled();
  });

  it('is refused when it changes nothing', async () => {
    const w = world();
    const same = { ...renewal, insurancePolicy: 'POL-1', insuranceExpiry: NEXT_YEAR };
    await expect(w.service.request('user-1', same)).rejects.toBeInstanceOf(BadRequestException);
    await expect(w.service.request('user-1', same)).rejects.toThrow('Rien à modifier');
    expect(w.rpc).not.toHaveBeenCalled();
  });

  it('goes down to a bike with no paper at all, and states no plate, licence or insurance', async () => {
    const w = world();
    await w.service.request('user-1', { fullName: SCOOTER.fullName, vehicle: 'bike', plate: 'ABC 123', insuranceDocumentPath: NEW_INSURANCE });
    expect(w.rpc.mock.calls[0][1]).toMatchObject({ p_vehicle: 'bike', p_plate: null, p_licence_number: null, p_insurer_name: null, p_insurance_expiry: null, p_insurance_document_path: undefined });
  });

  it('is only for an approved file', async () => {
    for (const status of ['pending', 'changes_requested', 'suspended', 'rejected']) {
      const w = world({ status });
      await expect(w.service.request('user-1', { ...renewal, insuranceDocumentPath: NEW_INSURANCE })).rejects.toBeInstanceOf(ConflictException);
      await expect(w.service.createDocumentUpload('user-1', { kind: 'insurance', contentType: 'image/jpeg' })).rejects.toBeInstanceOf(ConflictException);
      expect(w.rpc).not.toHaveBeenCalled();
    }
  });

  it('removes the papers of the request it replaces', async () => {
    const w = world({ rpc: { data: { id: 'request-2', dropped: ['applications/user-1/insurance-first-try.jpg'] }, error: null } });
    await w.service.request('user-1', { ...renewal, insuranceDocumentPath: NEW_INSURANCE });
    expect(w.removed).toEqual(['applications/user-1/insurance-first-try.jpg']);
  });

  it('says so when a paper it names was not received', async () => {
    const w = world({ rpc: { data: null, error: { code: '22023', message: 'document_not_found:insurance' } } });
    await expect(w.service.request('user-1', { ...renewal, insuranceDocumentPath: NEW_INSURANCE })).rejects.toThrow('n’a pas été reçu');
  });

  it('is handed an upload under its own account’s folder, named by the API', async () => {
    const slot = await world().service.createDocumentUpload('user-1', { kind: 'insurance', contentType: 'image/jpeg' });
    expect(slot.path).toMatch(/^applications\/user-1\/insurance-[0-9a-f-]{36}\.(jpg|jpeg)$/);
  });
});

const ROW = {
  id: 'request-1',
  courier_id: 'courier-1',
  status: 'pending',
  full_name: 'Mohamed K.',
  vehicle: 'scooter',
  plate: 'ABC 123',
  licence_number: 'L1234-567890-01',
  insurer_name: 'Intact',
  policy_number: 'POL-2',
  insurance_expiry: IN_TWO_YEARS,
  id_document_path: null,
  licence_document_path: null,
  insurance_document_path: NEW_INSURANCE,
  note: 'Assurance renouvelée',
  previous: { ...SCOOTER },
  created_at: '2026-12-01T15:00:00.000Z',
  reviewed_at: null,
  review_note: null,
};

describe('what a courier reads about their request', () => {
  it('is the one waiting: what it asks, what that changes, which papers came with it — not where they are', async () => {
    const latest = await world({ requests: [ROW] }).service.latest('user-1');
    expect(latest).toMatchObject({
      id: 'request-1',
      status: 'pending',
      changed: ['policyNumber', 'insuranceExpiry'],
      documents: { id: false, licence: false, insurance: true },
      requested: { vehicle: 'scooter', insuranceExpiry: IN_TWO_YEARS },
    });
    expect(JSON.stringify(latest)).not.toContain('applications/');
  });

  it('is the refusal, with its reason, until a new request takes its place', async () => {
    const latest = await world({ requests: [{ ...ROW, status: 'rejected', review_note: 'Photo illisible', reviewed_at: '2026-12-01T16:00:00.000Z' }] }).service.latest('user-1');
    expect(latest).toMatchObject({ status: 'rejected', reviewNote: 'Photo illisible' });
  });

  it('is nothing after a cancellation, or when there never was one', async () => {
    expect(await world({ requests: [{ ...ROW, status: 'cancelled' }] }).service.latest('user-1')).toBeNull();
    expect(await world().service.latest('user-1')).toBeNull();
  });

  it('cancelling takes the waiting request’s papers with it, and says when there is none', async () => {
    const w = world({ rpc: { data: { cancelled: true, dropped: [NEW_INSURANCE] }, error: null } });
    await expect(w.service.cancel('user-1')).resolves.toEqual({ cancelled: true });
    expect(w.removed).toEqual([NEW_INSURANCE]);
    await expect(world({ rpc: { data: { cancelled: false, dropped: [] }, error: null } }).service.cancel('user-1')).rejects.toBeInstanceOf(NotFoundException);
  });
});

describe('the back office reading and deciding a request', () => {
  it('reads what the file said, what is asked, what differs, and a signed link to each paper sent', async () => {
    const request = await world({ requests: [ROW] }).service.pendingFor('courier-1');
    expect(request).toMatchObject({
      id: 'request-1',
      courierName: 'Mohamed K.',
      previous: { insuranceExpiry: NEXT_YEAR, policyNumber: 'POL-1' },
      requested: { insuranceExpiry: IN_TWO_YEARS, policyNumber: 'POL-2' },
      changed: ['policyNumber', 'insuranceExpiry'],
      documents: [{ kind: 'insurance', url: `https://storage.test/${NEW_INSURANCE}?signed` }],
    });
  });

  it('shows a paper that cannot be signed as sent, with no link', async () => {
    const request = await world({ requests: [ROW], unsignable: [NEW_INSURANCE] }).service.pendingFor('courier-1');
    expect(request?.documents).toEqual([{ kind: 'insurance', url: null }]);
  });

  it('is nothing — and does not fail the file — when none is waiting or the table is not there yet', async () => {
    expect(await world().service.pendingFor('courier-1')).toBeNull();
    expect(await world({ hasTable: false }).service.pendingFor('courier-1')).toBeNull();
  });

  it('approving writes it in one call, removes the papers it replaced, and tells the courier', async () => {
    const w = world({ rpc: { data: { courierId: 'courier-1', status: 'approved', removed: ['applications/user-1/insurance-old.jpg'] }, error: null } });
    await expect(w.service.decide('admin-1', 'request-1', true)).resolves.toEqual({ id: 'request-1', courierId: 'courier-1', status: 'approved' });
    expect(w.rpc).toHaveBeenCalledWith('admin_decide_courier_change', { p_admin_id: 'admin-1', p_request_id: 'request-1', p_approve: true, p_note: null });
    expect(w.removed).toEqual(['applications/user-1/insurance-old.jpg']);
    expect(w.courierChangeDecided).toHaveBeenCalledWith('courier-1', true);
  });

  it('refusing passes the reason, removes the papers that were never accepted, and tells the courier', async () => {
    const w = world({ rpc: { data: { courierId: 'courier-1', status: 'rejected', removed: [NEW_INSURANCE] }, error: null } });
    await w.service.decide('admin-1', 'request-1', false, 'Photo illisible');
    expect(w.rpc.mock.calls[0][1]).toMatchObject({ p_approve: false, p_note: 'Photo illisible' });
    expect(w.removed).toEqual([NEW_INSURANCE]);
    expect(w.courierChangeDecided).toHaveBeenCalledWith('courier-1', false);
  });

  it.each([
    ['SGB06', ConflictException, 'n’est plus en attente'],
    ['SGB05', NotFoundException, 'introuvable'],
    ['22023', BadRequestException, 'motif du refus'],
  ])('says so, and tells nobody, when the database refuses (%s)', async (code, kind, words) => {
    const w = world({ rpc: { data: null, error: { code, message: 'x' } } });
    const attempt = w.service.decide('admin-1', 'request-1', false, 'x');
    await expect(attempt).rejects.toBeInstanceOf(kind);
    await expect(attempt).rejects.toThrow(words);
    expect(w.courierChangeDecided).not.toHaveBeenCalled();
    expect(w.removed).toEqual([]);
  });
});
