// Every f.* keyword of the table (Rule Language section 2), described as data.
// Keep this registry aligned with the rule language specification.

const OUT = ['TRANSFER', 'MFS_CASHOUT', 'CARD_TXN', 'BILL_PAY'];
const CARD = ['CARD_TXN'];
const CASH = ['MFS_CASHOUT'];
const XFER = ['TRANSFER'];
const LOGIN = ['LOGIN'];

const failed = (e) => e.success === false;
const succeeded = (e) => e.success === true;

const count = (types, key, window, extra) => ({ agg: 'count', types, key, window, ...extra });
const sum = (types, key, window, extra) => ({ agg: 'sum', types, key, window, ...extra });
const max = (types, key, window, extra) => ({ agg: 'max', types, key, window, ...extra });
const distinct = (field, types, key, window, extra) => ({
  agg: 'distinct',
  field,
  types,
  key,
  window,
  ...extra,
});
const minsSince = (types, key, extra) => ({ agg: 'minsSince', types, key, ...extra });
const latest = (field, types, key) => ({ agg: 'latest', field, types, key });

const INC = { includeCurrent: true };
const senderAccount = (e) => e.account_id;

export const FEATURES = {
  'f.agents_90m': distinct((e) => e.agent_id, CASH, 'account', 90, INC),
  'f.bills_20m': count(['BILL_PAY'], 'account', 20),
  'f.card_30m': count(CARD, 'card', 30),
  'f.card_cnt_5m': count(CARD, 'card', 5),
  'f.card_count_10m': count(CARD, 'card', 10),
  'f.card_max_120m': max(CARD, 'card', 120, INC),
  'f.card_max_30m': max(CARD, 'card', 30),
  'f.card_txn_15m': count(CARD, 'card', 15),
  'f.cash_count_60m': count(CASH, 'customer', 60),
  'f.cash_max_45m': max(CASH, 'account', 45),
  'f.cashouts_10m': count(CASH, 'account', 10),
  'f.cp_senders_30m': distinct(senderAccount, XFER, 'payee', 30, INC),
  'f.cust_amt_60m': sum(['TRANSFER', 'LOGIN'], 'customer', 60),
  'f.dev_big_60m': count(['TRANSFER', 'MFS_CASHOUT'], 'device', 60, {
    filter: (e) => e.amount >= 10000,
  }),
  'f.dev_fail_30m': count(LOGIN, 'device', 30, { filter: failed }),
  'f.dev_people_60m': distinct((e) => e.customer?.id, ['LOGIN', 'TRANSFER'], 'device', 60),
  'f.devices_60m': distinct((e) => e.device_id, LOGIN, 'customer', 60),
  'f.failed_25m': count(LOGIN, 'customer', 25, { filter: failed }),
  'f.last_memo': latest('memo', XFER, 'account'),
  'f.last_out_memo': latest('memo', ['TRANSFER', 'MFS_CASHOUT'], 'account'),
  'f.last_reset_method': latest('method', ['PASSWORD_RESET'], 'customer'),
  'f.mins_since_device_change': minsSince(['DEVICE_CHANGE'], 'customer'),
  'f.mins_since_fail': minsSince(LOGIN, 'customer', { filter: failed }),
  'f.mins_since_login': minsSince(LOGIN, 'customer', { filter: succeeded }),
  'f.mins_since_out': minsSince(OUT, 'account'),
  'f.mins_since_reset': minsSince(['PASSWORD_RESET'], 'customer'),
  'f.mins_since_sim_swap': minsSince(['SIM_SWAP'], 'customer'),
  'f.new_device': latest('new_device_id', ['DEVICE_CHANGE'], 'customer'),
  'f.out_cnt_60m': count(OUT, 'account', 60),
  'f.out_new_sum_90m': sum(XFER, 'account', 90, {
    filter: (e) => (e.counterparty?.first_seen ?? null) === null,
  }),
  'f.out_sum_30m_inc': sum(OUT, 'account', 30, INC),
  'f.payers_60m': distinct(senderAccount, XFER, 'payee', 60),
  'f.senders_15m': distinct(senderAccount, XFER, 'payee', 15, INC),
  'f.senders_to_cp_60m': distinct(senderAccount, XFER, 'payee', 60, INC),
  'f.small_card_10m': count(CARD, 'card', 10, { filter: (e) => e.amount <= 100 }),
  'f.tr_max_60m': max(XFER, 'account', 60),
};

for (const n of [20, 30, 45, 60]) {
  FEATURES[`f.failed_logins_${n}m`] = count(LOGIN, 'customer', n, { filter: failed });
}
for (const n of [10, 15, 20, 25, 30]) {
  FEATURES[`f.out_count_${n}m`] = count(OUT, 'account', n);
}
for (const n of [15, 30, 60, 90]) {
  FEATURES[`f.out_sum_${n}m`] = sum(OUT, 'account', n);
}
