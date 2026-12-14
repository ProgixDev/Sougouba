import { Inject, Injectable } from '@nestjs/common';

import type { Db } from '../db/client.js';
import { DB } from '../db/db.module.js';
import { unwrap } from '../db/unwrap.js';

export interface WaitlistEntry {
  id: string;
  email: string;
  source: string;
  createdAt: string;
}

/** Most addresses the back office reads at once — more than a launch list will hold. */
const MAX_LISTED = 5000;

/**
 * The web site's « Me prévenir » list (migration 0093): the addresses of
 * people who want to be told when the apps open.
 */
@Injectable()
export class WaitlistService {
  constructor(@Inject(DB) private readonly db: Db) {}

  /**
   * Keeps an address. Given twice, it is the same sign-up: nothing is changed
   * and nothing is refused — telling a stranger whether an address is already
   * on the list would say who signed up.
   */
  async join(email: string, source: string): Promise<void> {
    await unwrap(
      this.db
        .from('waitlist_signups')
        .upsert({ email: email.trim().toLowerCase(), source }, { onConflict: 'email', ignoreDuplicates: true })
    );
  }

  /** Everyone on the list, newest first, and how many there are. For the back office. */
  async list(): Promise<{ total: number; entries: WaitlistEntry[] }> {
    const { data, error, count } = await this.db
      .from('waitlist_signups')
      .select('id, email, source, createdAt:created_at', { count: 'exact' })
      .order('created_at', { ascending: false })
      .limit(MAX_LISTED);
    if (error) throw error;
    return { total: count ?? data?.length ?? 0, entries: (data ?? []) as WaitlistEntry[] };
  }
}
