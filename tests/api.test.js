import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import app from '../src/app.js';

let server;
let base;

before(async () => {
  server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

async function post(body) {
  const response = await fetch(`${base}/decide`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() };
}

const customer = (id) => ({
  id,
  segment: 'SALARIED',
  age_band: '26-35',
  account_age_days: 900,
  last_active_days: 1,
  avg_monthly_out: 20000,
  home_geo: 'Rajshahi',
});

const rule = (id, priority, text) => ({ id, priority, enabled: true, text });
const RULES = {
  version: 'T',
  default: { decision: 'APPROVE', reason: 'NONE' },
  rules: [
    rule('freeze', 1, 'If the amount is 9000 Taka or more, decline it as an account takeover, freeze the account, and don\'t check any further rules.'),
    rule('hold', 2, 'If the amount is at least 1000, hold it for the analysts as mule activity and keep checking the rest.'),
    rule('fraud-payee', 3, 'If the payee has been confirmed as a fraudster by the analysts, decline it as mule activity and keep checking the rest.'),
  ],
};

let nights = 0;
/** A new session with a helper that fills in the envelope. */
async function night({ rules = RULES, capacity = 2 } = {}) {
  const session_id = `api-${(nights += 1)}`;
  const at = (seq) => {
    const minute = String(Math.floor(seq / 60)).padStart(2, '0');
    return `2026-12-10T22:${minute}:${String(seq % 60).padStart(2, '0')}+06:00`;
  };
  const event = (seq, type, extra = {}) => ({
    session_id,
    seq,
    type,
    ts: at(seq),
    received_at: at(seq),
    ...extra,
  });
  const reply = await post(
    event(1, 'SESSION_START', {
      config: {
        night_start: at(0),
        night_end: at(0),
        hold_capacity_per_hour: capacity,
        gap_timeout_ms: 1500,
        accounts: [
          { account_id: 'A-1', customer_id: 'C-1', balance: 100000 },
          { account_id: 'A-2', customer_id: 'C-2', balance: 0 },
        ],
        rules,
      },
    }),
  );
  const transfer = (seq, amount, { rail = 'NPSB', to = 'X-1' } = {}) =>
    event(seq, 'TRANSFER', {
      customer: customer('C-1'),
      account_id: 'A-1',
      amount,
      rail,
      device_id: 'D-1',
      geo: 'Dhaka',
      counterparty: { account_id: to, bank: 'B', name: 'N', first_seen: null },
    });
  return { reply, event, transfer };
}

test('health', async () => {
  const response = await fetch(`${base}/health`);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { status: 'ok' });
});

test('validation errors', async () => {
  const { transfer } = await night();
  const expect = async (body, error) =>
    assert.deepEqual(await post(body), { status: 400, body: { error } });

  await expect('{nope', 'MALFORMED_JSON');
  await expect('[1,2]', 'MALFORMED_JSON');
  await expect('', 'MALFORMED_JSON');
  await expect({ ...transfer(2, 10), type: 'TELEPORT' }, 'UNKNOWN_TYPE');
  await expect({ ...transfer(2, 10), amount: undefined }, 'MISSING_FIELD');
  await expect({ ...transfer(2, 10), geo: null }, 'MISSING_FIELD');
  await expect(transfer(2, -5), 'INVALID_FIELD');
  await expect(transfer(2, 1.5), 'INVALID_FIELD');
  await expect({ ...transfer(2, 10), rail: 'SWIFT' }, 'INVALID_FIELD');
  await expect({ ...transfer(2, 10), ts: '2026-12-10 22:00' }, 'INVALID_FIELD');
  await expect({ ...transfer(2, 10), session_id: 'never-started' }, 'UNKNOWN_SESSION');
  await expect({ ...transfer(2, 10), account_id: 'A-9' }, 'UNKNOWN_ACCOUNT');
  await expect(transfer(2, 10, { rail: 'INTERNAL', to: 'A-9' }), 'UNKNOWN_ACCOUNT');

  // None of those used up seq 2.
  assert.equal((await post(transfer(2, 10))).status, 200);
});

test('hold reserves money, capacity runs out, verdicts settle holds', async () => {
  const { event, transfer } = await night();
  const first = (await post(transfer(2, 1000, { rail: 'INTERNAL', to: 'A-2' }))).body;
  assert.equal(first.decision, 'HOLD');
  assert.equal(first.balance_after, 99000);
  assert.equal((await post(transfer(3, 2000))).body.balance_after, 97000);

  const overflow = (await post(transfer(4, 3000))).body;
  assert.equal(overflow.decision, 'APPROVE');
  assert.deepEqual(overflow.reason_codes, ['HOLD_CAPACITY_EXCEEDED']);
  assert.deepEqual(overflow.matched_rules, ['hold']);
  assert.equal(overflow.balance_after, 94000);

  await post(event(5, 'ANALYST_VERDICT', { ref_seq: 2, verdict: 'LEGIT' }));
  await post(event(6, 'ANALYST_VERDICT', { ref_seq: 3, verdict: 'FRAUD' }));
  await post(event(7, 'ANALYST_VERDICT', { ref_seq: 3, verdict: 'FRAUD' })); // repeat: no effect

  const salary = (account_id, seq) =>
    event(seq, 'SALARY_CREDIT', { customer: customer('C-1'), account_id, amount: 1, source: 'x' });
  assert.equal((await post(salary('A-1', 8))).body.balance_after, 96001);
  assert.equal((await post(salary('A-2', 9))).body.balance_after, 1001);

  // The payee of the FRAUD verdict is now a confirmed fraudster.
  const again = (await post(transfer(10, 500))).body;
  assert.equal(again.decision, 'DECLINE');
  assert.deepEqual(again.matched_rules, ['fraud-payee']);
  assert.equal(again.facts['counterparty.confirmed_fraud'], true);
});

test('freeze blocks later payments but not incoming money', async () => {
  const { event, transfer } = await night();
  const frozen = (await post(transfer(2, 9000))).body;
  assert.equal(frozen.decision, 'DECLINE');
  assert.deepEqual(frozen.actions, [{ type: 'FREEZE', account_id: 'A-1' }]);
  assert.equal(frozen.balance_after, 100000);
  // Facts of every enabled rule are reported, even after a stop; event.* never.
  assert.deepEqual(frozen.facts, { 'counterparty.confirmed_fraud': false });

  const next = (await post(transfer(3, 10))).body;
  assert.deepEqual(next.reason_codes, ['ACCOUNT_FROZEN']);
  assert.deepEqual(next.matched_rules, []);

  const salary = await post(
    event(4, 'SALARY_CREDIT', { customer: customer('C-1'), account_id: 'A-1', amount: 5, source: 'x' }),
  );
  assert.equal(salary.body.balance_after, 100005);
});

test('insufficient funds is decided before the rules', async () => {
  const { transfer } = await night();
  const reply = (await post(transfer(2, 200000))).body;
  assert.deepEqual(reply.reason_codes, ['INSUFFICIENT_FUNDS']);
  assert.deepEqual(reply.matched_rules, []);
});

test('an uncompilable ruleset gets 422 and takes its turn', async () => {
  const broken = { ...RULES, rules: [rule('x', 1, 'Mumble mumble.')] };
  const { reply, transfer } = await night({ rules: broken });
  assert.equal(reply.status, 422);
  assert.deepEqual(reply.body, { error: 'COMPILATION_FAILED' });
  assert.equal((await post(transfer(2, 5000))).body.decision, 'APPROVE');
});

test('a burst of 30 shuffled payments never overspends', async () => {
  const quiet = { ...RULES, rules: [] };
  const { transfer } = await night({ rules: quiet });
  const events = Array.from({ length: 30 }, (_, i) => transfer(i + 2, 9000));
  const shuffled = [...events].sort(() => Math.random() - 0.5);

  const replies = await Promise.all(shuffled.map(post));
  const approved = replies.filter((r) => r.body.decision === 'APPROVE');
  assert.equal(approved.length, 11); // 11 x 9000 fits into 100000
  assert.equal(Math.min(...replies.map((r) => r.body.balance_after)), 1000);
});

test('the same event sent five times at once is applied once', async () => {
  const { transfer } = await night({ rules: { ...RULES, rules: [] } });
  const replies = await Promise.all(Array.from({ length: 5 }, () => post(transfer(2, 100))));
  for (const reply of replies) assert.equal(reply.body.balance_after, 99900);
});
