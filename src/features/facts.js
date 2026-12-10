import { FEATURES } from './registry.js';
import { computeFeature } from './compute.js';
import { calendarDaysBetween, dhakaHour, toSeconds } from '../util/time.js';

const onTransfer = (read) => (event, night) =>
  event.type === 'TRANSFER' ? read(event, night) : undefined;

// Built-in facts. They are only ever asked about money-out events.
export const BUILT_INS = {
  'account.balance': (e, night) => night.ledger.balance(e.account_id),
  'txn.hour': (e) => dhakaHour(e.ts),
  'txn.geo_is_home': (e) => (e.geo === undefined ? undefined : e.geo === e.customer.home_geo),
  'txn.amount_pct_of_monthly_avg': (e) =>
    Number((BigInt(e.amount) * 100n) / BigInt(Math.max(1, e.customer.avg_monthly_out))),
  'counterparty.is_new': onTransfer((e) => e.counterparty.first_seen === null),
  'counterparty.first_seen_days': onTransfer((e) =>
    e.counterparty.first_seen === null
      ? undefined
      : calendarDaysBetween(e.counterparty.first_seen, e.ts),
  ),
  'counterparty.confirmed_fraud': onTransfer((e, night) =>
    night.fraudPayees.has(e.counterparty.account_id),
  ),
  'counterparty.mins_since_beneficiary_add': onTransfer((e, night) => {
    for (const { event, at } of night.history.newestFirst('customer', e.customer.id)) {
      if (
        event.type === 'BENEFICIARY_ADD' &&
        event.beneficiary.account_id === e.counterparty.account_id
      ) {
        return Math.floor((toSeconds(e.ts) - at) / 60);
      }
    }
    return undefined;
  }),
};

// The event.* keywords of the table; any other path counts as missing.
export const EVENT_FIELDS = new Set(
  [
    'type amount account_id geo device_id rail memo agent_id card_id entry_mode',
    'biller_category source source_country success old_device_id new_device_id method',
    'ref_seq verdict',
    'customer.id customer.segment customer.age_band customer.account_age_days',
    'customer.last_active_days customer.avg_monthly_out customer.home_geo',
    'counterparty.account_id counterparty.bank counterparty.name counterparty.first_seen',
    'merchant.id merchant.category merchant.country',
    'beneficiary.account_id beneficiary.bank beneficiary.name',
  ]
    .join(' ')
    .split(' ')
    .map((path) => `event.${path}`),
);

/** Names that are echoed in the response's `facts`. */
export const isEchoedFact = (name) =>
  Object.hasOwn(FEATURES, name) || Object.hasOwn(BUILT_INS, name);

/** A cached fact lookup for one money-out event. undefined means missing. */
export function factLookup(event, night) {
  const cache = new Map();

  const resolve = (name) => {
    if (Object.hasOwn(FEATURES, name)) return computeFeature(name, event, night.history);
    if (Object.hasOwn(BUILT_INS, name)) return BUILT_INS[name](event, night);
    if (!EVENT_FIELDS.has(name)) return undefined;
    const value = name
      .split('.')
      .slice(1)
      .reduce((obj, part) => obj?.[part], event);
    return value ?? undefined;
  };

  return (name) => {
    if (!cache.has(name)) cache.set(name, resolve(name));
    return cache.get(name);
  };
}
