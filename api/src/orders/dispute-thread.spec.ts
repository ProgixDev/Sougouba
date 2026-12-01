import { BadRequestException, ConflictException, Logger, NotFoundException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';

import { AdminService } from '../admin/admin.service.js';
import { askDisputeSchema } from '../admin/dto/admin.dto.js';
import type { Db } from '../db/client.js';
import type { NotifyService } from '../notifications/notify.service.js';
import {
  assertDisputeAttachments,
  completeThread,
  createDisputeUpload,
  loadDisputeThreads,
  threadFromColumns,
} from './dispute-thread.js';
import { disputeMessageSchema, openDisputeSchema, replyDisputeSchema } from './dto/order.dto.js';
import { OrdersService } from './orders.service.js';

const ORDER = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';
const logger = { error: vi.fn(), warn: vi.fn() } as unknown as Logger;

/** A Storage that holds `files`, signs what it holds, and counts what it is asked. */
function storage(files: string[], opts: { failSigning?: string[] } = {}) {
  const calls = { exists: 0, signed: [] as string[][], uploads: [] as string[] };
  const bucket = {
    exists: async (path: string) => ((calls.exists += 1), { data: files.includes(path), error: null }),
    createSignedUrls: async (paths: string[]) => {
      calls.signed.push(paths);
      return {
        data: paths.map((path) =>
          opts.failSigning?.includes(path)
            ? { path, signedUrl: null, error: 'Object not found' }
            : { path, signedUrl: `https://signed.test/${path}`, error: null }
        ),
        error: null,
      };
    },
    createSignedUploadUrl: async (path: string) => {
      calls.uploads.push(path);
      return { data: { signedUrl: `https://upload.test/${path}` }, error: null };
    },
  };
  return { storage: { from: () => bucket }, calls };
}

describe('the photos a dispute message may carry', () => {
  it('are this order’s own, and are there', async () => {
    const s = storage([`${ORDER}/a.jpg`, `${ORDER}/b.png`]);
    await expect(
      assertDisputeAttachments(s as unknown as Db, ORDER, [`${ORDER}/a.jpg`, `${ORDER}/b.png`, `${ORDER}/a.jpg`], logger)
    ).resolves.toEqual([`${ORDER}/a.jpg`, `${ORDER}/b.png`]);
    // The duplicate is looked up once.
    expect(s.calls.exists).toBe(2);
  });

  it('are refused when they belong to another order — without asking Storage', async () => {
    const s = storage([`${OTHER}/a.jpg`]);
    await expect(assertDisputeAttachments(s as unknown as Db, ORDER, [`${OTHER}/a.jpg`], logger)).rejects.toBeInstanceOf(
      BadRequestException
    );
    expect(s.calls.exists).toBe(0);
  });

  it('are refused when the path climbs, nests, or names nothing', async () => {
    const s = storage([]);
    for (const path of [`${ORDER}/../${OTHER}/a.jpg`, `${ORDER}/nested/a.jpg`, `${ORDER}/`, 'a.jpg', `x${ORDER}/a.jpg`]) {
      await expect(assertDisputeAttachments(s as unknown as Db, ORDER, [path], logger)).rejects.toBeInstanceOf(
        BadRequestException
      );
    }
  });

  it('are refused when the upload never arrived', async () => {
    const s = storage([`${ORDER}/a.jpg`]);
    await expect(
      assertDisputeAttachments(s as unknown as Db, ORDER, [`${ORDER}/a.jpg`, `${ORDER}/never-sent.jpg`], logger)
    ).rejects.toThrow('Une photo n\'a pas été reçue');
  });

  it('none is fine', async () => {
    const s = storage([]);
    await expect(assertDisputeAttachments(s as unknown as Db, ORDER, undefined, logger)).resolves.toEqual([]);
    await expect(assertDisputeAttachments(s as unknown as Db, ORDER, [], logger)).resolves.toEqual([]);
  });

  it('get an upload path the API chose: under the order, a random name, the right extension', async () => {
    const s = storage([]);
    const upload = await createDisputeUpload(s as unknown as Db, ORDER, { contentType: 'image/png' });
    expect(upload.path).toMatch(new RegExp(`^${ORDER}/[0-9a-f-]{36}\\.png$`));
    expect(upload.uploadUrl).toBe(`https://upload.test/${upload.path}`);
  });
});

describe('what a message must contain', () => {
  it('opening: a reason, ten characters, three photos at most', () => {
    const ok = { reason: 'quality', message: 'Les bananes étaient noires.' };
    expect(openDisputeSchema.safeParse(ok).success).toBe(true);
    expect(openDisputeSchema.safeParse({ ...ok, attachments: ['a', 'b', 'c'] }).success).toBe(true);
    expect(openDisputeSchema.safeParse({ ...ok, attachments: ['a', 'b', 'c', 'd'] }).success).toBe(false);
    expect(openDisputeSchema.safeParse({ ...ok, message: 'court' }).success).toBe(false);
  });

  it('the shopper adding to it: words or a photo — a photo alone answers « avez-vous une photo ? »', () => {
    expect(disputeMessageSchema.safeParse({ message: 'Voici.' }).success).toBe(true);
    expect(disputeMessageSchema.safeParse({ attachments: ['a'] }).success).toBe(true);
    expect(disputeMessageSchema.safeParse({ message: '   ' }).success).toBe(false);
    expect(disputeMessageSchema.safeParse({}).success).toBe(false);
  });

  it('the shop: words, always', () => {
    expect(replyDisputeSchema.safeParse({ message: 'Le sac était complet.', attachments: ['a'] }).success).toBe(true);
    expect(replyDisputeSchema.safeParse({ message: '', attachments: ['a'] }).success).toBe(false);
  });

  it('the platform’s question: for one side, in words', () => {
    expect(askDisputeSchema.safeParse({ to: 'customer', message: 'Avez-vous une photo ?' }).success).toBe(true);
    expect(askDisputeSchema.safeParse({ to: 'admin', message: 'Avez-vous une photo ?' }).success).toBe(false);
    expect(askDisputeSchema.safeParse({ to: 'merchant', message: '?' }).success).toBe(false);
  });
});

/** `dispute_messages` rows as PostgREST returns them for the thread read. */
function threadDb(rows: Record<string, unknown>[] | null, error: { code: string; message: string } | null, s = storage([])) {
  const q = {
    select: () => q,
    in: () => q,
    order: () => q,
    then: (resolve: (v: unknown) => void) => resolve({ data: rows, error }),
  };
  return { db: { from: () => q, storage: s.storage } as unknown as Db, calls: s.calls };
}

describe('reading threads', () => {
  const rows = [
    { id: 'm1', orderId: ORDER, author: 'customer', kind: 'message', addressedTo: null, body: 'Bananes noires.', attachments: [`${ORDER}/a.jpg`, `${ORDER}/b.jpg`], createdAt: '2026-11-29T15:00:00Z' },
    { id: 'm2', orderId: ORDER, author: 'merchant', kind: 'message', addressedTo: null, body: 'Elles étaient jaunes.', attachments: [`${ORDER}/shop.jpg`], createdAt: '2026-11-29T15:10:00Z' },
    { id: 'm3', orderId: OTHER, author: 'customer', kind: 'message', addressedTo: null, body: 'En retard.', attachments: null, createdAt: '2026-11-29T16:00:00Z' },
  ];

  it('groups messages by dispute, in the order read, and signs every photo in one call', async () => {
    const { db, calls } = threadDb(rows, null);
    const threads = await loadDisputeThreads(db, [ORDER, OTHER]);
    expect(threads.get(ORDER)?.map((m) => m.id)).toEqual(['m1', 'm2']);
    expect(threads.get(OTHER)?.map((m) => m.id)).toEqual(['m3']);
    expect(threads.get(ORDER)?.[0].attachments).toEqual([
      { path: `${ORDER}/a.jpg`, url: `https://signed.test/${ORDER}/a.jpg` },
      { path: `${ORDER}/b.jpg`, url: `https://signed.test/${ORDER}/b.jpg` },
    ]);
    expect(threads.get(OTHER)?.[0].attachments).toEqual([]);
    expect(calls.signed).toHaveLength(1);
    expect(calls.signed[0]).toHaveLength(3);
  });

  it('keeps a photo that could not be signed, without a link', async () => {
    const { db } = threadDb(rows, null, storage([], { failSigning: [`${ORDER}/b.jpg`] }));
    const threads = await loadDisputeThreads(db, [ORDER]);
    expect(threads.get(ORDER)?.[0].attachments[1]).toEqual({ path: `${ORDER}/b.jpg`, url: null });
  });

  it('signs nothing when there is nothing to sign', async () => {
    const { db, calls } = threadDb([rows[2]], null);
    await loadDisputeThreads(db, [OTHER]);
    expect(calls.signed).toHaveLength(0);
  });

  it('answers no threads — not an error — on a database that does not have the table yet', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { db } = threadDb(null, { code: 'PGRST205', message: 'Could not find the table' });
    await expect(loadDisputeThreads(db, [ORDER])).resolves.toEqual(new Map());
  });

  it('still fails on any other database error', async () => {
    const { db } = threadDb(null, { code: '57014', message: 'canceling statement due to statement timeout' });
    await expect(loadDisputeThreads(db, [ORDER])).rejects.toThrow('La requête à la base de données a échoué');
  });

  it('rebuilds a thread from the dispute’s own columns when there are no rows', () => {
    const base = { orderId: ORDER, message: 'Bananes noires.', openedAt: '2026-11-29T15:00:00Z' };
    expect(threadFromColumns(base).map((m) => [m.author, m.body])).toEqual([['customer', 'Bananes noires.']]);
    expect(
      threadFromColumns({ ...base, merchantReply: 'Elles étaient jaunes.', answeredAt: '2026-11-29T15:10:00Z' }).map((m) => [
        m.author,
        m.body,
        m.createdAt,
      ])
    ).toEqual([
      ['customer', 'Bananes noires.', '2026-11-29T15:00:00Z'],
      ['merchant', 'Elles étaient jaunes.', '2026-11-29T15:10:00Z'],
    ]);
  });
});

