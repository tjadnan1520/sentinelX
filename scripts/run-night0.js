// Replays the practice night against a running server and compares every
// graded field. Usage: node scripts/run-night0.js [baseUrl]
import fs from 'node:fs';
import { isDeepStrictEqual } from 'node:util';

const base = (process.argv[2] ?? 'http://localhost:3000').replace(/\/$/, '');
const night = JSON.parse(
  fs.readFileSync(new URL('../problem_set/Night_Watch_Night_0.json', import.meta.url)),
);
// A fresh session id each run, so the server does not treat it as a duplicate.
const sessionId = `night0-${Date.now()}`;
const GRADED = ['decision', 'reason_codes', 'matched_rules', 'actions', 'balance_after', 'facts', 'error'];

async function deliver({ event }) {
  const response = await fetch(`${base}/decide`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ ...event, session_id: sessionId }),
  });
  return { status: response.status, body: await response.json() };
}

// Group deliveries: sequential ones go alone, an out-of-order block goes
// together in its listed order with a small stagger.
function waves() {
  const groups = [];
  const blocks = new Map();
  for (const delivery of night.deliveries) {
    if (delivery.wave === 'seq') groups.push([delivery]);
    else if (blocks.has(delivery.block)) blocks.get(delivery.block).push(delivery);
    else {
      const group = [delivery];
      blocks.set(delivery.block, group);
      groups.push(group);
    }
  }
  for (const [index, block] of [...blocks.values()].entries()) {
    const order = night.waves[index]?.order;
    if (order) block.sort((a, b) => order.indexOf(a.event.seq) - order.indexOf(b.event.seq));
  }
  return groups;
}

let failed = 0;
for (const group of waves()) {
  const replies = await Promise.all(
    group.map(async (delivery, i) => {
      await new Promise((resolve) => setTimeout(resolve, i * 50));
      return { delivery, reply: await deliver(delivery) };
    }),
  );
  for (const { delivery, reply } of replies) {
    const wrong = GRADED.filter(
      (field) =>
        delivery.body[field] !== undefined &&
        !isDeepStrictEqual(reply.body[field], delivery.body[field]),
    );
    if (reply.status !== delivery.status) wrong.unshift('status');
    const { seq, type } = delivery.event;
    console.log(`${wrong.length ? 'FAIL' : 'PASS'}  seq ${seq}  ${type}`);
    for (const field of wrong) {
      const expected = field === 'status' ? delivery.status : delivery.body[field];
      const actual = field === 'status' ? reply.status : reply.body[field];
      console.log(`      ${field}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
    }
    if (wrong.length) failed += 1;
  }
}

console.log(`\n${night.deliveries.length - failed}/${night.deliveries.length} deliveries passed`);
process.exit(failed ? 1 : 0);
