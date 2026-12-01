import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';

import type { Db } from '../db/client.js';
import { AdminService } from '../admin/admin.service.js';
import { reportShopIssueSchema, shopIssueMessageSchema } from '../admin/dto/admin.dto.js';
import type { NotifyService } from '../notifications/notify.service.js';
import { hydrateOrders } from './order-view.js';
import { OrdersService } from './orders.service.js';
import { shopIssueThread, type StoredShopIssueMessage } from './shop-issue-thread.js';

/**
 * A database with one shop (owned by `owner-1`), its orders, and the reports
 * already on them. Inserts land; a second report on an order is refused as the
 * real primary key refuses it.
 */
function world(
  setup: {
    orders?: Record<string, string>;
    issues?: Record<string, Record<string, unknown>>;
    /** What was written on the reports after their first words (`vendor_issue_messages`). */
    messages?: StoredShopIssueMessage[];
    hasTable?: boolean;
    /** False: a database the conversation's migration (0082) has not reached. */
    hasThreadTable?: boolean;
    /** The photos Storage holds, by path. */
    photos?: string[];
    /** Photos Storage holds and cannot sign a link for right now. */
    unsignable?: string[];
  } = {}
) {
  const orders = new Map(Object.entries(setup.orders ?? { 'order-1': 'shop-1', 'order-2': 'shop-2' }));
  const issues = new Map(Object.entries(setup.issues ?? {}));
  const messages = [...(setup.messages ?? [])];
  const missing = { data: null, error: { code: 'PGRST205', message: 'Could not find the table' } };
  const photos = new Set([...(setup.photos ?? []), ...(setup.unsignable ?? [])]);
  /** Storage, as the API uses it: is the photo there, a link to read it, somewhere to put a new one. */
  const storage = {
    from: (bucket: string) => ({
      exists: async (path: string) => ({ data: photos.has(path), error: null }),
      createSignedUrls: async (paths: string[]) => ({
        data: paths.map((path) => (setup.unsignable?.includes(path) ? { path, signedUrl: null, error: 'not found' } : { path, signedUrl: `https://storage.test/${bucket}/${path}?signed`, error: null })),
        error: null,
      }),
      createSignedUploadUrl: async (path: string) => ({ data: { signedUrl: `https://storage.test/upload/${bucket}/${path}` }, error: null }),
    }),
  };

  /** `vendor_issue_post`, as the database decides it: a report, still open, or a refusal with its code. */
  const rpc = vi.fn(async (name: string, args: Record<string, string>) => {
    if (name !== 'vendor_issue_post') throw new Error(`unexpected rpc ${name}`);
    const issue = issues.get(args.p_order_id);
    if (!issue) return { data: null, error: { code: 'SGB05', message: 'No shop issue on this order' } };
    if (issue.status !== 'open') return { data: null, error: { code: 'SGB17', message: 'This report is closed' } };
    const row = {
      id: `m${messages.length + 1}`,
      order_id: args.p_order_id,
      author: args.p_author as 'shop' | 'admin',
      body: args.p_body,
      attachments: (args.p_attachments as unknown as string[] | undefined) ?? [],
      created_at: `2026-12-01T10:0${messages.length}:00.000Z`,
    };
    messages.push(row);
    issue.awaiting_shop = args.p_author === 'admin';
    return { data: row, error: null };
  });

  const from = (table: string) => {
    const filters: Record<string, unknown> = {};
    let inserting: Record<string, unknown> | null = null;
    let listed: string[] | null = null;
    const q = {
      select: () => q,
      insert: (row: Record<string, unknown>) => ((inserting = row), q),
      eq: (column: string, value: unknown) => ((filters[column] = value), q),
      in: (_column: string, values: string[]) => {
        listed = values;
        if (table === 'vendor_issues') {
          if (setup.hasTable === false) return Promise.resolve(missing);
          return Promise.resolve({
            data: values.filter((id) => issues.has(id)).map((id) => ({ order_id: id, ...issues.get(id) })),
            error: null,
          });
        }
        if (table === 'vendor_issue_messages') {
          if (setup.hasThreadTable === false) return Promise.resolve(missing);
          // In no particular order: the reader sorts them.
          return Promise.resolve({ data: messages.filter((m) => values.includes(m.order_id)).reverse(), error: null });
        }
        // Everything else an order carries: nothing, for these orders.
        return Promise.resolve({ data: table === 'vendors' ? [{ id: 'shop-1', name: 'Épicerie Dakar' }] : [], error: null });
      },
      maybeSingle: () => {
        if (table === 'vendors') return Promise.resolve({ data: filters.owner_id === 'owner-1' ? { id: 'shop-1' } : null, error: null });
        if (table === 'orders') {
          const mine = orders.get(filters.id as string) === filters.vendor_id;
          return Promise.resolve({ data: mine ? { id: filters.id } : null, error: null });
        }
        if (table === 'vendor_issues' && inserting) {
          const id = inserting.order_id as string;
          if (issues.has(id)) return Promise.resolve({ data: null, error: { code: '23505', message: 'duplicate key' } });
          const row = { reason: inserting.reason, message: inserting.message, at: '2026-11-29T15:00:00.000Z', status: 'open', resolution: null, resolved_at: null, attachments: inserting.attachments ?? [] };
          issues.set(id, row);
          return Promise.resolve({ data: { order_id: id, ...row }, error: null });
        }
        // One order's report, read back after a message was added to it.
        if (table === 'vendor_issues') return Promise.resolve({ data: issues.get(filters.order_id as string) ?? null, error: null });
        return Promise.resolve({ data: null, error: null });
      },
    };
    void listed;
    return q;
  };
  const db = { from, rpc, storage } as unknown as Db;
  const unused = {} as never;
  const service = new OrdersService(db, unused, unused, unused, unused, unused, unused, unused, unused, unused);
  return { service, db, issues, messages, rpc };
}

