// Rewrites the free wording of a condition into a few tokens, so that every
// "and"/"or" left over really is a logical connector:
//   «qN»      a quoted string
//   «cN»      a comparison or value list
//   win_N     "in the N minutes before this one"
//   inccur / exccur   the current event does / does not count
//   kind_a_b  a list of event types said together

export function normaliseText(raw, store) {
  const text = raw
    .replace(/[‘’ʼ]/g, "'")
    .replace(/[“”„]/g, '"')
    .replace(/"([^"]*)"/g, (_, quoted) => `«q${store.quotes.push(quoted) - 1}»`);
  return text
    .normalize('NFC')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/\bcash(?:ed|es|ing)?[- ]?outs?\b/g, (m) => (m.endsWith('s') ? 'cashouts' : 'cashout'))
    .replace(/\bpoint[- ]of[- ]sale\b/g, 'point of sale')
    .trim();
}

const ENUMS = [
  [/npsb/, 'NPSB'],
  [/beftn/, 'BEFTN'],
  [/rtgs/, 'RTGS'],
  [/internal(?: transfers?)?/, 'INTERNAL'],
  [/students?/, 'STUDENT'],
  [/salaried(?: (?:people|persons?|customers?|workers?))?/, 'SALARIED'],
  [/business(?: (?:owners?|customers?|people|persons?))?/, 'BUSINESS'],
  [/elderly(?: (?:people|persons?|customers?))?/, 'ELDERLY'],
  [/expat(?:riate)?(?:[- ]famil(?:y|ies))(?: (?:customers?|members?))?/, 'EXPAT_FAMILY'],
  [/general(?: (?:customers?|segment))?/, 'GENERAL'],
  [/18-25/, '18-25'],
  [/26-35/, '26-35'],
  [/36-45/, '36-45'],
  [/46-59/, '46-59'],
  [/60\+/, '60+'],
  [/online/, 'ONLINE'],
  [/point of sale|pos\b/, 'POS'],
  [/fraud\b/, 'FRAUD'],
  [/legit(?:imate)?/, 'LEGIT'],
  [/(?:a |an )?transfers?/, 'TRANSFER'],
  [/(?:a |an )?(?:mfs )?cashouts?/, 'MFS_CASHOUT'],
  [/(?:a )?card payments?/, 'CARD_TXN'],
  [/(?:a )?bill payments?/, 'BILL_PAY'],
];
export const ENUM_SOURCE = ENUMS.map(([re]) => re.source).join('|');

export function enumValue(phrase) {
  const found = ENUMS.find(([re]) => new RegExp(`^(?:${re.source})$`).test(phrase));
  return found?.[1];
}

const SCALAR = `the number -?\\d+|the (?:string|text|word) «q\\d+»|«q\\d+»|-?\\d+(?![\\d-])|true\\b|false\\b|null\\b`;
const ITEM = `(?:${SCALAR}|(?:${ENUM_SOURCE})(?![\\w]))`;
// List items are tried enum-first so that "18-25" is not read as the number 18.
const LIST_ITEM = `(?:(?:${ENUM_SOURCE})(?![\\w])|${SCALAR})`;
const LIST = `${LIST_ITEM}(?:(?:\\s*,\\s*(?:or |and )?|\\s+or\\s+|\\s+and\\s+)${LIST_ITEM})*`;

export function parseValue(phrase, store) {
  let m;
  if ((m = /^the number (-?\d+)$/.exec(phrase))) return Number(m[1]);
  if ((m = /«q(\d+)»$/.exec(phrase))) return store.quotes[Number(m[1])];
  const enumerated = enumValue(phrase);
  if (enumerated !== undefined) return enumerated;
  if (/^-?\d+$/.test(phrase)) return Number(phrase);
  if (phrase === 'true') return true;
  if (phrase === 'false') return false;
  if (phrase === 'null') return null;
  return phrase;
}

const comparison = (store, data) => ` «c${store.comparisons.push(data) - 1}» `;

const UNIT = '(?: ?(taka|bdt|minutes?|mins?|days?|times|percent|per ?cent|%|o\'clock|hours?))?';
const AGO = "(?: (ago|earlier|old|before(?: (?:this(?: one| event| payment| transaction| transfer)?|now|it|then))?))?";
const NUMBER = '(?:the number )?(-?\\d+)';

const SUFFIX_OPS = [
  ['gte', 'or (?:more|higher|greater|later|older|above)'],
  ['lte', 'or (?:less|fewer|lower|earlier|younger|smaller)'],
];
// Longer phrases first: "no more than" must win over "more than".
const PREFIX_OPS = [
  ['gte', '(?:at least|no less than|no fewer than|not less than|not fewer than|a minimum of)'],
  ['lte', '(?:at most|no more than|not more than|no greater than|no higher than|a maximum of)'],
  ['gt', '(?:more than|greater than|higher than|larger than|older than)'],
  ['lt', '(?:less than|fewer than|lower than|smaller than|younger than)'],
  ['eq', 'exactly'],
];

