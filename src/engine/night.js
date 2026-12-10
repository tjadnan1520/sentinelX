import { ApiError } from '../validation/validate.js';

export const MONEY_IN = new Set(['SALARY_CREDIT', 'REMITTANCE_IN']);
export const MONEY_OUT = new Set(['TRANSFER', 'MFS_CASHOUT', 'CARD_TXN', 'BILL_PAY']);

export const ack = () => ({
  status: 200,
  body: { decision: 'ACK', reason_codes: ['NONE'], matched_rules: [], actions: [] },
});

/** The bank's state for one session. */
export class Night {
  constructor(config) {
    this.gapTimeoutMs = config.gap_timeout_ms;
    this.accountIds = new Set(config.accounts.map((a) => a.account_id));
  }

  assertKnownAccounts(event) {
    if (!MONEY_IN.has(event.type) && !MONEY_OUT.has(event.type)) return;
    const unknown =
      !this.accountIds.has(event.account_id) ||
      (event.type === 'TRANSFER' &&
        event.rail === 'INTERNAL' &&
        !this.accountIds.has(event.counterparty.account_id));
    if (unknown) throw new ApiError(400, 'UNKNOWN_ACCOUNT');
  }

  apply() {
    return ack();
  }
}
