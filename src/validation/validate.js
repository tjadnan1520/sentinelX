import { isDate, isTimestamp } from '../util/time.js';

export class ApiError extends Error {
  constructor(status, code) {
    super(code);
    this.status = status;
    this.code = code;
  }
}

const missing = () => new ApiError(400, 'MISSING_FIELD');
const invalid = () => new ApiError(400, 'INVALID_FIELD');

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

// Field checkers take a present, non-null value and return the cleaned value.
const check = (predicate) => (value) => {
  if (!predicate(value)) throw invalid();
  return value;
};

const string = check((v) => typeof v === 'string');
const boolean = check((v) => typeof v === 'boolean');
const timestamp = check(isTimestamp);
const positiveInt = check((v) => Number.isInteger(v) && v > 0);
const nonNegativeInt = check((v) => Number.isInteger(v) && v >= 0);
const anyInt = check((v) => Number.isInteger(v));
const object = check(isObject);
const oneOf = (...values) => check((v) => values.includes(v));

/** Optional: may be absent or null. */
const optional = (checker) => ({ optional: true, checker });
/** The key must be there, but null is a legal value. */
const nullable = (checker) => ({ nullable: true, checker });

/**
 * Validate an object against a shape and return a copy that only holds the
 * listed fields. Anything else is ignored, as the spec asks.
 */
function shape(fields) {
  return (value) => {
    object(value);
    const clean = {};
    for (const [key, spec] of Object.entries(fields)) {
      const present = Object.hasOwn(value, key);
      if (typeof spec === 'function') {
        if (!present || value[key] === null) throw missing();
        clean[key] = spec(value[key]);
      } else if (spec.optional) {
        if (present) clean[key] = value[key] === null ? null : spec.checker(value[key]);
      } else {
        if (!present) throw missing();
        clean[key] = value[key] === null ? null : spec.checker(value[key]);
      }
    }
    return clean;
  };
}

const customer = shape({
  id: string,
  segment: oneOf('STUDENT', 'SALARIED', 'BUSINESS', 'ELDERLY', 'EXPAT_FAMILY', 'GENERAL'),
  age_band: oneOf('18-25', '26-35', '36-45', '46-59', '60+'),
  account_age_days: nonNegativeInt,
  last_active_days: nonNegativeInt,
  avg_monthly_out: nonNegativeInt,
  home_geo: string,
});

const counterparty = shape({
  account_id: string,
  bank: string,
  name: string,
  first_seen: nullable(check(isDate)),
});

const beneficiary = shape({ account_id: string, bank: string, name: string });
const merchant = shape({ id: string, category: string, country: string });

const accounts = (value) => {
  if (!Array.isArray(value)) throw invalid();
  return value.map(shape({ account_id: string, customer_id: string, balance: nonNegativeInt }));
};

const config = shape({
  night_start: timestamp,
  night_end: timestamp,
  hold_capacity_per_hour: nonNegativeInt,
  gap_timeout_ms: nonNegativeInt,
  accounts,
  rules: object,
});

const money = { customer, account_id: string, amount: positiveInt };

const EVENT_FIELDS = {
  SESSION_START: { config },
  SESSION_END: {},
  RULES_UPDATE: { rules: object },
  LOGIN: { customer, device_id: string, geo: string, success: boolean },
  SIM_SWAP: { customer },
  DEVICE_CHANGE: { customer, old_device_id: string, new_device_id: string },
  PASSWORD_RESET: { customer, device_id: string, method: string },
  BENEFICIARY_ADD: { customer, beneficiary },
  TRANSFER: {
    ...money,
    rail: oneOf('NPSB', 'BEFTN', 'RTGS', 'INTERNAL'),
    device_id: string,
    geo: string,
    counterparty,
    memo: optional(string),
  },
  MFS_CASHOUT: { ...money, agent_id: string, geo: string, memo: optional(string) },
  CARD_TXN: { ...money, card_id: string, merchant, entry_mode: oneOf('ONLINE', 'POS') },
  BILL_PAY: { ...money, biller_category: string },
  SALARY_CREDIT: { ...money, source: string },
  REMITTANCE_IN: { ...money, source_country: string },
  ANALYST_VERDICT: { ref_seq: anyInt, verdict: oneOf('FRAUD', 'LEGIT') },
};

/**
 * Returns the cleaned event, or throws ApiError(400, ...). Session and account
 * existence are checked later because they need the night's state.
 */
export function validateEvent(body) {
  if (!isObject(body)) throw new ApiError(400, 'MALFORMED_JSON');

  if (body.type === undefined || body.type === null) throw missing();
  string(body.type);
  if (!Object.hasOwn(EVENT_FIELDS, body.type)) throw new ApiError(400, 'UNKNOWN_TYPE');

  const event = shape({
    session_id: check((v) => typeof v === 'string' && v.length > 0),
    seq: positiveInt,
    type: string,
    ts: timestamp,
    received_at: timestamp,
    ...EVENT_FIELDS[body.type],
  })(body);

  if (event.type === 'SESSION_START' && event.seq !== 1) throw invalid();
  return event;
}