/** A link Storage signed for a photo of a shop's report. */
const signed = (path: string) => `https://storage.test/shop-issue-attachments/${path}?signed`;

const report = { reason: 'courier_late' as const, message: 'Le livreur n’est jamais venu chercher la commande.' };

describe('a shop reporting a problem on an order', () => {
  it('is recorded, open, with what the shop wrote', async () => {
    const w = world();
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await expect(w.service.reportShopIssue('owner-1', 'order-1', report)).resolves.toEqual({
      reason: 'courier_late',
      message: report.message,
      at: '2026-11-29T15:00:00.000Z',
      status: 'open',
      resolution: null,
      resolvedAt: null,
      // The platform's turn, and a conversation of one message: the report itself.
      awaitingShop: false,
      messages: [{ id: 'report', author: 'shop', body: report.message, at: '2026-11-29T15:00:00.000Z', attachments: [] }],
    });
    expect(w.issues.get('order-1')).toMatchObject({ reason: 'courier_late', status: 'open' });
  });

  it('is refused on another shop’s order — with the answer an order that does not exist gets', async () => {
    const w = world();
    await expect(w.service.reportShopIssue('owner-1', 'order-2', report)).rejects.toBeInstanceOf(NotFoundException);
    await expect(w.service.reportShopIssue('owner-1', 'order-nowhere', report)).rejects.toBeInstanceOf(NotFoundException);
    expect(w.issues.size).toBe(0);
  });

  it('is refused for an account that owns no shop', async () => {
    await expect(world().service.reportShopIssue('someone-else', 'order-1', report)).rejects.toBeInstanceOf(NotFoundException);
  });

  it('is refused a second time on the same order: the first is what is being read', async () => {
    const w = world({ issues: { 'order-1': { reason: 'customer', message: 'Client injurieux au téléphone.', at: 'x', status: 'open', resolved_at: null } } });
    await expect(w.service.reportShopIssue('owner-1', 'order-1', report)).rejects.toBeInstanceOf(ConflictException);
    expect(w.issues.get('order-1')).toMatchObject({ reason: 'customer' });
  });

  it('needs a reason from the list and a few words', () => {
    expect(reportShopIssueSchema.safeParse(report).success).toBe(true);
    expect(reportShopIssueSchema.safeParse({ ...report, reason: 'missing_items' }).success).toBe(false);
    expect(reportShopIssueSchema.safeParse({ ...report, message: 'ok' }).success).toBe(false);
    // Trimmed before it is measured: five spaces are not a description.
    expect(reportShopIssueSchema.safeParse({ ...report, message: '     ' }).success).toBe(false);
  });
});

