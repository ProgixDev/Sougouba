import { describe, expect, it, vi } from 'vitest';

import { AdminService } from '../admin/admin.service.js';
import type { Db } from '../db/client.js';
import { NotifyService } from './notify.service.js';
import type { PushMessage, PushService } from './push.service.js';

/**
 * Every notification of the courier-incident feature (migration 0085): that it
 * is sent, to whom, saying what, and — for the two a customer must not miss —
 * that no switch of theirs can stop it.
 *
 * Delivery itself, from `PushService.send` down to Firebase, is `push.spec.ts`'s.
 */

const ORDER_ID = '11111111-1111-4111-8111-111111111111';
const ORDER = { id: ORDER_ID, customerId: 'customer-1', totalCad: '42.36', vendor: { name: 'Épicerie Dakar', ownerId: 'owner-1' }, items: [{ qty: 2 }] };

/** `NotifyService` over an order and the courier carrying it, with a push service that only records. */
function service(setup: { order?: typeof ORDER | null; courierUserId?: string | null } = {}) {
  const order = setup.order === undefined ? ORDER : setup.order;
  const courierUserId = setup.courierUserId === undefined ? 'courier-user-1' : setup.courierUserId;
  const db = {
    from: (table: string) => ({
      select: () => ({
        eq: () => ({
          maybeSingle: () =>
            Promise.resolve({
              data: table === 'order_deliveries' ? (courierUserId ? { courier: { userId: courierUserId } } : null) : order,
              error: null,
            }),
        }),
      }),
    }),
  } as unknown as Db;
  const send = vi.fn(async (_userIds: string[], _message: PushMessage) => undefined);
  const notify = new NotifyService(db, { send } as unknown as PushService);
  const sent = () => {
    const [userIds, message] = send.mock.calls[0] ?? [];
    return message ? { userIds, message, fr: message.content('fr'), en: message.content('en') } : null;
  };
  return { notify, send, sent };
}

describe('a customer who is not answering the door', () => {
  it('is told the courier is there and for how long, in their language', async () => {
    const h = service();
    await h.notify.courierWaitingAtDoor(ORDER_ID, 8);
    const push = h.sent();

    expect(push?.userIds).toEqual(['customer-1']);
    expect(push?.fr).toEqual({
      title: 'Votre livreur est à votre porte',
      body: expect.stringContaining('il vous attend 8 min, puis déposera la commande à la porte'),
    });
    expect(push?.en).toEqual({
      title: 'Your courier is at your door',
      body: expect.stringContaining('they will wait 8 min, then leave the order at the door'),
    });
    // Tapping it opens the order, on a channel the app creates.
    expect(push?.message.url).toBe(`/(customer)/order/${ORDER_ID}`);
    expect(push?.message.channel).toBe('orders');
  });

  it('is told where the order is once it was left at the door', async () => {
    const h = service();
    await h.notify.orderLeftAtDoor(ORDER_ID);
    const push = h.sent();

    expect(push?.userIds).toEqual(['customer-1']);
    expect(push?.fr.title).toBe('Commande déposée à votre porte');
    expect(push?.en.title).toBe('Order left at your door');
    expect(push?.fr.body).toContain('laissée à la porte');
    expect(push?.message.url).toBe(`/(customer)/order/${ORDER_ID}`);
  });

  it('gets both whatever notifications they turned off: neither carries a category a switch could filter on', async () => {
    // A category is what `PushService.send` filters devices by (`push_tokens.order_updates`, …).
    // These two are the only chance to come to the door, and where the groceries are.
    for (const tell of [(n: NotifyService) => n.courierWaitingAtDoor(ORDER_ID, 5), (n: NotifyService) => n.orderLeftAtDoor(ORDER_ID)]) {
      const h = service();
      await tell(h.notify);
      expect(h.send).toHaveBeenCalledTimes(1);
      expect(h.sent()?.message.category).toBeUndefined();
    }
  });

  it('says nothing, and breaks nothing, for an order that is not there', async () => {
    const h = service({ order: null });
    await expect(h.notify.courierWaitingAtDoor(ORDER_ID, 5)).resolves.toBeUndefined();
    await expect(h.notify.orderLeftAtDoor(ORDER_ID)).resolves.toBeUndefined();
    expect(h.send).not.toHaveBeenCalled();
  });
});