function replaceLists(text, store) {
  const list = (op, items) =>
    comparison(store, {
      op,
      value: [...items.matchAll(new RegExp(LIST_ITEM, 'g'))].map((m) => parseValue(m[0], store)),
    });
  const empty = (op) => comparison(store, { op, value: [] });
  const tail = '(?:,? which is (?:never|always) true)?';

  return text
    .replace(
      new RegExp(`(?:contains|mentions|includes)(?:,? ignoring case,?)? any (?:one )?of an empty list(?: of \\w+)?(?:,? ignoring case)?${tail}`, 'g'),
      () => empty('contains_any'),
    )
    .replace(
      new RegExp(`(?:(?:is|are|equals) )?\\b(one|none) of an empty list(?: of (?:values|words|strings|options))?${tail}`, 'g'),
      (_, which) => empty(which === 'one' ? 'in' : 'not_in'),
    )
    .replace(
      new RegExp(
        `(?:contains|contain|mentions|mention|includes|include|has)(?:,? (?:ignoring|regardless of) (?:letter )?case,?)? (?:any|at least one) (?:one )?of(?: these| the following)?(?: words| phrases| strings| terms)?(?:,? (?:ignoring|regardless of) (?:upper(?: or |/)lower )?(?:letter )?case)?\\s*[:,]?\\s*(${LIST})`,
        'g',
      ),
      (_, items) => list('contains_any', items),
    )
    .replace(
      new RegExp(
        `(?:(?:is|are|equals|being) )(?:either )?\\b(one|none) of(?: these| the following| this list| the list)?(?: values| words| options)?\\s*:?\\s*(${LIST})`,
        'g',
      ),
      (_, which, items) => list(which === 'one' ? 'in' : 'not_in', items),
    );
}

function replaceEmptyGroups(text) {
  return text
    .replace(/all of an empty list of conditions(?: (?:are|is) met| (?:are|is) true| hold)?(?:,? which is always true)?/g, ' «true» ')
    .replace(/(?:any(?: one)?|at least one|one) of an empty list of conditions(?: (?:are|is) met| (?:are|is) true| holds?)?(?:,? which is never true)?/g, ' «false» ');
}

function replaceWindows(text) {
  const before =
    "(?:immediately |right |just )?(?:before|leading up to|up to|prior to|preceding|ending (?:at|with)) (?:this(?: one| event| payment| transaction| transfer| cashout| login| card payment| bill payment)?|it|now|then)(?: happened| happens)?";
  return text
    .replace(/,? ?\(?(?:with )?both (?:ends|end points)(?: of (?:the|that) window)? (?:are )?(?:included|counted)\)?/g, '')
    .replace(
      new RegExp(`(?:(?:in|during|over|within|across|inside) )?(?:the )?(?:(?:last|past|previous|preceding|prior) )?(\\d+)[ -]minutes?(?: window| period)? ${before}`, 'g'),
      ' win_$1 ',
    )
    .replace(/(?:in|during|over|across|inside|within) (?:the )?(?:last|past|previous|preceding|prior) (\d+) minutes?/g, ' win_$1 ')
    .replace(new RegExp(`(?:in|during|over|across|inside) (?:the |a )?(\\d+)-minute (?:window|period|stretch)(?: ${before})?`, 'g'), ' win_$1 ');
}

function replaceInclusion(text) {
  const current = '(?:this|the current)(?: one| event| payment| transaction| transfer| cashout| card payment| login)';
  return text
    .replace(
      new RegExp(`,? ?(?:and |but )?(?:not (?:counting|including)|excluding|without counting|leaving out) ${current}(?: itself)?|,? ?(?:and |but )?${current}(?: itself)? (?:is |does )?(?:not|n't) (?:be )?(?:count(?:ed)?|included)`, 'g'),
      ' exccur ',
    )
    .replace(
      new RegExp(`,? ?(?:and )?(?:also )?(?:counting|including|plus|together with|along with) ${current}(?: itself)?(?: too| as well)?(?: if it (?:qualifies|is one|counts))?|,? ?(?:and )?${current}(?: itself)? (?:is |also )?(?:also )?(?:counted|included|counts)(?: too| as well)?(?: if it (?:qualifies|is one))?`, 'g'),
      ' inccur ',
    )
    // "adding this one to the payments ...", "with this one added in"
    .replace(
      new RegExp(`(?:\\b(?:after |when you )?(?:adding|if you add) ${current}(?: itself)?(?: in| on)?(?: to)?|\\b(?:with )?${current}(?: itself)? added(?: in| on)?)(?![\\w])`, 'g'),
      ' inccur ',
    );
}

