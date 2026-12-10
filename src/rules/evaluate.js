const SEVERITY = { APPROVE: 0, HOLD: 1, DECLINE: 2 };

const isType = (a, b) => typeof a === typeof b;
const normalise = (s) => s.normalize('NFC').toLowerCase();

/**
 * A leaf is false whenever the fact is missing or has a type the operator does
 * not accept. is_missing is the one exception.
 */

function testLeaf({ op, value }, fact) {
  const absent = fact === undefined || fact === null;
  if (op === 'is_missing') return absent;
  if (absent) return false;

  switch (op) {
    case 'eq':
      return isType(fact, value) && fact === value;
    case 'neq':
      return isType(fact, value) && fact !== value;
    case 'gt':
    case 'gte':
    case 'lt':
    case 'lte':
      if (typeof fact !== 'number' || typeof value !== 'number') return false;
      if (op === 'gt') return fact > value;
      if (op === 'gte') return fact >= value;
      if (op === 'lt') return fact < value;
      return fact <= value;
    case 'in':
      return value.includes(fact);
    case 'not_in':
      return !value.includes(fact);
    case 'contains_any': {
      if (typeof fact !== 'string') return false;
      const haystack = normalise(fact);
      return value.some((v) => typeof v === 'string' && haystack.includes(normalise(v)));
    }
    default:
      return false;
  }
}

export function testCondition(condition, getFact) {
  if (condition.all) return condition.all.every((c) => testCondition(c, getFact));
  if (condition.any) return condition.any.some((c) => testCondition(c, getFact));
  if (condition.not) return !testCondition(condition.not, getFact);
  return testLeaf(condition, getFact(condition.fact));
}

/**
 * Run the rules in order. When several rules match, the most severe decision
 * wins; its rules supply the reasons, in evaluation order.
 */

export function evaluateRules(ruleset, getFact) {
  const matched = [];
  for (const rule of ruleset.rules) {
    if (!testCondition(rule.when, getFact)) continue;
    matched.push(rule);
    if (rule.stop) break;
  }

  if (matched.length === 0) {
    const { decision, reason } = ruleset.default;
    return { decision, reasons: [reason], matched: [], freeze: false };
  }

  let decision = 'APPROVE';
  for (const rule of matched) {
    if (SEVERITY[rule.then.decision] > SEVERITY[decision]) decision = rule.then.decision;
  }
  // Only the rules that agree with the winning decision explain it.
  const winners = matched.filter((r) => r.then.decision === decision);
  const reasons = [...new Set(winners.map((r) => r.then.reason))].filter((r) => r !== 'NONE');

  return {
    decision,
    reasons: reasons.length ? reasons : ['NONE'],
    matched: matched.map((r) => r.id),
    freeze: matched.some((r) => r.then.decision === 'DECLINE' && r.then.freeze),
  };
}
