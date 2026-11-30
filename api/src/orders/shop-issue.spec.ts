import { ConflictException, NotFoundException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';

import type { Db } from '../db/client.js';
import { AdminService } from '../admin/admin.service.js';
import { reportShopIssueSchema } from '../admin/dto/admin.dto.js';
import type { NotifyService } from '../notifications/notify.service.js';
import { hydrateOrders } from './order-view.js';
import { OrdersService } from './orders.service.js';

/**
 * A database with one shop (owned by `owner-1`), its orders, and the reports
 * already on them. Inserts land; a second report on an order is refused as the
 * real primary key refuses it.
 */
function world(setup: { orders?: Record<string, string>; issues?: Record<string, Record<string, unknown>>; hasTable?: boolean } = {}) {
  const orders = new Map(Object.entries(setup.orders ?? { 'order-1': 'shop-1', 'order-2': 'shop-2' }));
  const issues = new Map(Object.entries(setup.issues ?? {}));
  const missing = { data: null, error: { code: 'PGRST205', message: 'Could not find the table' } };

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
          const row = { reason: inserting.reason, message: inserting.message, at: '2026-11-29T15:00:00.000Z', status: 'open', resolution: null, resolved_at: null };
          issues.set(id, row);
          return Promise.resolve({ data: { order_id: id, ...row }, error: null });
        }
        return Promise.resolve({ data: null, error: null });
      },
    };
    void listed;
    return q;
  };
  const db = { from } as unknown as Db;
  const unused = {} as never;
  const service = new OrdersService(db, unused, unused, unused, unused, unused, unused, unused, unused, unused);
  return { service, db, issues };
}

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
    });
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
  const report = { orderId: 'order-1', reason: 'customer', message: 'I will explain in a call', status: 'open' };

  /** The order's people as the embedded read returns them, and their accounts as `admin_auth_users` does. */
  function admin(order: Record<string, unknown> | null, accounts: { id: string; email: string | null; phone: string | null }[] = []) {
    const from = vi.fn(() => {
      const q = { select: () => q, eq: () => q, maybeSingle: async () => ({ data: order, error: null }) };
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