function replaceComparisons(text, store) {
  const add = (op, number, unit, ago) =>
    comparison(store, { op, value: Number(number), unit: unit?.trim(), ago: Boolean(ago) });

  let out = text
    .replace(/(?:is|are) (?:either )?(?:missing or (?:is )?null|null or missing|missing or empty \(null\))/g, () =>
      comparison(store, { op: 'is_missing', value: null }),
    )
    .replace(/(?:aged|age band(?: is)?|age group(?: is)?) (?:60 (?:or (?:more|older|over|above)|and (?:over|above|older)|\+|plus)|at least 60|60\+)/g, () =>
      ` age ${comparison(store, { op: 'eq', value: '60+' })}`,
    )
    .replace(/\b(?:is|are) (?:at least 60 years(?: old)?|60 (?:years (?:old )?)?(?:or older|and (?:older|over|above)))(?![\w])/g, () =>
      ` is aged ${comparison(store, { op: 'eq', value: '60+' })}`,
    )
    .replace(/(?:aged|age band(?: is)?|age group(?: is)?) (18|26|36|46)(?:-| to )(25|35|45|59)/g, (_, a, b) =>
      ` age ${comparison(store, { op: 'eq', value: `${a}-${b}` })}`,
    );

  for (const [op, words] of SUFFIX_OPS) {
    out = out.replace(new RegExp(`${NUMBER}${UNIT}${AGO},? ${words}(?![\\w])${AGO}`, 'g'), (_, n, unit, ago, ago2) =>
      add(op, n, unit, ago || ago2),
    );
  }
  for (const [op, words] of PREFIX_OPS) {
    out = out.replace(new RegExp(`\\b${words} ${NUMBER}${UNIT}${AGO}`, 'g'), (_, n, unit, ago) =>
      add(op, n, unit, ago),
    );
  }

  const explicit = (op) => (_, value) => comparison(store, { op, value: parseValue(value, store) });
  out = out
    .replace(
      new RegExp(`(?:(?:is|are|was|does) )?(?:not equal to|something other than|anything other than|anything but|different from|not the same as|(?:does )?not equal|doesn't equal) (?:the value )?(${ITEM})`, 'g'),
      explicit('neq'),
    )
    .replace(
      new RegExp(`(?:equals|is equal to|equal to|is the same as|matches exactly|reads|is set to) (?:exactly )?(?:the value )?(${ITEM})`, 'g'),
      explicit('eq'),
    )
    // A colon after it means a list header ("any of these is true:"), not a value.
    .replace(new RegExp(String.raw`(?:\bis|\bare|\bwas) (?:the value )?(${SCALAR})(?: (?:taka|minutes?|days?|percent|o'clock))?(?!\s*:)`, 'g'), explicit('eq'));
  return out;
}

const KIND = String.raw`(?:(?:an?|the) )?(?:transfers?|(?:mfs )?cashouts?|card payments?|bill payments?|log[- ]?ins?)\b`;
const KIND_JOIN = String.raw`(?:\s*,\s*(?:or |and )?|\s+or\s+|\s+and\s+)`;

/** Event types said together must not be split at their "or". */
function collapseKinds(text) {
  const list = new RegExp(String.raw`\b${KIND}(?:${KIND_JOIN}${KIND})+`, 'g');
  const verb = '(?:logged in|transferred|sent (?:a )?transfers?|made (?:a )?transfers?|cashout|paid)';
  return text
    .replace(new RegExp(`\\b(${verb}),? (?:or|and) (?:(?:has|have) )?(${verb})\\b`, 'g'), '$1 $2')
    .replace(/outgoing (?:payments?|transactions?) ?\([^)]*\)/g, 'outgoing payments')
    .replace(list, (match) => match.replace(new RegExp(KIND_JOIN, 'g'), ' '))
    .replace(/outgoing (?:payments?|transactions?),? (?:meaning|that is|that means|namely|which means) [^,.;:()]*?(?:bill payments?),?/g, 'outgoing payments');
}

export function tokenise(condition, store) {
  let text = replaceEmptyGroups(condition);
  text = replaceLists(text, store);
  text = collapseKinds(text);
  text = replaceInclusion(text);
  // Comparisons such as "no more than 60 minutes before this one" must be
  // taken before the plain window phrases.
  text = replaceComparisons(text, store);
  text = replaceWindows(text);
  return text.replace(/\s+/g, ' ').trim();
}