describe('a thread written partly by an older server', () => {
  const dispute = {
    orderId: ORDER,
    message: 'Bananes noires.',
    openedAt: '2026-11-29T15:00:00Z',
    merchantReply: 'Elles étaient jaunes.',
    answeredAt: '2026-11-29T15:10:00Z',
  };
  const row = (id: string, author: 'customer' | 'merchant' | 'admin', createdAt: string, kind: 'message' | 'decision' = 'message') => ({
    id,
    author,
    kind,
    addressedTo: null,
    body: id,
    attachments: [],
    createdAt,
  });
  const read = (rows: ReturnType<typeof row>[] | undefined, d: { merchantReply?: string | null } = {}) =>
    completeThread(rows, { ...dispute, ...d }).map((m) => `${m.author}:${m.body}`);

  it('is the columns alone when there are no rows', () => {
    expect(read(undefined)).toEqual(['customer:Bananes noires.', 'merchant:Elles étaient jaunes.']);
    expect(read([], { merchantReply: null })).toEqual(['customer:Bananes noires.']);
  });

  it('is the rows alone when they hold both sides', () => {
    const rows = [row('c', 'customer', '2026-11-29T15:00:00Z'), row('m', 'merchant', '2026-11-29T15:10:00Z')];
    expect(completeThread(rows, dispute)).toBe(rows);
  });

  it('gets the shopper’s opening back when only a later message has a row', () => {
    expect(read([row('m', 'merchant', '2026-11-29T15:20:00Z')])).toEqual(['customer:Bananes noires.', 'merchant:m']);
  });

  it('gets the shop’s answer back, in its place, when the rows do not hold it', () => {
    expect(read([row('c', 'customer', '2026-11-29T15:00:00Z'), row('d', 'admin', '2026-11-29T16:00:00Z', 'decision')])).toEqual([
      'customer:c',
      'merchant:Elles étaient jaunes.',
      'admin:d',
    ]);
  });
});

