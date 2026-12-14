import { describe, expect, it, vi } from 'vitest';

import type { Db } from '../db/client.js';
import { joinWaitlistSchema, WaitlistController } from './waitlist.controller.js';
import { WaitlistService } from './waitlist.service.js';

/** The web site's « Me prévenir » list (migration 0093). */
function world() {
  const upsert = vi.fn(async () => ({ data: null, error: null }));
  const db = { from: () => ({ upsert }) } as unknown as Db;
  const service = new WaitlistService(db);
  return { upsert, controller: new WaitlistController(service) };
}

describe('the « Me prévenir » form', () => {
  it('keeps the address, lower-case, once', async () => {
    const { upsert, controller } = world();
    await expect(controller.join({ email: ' Awa@Example.COM ' })).resolves.toEqual({ ok: true });
    expect(upsert).toHaveBeenCalledWith({ email: 'awa@example.com', source: 'landing' }, { onConflict: 'email', ignoreDuplicates: true });
  });

  it('answers a robot that filled the hidden field as a success, and keeps nothing', async () => {
    const { upsert, controller } = world();
    await expect(controller.join({ email: 'bot@spam.test', website: 'http://spam.test' })).resolves.toEqual({ ok: true });
    expect(upsert).not.toHaveBeenCalled();
  });

  it('refuses what is not an address', () => {
    expect(joinWaitlistSchema.safeParse({ email: 'pas-une-adresse' }).success).toBe(false);
    expect(joinWaitlistSchema.safeParse({ email: 'awa@example.com' }).success).toBe(true);
  });
});
