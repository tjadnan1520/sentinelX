import { test } from 'node:test';
import assert from 'node:assert/strict';
import { submitEvent } from '../src/session/store.js';

const ts = (seq) => `2026-12-10T22:${String(30 + seq).padStart(2, '0')}:00+06:00`;
const envelope = (session_id, seq, type, extra = {}) => ({
  session_id,
  seq,
  type,
  ts: ts(seq),
  received_at: ts(seq),
  ...extra,
});
const start = (id, gap = 100) =>
  envelope(id, 1, 'SESSION_START', {
    config: {
      night_start: ts(0),
      night_end: ts(29),
      hold_capacity_per_hour: 5,
      gap_timeout_ms: gap,
      accounts: [],
      rules: { version: 'R', default: { decision: 'APPROVE', reason: 'NONE' }, rules: [] },
    },
  });
const end = (id, seq) => envelope(id, seq, 'SESSION_END');

test('out-of-order events are held until the gap is filled', async () => {
  await submitEvent(start('ooo', 5000));
  let thirdAnswered = false;
  const third = submitEvent(end('ooo', 3)).then(() => (thirdAnswered = true));
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(thirdAnswered, false);
  await submitEvent(end('ooo', 2));
  await third;
  assert.equal(thirdAnswered, true);
});

test('duplicates repeat the first answer, changed payloads are rejected', async () => {
  await submitEvent(start('dup'));
  const first = await submitEvent(end('dup', 2));
  assert.deepEqual(await submitEvent(end('dup', 2)), first);
  const changed = await submitEvent({ ...end('dup', 2), ts: ts(9) });
  assert.deepEqual(changed, { status: 409, body: { error: 'PAYLOAD_MISMATCH' } });
});

test('a lost event is given up and its late copy is stale', async () => {
  await submitEvent(start('gap'));
  const reply = await submitEvent(end('gap', 4));
  assert.equal(reply.status, 200);
  const late = await submitEvent(end('gap', 2));
  assert.deepEqual(late, { status: 409, body: { error: 'STALE_SEQ' } });
});

test('unknown session is rejected', () => {
  assert.throws(() => submitEvent(end('nobody', 2)), { code: 'UNKNOWN_SESSION' });
});
