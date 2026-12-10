/** One human-readable sentence about how a decision came about. */
export function explain(decision, reasons, matched, facts) {
  const why = matched.length
    ? `matched ${matched.join(', ')}`
    : 'no rule matched, so the default applied';
  const seen = Object.entries(facts ?? {})
    .map(([name, value]) => `${name}=${JSON.stringify(value)}`)
    .join(', ');
  return `${decision} (${reasons.join(', ')}): ${why}.${seen ? ` Facts: ${seen}.` : ''}`;
}
