// Splits a rule text into its outcome (a small fixed vocabulary) and the
// sentences that describe the condition.

const REASONS = {
  'account takeover': 'ACCOUNT_TAKEOVER',
  'mule activity': 'MULE_ACTIVITY',
  'social engineering scam': 'SOCIAL_ENGINEERING_SCAM',
  'card testing': 'CARD_TESTING',
  'dormant reactivation': 'DORMANT_REACTIVATION',
  'no fraud reason': 'NONE',
};

const STOP =
  /(?:don't|do not|never|without) check(?:ing)? (?:any )?(?:further|more|other) rules?|check no (?:further|more|other) rules?/g;
const CONTINUE = /(?:keep|carry on|continue)(?:s|ing)? checking (?:the rest|the other rules|further rules)(?: of the rules)?/g;
const FREEZE =
  /(?:also )?\bfreez(?:e|ing) (?:the|that|this|their|the customer's) account|(?:the|that|this|their) account (?:is |gets |should be |must be |has to be )?(?:also )?frozen/g;
const REASON = new RegExp(
  `(?:\\b(?:as|with|for|under|calling it|marking it as|and call it)\\s+)?(?:\\b(?:a|an|the)\\s+)?(?:(?:possible|likely|suspected|case of)\\s+)?(?:an?\\s+)?\\b(${Object.keys(REASONS).join('|')})\\b(?:\\s+(?:case|attempt))?`,
  'g',
);

const OBJECT = '(?:it|this one|this payment|this transaction|this transfer|this|that|the payment|the transaction|the transfer|the money|the event)';
const ACTIVE_DECISION = new RegExp(
  `(?:\\b(?:we|you|the bank)\\s+(?:should\\s+|must\\s+|will\\s+|need to\\s+|have to\\s+)?)?(?:\\bput (?:a )?|\\bplace (?:a )?)?(?<!these |conditions |things |all |following )\\b(approve|decline|hold)\\b(?!\\s+(?:true|of))(?:\\s+(?:on\\s+)?${OBJECT}(?![\\w']))?(?:\\s+for the analysts)?(?:\\s+to (?:review|check|look at))?`,
  'g',
);
const PASSIVE_DECISION =
  /(?:\b(?:it|this one|this|that|the payment|the transaction|the transfer)\s+)?(?:\b(?:is|gets|should be|must be|has to be|needs to be|will be|is to be)\s+)(?:to be\s+)?(approved|declined|held|put on hold)(?:\s+for the analysts)?/g;

const VERBS = {
  approve: 'APPROVE',
  approved: 'APPROVE',
  decline: 'DECLINE',
  declined: 'DECLINE',
  hold: 'HOLD',
  held: 'HOLD',
  'put on hold': 'HOLD',
};

const MARK = ' § ';

// Words that only glue the outcome to the condition.
const LEADING_GLUE =
  /^(?:then|and|also|but|so|in that case|if so|if that(?:'s| is) (?:the case|so|true)|(?:once|when|if|whenever|after) (?:that|this|it|all of that)(?: rule)? (?:matches|happens|applies|is true|is the case|is so)|when so|that way|after that|either way|in which case|please|otherwise|do that|do this|for the analysts|we should|you should|it should|should|must|we|then we|then you)(?=$|[\s,;:])|^it(?=$|\s*[,;:])|^[\s,;:\-–—]+/;
const TRAILING_GLUE =
  /(?:(?<=^|\s)(?:then|and|also|but|so|if|when|whenever|please|we|you|should|must|in that case|(?:and|then) it)|[\s,;:\-–—]+)$/;
const CONDITION_LEAD =
  /^(?:(?:do (?:this|that|so)|the rule applies|this applies|apply this|that applies)\s+)?(?:(?:only|exactly)\s+)?(?:if|when|whenever|where|once|provided that|provided|in case|in any case where|any time|every time|for any (?:event|payment|transaction) where|look(?:ing)? for (?:this|a case where|cases where)?|watch(?: out)? for (?:this|a case where|cases where)?|check (?:if|for)|should)(?=$|[\s,:])[\s,:]*/;

function stripGlue(segment) {
  let text = segment.trim();
  for (let before = null; before !== text; ) {
    before = text;
    text = text.replace(LEADING_GLUE, '').replace(TRAILING_GLUE, '').replace(CONDITION_LEAD, '').trim();
  }
  return text;
}

/**
 * @param text normalised rule text (lower case, quotes replaced by tokens)
 * @returns {{decision, reason, freeze, stop, condition: string}}
 */
export function splitOutcome(text) {
  let decision = null;
  let reason = 'NONE';
  let freeze = false;
  let stop = false;

  let rest = text
    .replace(STOP, () => {
      stop = true;
      return MARK;
    })
    .replace(CONTINUE, () => MARK)
    .replace(FREEZE, () => {
      freeze = true;
      return MARK;
    })
    .replace(REASON, (_, name) => {
      reason = REASONS[name];
      return MARK;
    });

  const takeDecision = (_, verb) => {
    decision ??= VERBS[verb];
    return MARK;
  };
  rest = rest.replace(PASSIVE_DECISION, takeDecision).replace(ACTIVE_DECISION, takeDecision);
  if (!decision) throw new Error('no decision found in rule text');

  const condition = rest
    .split(/[.!?](?=\s|$)/)
    .flatMap((sentence) => sentence.split('§'))
    .map(stripGlue)
    .filter((segment) => /[a-z0-9«]{2,}.*[\s»]/.test(segment))
    .join(', and ');
  if (!condition) throw new Error('no condition found in rule text');

  return { decision, reason, freeze: decision === 'DECLINE' && freeze, stop, condition };
}
