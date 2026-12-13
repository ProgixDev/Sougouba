import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';

import { reapplyVendorSchema } from '../catalog/dto/vendor.dto.js';
import { COURIER_DOCUMENTS_BUCKET, MERCHANT_DOCUMENTS_BUCKET } from '../catalog/media-paths.js';
import type { SpecialtiesService } from '../catalog/specialties.controller.js';
import { VendorsService } from '../catalog/vendors.service.js';
import type { Db } from '../db/client.js';
import type { GeoService } from '../geo/geo.service.js';
import { CouriersService } from './couriers.service.js';
import { applyCourierSchema } from './dto/courier.dto.js';

const USER = '11111111-1111-4111-8111-111111111111';
const FILE = '33333333-3333-4333-8333-333333333333';
const SPECIALTY = '44444444-4444-4444-8444-444444444444';

const SCOOTER = applyCourierSchema.parse({
  fullName: 'Awa Diallo',
  phone: '514 555 0147',
  city: 'Montréal',
  postalCode: 'H2T 3B2',
  vehicle: 'scooter',
  plate: 'ABC 1234',
  licenceNumber: 'Z1234-567890-01',
  insurerName: 'Intact Assurance',
  insurancePolicy: 'POL-123456',
  insuranceExpiry: '12/2099',
  licenceDocumentPath: `applications/${USER}/licence-new.jpg`,
});

const SHOP = {
  name: 'Roi de Kebda',
  specialtyId: SPECIALTY,
  isHalalCertified: true,
  street: '5445 Avenue de Gaspé',
  city: 'Montréal',
  postalCode: 'H2T 3B2',
  deliveryEtaMin: 30,
  legalName: 'Roi de Kebda Inc.',
  neq: '1234567890',
  gstNumber: '123456789 RT0001',
  qstNumber: '1234567890 TQ0001',
  contactName: 'Ilyes Zouaid',
  contactPhone: '514 555 0123',
  mapaqNumber: 'MAPAQ-12345',
  mapaqExpiresOn: '2099-12-31',
  payoutMethod: 'stripe' as const,
};

/**
 * A database holding one file in `status` for the account (a courier and a
 * shop alike), that captures RPC calls and Storage removals, and answers the
 * RPC with `rpcError` when one is given or with `replaced` otherwise.
 */
function fakeDb(opts: { status?: string | null; rpcError?: { code: string; message: string }; replaced?: string[] } = {}) {
  const status = opts.status === undefined ? 'changes_requested' : opts.status;
  const rpcCalls: { name: string; args: Record<string, unknown> }[] = [];
  const row = status === null ? null : { id: FILE, status, vendorType: 'restaurant', rating: '0' };
  const from = () => {
    const query = {
      select: () => query,
      eq: () => query,
      in: () => query,
      order: () => query,
      maybeSingle: () => Promise.resolve({ data: row, error: null }),
    };
    return query;
  };
  const rpc = (name: string, args: Record<string, unknown>) => {
    rpcCalls.push({ name, args });
    if (opts.rpcError) return Promise.resolve({ data: null, error: opts.rpcError });
    return Promise.resolve({ data: { id: FILE, replaced: opts.replaced ?? [] }, error: null });
  };
  const remove = vi.fn(() => Promise.resolve({ data: [], error: null }));
  const createSignedUploadUrl = vi.fn((p: string) =>
    Promise.resolve({ data: { signedUrl: `https://storage.test/upload/${p}`, path: p, token: 't' }, error: null })
  );
  const storageFrom = vi.fn(() => ({ remove, createSignedUploadUrl }));
  const db = { from, rpc, storage: { from: storageFrom } } as unknown as Db;
  const geo = { coordinatesFor: () => Promise.resolve({ lat: 45.52, lng: -73.6 }) } as unknown as GeoService;
  const specialties = {
    findActive: (id: string) => Promise.resolve(id === SPECIALTY ? { id, nameFr: 'Égyptien' } : null),
  } as unknown as SpecialtiesService;
  return {
    couriers: new CouriersService(db, geo),
    vendors: new VendorsService(db, geo, specialties),
    rpcCalls,
    remove,
    storageFrom,
  };
}

