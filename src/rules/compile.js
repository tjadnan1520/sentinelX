export function compileRuleset(ruleset) {
  return { default: ruleset.default, rules: [], reads: [] };
}