/**
 * Enough of a database for the dispute actions: the caller's order (or not),
 * the caller's shop, the dispute, Storage, and the calls made to the two
 * functions. `rpcError` is what the next function call answers.
 */
function world(setup: {
  order?: { status: string; customerId?: string; vendorId?: string } | null;
  dispute?: boolean;
  files?: string[];
  rpcError?: { code: string; message: string } | null;
}) {
  const s = storage(setup.files ?? []);
  const rpc = vi.fn(async (_name: string, _args: Record<string, unknown>) => ({ data: {}, error: setup.rpcError ?? null }));
  const from = (table: string) => {
    const filters: Record<string, unknown> = {};
    const q = {
      select: () => q,
      eq: (column: string, value: unknown) => ((filters[column] = value), q),
      maybeSingle: async () => {
        if (table === 'vendors') return { data: filters.owner_id === 'owner-1' ? { id: 'shop-1' } : null, error: null };
        if (table === 'disputes') return { data: setup.dispute ? { orderId: ORDER } : null, error: null };
        if (table === 'orders') {
          const o = setup.order;
          const mine =
            o &&
            filters.id === ORDER &&
            (filters.customer_id === undefined || filters.customer_id === (o.customerId ?? 'customer-1')) &&
            (filters.vendor_id === undefined || filters.vendor_id === (o.vendorId ?? 'shop-1'));
          return { data: mine ? { id: ORDER, status: o.status } : null, error: null };
        }
        return { data: null, error: null };
      },
    };
    return q;
  };
  const db = { from, rpc, storage: s.storage } as unknown as Db;
  const notify = { disputeOpened: vi.fn(async () => undefined), disputeMessage: vi.fn(async () => undefined) };
  const unused = {} as never;
  const service = new OrdersService(db, unused, unused, unused, unused, notify as unknown as NotifyService, unused, unused, unused, unused);
  // The read that follows a write is not what these tests are about.
  vi.spyOn(service, 'byId').mockResolvedValue({ id: ORDER } as never);
  return { service, rpc, notify, calls: s.calls };
}