describe('who sees a shop’s report on an order', () => {
  const order = { id: 'order-1', vendor_id: 'shop-1', status: 'ready', subtotal_cad: '20', gst_cad: '1', qst_cad: '2', delivery_fee_cad: '5', total_cad: '28' };
  const issue = {
    reason: 'payment',
    message: 'Remboursement contesté.',
    at: '2026-11-29T15:00:00.000Z',
    status: 'resolved',
    resolution: 'Vérifié : le remboursement est à la charge de Sougouba.',
    resolved_at: '2026-11-29T16:00:00.000Z',
  };

  it('is the shop: its orders carry the report, and the platform’s answer beside it', async () => {
    const w = world({ issues: { 'order-1': issue } });
    const [view] = await hydrateOrders(w.db, [order], { revealPin: false, courierCard: false, shopIssue: true });
    expect((view as unknown as { shopIssue: unknown }).shopIssue).toEqual({
      reason: 'payment',
      message: 'Remboursement contesté.',
      at: '2026-11-29T15:00:00.000Z',
      status: 'resolved',
      resolution: 'Vérifié : le remboursement est à la charge de Sougouba.',
      resolvedAt: '2026-11-29T16:00:00.000Z',
      awaitingShop: false,
      // The same two, as a conversation: the answer is its closing line.
      messages: [
        { id: 'report', author: 'shop', body: 'Remboursement contesté.', at: '2026-11-29T15:00:00.000Z', attachments: [] },
        { id: 'resolution', author: 'admin', body: 'Vérifié : le remboursement est à la charge de Sougouba.', at: '2026-11-29T16:00:00.000Z', attachments: [], closing: true },
      ],
    });
  });

  it('is the shop, with what was said in between, in the order it was said', async () => {
    const w = world({
      issues: { 'order-1': { ...issue, awaiting_shop: true } },
      messages: [
        { id: 'm1', order_id: 'order-1', author: 'admin', body: 'De quel remboursement parlez-vous ?', created_at: '2026-11-29T15:10:00.000Z' },
        { id: 'm2', order_id: 'order-1', author: 'shop', body: 'Celui de 12 $ du 28 novembre.', created_at: '2026-11-29T15:20:00.000Z' },
        { id: 'elsewhere', order_id: 'order-9', author: 'shop', body: 'Une autre commande.', created_at: '2026-11-29T15:15:00.000Z' },
      ],
    });
    const [view] = await hydrateOrders(w.db, [order], { revealPin: false, courierCard: false, shopIssue: true });
    const shopIssue = (view as unknown as { shopIssue: { awaitingShop: boolean; messages: { id: string }[] } }).shopIssue;
    expect(shopIssue.messages.map((m) => m.id)).toEqual(['report', 'm1', 'm2', 'resolution']);
    expect(shopIssue.awaitingShop).toBe(true);
  });

  it('is its two ends, as before, on a database the conversation has not reached', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const w = world({ issues: { 'order-1': issue }, hasThreadTable: false });
    const [view] = await hydrateOrders(w.db, [order], { revealPin: false, courierCard: false, shopIssue: true });
    expect((view as unknown as { shopIssue: { messages: { id: string }[] } }).shopIssue.messages.map((m) => m.id)).toEqual(['report', 'resolution']);
  });

  it('is not the shopper or the courier: the field is not there at all', async () => {
    const w = world({ issues: { 'order-1': issue } });
    const [view] = await hydrateOrders(w.db, [order], { revealPin: true, courierCard: false });
    expect('shopIssue' in (view as object)).toBe(false);
  });

  it('is null for an order with none', async () => {
    const [view] = await hydrateOrders(world().db, [order], { revealPin: false, courierCard: false, shopIssue: true });
    expect((view as unknown as { shopIssue: unknown }).shopIssue).toBeNull();
  });

  it('does not take the shop’s order queue down on a database that does not have the table yet', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const [view] = await hydrateOrders(world({ hasTable: false }).db, [order], { revealPin: false, courierCard: false, shopIssue: true });
    expect((view as unknown as { shopIssue: unknown }).shopIssue).toBeNull();
  });
});

