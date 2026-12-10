// Maps one condition phrase to { fact, op, value } using the keyword table.
// Anything the table does not define becomes UNKNOWN, which is always missing.
import { FEATURES } from '../features/registry.js';
import { ENUM_SOURCE, enumValue } from './phrases.js';

export const UNKNOWN = 'unknown';

const has = (text, re) => re.test(text);

// ---------------------------------------------------------------- features

function eventKinds(text) {
  const kinds = new Set();
  if (has(text, /outgoing (?:payments?|transactions?)/)) ['transfer', 'cashout', 'card', 'bill'].forEach((k) => kinds.add(k));
  if (has(text, /\btransfers?\b|\btransferred\b/)) kinds.add('transfer');
  if (has(text, /\bcashouts?\b|cash (?:was )?(?:taken|withdrawn)|cash withdrawals?/)) kinds.add('cashout');
  if (has(text, /\bcard (?:payments?|transactions?|charges?|purchases?|uses?)|\bcharges? (?:on|with|to) (?:this|the same|that) card|(?:times|payments?) .*\bcard\b/)) kinds.add('card');
  if (has(text, /\bbill(?:s| payments?)\b|\bbills? (?:paid|were paid)/)) kinds.add('bill');
  if (has(text, /\blog[- ]?ins?\b|\blog(?:ged|ging)? ?in(?:to)?\b|\bsign[- ]?ins?\b/)) kinds.add('login');
  return kinds;
}