describe('a shopper’s dispute', () => {
  const input = { reason: 'quality' as const, message: 'Les bananes étaient noires.', attachments: [`${ORDER}/a.jpg`] };

  it('opens with its photos, in one database call, and tells the shop', async () => {
    const w = world({ order: { status: 'delivered' }, files: [`${ORDER}/a.jpg`] });
    await w.service.openDispute('customer-1', ORDER, input);
    expect(w.rpc).toHaveBeenCalledWith('dispute_open', {
      p_order_id: ORDER,
      p_customer_id: 'customer-1',
      p_reason: 'quality',
      p_message: 'Les bananes étaient noires.',
      p_attachments: [`${ORDER}/a.jpg`],
    });
    expect(w.notify.disputeOpened).toHaveBeenCalledWith(ORDER);
  });

  it('is refused on an order that has not arrived, or is not theirs — before anything is written', async () => {
    const pending = world({ order: { status: 'preparing' } });
    await expect(pending.service.openDispute('customer-1', ORDER, input)).rejects.toBeInstanceOf(BadRequestException);
    const stranger = world({ order: { status: 'delivered', customerId: 'someone-else' } });
    await expect(stranger.service.openDispute('customer-1', ORDER, input)).rejects.toBeInstanceOf(NotFoundException);
    expect(pending.rpc).not.toHaveBeenCalled();
    expect(stranger.rpc).not.toHaveBeenCalled();
  });

  it('is refused with a photo that was never uploaded — nothing is written', async () => {
    const w = world({ order: { status: 'delivered' }, files: [] });
    await expect(w.service.openDispute('customer-1', ORDER, input)).rejects.toBeInstanceOf(BadRequestException);
    expect(w.rpc).not.toHaveBeenCalled();
  });

  it('is a conflict the second time', async () => {
    const w = world({ order: { status: 'delivered' }, files: [`${ORDER}/a.jpg`], rpcError: { code: '23505', message: 'duplicate key' } });
    await expect(w.service.openDispute('customer-1', ORDER, input)).rejects.toBeInstanceOf(ConflictException);
    expect(w.notify.disputeOpened).not.toHaveBeenCalled();
  });

  it('takes more from the shopper, and tells the shop each time', async () => {
    const w = world({ order: { status: 'delivered' }, files: [`${ORDER}/b.jpg`] });
    await w.service.addToDisputeAsCustomer('customer-1', ORDER, { message: '', attachments: [`${ORDER}/b.jpg`] });
    expect(w.rpc).toHaveBeenCalledWith('dispute_post_message', {
      p_order_id: ORDER,
      p_author: 'customer',
      p_author_id: 'customer-1',
      p_body: '',
      p_attachments: [`${ORDER}/b.jpg`],
    });
    expect(w.notify.disputeMessage).toHaveBeenCalledWith(ORDER, 'customer');
  });

  it('says so in words when it is decided, full, or not there', async () => {
    const closed = world({ order: { status: 'delivered' }, rpcError: { code: 'SGB13', message: 'This dispute is closed' } });
    await expect(closed.service.addToDisputeAsCustomer('customer-1', ORDER, { message: 'Encore.' })).rejects.toThrow('Ce litige est clos.');
    const full = world({ order: { status: 'delivered' }, rpcError: { code: 'SGB14', message: 'limit' } });
    await expect(full.service.addToDisputeAsCustomer('customer-1', ORDER, { message: 'Encore.' })).rejects.toBeInstanceOf(ConflictException);
    const none = world({ order: { status: 'delivered' }, rpcError: { code: 'SGB05', message: 'No dispute' } });
    await expect(none.service.addToDisputeAsCustomer('customer-1', ORDER, { message: 'Encore.' })).rejects.toBeInstanceOf(NotFoundException);
    expect(closed.notify.disputeMessage).not.toHaveBeenCalled();
  });
});