describe('a courier whose incident the back office acts on', () => {
  it('is told when Sougouba writes back, and that it is their turn', async () => {
    const h = service();
    await h.notify.courierIssueReplied(ORDER_ID);
    const push = h.sent();

    // The courier's own account — not the customer's, not the shop's.
    expect(push?.userIds).toEqual(['courier-user-1']);
    expect(push?.fr.title).toBe('Sougouba vous a répondu');
    expect(push?.en.title).toBe('Sougouba replied to you');
    expect(push?.fr.body).toContain('répondez dans l’application');
    // Opens the run — a screen every build of the app has; the conversation is one tap from it.
    expect(push?.message.url).toBe(`/(courier)/delivery/${ORDER_ID}`);
    expect(push?.message.channel).toBe('orders');
    // Part of the job, not something to opt out of.
    expect(push?.message.category).toBeUndefined();
  });

  it('is told when the incident is closed, and where to read the answer', async () => {
    const h = service();
    await h.notify.courierIssueResolved(ORDER_ID);
    const push = h.sent();

    expect(push?.userIds).toEqual(['courier-user-1']);
    expect(push?.fr.title).toBe('Votre signalement a été traité');
    expect(push?.en.title).toBe('Your report was dealt with');
    expect(push?.message.url).toBe(`/(courier)/delivery/${ORDER_ID}`);
  });

  it('is nobody when no courier carries the order: nothing is sent, nothing fails', async () => {
    const h = service({ courierUserId: null });
    await expect(h.notify.courierIssueReplied(ORDER_ID)).resolves.toBeUndefined();
    await expect(h.notify.courierIssueResolved(ORDER_ID)).resolves.toBeUndefined();
    expect(h.send).not.toHaveBeenCalled();
  });
});

describe('the back office acting on an incident', () => {
  /** `AdminService` over a database that takes the write, with a notifier that only records. */
  function admin(result: { data: unknown; error: { code: string; message: string } | null }) {
    const rpc = vi.fn(async (_name: string, _args?: Record<string, unknown>) => result);
    const notify = { courierIssueReplied: vi.fn(async () => undefined), courierIssueResolved: vi.fn(async () => undefined) };
    const adminService = new AdminService({ rpc } as unknown as Db, {} as never, notify as unknown as NotifyService);
    const detail = vi.spyOn(adminService, 'courierIssueDetail').mockResolvedValue({ orderId: ORDER_ID, messages: [] } as never);
    return { service: adminService, rpc, notify, detail };
  }

  it('writes to the courier without closing the incident, and the courier is told', async () => {
    const h = admin({ data: { id: 'm1' }, error: null });
    await expect(h.service.replyToCourierIssue('admin-1', ORDER_ID, { body: 'Appelez la boutique.' })).resolves.toMatchObject({ orderId: ORDER_ID });

    expect(h.rpc).toHaveBeenCalledWith('courier_issue_post', { p_order_id: ORDER_ID, p_author: 'admin', p_author_id: 'admin-1', p_body: 'Appelez la boutique.' });
    expect(h.notify.courierIssueReplied).toHaveBeenCalledWith(ORDER_ID);
    expect(h.notify.courierIssueResolved).not.toHaveBeenCalled();
  });

  it('closes it, and the courier is told there is an answer', async () => {
    const h = admin({ data: { order_id: ORDER_ID, status: 'resolved', resolution: 'Réglé avec la boutique.' }, error: null });
    await h.service.resolveCourierIssue('admin-1', ORDER_ID, { note: 'Réglé avec la boutique.' });

    expect(h.rpc).toHaveBeenCalledWith('admin_resolve_courier_issue', { p_admin_id: 'admin-1', p_order_id: ORDER_ID, p_note: 'Réglé avec la boutique.' });
    expect(h.notify.courierIssueResolved).toHaveBeenCalledWith(ORDER_ID);
  });

  it('tells the courier nothing when the write was refused', async () => {
    const closed = admin({ data: null, error: { code: 'SGB17', message: 'This incident is closed' } });
    await expect(closed.service.replyToCourierIssue('admin-1', ORDER_ID, { body: 'Encore une question.' })).rejects.toThrow('clos');
    expect(closed.notify.courierIssueReplied).not.toHaveBeenCalled();

    const none = admin({ data: null, error: { code: 'SGB05', message: 'No open courier issue on this order' } });
    await expect(none.service.resolveCourierIssue('admin-1', ORDER_ID, { note: 'Rien à faire.' })).rejects.toThrow('Aucun incident livreur ouvert');
    expect(none.notify.courierIssueResolved).not.toHaveBeenCalled();
  });
});
