import { BadRequestException, ConflictException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';

import { COURIER_DOCUMENTS_BUCKET } from '../catalog/media-paths.js';
import type { Db } from '../db/client.js';
import type { GeoService } from '../geo/geo.service.js';
import { CouriersService } from './couriers.service.js';
import { applyCourierSchema, courierDocumentUploadSchema } from './dto/courier.dto.js';

const USER = '11111111-1111-4111-8111-111111111111';
const COURIER = '33333333-3333-4333-8333-333333333333';

const BIKE = { fullName: 'Awa Diallo', phone: '514 555 0147', city: 'Montréal', postalCode: 'H2T 3B2', vehicle: 'bike' };
const SCOOTER = {
  ...BIKE,
  vehicle: 'scooter',
  plate: 'ABC 1234',
  licenceNumber: 'Z1234-567890-01',
  insurerName: 'Intact Assurance',
  insurancePolicy: 'POL-123456',
  insuranceExpiry: '12/2099',
};
const path = (kind: string) => `applications/${USER}/${kind}-0b5c1e0e-6f0a-4f43-9f43-2f1f0c3a1d11.jpg`;

/**
 * A database that has no courier for the account yet (or has one, with
 * `existing`), captures the arguments `courier_apply` is called with, and
 * answers it with `rpcError` when one is given.
 */
function fakeDb(opts: { existing?: boolean; rpcError?: { code: string; message: string } } = {}) {
  const rpcCalls: { name: string; args: Record<string, unknown> }[] = [];
  let created = false;
  const from = (table: string) => {
    const query = {
      select: () => query,
      eq: () => query,
      maybeSingle: () => {
        if (table === 'couriers') {
          const row = opts.existing || created ? { id: COURIER, rating: '0', user_id: USER } : null;
          return Promise.resolve({ data: row, error: null });
        }
        return Promise.resolve({ data: null, error: null });
      },
    };
    return query;
  };
  const rpc = (name: string, args: Record<string, unknown>) => {
    rpcCalls.push({ name, args });
    if (opts.rpcError) return Promise.resolve({ data: null, error: opts.rpcError });
    created = true;
    return Promise.resolve({ data: COURIER, error: null });
  };
  const createSignedUploadUrl = vi.fn((p: string) =>
    Promise.resolve({ data: { signedUrl: `https://storage.test/upload/${p}`, path: p, token: 't' }, error: null })
  );
  const storageFrom = vi.fn(() => ({ createSignedUploadUrl }));
  const db = { from, rpc, storage: { from: storageFrom } } as unknown as Db;
  const geo = { coordinatesFor: () => Promise.resolve({ lat: 45.52, lng: -73.6 }) } as unknown as GeoService;
  return { service: new CouriersService(db, geo), rpcCalls, storageFrom };
}

describe("a courier's documents: the upload", () => {
  it("signs an upload in the account's own folder of the private bucket, under a name the API chose", async () => {
    const { service, storageFrom } = fakeDb();
    const upload = await service.createDocumentUpload(USER, { kind: 'licence', contentType: 'image/jpeg' });
    expect(storageFrom).toHaveBeenCalledWith(COURIER_DOCUMENTS_BUCKET);
    expect(upload.path).toMatch(new RegExp(`^applications/${USER}/licence-[0-9a-f-]{36}\\.jpg$`));
    expect(upload.uploadUrl).toContain(upload.path);
  });

  it('refuses once the account has a courier file: nothing is added to a file under review', async () => {
    const { service, storageFrom } = fakeDb({ existing: true });
    await expect(service.createDocumentUpload(USER, { kind: 'id', contentType: 'application/pdf' })).rejects.toBeInstanceOf(
      ConflictException
    );
    expect(storageFrom).not.toHaveBeenCalled();
  });

  it('accepts the three kinds and the formats a browser opens, and nothing else', () => {
    for (const kind of ['id', 'licence', 'insurance']) {
      expect(courierDocumentUploadSchema.safeParse({ kind, contentType: 'application/pdf' }).success).toBe(true);
    }
    expect(courierDocumentUploadSchema.safeParse({ kind: 'bank', contentType: 'application/pdf' }).success).toBe(false);
    expect(courierDocumentUploadSchema.safeParse({ kind: 'id', contentType: 'image/gif' }).success).toBe(false);
  });
});

describe("a courier's documents: the application", () => {
  it('still accepts a file with no document — a build of the app from before they were asked for', () => {
    expect(applyCourierSchema.safeParse(BIKE).success).toBe(true);
    expect(applyCourierSchema.safeParse(SCOOTER).success).toBe(true);
  });

  it('refuses an empty path: a document is either attached or absent', () => {
    expect(applyCourierSchema.safeParse({ ...BIKE, idDocumentPath: '' }).success).toBe(false);
  });

  it('hands the documents to `courier_apply`', async () => {
    const { service, rpcCalls } = fakeDb();
    await service.apply(
      USER,
      applyCourierSchema.parse({
        ...SCOOTER,
        idDocumentPath: path('id'),
        licenceDocumentPath: path('licence'),
        insuranceDocumentPath: path('insurance'),
      })
    );
    expect(rpcCalls[0].name).toBe('courier_apply');
    expect(rpcCalls[0].args).toMatchObject({
      p_user_id: USER,
      p_id_document_path: path('id'),
      p_licence_document_path: path('licence'),
      p_insurance_document_path: path('insurance'),
    });
  });

  it('names no document argument when none was attached, so the call is the one an unmigrated database knows', async () => {
    const { service, rpcCalls } = fakeDb();
    await service.apply(USER, applyCourierSchema.parse(BIKE));
    expect(Object.keys(rpcCalls[0].args).filter((key) => key.includes('document'))).toEqual([]);
  });

  it("answers a path that is not this person's upload with a sentence, not a server error", async () => {
    const { service } = fakeDb({ rpcError: { code: '22023', message: 'document_not_found:licence' } });
    await expect(
      service.apply(USER, applyCourierSchema.parse({ ...SCOOTER, licenceDocumentPath: path('licence') }))
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});
