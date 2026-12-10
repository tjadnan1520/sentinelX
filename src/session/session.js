import { ApiError } from '../validation/validate.js';
import { canonicalJson } from '../util/canonical.js';

const errorReply = (code) => ({ status: 409, body: { error: code } });

/**
 * One night. Puts events back into seq order, answers duplicates from memory
 * and gives up on events that never show up.
 *
 * Processing is synchronous, so Node's single thread already makes every state
 * change atomic - there is nothing to lock.
 */
export class Session {
  constructor(night) {
    this.night = night;
    this.nextSeq = 1;
    this.done = new Map();
    this.waiting = new Map();
    this.timer = null;
  }

  // Resolve with { status, body } when this event is ready to process.
  submit(event) {
    // A re-delivery may carry a new received_at and is still the same event.
    const { received_at, ...content } = event;
    const payload = canonicalJson(content);
    const { seq } = event;

    const processed = this.done.get(seq);
    if (processed) {
      return Promise.resolve(
        processed.payload === payload ? processed.reply : errorReply('PAYLOAD_MISMATCH'),
      );
    }
    if (seq < this.nextSeq) return Promise.resolve(errorReply('STALE_SEQ'));

    const queued = this.waiting.get(seq);
    if (queued && queued.payload !== payload) {
      return Promise.resolve(errorReply('PAYLOAD_MISMATCH'));
    }

    return new Promise((resolve) => {
      if (queued) {
        queued.resolvers.push(resolve);
        return;
      }
      this.waiting.set(seq, { event, payload, resolvers: [resolve], arrivedAt: Date.now() });
      this.drain();
    });
  }

  /** Process everything that is next in line, then (re)arm the gap timer. */
  drain() {
    while (this.waiting.has(this.nextSeq)) {
      const seq = this.nextSeq;
      const { event, payload, resolvers } = this.waiting.get(seq);
      this.waiting.delete(seq);
      this.nextSeq += 1;

      const reply = this.run(event);
      this.done.set(seq, { payload, reply });
      for (const resolve of resolvers) resolve(reply);
    }
    this.armTimer();
  }

  run(event) {
    try {
      return this.night.apply(event);
    } catch (err) {
      if (err instanceof ApiError) return { status: err.status, body: { error: err.code } };
      console.error(`session ${event.session_id} seq ${event.seq} failed`, err);
      return { status: 500, body: { error: 'INTERNAL_ERROR' } };
    }
  }

  /**
   * The gap clock starts when the first event that is stuck behind the gap
   * arrived. When it runs out, jump to the lowest seq we do have.
   */
  armTimer() {
    clearTimeout(this.timer);
    this.timer = null;
    if (this.waiting.size === 0) return;

    let oldest = Infinity;
    for (const { arrivedAt } of this.waiting.values()) oldest = Math.min(oldest, arrivedAt);
    const delay = Math.max(0, oldest + this.night.gapTimeoutMs - Date.now());

    this.timer = setTimeout(() => {
      this.nextSeq = Math.min(...this.waiting.keys());
      this.drain();
    }, delay);
  }
}
