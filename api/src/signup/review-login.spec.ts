import { describe, expect, it, vi } from 'vitest';

import { validateEnv } from '../config/env.js';
import type { Db } from '../db/client.js';
import { SignupService } from './signup.service.js';

/**
 * The App Store review account: one address that signs in with a fixed code,
 * because Apple's reviewers cannot read our mailbox. Every other address keeps
 * its random, mailed code — and with the two settings empty there is no fixed
 * code for anyone.
 */

const REVIEW = 'review@sougouba.ca';
const CODE = '482913';

function service(settings: { REVIEW_LOGIN_EMAIL?: string; REVIEW_LOGIN_CODE?: string } = { REVIEW_LOGIN_EMAIL: REVIEW, REVIEW_LOGIN_CODE: CODE }) {
  const stored = new Map<string, { code_hash: string; expires_at: string; attempts: number; sent_at: string }>();
  const db = {
    from: () => {
      let email = '';
      const q: Record<string, unknown> = {
        select: () => q,
        eq: (_column: string, value: string) => ((email = value), q),
        maybeSingle: async () => ({ data: stored.get(email) ?? null, error: null }),
        upsert: async (row: { email: string; code_hash: string; expires_at: string; attempts: number; sent_at: string }) => {
          stored.set(row.email, { code_hash: row.code_hash, expires_at: row.expires_at, attempts: row.attempts, sent_at: row.sent_at });
          return { error: null };
        },
      };
      return q;
    },
  } as unknown as Db;
  const sent: { to: string; subject: string }[] = [];
  const mail = { simulated: false, send: vi.fn(async (m: { to: string; subject: string }) => void sent.push(m)) };
  const values: Record<string, unknown> = { SUPABASE_URL: 'http://127.0.0.1:9', SUPABASE_SERVICE_ROLE_KEY: 'placeholder-key', ...settings };
  const config = { get: (key: string) => values[key] };
  const signup = new SignupService(db, mail as never, config as never);
  for (const level of ['log', 'warn'] as const) {
    vi.spyOn((signup as unknown as { logger: Record<string, () => void> }).logger, level).mockImplementation(() => undefined);
  }
  /** Whether `code` is what is now stored for `email` — the check `verify` makes. */
  const accepts = (email: string, code: string) => {
    const row = stored.get(email);
    return Boolean(row) && (signup as unknown as { matches(h: string, e: string, c: string): boolean }).matches(row!.code_hash, email, code);
  };
  return { signup, sent, accepts, stored };
}

describe('the App Store review account', () => {
  it('signs in with its fixed code, and is sent no email', async () => {
    const h = service();
    await h.signup.start(REVIEW);
    expect(h.accepts(REVIEW, CODE)).toBe(true);
    expect(h.sent).toEqual([]);
  });

  it('is matched whatever the case the reviewer types it in — the address is lowered before it gets here', async () => {
    const h = service({ REVIEW_LOGIN_EMAIL: ' Review@Sougouba.CA ', REVIEW_LOGIN_CODE: CODE });
    await h.signup.start(REVIEW);
    expect(h.accepts(REVIEW, CODE)).toBe(true);
  });

  it('keeps the same expiry and attempt count as any code', async () => {
    const h = service();
    await h.signup.start(REVIEW);
    const row = h.stored.get(REVIEW)!;
    expect(row.attempts).toBe(0);
    const ttl = Date.parse(row.expires_at) - Date.parse(row.sent_at);
    expect(ttl).toBeGreaterThan(9 * 60_000);
    expect(ttl).toBeLessThanOrEqual(10 * 60_000);
  });

  it('takes several addresses, comma-separated — a customer, a merchant, a courier — all on the one code', async () => {
    const accounts = ['client@sougouba.ca', 'commerce@sougouba.ca', 'livreur@sougouba.ca'];
    const h = service({ REVIEW_LOGIN_EMAIL: ' Client@Sougouba.ca, commerce@sougouba.ca ,livreur@sougouba.ca', REVIEW_LOGIN_CODE: CODE });
    for (const email of accounts) {
      await h.signup.start(email);
      expect(h.accepts(email, CODE)).toBe(true);
    }
    expect(h.sent).toEqual([]);
    await h.signup.start('awa@exemple.ca');
    expect(h.accepts('awa@exemple.ca', CODE)).toBe(false);
    expect(h.sent).toHaveLength(1);
  });

  it('opens nothing for any other address: theirs is random and mailed', async () => {
    const h = service();
    await h.signup.start('awa@exemple.ca');
    expect(h.accepts('awa@exemple.ca', CODE)).toBe(false);
    expect(h.sent).toHaveLength(1);
    expect(h.sent[0].to).toBe('awa@exemple.ca');
  });

  it('is off with the settings empty: the review address gets a mailed code like everyone', async () => {
    for (const settings of [{}, { REVIEW_LOGIN_EMAIL: '', REVIEW_LOGIN_CODE: '' }, { REVIEW_LOGIN_EMAIL: REVIEW }, { REVIEW_LOGIN_CODE: CODE }]) {
      const h = service(settings);
      await h.signup.start(REVIEW);
      expect(h.accepts(REVIEW, CODE)).toBe(false);
      expect(h.sent).toHaveLength(1);
    }
  });
});

describe('the two settings', () => {
  const base = { SUPABASE_URL: 'https://example.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'k' };
  const valid = (extra: Record<string, string>) => {
    try {
      validateEnv({ ...base, ...extra });
      return true;
    } catch {
      return false;
    }
  };

  it('take an address and six digits, or nothing', () => {
    expect(valid({ REVIEW_LOGIN_EMAIL: REVIEW, REVIEW_LOGIN_CODE: CODE })).toBe(true);
    expect(valid({ REVIEW_LOGIN_EMAIL: '', REVIEW_LOGIN_CODE: '' })).toBe(true);
    expect(valid({})).toBe(true);
  });

  it('refuse a code that is not six digits, and an address that is not one', () => {
    expect(valid({ REVIEW_LOGIN_CODE: '1234' })).toBe(false);
    expect(valid({ REVIEW_LOGIN_CODE: 'abcdef' })).toBe(false);
    expect(valid({ REVIEW_LOGIN_EMAIL: 'not-an-address' })).toBe(false);
    expect(valid({ REVIEW_LOGIN_EMAIL: `${REVIEW}, not-an-address` })).toBe(false);
  });

  it('take several addresses separated by commas', () => {
    expect(valid({ REVIEW_LOGIN_EMAIL: 'client@sougouba.ca, commerce@sougouba.ca,livreur@sougouba.ca', REVIEW_LOGIN_CODE: CODE })).toBe(true);
  });
});