describe('a conversation on a shop’s report', () => {
  const open = { reason: 'courier_conduct', message: 'Hello test', at: '2026-12-01T09:00:00.000Z', status: 'open', resolution: null, resolved_at: null, awaiting_shop: true };

  it('takes the shop’s answer while the report is open, and gives the report back with the whole thread', async () => {
    const w = world({
      issues: { 'order-1': { ...open } },
      messages: [{ id: 'm0', order_id: 'order-1', author: 'admin', body: 'Que s’est-il passé ?', created_at: '2026-12-01T09:30:00.000Z' }],
    });
    const issue = (await w.service.replyToShopIssue('owner-1', 'order-1', { body: 'Le livreur a été impoli avec mon employé.' })) as {
      awaitingShop: boolean;
      messages: { author: string; body: string }[];
    };
    expect(w.rpc).toHaveBeenCalledWith('vendor_issue_post', {
      p_order_id: 'order-1',
      p_author: 'shop',
      p_author_id: 'owner-1',
      p_body: 'Le livreur a été impoli avec mon employé.',
    });
    expect(issue.messages.map((m) => `${m.author}: ${m.body}`)).toEqual([
      'shop: Hello test',
      'admin: Que s’est-il passé ?',
      'shop: Le livreur a été impoli avec mon employé.',
    ]);
    // The shop wrote last: it is the platform's turn again.
    expect(issue.awaitingShop).toBe(false);
  });

  it('refuses a message on another shop’s order, without asking the database to write', async () => {
    const w = world({ issues: { 'order-2': { ...open } } });
    await expect(w.service.replyToShopIssue('owner-1', 'order-2', { body: 'Bonjour' })).rejects.toBeInstanceOf(NotFoundException);
    expect(w.rpc).not.toHaveBeenCalled();
  });

  it('refuses a message on a closed report, and on an order that has none', async () => {
    const closed = world({ issues: { 'order-1': { ...open, status: 'resolved', resolution: 'Réglé.', resolved_at: '2026-12-01T10:00:00.000Z' } } });
    await expect(closed.service.replyToShopIssue('owner-1', 'order-1', { body: 'Encore une chose' })).rejects.toBeInstanceOf(ConflictException);
    expect(closed.messages).toHaveLength(0);
    await expect(world().service.replyToShopIssue('owner-1', 'order-1', { body: 'Bonjour' })).rejects.toBeInstanceOf(NotFoundException);
  });

  it('takes one word as a message, and nothing as none', () => {
    expect(shopIssueMessageSchema.safeParse({ body: 'Oui.' }).success).toBe(true);
    expect(shopIssueMessageSchema.safeParse({ body: '   ' }).success).toBe(false);
    expect(shopIssueMessageSchema.safeParse({ body: 'x'.repeat(2001) }).success).toBe(false);
  });

  it('reads first words, then what followed, then the closing answer — whatever order they are given in', () => {
    const thread = shopIssueThread({ message: 'Premier', at: 't0', resolution: 'Clos', resolvedAt: 't9' }, [
      { id: 'a', order_id: 'o', author: 'admin', body: 'Deuxième', created_at: 't1' },
    ]);
    expect(thread.map((m) => m.body)).toEqual(['Premier', 'Deuxième', 'Clos']);
    expect(thread.at(-1)).toMatchObject({ author: 'admin', closing: true });
    // Open: no closing line, however the columns are filled.
    expect(shopIssueThread({ message: 'Premier', at: 't0', resolution: null, resolvedAt: null })).toHaveLength(1);
  });

  describe('with photos', () => {
    const MINE = 'order-1/bag.jpg';
    const MINE_TOO = 'order-1/receipt.png';

    it('hands the shop somewhere to put a photo, under its own order only', async () => {
      const w = world();
      const slot = await w.service.shopIssueUpload('owner-1', 'order-1', { contentType: 'image/jpeg' });
      expect(slot.path).toMatch(/^order-1\/[0-9a-f-]{36}\.jpg$/);
      expect(slot.uploadUrl).toContain(`/shop-issue-attachments/${slot.path}`);
      await expect(w.service.shopIssueUpload('owner-1', 'order-2', { contentType: 'image/jpeg' })).rejects.toBeInstanceOf(NotFoundException);
    });

    it('keeps the photos sent with a report, and shows them in its first line through signed links', async () => {
      const w = world({ photos: [MINE, MINE_TOO] });
      vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      const issue = (await w.service.reportShopIssue('owner-1', 'order-1', { ...report, attachments: [MINE, MINE_TOO] })) as {
        messages: { attachments: unknown[] }[];
      };
      expect(w.issues.get('order-1')).toMatchObject({ attachments: [MINE, MINE_TOO] });
      expect(issue.messages[0].attachments).toEqual([
        { path: MINE, url: signed(MINE) },
        { path: MINE_TOO, url: signed(MINE_TOO) },
      ]);
      // The bare paths are not part of what the shop's screens are sent.
      expect('attachments' in issue).toBe(false);
    });

    it('refuses a report naming another order’s photo, or one that was never received — and records nothing', async () => {
      const w = world({ photos: ['order-2/theirs.jpg'] });
      await expect(w.service.reportShopIssue('owner-1', 'order-1', { ...report, attachments: ['order-2/theirs.jpg'] })).rejects.toBeInstanceOf(BadRequestException);
      await expect(w.service.reportShopIssue('owner-1', 'order-1', { ...report, attachments: ['order-1/../order-2/theirs.jpg'] })).rejects.toBeInstanceOf(BadRequestException);
      await expect(w.service.reportShopIssue('owner-1', 'order-1', { ...report, attachments: ['order-1/never-sent.jpg'] })).rejects.toBeInstanceOf(BadRequestException);
      expect(w.issues.size).toBe(0);
    });

    it('takes a photo with no words as a message', async () => {
      const w = world({ issues: { 'order-1': { ...open } }, photos: [MINE] });
      const issue = (await w.service.replyToShopIssue('owner-1', 'order-1', { body: '', attachments: [MINE] })) as {
        messages: { body: string; attachments: unknown[] }[];
      };
      expect(w.rpc).toHaveBeenCalledWith('vendor_issue_post', { p_order_id: 'order-1', p_author: 'shop', p_author_id: 'owner-1', p_body: '', p_attachments: [MINE] });
      expect(issue.messages.at(-1)).toMatchObject({ body: '', attachments: [{ path: MINE, url: signed(MINE) }] });
    });

    it('does not name the photos to the database when a message has none', async () => {
      const w = world({ issues: { 'order-1': { ...open } } });
      await w.service.replyToShopIssue('owner-1', 'order-1', { body: 'Bonjour' });
      // A database from before the photos does not know the argument.
      expect(w.rpc.mock.calls[0][1]).not.toHaveProperty('p_attachments');
    });

    it('refuses a message naming a photo that is not this order’s, and writes nothing', async () => {
      const w = world({ issues: { 'order-1': { ...open } }, photos: ['order-2/theirs.jpg'] });
      await expect(w.service.replyToShopIssue('owner-1', 'order-1', { body: 'Voyez', attachments: ['order-2/theirs.jpg'] })).rejects.toBeInstanceOf(BadRequestException);
      expect(w.rpc).not.toHaveBeenCalled();
    });

    it('shows a photo that cannot be signed as sent, without a link', async () => {
      const w = world({
        issues: { 'order-1': { ...open } },
        messages: [{ id: 'm1', order_id: 'order-1', author: 'admin', body: 'Voici le reçu.', attachments: [MINE, MINE_TOO], created_at: '2026-12-01T09:30:00.000Z' }],
        photos: [MINE],
        unsignable: [MINE_TOO],
      });
      const [view] = await hydrateOrders(w.db, [{ id: 'order-1', vendor_id: 'shop-1', status: 'ready', subtotal_cad: '20', gst_cad: '1', qst_cad: '2', delivery_fee_cad: '5', total_cad: '28' }], {
        revealPin: false,
        courierCard: false,
        shopIssue: true,
      });
      const thread = (view as unknown as { shopIssue: { messages: { attachments: unknown[] }[] } }).shopIssue.messages;
      expect(thread[1].attachments).toEqual([
        { path: MINE, url: signed(MINE) },
        { path: MINE_TOO, url: null },
      ]);
    });

    it('takes a message of words, of photos, or of both — three photos at most', () => {
      expect(shopIssueMessageSchema.safeParse({ attachments: [MINE] }).success).toBe(true);
      expect(shopIssueMessageSchema.safeParse({ body: 'Voyez', attachments: [MINE] }).success).toBe(true);
      expect(shopIssueMessageSchema.safeParse({ body: '', attachments: [] }).success).toBe(false);
      expect(shopIssueMessageSchema.safeParse({ attachments: ['a', 'b', 'c', 'd'] }).success).toBe(false);
      expect(reportShopIssueSchema.safeParse({ ...report, attachments: [MINE] }).success).toBe(true);
      expect(reportShopIssueSchema.safeParse({ ...report, attachments: ['a', 'b', 'c', 'd'] }).success).toBe(false);
    });
  });

  describe('from the back office', () => {
    function admin(post: { data: unknown; error: { code: string; message: string } | null }, setup: { report?: boolean; photos?: string[] } = {}) {
      const rpc = vi.fn(async () => post);
      const shopIssueReplied = vi.fn(async () => undefined);
      const from = () => {
        const q = { select: () => q, eq: () => q, maybeSingle: async () => ({ data: setup.report === false ? null : { order_id: 'order-1' }, error: null }) };
        return q;
      };
      const storage = {
        from: () => ({
          exists: async (path: string) => ({ data: (setup.photos ?? []).includes(path), error: null }),
          createSignedUploadUrl: async (path: string) => ({ data: { signedUrl: `https://storage.test/upload/${path}` }, error: null }),
        }),
      };
      const service = new AdminService({ rpc, from, storage } as unknown as Db, {} as never, { shopIssueReplied } as unknown as NotifyService);
      const detail = vi.spyOn(service, 'shopIssueDetail').mockResolvedValue({ orderId: 'order-1', messages: [] } as never);
      return { service, rpc, shopIssueReplied, detail };
    }

    it('writes to the shop without closing the report, tells it, and gives the report back', async () => {
      const h = admin({ data: { id: 'm1' }, error: null });
      await expect(h.service.replyToShopIssue('admin-1', 'order-1', { body: 'Que s’est-il passé ?' })).resolves.toMatchObject({ orderId: 'order-1' });
      expect(h.rpc).toHaveBeenCalledWith('vendor_issue_post', { p_order_id: 'order-1', p_author: 'admin', p_author_id: 'admin-1', p_body: 'Que s’est-il passé ?' });
      expect(h.shopIssueReplied).toHaveBeenCalledWith('order-1');
      expect(h.detail).toHaveBeenCalledWith('order-1');
    });

    it('sends photos with its message, once it has checked they are this order’s', async () => {
      const h = admin({ data: { id: 'm1' }, error: null }, { photos: ['order-1/receipt.png'] });
      await h.service.replyToShopIssue('admin-1', 'order-1', { body: 'Voici le reçu du remboursement.', attachments: ['order-1/receipt.png'] });
      expect(h.rpc).toHaveBeenCalledWith('vendor_issue_post', {
        p_order_id: 'order-1',
        p_author: 'admin',
        p_author_id: 'admin-1',
        p_body: 'Voici le reçu du remboursement.',
        p_attachments: ['order-1/receipt.png'],
      });
      const refused = admin({ data: { id: 'm1' }, error: null }, { photos: [] });
      await expect(refused.service.replyToShopIssue('admin-1', 'order-1', { body: 'Voyez', attachments: ['order-9/other.png'] })).rejects.toBeInstanceOf(BadRequestException);
      expect(refused.rpc).not.toHaveBeenCalled();
      expect(refused.shopIssueReplied).not.toHaveBeenCalled();
    });

    it('is handed somewhere to put a photo only on an order that has a report', async () => {
      const h = admin({ data: null, error: null });
      await expect(h.service.shopIssueUpload('order-1', { contentType: 'image/png' })).resolves.toMatchObject({ path: expect.stringMatching(/^order-1\/.+\.png$/) });
      const none = admin({ data: null, error: null }, { report: false });
      await expect(none.service.shopIssueUpload('order-1', { contentType: 'image/png' })).rejects.toBeInstanceOf(NotFoundException);
    });

    it('tells nobody when the report is closed or is not there', async () => {
      const closed = admin({ data: null, error: { code: 'SGB17', message: 'This report is closed' } });
      await expect(closed.service.replyToShopIssue('admin-1', 'order-1', { body: 'Bonjour' })).rejects.toBeInstanceOf(ConflictException);
      const none = admin({ data: null, error: { code: 'SGB05', message: 'No shop issue on this order' } });
      await expect(none.service.replyToShopIssue('admin-1', 'order-1', { body: 'Bonjour' })).rejects.toBeInstanceOf(NotFoundException);
      expect(closed.shopIssueReplied).not.toHaveBeenCalled();
      expect(none.shopIssueReplied).not.toHaveBeenCalled();
    });
  });
});

