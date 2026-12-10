import { dhakaHourKey } from '../util/time.js';

/** Balances, holds, freezes and analyst capacity for one night. */
export class Ledger {
  constructor({ accounts, hold_capacity_per_hour }) {
    this.balances = new Map(accounts.map((a) => [a.account_id, a.balance]));
    this.holdCapacity = hold_capacity_per_hour;
    this.holdsPerHour = new Map();
    this.openHolds = new Map(); // seq -> { from, to, amount }
    this.frozen = new Set();
  }

  has(accountId) {
    return this.balances.has(accountId);
  }

  balance(accountId) {
    return this.balances.get(accountId);
  }

  credit(accountId, amount) {
    this.balances.set(accountId, this.balances.get(accountId) + amount);
  }

  debit(accountId, amount) {
    this.balances.set(accountId, this.balances.get(accountId) - amount);
  }

  holdCapacityLeft(ts) {
    return (this.holdsPerHour.get(dhakaHourKey(ts)) ?? 0) < this.holdCapacity;
  }

  /** Apply the money effect of a final decision on a money-out event. */
  apply(event, decision) {
    if (decision === 'DECLINE') return;

    const internalPayee =
      event.type === 'TRANSFER' && event.rail === 'INTERNAL'
        ? event.counterparty.account_id
        : null;
    this.debit(event.account_id, event.amount);

    if (decision === 'APPROVE') {
      if (internalPayee) this.credit(internalPayee, event.amount);
      return;
    }

    const hour = dhakaHourKey(event.ts);
    this.holdsPerHour.set(hour, (this.holdsPerHour.get(hour) ?? 0) + 1);
    this.openHolds.set(event.seq, {
      from: event.account_id,
      to: internalPayee,
      amount: event.amount,
    });
  }

  /** LEGIT captures an open hold, FRAUD releases it. Anything else is a no-op. */
  resolveHold(seq, verdict) {
    const hold = this.openHolds.get(seq);
    if (!hold) return;
    this.openHolds.delete(seq);

    if (verdict === 'FRAUD') this.credit(hold.from, hold.amount);
    else if (hold.to) this.credit(hold.to, hold.amount);
  }
}