const FAILED = /fail|unsuccessful|wrong (?:password|pin)|did not (?:work|succeed)|didn't (?:work|succeed)|rejected log/;
const SUCCESSFUL = /success|succeeded|(?<!not |n't )worked/;

/** The feature name if the table defines it, otherwise UNKNOWN. */
const defined = (name) => (Object.hasOwn(FEATURES, name) ? name : UNKNOWN);
const pick = (window, byWindow) => byWindow[window] ?? UNKNOWN;

function minutesSinceFact(text) {
  if (has(text, /\bsim\b/)) return 'f.mins_since_sim_swap';
  if (has(text, /beneficiar|(?:added|saved) (?:this |the |that )?payee|payee (?:was |has been )?(?:added|saved)/))
    return 'counterparty.mins_since_beneficiary_add';
  if (has(text, FAILED)) return 'f.mins_since_fail';
  if (has(text, /password.*reset|reset.*password/)) return 'f.mins_since_reset';
  if (has(text, /device change|chang\w* .*device|device .*(?:was )?chang|(?:moved|switched).*device/))
    return 'f.mins_since_device_change';
  const kinds = eventKinds(text);
  if (kinds.has('login')) return 'f.mins_since_login';
  if (kinds.size >= 4 || has(text, /outgoing|money (?:last )?(?:went|left|was sent)/)) return 'f.mins_since_out';
  return UNKNOWN;
}

// The memo, by name or as "what the customer wrote on it".
const MEMO = /memo|\bnote\b|message|reference text|what (?:the customer|they|was) (?:wrote|written|typed)|(?:text|words?) (?:the customer|they) (?:wrote|typed)/;

function latestValueFact(text) {
  if (has(text, MEMO)) {
    return eventKinds(text).has('cashout') ? 'f.last_out_memo' : 'f.last_memo';
  }
  if (has(text, /reset/) && has(text, /method|how|way/)) return 'f.last_reset_method';
  if (has(text, /new device|device .*(?:changed|moved|switched) to|changed to/)) return 'f.new_device';
  return null;
}

function distinctFact(text, window, include) {
  const counted = /(?:different|distinct|separate|unique) (?:\w+ )??(agents?|devices?|customers?|people|persons?|users?|accounts?|senders?|payers?)\b/.exec(text)?.[1];
  if (!counted) return UNKNOWN;
  if (counted.startsWith('agent')) return pick(window, { 90: 'f.agents_90m' });
  if (counted.startsWith('device')) return pick(window, { 60: 'f.devices_60m' });
  const aboutPayee = has(text, /payee|recipient|beneficiary|receiv|same destination|paid into/);
  if (!aboutPayee && has(text, /device/)) return pick(window, { 60: 'f.dev_people_60m' });
  if (window === 15) return include === false ? UNKNOWN : 'f.senders_15m';
  if (window === 30) return include === false ? UNKNOWN : 'f.cp_senders_30m';
  if (window === 60) return include ? 'f.senders_to_cp_60m' : 'f.payers_60m';
  return UNKNOWN;
}

function aggregateFact(text, window, include, filter) {
  const kinds = eventKinds(text);
  const only = (kind) => kinds.size === 1 && kinds.has(kind);

  if (has(text, /different|distinct|separate|unique/)) return distinctFact(text, window, include);

  if (has(text, /largest|biggest|highest|maximum|greatest|most expensive|top amount/)) {
    if (only('card') || has(text, /card/)) return pick(window, { 120: 'f.card_max_120m', 30: 'f.card_max_30m' });
    if (only('cashout')) return pick(window, { 45: 'f.cash_max_45m' });
    if (only('transfer')) return pick(window, { 60: 'f.tr_max_60m' });
    return UNKNOWN;
  }

  if (has(text, /\btotal\b|\bsum\b|add(?:s|ed|ing)? up|combined|altogether|in all\b|how much|worth of|amount of money/)) {
    if (kinds.has('login')) return kinds.has('transfer') ? pick(window, { 60: 'f.cust_amt_60m' }) : UNKNOWN;
    if (has(text, /never paid|new payees?|not paid before|first[- ]time payees?/)) return pick(window, { 90: 'f.out_new_sum_90m' });
    if (!(kinds.size >= 4)) return UNKNOWN;
    if (include) return pick(window, { 30: 'f.out_sum_30m_inc' });
    return defined(`f.out_sum_${window}m`);
  }

  if (has(text, FAILED) && (kinds.has('login') || has(text, /password|pin/))) {
    const byDevice = has(text, /(?:this|same|that|the) device|per device|device's/);
    if (byDevice) return pick(window, { 30: 'f.dev_fail_30m' });
    return window === 25 ? 'f.failed_25m' : defined(`f.failed_logins_${window}m`);
  }
  if (filter === 'big') return has(text, /device/) ? pick(window, { 60: 'f.dev_big_60m' }) : UNKNOWN;
  if (filter === 'small') return pick(window, { 10: 'f.small_card_10m' });
  if (kinds.size >= 4) return window === 60 ? 'f.out_cnt_60m' : defined(`f.out_count_${window}m`);
  if (only('card') || (kinds.size === 0 && has(text, /\bcard\b/)))
    return pick(window, { 5: 'f.card_cnt_5m', 10: 'f.card_count_10m', 15: 'f.card_txn_15m', 30: 'f.card_30m' });
  if (only('bill')) return pick(window, { 20: 'f.bills_20m' });
  if (only('cashout')) {
    return pick(window, { 10: 'f.cashouts_10m', 60: 'f.cash_count_60m' });
  }
  return UNKNOWN;
}

// ------------------------------------------------- built-ins and event.*

// First match wins, so the specific phrases come before the general words.
const FIELDS = [
  [MEMO, 'event.memo'],
  [/(?:saved|added|beneficiary).*\bbank\b|beneficiary(?:'s)? bank/, 'event.beneficiary.bank'],
  [/(?:saved|added|beneficiary).*\bname\b|beneficiary(?:'s)? name/, 'event.beneficiary.name'],
  [/beneficiary(?:'s)? account|account (?:saved|added) as/, 'event.beneficiary.account_id'],
  [/(?:payee|recipient|receiver|counterparty)(?:'s)? bank|bank of the (?:payee|recipient)|receiving bank|bank (?:being )?paid/, 'event.counterparty.bank'],
  [/(?:payee|recipient|receiver|counterparty)(?:'s)? name|name of the (?:payee|recipient)/, 'event.counterparty.name'],
  [/(?:payee|recipient|receiver|counterparty)(?:'s)? account|account of the (?:payee|recipient)|receiving account|destination account|account (?:being )?paid|money (?:is )?(?:going|sent) to account/, 'event.counterparty.account_id'],
  [/date .*first (?:paid|seen)|first[- ]seen date/, 'event.counterparty.first_seen'],
  [/merchant(?:'s)? categor|categor\w* of (?:the )?merchant|kind of (?:merchant|shop)|merchant sells|merchant(?:'s)? (?:type|kind)/, 'event.merchant.category'],
  [/merchant(?:'s)? country|country of (?:the )?merchant|merchant (?:is )?(?:based|located|registered)/, 'event.merchant.country'],
  [/merchant/, 'event.merchant.id'],
  [/bill(?:er)?(?:'s)? categor|categor\w* of (?:the )?bill|kind of bill|type of bill|biller/, 'event.biller_category'],
  [/\bagent/, 'event.agent_id'],
  [/entry mode|how the card (?:is|was) used/, 'event.entry_mode'],
  [/card(?:'s)? (?:id|identifier|number)|id of the card|\bthe card (?:used )?\b/, 'event.card_id'],
  [/\brail\b|payment channel|transfer channel/, 'event.rail'],
  [/segment|customer type|(?:type|kind) of customer/, 'event.customer.segment'],
  [/age band|age group|age bracket|\baged\b|\bage\b(?! of (?:the )?account)/, 'event.customer.age_band'],
  [/days.*(?:active|activity|inactive|dormant|quiet|idle)|(?:active|activity|inactive|dormant|quiet|idle).*days/, 'event.customer.last_active_days'],
  [/days.*(?:account.*(?:open|old)|open\w* .*account)|account.*(?:open\w*|old|age).*|age of (?:the )?account/, 'event.customer.account_age_days'],
  [/average|monthly/, 'event.customer.avg_monthly_out'],
  [/(?:reset|recovery) method|method|how the password/, 'event.method'],
  [/source country|remittance .*(?:from|country)|country .*remittance/, 'event.source_country'],
  [/salary (?:source|payer)|source of (?:the )?salary|who paid the salary|\bemployer\b/, 'event.source'],
  [/old(?: |er )device|previous device|device before/, 'event.old_device_id'],
  [/new device|device after/, 'event.new_device_id'],
  [/device/, 'event.device_id'],
  [/(?:usual|home) (?:city|district|area|town|place|location|geo)/, 'event.customer.home_geo'],
  [/place|location|\bcity\b|district|\bgeo\b|where (?:it|this|the)|made (?:in|from)/, 'event.geo'],
  [/customer(?:'s)? (?:id|identifier|number)|id of the customer/, 'event.customer.id'],
  [/(?:customer's own|source|sending|paying|their own) account|account (?:id|number|identifier)/, 'event.account_id'],
  [/analyst.*verdict|verdict/, 'event.verdict'],
  [/amount|\btaka\b|value of (?:the|this)|(?:payment|transfer|cashout|transaction) (?:is|of)|sends?\b|is for\b|\bsum\b|(?:money|value) being (?:sent|paid|transferred)/, 'event.amount'],
  [/(?:event|transaction|payment) type|type of (?:event|transaction|payment)|kind of (?:event|transaction|payment)/, 'event.type'],
];

const NEGATED = /\bnot\b|n't\b|\bnever\b/;
const AWAY = /\bnot\b|n't\b|away|outside|somewhere (?:else|other)|other than|elsewhere|different from/;

/** Facts that are said as a whole phrase rather than "field operator value". */
function predicate(text, comparison) {
  const bool = (fact, truth) =>
    comparison ? { fact, op: comparison.op, value: comparison.value } : { fact, op: 'eq', value: truth };

  if (has(text, /confirmed .*fraud|fraud\w* .*confirmed|(?:analysts|bank).*confirmed .*(?:payee|recipient)/)) {
    return bool('counterparty.confirmed_fraud', !has(text, NEGATED));
  }
  if (has(text, /first paid|first (?:sent|made a payment)/) && comparison && comparison.unit?.startsWith('day')) {
    return { fact: 'counterparty.first_seen_days', op: comparison.op, value: comparison.value };
  }
  if (has(text, /how many days ago .*first paid|days since .*first paid/)) {
    return comparison && { fact: 'counterparty.first_seen_days', op: comparison.op, value: comparison.value };
  }
  if (has(text, /payee|recipient|someone|beneficiary|\bperson\b|whoever|receiving/) && !has(text, /name|bank|account (?:id|number)|added|saved/)) {
    if (has(text, /never (?:been )?(?:paid|sent)|(?:not|n't) (?:ever )?(?:been )?paid .*before|never before|first[- ]time|brand[- ]new|\bnew\b/)) {
      const flipped = has(text, /(?:is not|isn't) (?:a )?(?:brand[- ])?new/);
      return bool('counterparty.is_new', !flipped);
    }
    if (has(text, /(?:already|previously|have|has) (?:been )?paid|paid (?:them |it )?before/)) return bool('counterparty.is_new', false);
  }
  return null;
}

/** Wordings that already contain their value: "it's a card payment", "sent by RTGS". */
function implicit(text) {
  let m;
  const eq = (fact, value) => ({ fact, op: 'eq', value });
  const negate = (leaf) => (has(text, NEGATED) ? { not: leaf } : leaf);

  if ((m = /\b(npsb|beftn|rtgs)\b/.exec(text))) return negate(eq('event.rail', m[1].toUpperCase()));
  if (has(text, /\binternal(?:ly)?\b/)) return negate(eq('event.rail', 'INTERNAL'));
  if (has(text, /online/)) return negate(eq('event.entry_mode', 'ONLINE'));
  if (has(text, /point of sale|\bpos\b/)) return negate(eq('event.entry_mode', 'POS'));
  if ((m = /\b(students?|salaried|business|elderly|expat(?:riate)?[- ]famil(?:y|ies)|general)\b/.exec(text))) {
    const value = { s: 'STUDENT', b: 'BUSINESS', g: 'GENERAL' };
    const word = m[1];
    const segment = word.startsWith('salaried') ? 'SALARIED'
      : word.startsWith('elderly') ? 'ELDERLY'
      : word.startsWith('expat') ? 'EXPAT_FAMILY'
      : value[word[0]];
    return negate(eq('event.customer.segment', segment));
  }
  if (has(text, /\blog[- ]?in\b/) && has(text, FAILED)) return eq('event.success', false);
  if (has(text, /\blog[- ]?in\b/) && has(text, SUCCESSFUL)) return eq('event.success', true);

  const kind = /^(?:and )?(?:(?:it|this|the event|the payment|the transaction)(?:'s| is| was)(?: not|n't)?|(?:it|this) (?:is|was)) (?:a |an )?(transfer|mfs cashout|cashout|card payment|bill payment|login)s?\b/.exec(text);
  if (kind) {
    const type = kind[1] === 'login' ? 'LOGIN' : enumValue(kind[1]);
    return negate(eq('event.type', type));
  }
  return null;
}

/** "it's a transfer or a bill payment", already glued together by the list. */
function typeChoice(text) {
  if (!/^(?:it|this|the (?:event|payment|transaction))(?:'s| is| was) /.test(text)) return null;
  const items = [...text.matchAll(new RegExp(ENUM_SOURCE, 'g'))].map((m) => enumValue(m[0]));
  return items.length > 1 ? { fact: 'event.type', op: 'in', value: items } : null;
}

// ---------------------------------------------------------------- entry

export function parseLeaf(text, store) {
  if (text.includes('«true»')) return { all: [] };
  if (text.includes('«false»')) return { any: [] };

  const comparisons = [...text.matchAll(/«c(\d+)»/g)].map((m) => store.comparisons[Number(m[1])]);
  const window = Number(/win_(\d+)/.exec(text)?.[1]) || null;
  const include = text.includes('inccur') ? true : text.includes('exccur') ? false : null;

  // An amount filter ("card payments of 100 Taka or less") is a second comparison.
  let filter = null;
  let main = comparisons[0] ?? null;
  const small = comparisons.find((c) => c.op === 'lte' && c.value === 100);
  const big = comparisons.find((c) => c.op === 'gte' && c.value === 10000);
  if (window && comparisons.length > 1) {
    if (small && /card/.test(text)) filter = 'small';
    else if (big && /device/.test(text)) filter = 'big';
    if (filter) main = comparisons.find((c) => c !== (filter === 'small' ? small : big));
  }
  const compare = (fact) => ({ fact, op: main?.op ?? 'gte', value: main ? main.value : 1 });
  const unknown = () => ({ fact: UNKNOWN, op: main?.op ?? 'eq', value: main ? main.value : true });

  if (/risk|\bscore\b|rating|reputation/.test(text)) return unknown();

  // Minutes since something happened.
  const minutesSince =
    (main?.ago && !main.unit?.startsWith('day') && !/\bdays?\b/.test(text)) ||
    (main?.unit?.startsWith('min') && /\bsince\b|\bpassed\b|\belapsed\b/.test(text)) ||
    /minutes? (?:have |had |has )?(?:passed |gone by |elapsed )?since|time since|minutes since|how long ago/.test(text);
  if (minutesSince) {
    const fact = minutesSinceFact(text);
    return fact === UNKNOWN ? unknown() : compare(fact);
  }

  const latest = !window && /\b(?:latest|last|most recent(?:ly)?|previous|earlier)\b/.test(text) && latestValueFact(text);
  if (latest) return valueLeaf(latest, text, main, store);

  const aggregating = /number of|how many|\btimes\b|count|\btotal\b|\bsum\b|add(?:s|ed)? up|combined|altogether|largest|biggest|highest|maximum|different|distinct|separate|unique/.test(text);
  if (window) {
    // "the SIM was swapped in the last 60 minutes"
    if (!main && !aggregating && /\bsim\b|reset|device change|changed .*device/.test(text)) {
      const fact = minutesSinceFact(text);
      if (fact !== UNKNOWN) return { fact, op: 'lte', value: window };
    }
    const fact = aggregateFact(text, window, include, filter);
    return fact === UNKNOWN ? unknown() : compare(fact);
  }

  const said = predicate(text, main);
  if (said) return said;

  if (/balance|(?:can|could) still spend|available (?:money|funds)|spendable/.test(text)) return compare('account.balance');
  // "300 percent" is swallowed into the comparison, so look at its unit too.
  if (/percent|per cent|%/.test(`${text} ${main?.unit ?? ''}`)) return compare('txn.amount_pct_of_monthly_avg');
  if (/o'clock|\bhour\b|time of day|dhaka (?:clock|time)|clock (?:in|showed|shows)/.test(`${text} ${main?.unit ?? ''}`)) return compare('txn.hour');

  if (/\bhome\b/.test(text) && !text.includes('«q') && typeof main?.value !== 'string' && main?.op !== 'in' && main?.op !== 'not_in' && main?.op !== 'is_missing') {
    return main
      ? compare('txn.geo_is_home')
      : { fact: 'txn.geo_is_home', op: 'eq', value: !AWAY.test(text) };
  }

  if (main?.unit?.startsWith('day')) {
    if (/first paid|payee|recipient/.test(text)) return compare('counterparty.first_seen_days');
    if (/active|activity|dormant|quiet|idle|used/.test(text)) return compare('event.customer.last_active_days');
    if (/open|old|age|account|customer/.test(text)) return compare('event.customer.account_age_days');
    return unknown();
  }

  if (/succe|worked|success/.test(text) && /log[- ]?in/.test(text) && main) return compare('event.success');

  // A segment, rail or entry mode named without a field word.
  const field = FIELDS.find(([re]) => re.test(text))?.[1];
  if (!main && !text.includes('«q')) {
    const choice = typeChoice(text) ?? implicit(text);
    if (choice) return choice;
  }
  if (field) return valueLeaf(field, text, main, store);

  if (main) {
    const byValue = factForValue(main.value);
    if (byValue) return compare(byValue);
  }
  return implicit(text) ?? typeChoice(text) ?? unknown();
}

/** Guess the field from an enum value: `the customer is one of ELDERLY, STUDENT`. */
function factForValue(value) {
  const sample = Array.isArray(value) ? value[0] : value;
  if (['NPSB', 'BEFTN', 'RTGS', 'INTERNAL'].includes(sample)) return 'event.rail';
  if (['STUDENT', 'SALARIED', 'BUSINESS', 'ELDERLY', 'EXPAT_FAMILY', 'GENERAL'].includes(sample)) return 'event.customer.segment';
  if (['18-25', '26-35', '36-45', '46-59', '60+'].includes(sample)) return 'event.customer.age_band';
  if (['ONLINE', 'POS'].includes(sample)) return 'event.entry_mode';
  if (['TRANSFER', 'MFS_CASHOUT', 'CARD_TXN', 'BILL_PAY'].includes(sample)) return 'event.type';
  return null;
}

/** A field with an explicit comparison, or a bare value mentioned in the phrase. */
function valueLeaf(fact, text, main, store) {
  if (main) return { fact, op: main.op, value: main.value };
  const quote = /«q(\d+)»/.exec(text);
  if (quote) {
    const value = store.quotes[Number(quote[1])];
    if (/contains|mentions|includes|has the word/.test(text)) return { fact, op: 'contains_any', value: [value] };
    return { fact, op: NEGATED.test(text) ? 'neq' : 'eq', value };
  }
  const said = implicit(text);
  if (said) return said;
  const item = new RegExp(`(?:\\bis|\\bby|\\bover|\\bvia)\\s+(?:a |an )?(${ENUM_SOURCE})\\b`).exec(text);
  if (item) return { fact, op: 'eq', value: enumValue(item[1]) };
  return { fact: UNKNOWN, op: 'eq', value: true };
}

/** True when the phrase already says a whole condition on its own. */
export function isCompleteLeaf(text, store) {
  const leaf = parseLeaf(text, store);
  if (leaf.fact === UNKNOWN) return false;
  return /«c\d+»|«q\d+»/.test(text) || Boolean(predicate(text, null) ?? implicit(text));
}