describe('the back office closing a shop’s report', () => {
  function admin(rpcResult: { data: unknown; error: { code: string; message: string } | null }) {
    const rpc = vi.fn(async () => rpcResult);
    const shopIssueResolved = vi.fn(async () => undefined);
    const service = new AdminService({ rpc } as unknown as Db, {} as never, { shopIssueResolved } as unknown as NotifyService);
    return { service, rpc, shopIssueResolved };
  }

  it('records the resolution in one call, and tells the shop', async () => {
    const h = admin({ data: { order_id: 'order-1', status: 'resolved', resolved_at: '2026-11-29T16:00:00.000Z' }, error: null });
    await expect(h.service.resolveShopIssue('admin-1', 'order-1', { note: 'Livreur contacté, course réattribuée.' })).resolves.toMatchObject({
      orderId: 'order-1',
      status: 'resolved',
    });
    expect(h.rpc).toHaveBeenCalledWith('admin_resolve_vendor_issue', {
      p_admin_id: 'admin-1',
      p_order_id: 'order-1',
      p_note: 'Livreur contacté, course réattribuée.',
    });
    expect(h.shopIssueResolved).toHaveBeenCalledWith('order-1');
  });

  it('says so, and tells nobody, when there is no open report on the order', async () => {
    const h = admin({ data: null, error: { code: 'SGB05', message: 'No open shop issue on this order' } });
    await expect(h.service.resolveShopIssue('admin-1', 'order-1', { note: 'Rien à faire ici.' })).rejects.toBeInstanceOf(NotFoundException);
    expect(h.shopIssueResolved).not.toHaveBeenCalled();
  });
});

