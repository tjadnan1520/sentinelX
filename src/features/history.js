import { toSeconds } from '../util/time.js';

/** What an event holds at each feature key. */
export const KEYS = {
  account: (e) => e.account_id,
  customer: (e) => e.customer?.id,
  card: (e) => e.card_id,
  device: (e) => e.device_id,
  payee: (e) => (e.type === 'TRANSFER' ? e.counterparty.account_id : undefined),
};

/**
 * Every processed event of the night, indexed by each key it carries. Events
 * arrive in seq order and ts rises with seq, so each list is sorted by time.
 */
export class History {
  constructor() {
    this.bySeq = new Map();
    this.index = new Map();
  }

  add(event) {
    const entry = { event, at: toSeconds(event.ts) };
    this.bySeq.set(event.seq, event);
    for (const [key, read] of Object.entries(KEYS)) {
      const value = read(event);
      if (value === undefined) continue;
      const bucket = `${key}:${value}`;
      if (!this.index.has(bucket)) this.index.set(bucket, []);
      this.index.get(bucket).push(entry);
    }
  }

  /** Entries sharing `value` at `key`, newest first, no older than `since`. */
  *newestFirst(key, value, since = -Infinity) {
    const list = this.index.get(`${key}:${value}`) ?? [];
    for (let i = list.length - 1; i >= 0 && list[i].at >= since; i -= 1) yield list[i];
  }
}
