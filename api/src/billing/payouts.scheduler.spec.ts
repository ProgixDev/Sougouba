import { describe, expect, it, vi } from 'vitest';

import { DEFAULT_PAYOUT_SCHEDULE } from './payout-schedule.js';
import { PayoutsScheduler } from './payouts.scheduler.js';

// Friday 4 December 2026, 03:00 in Montréal (EST) = 08:00 UTC.
const DUE = new Date('2026-12-04T08:00:00Z');

/** The claim's one update, answering what each call is given in turn. */
function fakeDb(answers: { data?: unknown[]; error?: { code: string; message: string } }[]) {
  const calls: string[] = [];
  const db = {
    from: () => ({
      update: () => ({
        eq: () => ({
          or: (filter: string) => ({
            select: async () => {
              calls.push(filter);
              const answer = answers.shift() ?? { data: [] };
              return { data: answer.data ?? null, error: answer.error ?? null };
            },
          }),
        }),
      }),
    }),
  };
  return { db, calls };
}

function scheduler(db: unknown) {
  const config = { get: (key: string) => (key === 'NODE_ENV' ? 'production' : undefined) };
  const schedule = { current: async () => DEFAULT_PAYOUT_SCHEDULE };
  const s = new PayoutsScheduler({} as never, {} as never, {} as never, config as never, {} as never, schedule as never, db as never);
  const weekly = vi.spyOn(s, 'weekly').mockResolvedValue();
  return { s, weekly };
}

describe('PayoutsScheduler.runIfDue', () => {
  it('runs a due payout once, and does not ask again for it', async () => {
    const { db, calls } = fakeDb([{ data: [{ id: 1 }] }]);
    const { s, weekly } = scheduler(db);

    expect(await s.runIfDue(new Date('2026-12-04T08:00:30Z'))).toBe(true);
    expect(await s.runIfDue(new Date('2026-12-04T08:01:30Z'))).toBe(false);
    expect(weekly).toHaveBeenCalledTimes(1);
    expect(calls).toEqual([`payouts_last_run_at.is.null,payouts_last_run_at.lt."${DUE.toISOString()}"`]);
  });

  it('leaves it to the server that claimed it first', async () => {
    const { db } = fakeDb([{ data: [] }]);
    const { s, weekly } = scheduler(db);
    expect(await s.runIfDue(new Date('2026-12-04T08:00:30Z'))).toBe(false);
    expect(weekly).not.toHaveBeenCalled();
  });

  it('catches up when the server wakes after the hour', async () => {
    const { db } = fakeDb([{ data: [{ id: 1 }] }]);
    const { s, weekly } = scheduler(db);
    // Asleep at 03:00, woken at 11:40 by a customer opening the app.
    expect(await s.runIfDue(new Date('2026-12-04T16:40:00Z'))).toBe(true);
    expect(weekly).toHaveBeenCalledTimes(1);
  });

  it('asks again at the next tick when the database does not answer', async () => {
    const { db } = fakeDb([{ error: { code: '08006', message: 'connection failure' } }, { data: [{ id: 1 }] }]);
    const { s, weekly } = scheduler(db);
    expect(await s.runIfDue(new Date('2026-12-04T08:00:30Z'))).toBe(false);
    expect(await s.runIfDue(new Date('2026-12-04T08:01:30Z'))).toBe(true);
    expect(weekly).toHaveBeenCalledTimes(1);
  });

  it('before migration 0075, runs only a payout due minutes ago', async () => {
    const missing = { error: { code: 'PGRST204', message: "Could not find the 'payouts_last_run_at' column" } };
    // A server started on Monday: last Friday's may have been paid — not again.
    const monday = scheduler(fakeDb([missing]).db);
    expect(await monday.s.runIfDue(new Date('2026-12-07T15:00:00Z'))).toBe(false);
    // At the hour itself.
    const friday = scheduler(fakeDb([missing, missing]).db);
    expect(await friday.s.runIfDue(new Date('2026-12-04T08:01:00Z'))).toBe(true);
    expect(await friday.s.runIfDue(new Date('2026-12-04T08:02:00Z'))).toBe(false);
    expect(friday.weekly).toHaveBeenCalledTimes(1);
  });
});
