import { Ledger } from './ledger.js';
import { explain } from './explain.js';
import { compileRuleset } from '../rules/compile.js';
import { evaluateRules } from '../rules/evaluate.js';
import { ApiError } from '../validation/validate.js';

export const MONEY_IN = new Set(['SALARY_CREDIT', 'REMITTANCE_IN']);
export const MONEY_OUT = new Set(['TRANSFER', 'MFS_CASHOUT', 'CARD_TXN', 'BILL_PAY']);

const ack = () => ({
  status: 200,
  body: { decision: 'ACK', reason_codes: ['NONE'], matched_rules: [], actions: [] },
});

/** The bank's state for one session. */
export class Night {
  constructor(config) {
    this.config = config;
    this.gapTimeoutMs = config.gap_timeout_ms;
    this.ledger = new Ledger(config);
    this.ruleset = null;
    this.events = new Map(); // seq -> processed event
    this.fraudPayees = new Set();
  }

  assertKnownAccounts(event) {
    if (!MONEY_IN.has(event.type) && !MONEY_OUT.has(event.type)) return;
    const unknown =
      !this.ledger.has(event.account_id) ||
      (event.type === 'TRANSFER' &&
        event.rail === 'INTERNAL' &&
        !this.ledger.has(event.counterparty.account_id));
    if (unknown) throw new ApiError(400, 'UNKNOWN_ACCOUNT');
  }

  /** Process the next event of the night and return { status, body }. */
  apply(event) {
    const reply = this.handle(event);
    this.remember(event);
    return reply;
  }

  remember(event) {
    this.events.set(event.seq, event);
  }

  handle(event) {
    if (event.type === 'SESSION_START') return this.loadRules(event.config.rules);
    if (event.type === 'RULES_UPDATE') return this.loadRules(event.rules);
    if (event.type === 'ANALYST_VERDICT') return this.verdict(event);
    if (MONEY_IN.has(event.type)) return this.moneyIn(event);
    if (MONEY_OUT.has(event.type)) return this.moneyOut(event);
    return ack();
  }

  loadRules(rules) {
    try {
      this.ruleset = compileRuleset(rules);
      return ack();
    } catch (err) {
      console.error('could not compile ruleset', rules?.version, err.message);
      // A failed first ruleset leaves only its default; a failed update keeps the old one.
      this.ruleset ??= {
        default: rules?.default ?? { decision: 'APPROVE', reason: 'NONE' },
        rules: [],
        reads: [],
      };
      return { status: 422, body: { error: 'COMPILATION_FAILED' } };
    }
  }

  verdict({ ref_seq, verdict }) {
    this.ledger.resolveHold(ref_seq, verdict);
    const target = this.events.get(ref_seq);
    if (verdict === 'FRAUD' && target?.type === 'TRANSFER') {
      this.fraudPayees.add(target.counterparty.account_id);
    }
    return ack();
  }

  moneyIn(event) {
    this.ledger.credit(event.account_id, event.amount);
    return this.moneyReply(event, {
      decision: 'APPROVE',
      reasons: ['NONE'],
      explanation: 'Incoming money is always credited.',
    });
  }

  /** The decision pipeline, Problem Statement section 10.2. */
  moneyOut(event) {
    const { ledger } = this;
    const { account_id: accountId, amount } = event;

    if (ledger.frozen.has(accountId)) {
      return this.moneyReply(event, {
        decision: 'DECLINE',
        reasons: ['ACCOUNT_FROZEN'],
        explanation: `Declined because account ${accountId} is frozen.`,
      });
    }
    if (ledger.balance(accountId) < amount) {
      return this.moneyReply(event, {
        decision: 'DECLINE',
        reasons: ['INSUFFICIENT_FUNDS'],
        explanation: `Declined because the available balance is lower than ${amount} Taka.`,
      });
    }

    const getFact = this.factsFor(event);
    const outcome = evaluateRules(this.ruleset, getFact);
    const facts = Object.fromEntries(
      this.ruleset.reads.map((name) => [name, getFact(name) ?? null]),
    );

    let { decision, reasons } = outcome;
    if (decision === 'HOLD' && !ledger.holdCapacityLeft(event.ts)) {
      decision = 'APPROVE';
      reasons = ['HOLD_CAPACITY_EXCEEDED'];
    }

    const actions = [];
    if (decision === 'DECLINE' && outcome.freeze) {
      ledger.frozen.add(accountId);
      actions.push({ type: 'FREEZE', account_id: accountId });
    }

    ledger.apply(event, decision);
    return this.moneyReply(event, {
      decision,
      reasons,
      matched: outcome.matched,
      actions,
      facts,
      explanation: explain(decision, reasons, outcome.matched, facts),
    });
  }

  /** Returns a lookup from fact name to its value for this event. */
  factsFor() {
    return () => undefined;
  }

  moneyReply(event, { decision, reasons, matched = [], actions = [], facts, explanation }) {
    return {
      status: 200,
      body: {
        decision,
        reason_codes: reasons,
        matched_rules: matched,
        actions,
        balance_after: this.ledger.balance(event.account_id),
        ...(facts && { facts }),
        explanation,
      },
    };
  }
}