describe('a courier corrects their file', () => {
  it('may attach a document while the file waits for corrections — and only then', async () => {
    await expect(
      fakeDb({ status: 'changes_requested' }).couriers.createDocumentUpload(USER, { kind: 'licence', contentType: 'image/jpeg' })
    ).resolves.toMatchObject({ path: expect.stringMatching(new RegExp(`^applications/${USER}/licence-`)) });

    for (const status of ['pending', 'approved', 'rejected', 'suspended']) {
      await expect(
        fakeDb({ status }).couriers.createDocumentUpload(USER, { kind: 'licence', contentType: 'image/jpeg' })
      ).rejects.toBeInstanceOf(ConflictException);
    }
  });

  it('sends the whole application to `courier_reapply`, new document included', async () => {
    const { couriers, rpcCalls } = fakeDb();
    await couriers.reapply(USER, SCOOTER);
    expect(rpcCalls[0].name).toBe('courier_reapply');
    expect(rpcCalls[0].args).toMatchObject({
      p_user_id: USER,
      p_vehicle: 'scooter',
      p_licence_number: 'Z1234-567890-01',
      p_licence_document_path: `applications/${USER}/licence-new.jpg`,
      p_base_lat: 45.52,
    });
    // Not sent again, so not named: the function keeps the one on file.
    expect(rpcCalls[0].args.p_id_document_path).toBeUndefined();
  });

  it('removes the documents the correction replaced, from the private bucket', async () => {
    const replaced = [`applications/${USER}/licence-old.jpg`];
    const { couriers, remove, storageFrom } = fakeDb({ replaced });
    await couriers.reapply(USER, SCOOTER);
    expect(storageFrom).toHaveBeenCalledWith(COURIER_DOCUMENTS_BUCKET);
    expect(remove).toHaveBeenCalledWith(replaced);
  });

  it('touches no file when nothing was replaced', async () => {
    const { couriers, remove } = fakeDb({ replaced: [] });
    await couriers.reapply(USER, SCOOTER);
    expect(remove).not.toHaveBeenCalled();
  });

  it('answers each refusal of the database with a sentence, not a server error', async () => {
    const refused = (code: string, message: string) => fakeDb({ rpcError: { code, message } }).couriers.reapply(USER, SCOOTER);
    await expect(refused('SGB05', 'This account has no courier file')).rejects.toBeInstanceOf(NotFoundException);
    // Sent twice, or after an administrator closed the file meanwhile.
    await expect(refused('SGB06', 'This file is not waiting for corrections')).rejects.toBeInstanceOf(ConflictException);
    await expect(refused('22023', 'document_not_found:licence')).rejects.toBeInstanceOf(BadRequestException);
  });
});

describe('a merchant corrects their application', () => {
  it('may attach a document while the file waits for corrections — and only then', async () => {
    await expect(
      fakeDb({ status: 'changes_requested' }).vendors.createDocumentUpload(USER, { kind: 'mapaq', contentType: 'application/pdf' })
    ).resolves.toMatchObject({ path: expect.stringMatching(new RegExp(`^applications/${USER}/mapaq-`)) });

    for (const status of ['pending', 'approved', 'rejected', 'suspended', 'subscription_hold']) {
      await expect(
        fakeDb({ status }).vendors.createDocumentUpload(USER, { kind: 'mapaq', contentType: 'application/pdf' })
      ).rejects.toBeInstanceOf(ConflictException);
    }
  });

  it('needs no document sent again, and takes no shop type', () => {
    const parsed = reapplyVendorSchema.safeParse(SHOP);
    expect(parsed.success).toBe(true);
    expect(parsed.success && 'vendorType' in parsed.data).toBe(false);
  });

  it('still refuses an expired permit and a postal code that is not Canadian', () => {
    expect(reapplyVendorSchema.safeParse({ ...SHOP, mapaqExpiresOn: '2020-01-01' }).success).toBe(false);
    // The city is no longer compared with the postal code (migration 0091):
    // the province is checked when the address is geocoded.
    expect(reapplyVendorSchema.safeParse({ ...SHOP, postalCode: 'H7V 3Z1' }).success).toBe(true);
    expect(reapplyVendorSchema.safeParse({ ...SHOP, postalCode: 'W1A 1A1' }).success).toBe(false);
  });

  it('sends the application to `vendor_reapply` with the specialty resolved against the shop’s own type', async () => {
    const { vendors, rpcCalls } = fakeDb();
    await vendors
      .reapply(USER, reapplyVendorSchema.parse({ ...SHOP, mapaqDocumentPath: `applications/${USER}/mapaq-new.pdf` }))
      // The shop is re-read afterwards through a query this fake does not model.
      .catch(() => undefined);
    expect(rpcCalls[0].name).toBe('vendor_reapply');
    expect(rpcCalls[0].args).toMatchObject({
      p_owner_id: USER,
      p_specialty_id: SPECIALTY,
      p_specialty_fr: 'Égyptien',
      p_gst_number: '123456789RT0001',
      p_mapaq_document_path: `applications/${USER}/mapaq-new.pdf`,
    });
    expect(rpcCalls[0].args.p_id_document_path).toBeUndefined();
  });

  it('drops a bank letter that is no longer how the shop is paid', async () => {
    const { vendors, rpcCalls } = fakeDb();
    await vendors
      .reapply(USER, reapplyVendorSchema.parse({ ...SHOP, payoutMethod: 'stripe', bankDocumentPath: `applications/${USER}/bank-x.pdf` }))
      .catch(() => undefined);
    expect(rpcCalls[0].args.p_bank_document_path).toBeUndefined();
  });

  it('refuses a specialty that is not on this shop type’s list, before anything is written', async () => {
    const { vendors, rpcCalls } = fakeDb();
    await expect(
      vendors.reapply(USER, reapplyVendorSchema.parse({ ...SHOP, specialtyId: '55555555-5555-4555-8555-555555555555' }))
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(rpcCalls).toHaveLength(0);
  });

  it('says which paper is missing when the corrected file would lack one', async () => {
    const { vendors } = fakeDb({ rpcError: { code: '22023', message: 'document_missing:mapaq' } });
    await expect(vendors.reapply(USER, reapplyVendorSchema.parse(SHOP))).rejects.toThrow('Copie du permis MAPAQ requise');
  });

  it('removes the documents the correction replaced', async () => {
    const replaced = [`applications/${USER}/mapaq-old.pdf`];
    const { vendors, remove, storageFrom } = fakeDb({ replaced });
    await vendors.reapply(USER, reapplyVendorSchema.parse(SHOP)).catch(() => undefined);
    expect(storageFrom).toHaveBeenCalledWith(MERCHANT_DOCUMENTS_BUCKET);
    expect(remove).toHaveBeenCalledWith(replaced);
  });
});