describe('the back office reading a shop’s report', () => {
  const report = { orderId: 'order-1', reason: 'customer', message: 'I will explain in a call', status: 'open', at: '2026-12-01T09:00:00.000Z' };
  /** The conversation of a report nobody has added to: its first words. */
  const messages = [{ id: 'report', author: 'shop', body: 'I will explain in a call', at: '2026-12-01T09:00:00.000Z', attachments: [] }];

  /** The order's people as the embedded read returns them, and their accounts as `admin_auth_users` does. */
  function admin(order: Record<string, unknown> | null, accounts: { id: string; email: string | null; phone: string | null }[] = []) {
    const from = vi.fn(() => {
      // `in`: the report's messages — none written on this one.
      const q = { select: () => q, eq: () => q, in: async () => ({ data: [], error: null }), maybeSingle: async () => ({ data: order, error: null }) };
      return q;
    });
    const rpc = vi.fn(async () => ({ data: accounts, error: null }));
    const service = new AdminService({ from, rpc } as unknown as Db, {} as never, {} as unknown as NotifyService);
    vi.spyOn(service, 'listShopIssues').mockResolvedValue({ items: [report], total: 1, limit: 1, offset: 0 } as never);
    // The order card is the dispute page's, tested with it: here only that it comes along.
    (service as unknown as { disputeContext: () => Promise<unknown> }).disputeContext = async () => ({ totalCad: 7.43 });
    return { service, rpc };
  }

  const order = {
    customerId: 'customer-1',
    customerName: 'Awa D.',
    vendors: { id: 'shop-1', name: 'Épicerie Dakar', ownerId: 'owner-1', vendor_registrations: [{ contactName: 'Moussa', contactPhone: '514 555 0123' }] },
    order_deliveries: [{ couriers: { id: 'courier-1', fullName: 'Mohamed K.', phone: '438 555 0199' } }],
  };

  it('comes with the order and how to reach the shop, the customer and the courier', async () => {
    const h = admin(order, [
      { id: 'owner-1', email: 'shop@example.test', phone: null },
      { id: 'customer-1', email: 'awa@example.test', phone: '' },
    ]);
    await expect(h.service.shopIssueDetail('order-1')).resolves.toEqual({
      ...report,
      messages,
      context: { totalCad: 7.43 },
      contacts: {
        shop: { id: 'shop-1', name: 'Épicerie Dakar', contactName: 'Moussa', phone: '514 555 0123', email: 'shop@example.test' },
        // An empty phone on the account is no phone, not a blank line to call.
        customer: { id: 'customer-1', name: 'Awa D.', phone: null, email: 'awa@example.test' },
        courier: { id: 'courier-1', name: 'Mohamed K.', phone: '438 555 0199' },
      },
    });
    expect(h.rpc).toHaveBeenCalledWith('admin_auth_users', { p_ids: ['owner-1', 'customer-1'] });
  });

  it('falls back on the owner’s account phone when the registration has none, and says when no courier took the run', async () => {
    const h = admin(
      { ...order, vendors: { ...order.vendors, vendor_registrations: [] }, order_deliveries: [] },
      [{ id: 'owner-1', email: null, phone: '+15145550000' }]
    );
    const detail = (await h.service.shopIssueDetail('order-1')) as { contacts: Record<string, unknown> };
    expect(detail.contacts.shop).toMatchObject({ contactName: null, phone: '+15145550000', email: null });
    expect(detail.contacts.courier).toBeNull();
  });

  it('still opens when the people on the order cannot be read: contacts are help, not the report', async () => {
    const h = admin(null);
    await expect(h.service.shopIssueDetail('order-1')).resolves.toMatchObject({ ...report, contacts: null });
    expect(h.rpc).not.toHaveBeenCalled();
  });
});