describe('the shop’s side of a dispute', () => {
  it('writes in the thread as the shop, with its photos, and tells the shopper', async () => {
    const w = world({ order: { status: 'delivered' }, dispute: true, files: [`${ORDER}/shop.jpg`] });
    await w.service.replyToDispute('owner-1', ORDER, { message: 'Le sac était complet.', attachments: [`${ORDER}/shop.jpg`] });
    expect(w.rpc).toHaveBeenCalledWith('dispute_post_message', {
      p_order_id: ORDER,
      p_author: 'merchant',
      p_author_id: 'owner-1',
      p_body: 'Le sac était complet.',
      p_attachments: [`${ORDER}/shop.jpg`],
    });
    expect(w.notify.disputeMessage).toHaveBeenCalledWith(ORDER, 'merchant');
  });

  it('is refused on another shop’s order, like one that does not exist', async () => {
    const w = world({ order: { status: 'delivered', vendorId: 'shop-2' }, dispute: true });
    await expect(w.service.replyToDispute('owner-1', ORDER, { message: 'Bonjour.' })).rejects.toBeInstanceOf(NotFoundException);
    await expect(w.service.disputeUploadAsMerchant('owner-1', ORDER, { contentType: 'image/jpeg' })).rejects.toBeInstanceOf(NotFoundException);
    expect(w.rpc).not.toHaveBeenCalled();
  });

  it('gets no upload link for an order nobody has disputed', async () => {
    const w = world({ order: { status: 'delivered' }, dispute: false });
    await expect(w.service.disputeUploadAsMerchant('owner-1', ORDER, { contentType: 'image/jpeg' })).rejects.toBeInstanceOf(NotFoundException);
    expect(w.calls.uploads).toHaveLength(0);
  });

  it('gets one, under the order, when there is a dispute', async () => {
    const w = world({ order: { status: 'delivered' }, dispute: true });
    const upload = await w.service.disputeUploadAsMerchant('owner-1', ORDER, { contentType: 'image/webp' });
    expect(upload.path.startsWith(`${ORDER}/`)).toBe(true);
    expect(upload.path.endsWith('.webp')).toBe(true);
  });
});

describe('the platform asking a question', () => {
  function admin(rpcError: { code: string; message: string } | null = null) {
    const rpc = vi.fn(async (_name: string, _args: Record<string, unknown>) => ({ data: {}, error: rpcError }));
    const disputeQuestion = vi.fn(async () => undefined);
    const service = new AdminService({ rpc } as unknown as Db, {} as never, { disputeQuestion } as unknown as NotifyService);
    vi.spyOn(service, 'disputeDetail').mockResolvedValue({ orderId: ORDER } as never);
    return { service, rpc, disputeQuestion };
  }

  it('writes it as the platform, addressed to one side, and tells that side only', async () => {
    const h = admin();
    await h.service.askDisputeParty('admin-1', ORDER, { to: 'customer', message: 'Avez-vous une photo du produit ?' });
    expect(h.rpc).toHaveBeenCalledWith('dispute_post_message', {
      p_order_id: ORDER,
      p_author: 'admin',
      p_author_id: 'admin-1',
      p_body: 'Avez-vous une photo du produit ?',
      p_attachments: [],
      p_addressed_to: 'customer',
    });
    expect(h.disputeQuestion).toHaveBeenCalledTimes(1);
    expect(h.disputeQuestion).toHaveBeenCalledWith(ORDER, 'customer');
  });

  it('is refused on a decided dispute, and tells nobody', async () => {
    const h = admin({ code: 'SGB13', message: 'This dispute is closed' });
    await expect(h.service.askDisputeParty('admin-1', ORDER, { to: 'merchant', message: 'Une question tardive.' })).rejects.toBeInstanceOf(
      ConflictException
    );
    expect(h.disputeQuestion).not.toHaveBeenCalled();
  });
});
