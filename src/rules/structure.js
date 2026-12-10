// Turns the tokenised condition into a tree of all / any / not around leaves.

const CONNECTORS = [
  ['ANYLIST', "(?:any(?: one)?|at least one|one or more|either one|either|one) of (?:these|the following|(?:the |these )?(?:two|three|four|five|six))[^:«»;]{0,60}:"],
  ['ALLLIST', "(?:all|each|every one|both) of (?:these|the following|(?:the |these )?(?:two|three|four|five|six))[^:«»;]{0,60}:|(?:all |these )?(?:two|three|four|five|six|seven|\\d) (?:things|conditions|signs|facts|points|checks)[^:«»;]{0,60}:"],
  ['NOT', "(?:it(?:'s| is) )?not (?:the case|true) that"],
  ['BOTH', '\\bboth\\b'],
  ['EITHER', '\\beither\\b'],
  ['AND', '(?:[,;] ?)?\\b(?:and|plus)\\b(?: (?:also|then)\\b)?'],
  ['OR', '(?:[,;] ?)?\\bor\\b(?: else\\b)?'],
  ['SEP', '[,;:]|\\(\\d\\)|\\([a-e]\\)'],
];
const SPLITTER = new RegExp(CONNECTORS.map(([name, re]) => `(?<${name}>${re})`).join('|'), 'g');

const FILLER =
  /^(?:(?:if|when|whenever|where|that|then|also|too|as well|so|on the other hand|at the same time|at once|come together|are true|is true|are met|first|second|third|fourth|finally|lastly)(?=$|\s)\s*)+/;

function cleanLeaf(text) {
  return text.trim().replace(FILLER, '').trim();
}

function preprocess(condition) {
  return condition
    .replace(/,? ?(?:and )?on top of (?:both of those|both|all (?:of )?(?:that|those|this)|that|those|this)(?: too| as well)?,?/g, ', and ')
    .replace(/\bas well as\b|\bbut also\b|\bbut\b|\btogether with\b|\bwhile also\b/g, ' and ');
}

export function lex(condition) {
  const text = preprocess(condition);
  const tokens = [];
  let last = 0;
  const pushLeaf = (end) => {
    const leaf = cleanLeaf(text.slice(last, end));
    if (leaf) tokens.push({ type: 'LEAF', text: leaf });
  };
  for (const match of text.matchAll(SPLITTER)) {
    pushLeaf(match.index);
    const type = Object.keys(match.groups).find((name) => match.groups[name] !== undefined);
    tokens.push({ type });
    last = match.index + match[0].length;
  }
  pushLeaf(text.length);
  return tokens;
}

/**
 * A bare comma sometimes sits inside one condition ("in the last 10 minutes,
 * the account made ..."). Glue such halves back together.
 */
export function mergeFragments(tokens, isComplete) {
  const out = [];
  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i];
    const previous = out.at(-1);
    const next = tokens[i + 1];
    if (token.type === 'SEP' && previous?.type === 'LEAF' && next?.type === 'LEAF') {
      const qualifier = /^(?:is\b|are\b|was\b|comes?\b|«c|win_|inccur|exccur)/.test(next.text);
      if (qualifier || !isComplete(previous.text)) {
        previous.text = `${previous.text} ${next.text}`;
        i += 1;
        continue;
      }
    }
    out.push({ ...token });
  }
  return out;
}

const CONNECTOR_TYPES = new Set(['AND', 'OR', 'SEP']);

/** Recursive descent over the connector tokens. */
export function buildTree(tokens, makeLeaf) {
  let pos = 0;
  const peek = () => tokens[pos];
  const skipConnectors = () => {
    while (peek() && CONNECTOR_TYPES.has(peek().type)) pos += 1;
  };

  // "both A and B" / "either A or B": operands joined by the matching word.
  function paired(joiner) {
    const items = [unit()];
    let joined = false;
    while (peek()) {
      const { type } = peek();
      const joins = type === joiner || (type === 'SEP' && !joined);
      if (!joins) break;
      joined ||= type === joiner;
      while (peek() && CONNECTOR_TYPES.has(peek().type)) pos += 1;
      items.push(unit());
      if (joined) break;
    }
    while (joined && peek()?.type === joiner) {
      pos += 1;
      items.push(unit());
    }
    return items.filter(Boolean);
  }

  function listItems() {
    const items = [];
    while (peek()) {
      skipConnectors();
      const item = unit();
      if (item) items.push(item);
    }
    return items;
  }

  function unit() {
    skipConnectors();
    const token = tokens[pos];
    if (!token) return null;
    pos += 1;
    switch (token.type) {
      case 'LEAF':
        return makeLeaf(token.text);
      case 'NOT': {
        const inner = unit();
        return inner && { not: inner };
      }
      case 'BOTH':
        return { all: paired('AND') };
      case 'EITHER':
        return { any: paired('OR') };
      case 'ALLLIST':
        return { all: listItems() };
      case 'ANYLIST':
        return { any: listItems() };
      default:
        return null;
    }
  }

  // Top level: units joined only by "or" form an any, otherwise an all.
  const items = [];
  let sawAnd = false;
  let sawOr = false;
  while (peek()) {
    const { type } = peek();
    if (CONNECTOR_TYPES.has(type)) {
      sawAnd ||= type === 'AND';
      sawOr ||= type === 'OR';
      pos += 1;
      continue;
    }
    const item = unit();
    if (item) items.push(item);
  }
  if (items.length === 0) throw new Error('empty condition');
  if (items.length === 1) return items[0];
  return sawOr && !sawAnd ? { any: items } : { all: items };
}
