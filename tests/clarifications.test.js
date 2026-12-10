import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluateRules } from '../src/rules/evaluate.js';
import { submitEvent } from '../src/session/store.js';

const rule = (id, decision, reason) => ({
  id,
  when: { all: [] },
  then: { decision, reason, freeze: false },
  stop: false,
});
const run = (...rules) =>
  evaluateRules({ default: { decision: 'APPROVE', reason: 'NONE' }, rules }, () => undefined);

test('the strictest decision wins and only its rules give reasons', () => {
  const result = run(
    rule('a', 'HOLD', 'MULE_ACTIVITY'),
    rule('b', 'DECLINE', 'ACCOUNT_TAKEOVER'),
    rule('c', 'APPROVE', 'CARD_TESTING'),
    rule('d', 'DECLINE', 'DORMANT_REACTIVATION'),
  );
  assert.equal(result.decision, 'DECLINE');
  assert.deepEqual(result.reasons, ['ACCOUNT_TAKEOVER', 'DORMANT_REACTIVATION']);
  assert.deepEqual(result.matched, ['a', 'b', 'c', 'd']);
});

test('NONE is dropped when there is a real reason, kept when it is alone', () => {
  assert.deepEqual(run(rule('a', 'HOLD', 'NONE'), rule('b', 'HOLD', 'MULE_ACTIVITY')).reasons, ['MULE_ACTIVITY']);
  assert.deepEqual(run(rule('a', 'HOLD', 'NONE'), rule('b', 'APPROVE', 'MULE_ACTIVITY')).reasons, ['NONE']);
});

test('a duplicate may differ in received_at only', async () => {
  const ts = '2026-12-10T22:00:00+06:00';
  const start = {
    session_id: 'clar',
    seq: 1,
    type: 'SESSION_START',
    ts,
    received_at: ts,
    config: {
      night_start: ts,
      night_end: ts,
      hold_capacity_per_hour: 1,
      gap_timeout_ms: 100,
      accounts: [],
      rules: { version: 'v', default: { decision: 'APPROVE', reason: 'NONE' }, rules: [] },
    },
  };
  const first = await submitEvent(start);
  const again = await submitEvent({ ...start, received_at: '2026-12-10T22:00:09+06:00' });
  assert.deepEqual(again, first);
  const changed = await submitEvent({ ...start, ts: '2026-12-10T22:00:01+06:00' });
  assert.equal(changed.body.error, 'PAYLOAD_MISMATCH');
});
