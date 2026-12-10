// English ruleset -> the exact rule language of the Rule Language document.
import { normaliseText, tokenise } from './phrases.js';
import { splitOutcome } from './outcome.js';
import { buildTree, lex, mergeFragments } from './structure.js';
import { isCompleteLeaf, parseLeaf } from './leaf.js';
import { isEchoedFact } from '../features/facts.js';

// Rules the parser could not read, as translated by the optional LLM fallback.
export const overrides = new Map();

export function compileRule({ id, text }) {
  const known = overrides.get(text);
  if (known) return { id, ...known };

  const store = { quotes: [], comparisons: [] };
  const outcome = splitOutcome(normaliseText(text, store));
  const tokens = mergeFragments(lex(tokenise(outcome.condition, store)), (leaf) =>
    isCompleteLeaf(leaf, store),
  );
  const when = buildTree(tokens, (leaf) => parseLeaf(leaf, store));

  return {
    id,
    when,
    then: { decision: outcome.decision, reason: outcome.reason, freeze: outcome.freeze },
    stop: outcome.stop,
  };
}

function factsIn(condition, found) {
  if (condition.all) condition.all.forEach((c) => factsIn(c, found));
  else if (condition.any) condition.any.forEach((c) => factsIn(c, found));
  else if (condition.not) factsIn(condition.not, found);
  else if (isEchoedFact(condition.fact)) found.add(condition.fact);
  return found;
}

const byCodePoint = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

export function compileRuleset(ruleset) {
  const rules = ruleset.rules
    .filter((rule) => rule.enabled)
    .sort((a, b) => a.priority - b.priority || byCodePoint(a.id, b.id))
    .map(compileRule);

  const reads = new Set();
  rules.forEach((rule) => factsIn(rule.when, reads));

  return { default: ruleset.default, rules, reads: [...reads] };
}
