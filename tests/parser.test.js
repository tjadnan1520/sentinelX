import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compileRule, compileRuleset } from '../src/rules/compile.js';

const show = (c) => {
  if (c.all) return `all(${c.all.map(show).join(', ')})`;
  if (c.any) return `any(${c.any.map(show).join(', ')})`;
  if (c.not) return `not(${show(c.not)})`;
  return `${c.fact} ${c.op} ${JSON.stringify(c.value)}`;
};

const OUT = '(transfers, MFS cash-outs, card payments or bill payments)';

const conditions = [
  ['If the amount is more than 20000 Taka', 'event.amount gt 20000'],
  ['If the amount equals the string "7000"', 'event.amount eq "7000"'],
  ['If the customer is elderly and the memo contains any of these, ignoring case: "lottery", "বিকাশ"',
    'all(event.customer.segment eq "ELDERLY", event.memo contains_any ["lottery","বিকাশ"])'],
  ['If the memo is missing or null', 'event.memo is_missing null'],
  ['If the customer is aged 60 or more', 'event.customer.age_band eq "60+"'],
  ['If the customer\'s segment is one of students or elderly customers', 'event.customer.segment in ["STUDENT","ELDERLY"]'],
  ['If the rail is one of RTGS or NPSB', 'event.rail in ["RTGS","NPSB"]'],
  ['If the payee\'s bank is none of these: "Eastern Bank"', 'event.counterparty.bank not_in ["Eastern Bank"]'],
  ['If the merchant category is one of "GROCERY" or "JEWELLERY"', 'event.merchant.category in ["GROCERY","JEWELLERY"]'],
  ['If the customer\'s home district is something other than "Dhaka"', 'event.customer.home_geo neq "Dhaka"'],
  ['If the account was opened less than 30 days ago', 'event.customer.account_age_days lt 30'],
  ['If it is a card payment', 'event.type eq "CARD_TXN"'],
  ['If the transfer goes over RTGS', 'event.rail eq "RTGS"'],
  ['If the amount is one of an empty list of values, which is never true', 'event.amount in []'],
  ['If all of an empty list of conditions are met, which is always true', 'all()'],

  ['If the account balance is more than 10000', 'account.balance gt 10000'],
  ['If the hour on a Dhaka clock is 3 or less', 'txn.hour lte 3'],
  ['If the payment was not made in the customer\'s home city', 'txn.geo_is_home eq false'],
  ['If the amount as a percentage of their average monthly outgoing is at least 200', 'txn.amount_pct_of_monthly_avg gte 200'],
  ['If it\'s a transfer to a payee they have never paid before', 'counterparty.is_new eq true'],
  ['If whether the payee is new equals the number 1', 'counterparty.is_new eq 1'],
  ['If the customer first paid this payee 2 days ago or less', 'counterparty.first_seen_days lte 2'],
  ['If the payee has been confirmed as a fraudster by the analysts', 'counterparty.confirmed_fraud eq true'],
  ['If the customer added this payee as a beneficiary no more than 15 minutes ago', 'counterparty.mins_since_beneficiary_add lte 15'],

  ['If the customer\'s SIM was swapped 60 minutes ago or less', 'f.mins_since_sim_swap lte 60'],
  ['If fewer than 10 minutes have passed since the customer\'s last successful login', 'f.mins_since_login lt 10'],
  ['If the customer\'s last failed login was 5 minutes ago or less', 'f.mins_since_fail lte 5'],
  [`If the minutes since this account last made an outgoing payment ${OUT} are less than 2`, 'f.mins_since_out lt 2'],
  ['If the method of the latest password reset is "CALL_CENTER"', 'f.last_reset_method eq "CALL_CENTER"'],
  ['If the new device from the customer\'s latest device change is "D-9"', 'f.new_device eq "D-9"'],
  ['If the memo on the latest transfer or MFS cash-out from this account is "x"', 'f.last_out_memo eq "x"'],
  ['If the customer has failed to log in 2 or more times in the 45 minutes before this event', 'f.failed_logins_45m gte 2'],
  ['If the customer had 3 or more failed logins in the 25 minutes before this one', 'f.failed_25m gte 3'],
  ['If the number of failed logins on this device in the 30 minutes before this one is 3 or more', 'f.dev_fail_30m gte 3'],
  ['If the customer has logged in from 3 or more different devices in the 60 minutes before this one', 'f.devices_60m gte 3'],
  ['If the number of different customers who logged in or transferred from this device in the 60 minutes before this one is at least 2', 'f.dev_people_60m gte 2'],
  ['If the number of transfers or MFS cash-outs of 10000 Taka or more made from this device in the 60 minutes before this one is 2 or more', 'f.dev_big_60m gte 2'],
  [`If this account made at least 1 outgoing payment ${OUT} in the 10 minutes before this one`, 'f.out_count_10m gte 1'],
  [`If the total of outgoing payments ${OUT} from this account in the 60 minutes before this one is at least 50000 Taka`, 'f.out_sum_60m gte 50000'],
  [`If the total of outgoing payments ${OUT} from this account in the 30 minutes before this one, including this one, is more than 90000 Taka`, 'f.out_sum_30m_inc gt 90000'],
  [`If the count of outgoing payments ${OUT} from this account in the 40 minutes before this one is at least 2`, 'unknown gte 2'],
  ['If the total amount of this customer\'s transfers or logins in the 60 minutes before this one is more than 30000', 'f.cust_amt_60m gt 30000'],
  ['If the total this account transferred to payees it had never paid before in the 90 minutes before this one is at least 40000', 'f.out_new_sum_90m gte 40000'],
  ['If the number of earlier card payments of 100 Taka or less on this card in the 10 minutes before this one is at least 3', 'f.small_card_10m gte 3'],
  ['If this card was used for 3 or more card payments in the 5 minutes before this one', 'f.card_cnt_5m gte 3'],
  ['When, in the 10 minutes before this one, the same card was used for 3 or more card payments', 'f.card_count_10m gte 3'],
  ['If the number of card payments on this card in the last 15 minutes is more than 4', 'f.card_txn_15m gt 4'],
  ['If the largest card payment on this card in the 30 minutes before this one is 500 Taka or less', 'f.card_max_30m lte 500'],
  ['If the largest card payment on this card in the 120 minutes before this one, counting this one, is at least 15000', 'f.card_max_120m gte 15000'],
  ['If there have been 2 or more bill payments from this account in the 20 minutes before this one', 'f.bills_20m gte 2'],
  ['If this account made 2 or more MFS cash-outs in the 10 minutes before this one', 'f.cashouts_10m gte 2'],
  ['If this customer made at least 2 MFS cash-outs in the 60 minutes before this one', 'f.cash_count_60m gte 2'],
  ['If the largest MFS cash-out from this account in the 45 minutes before this one is at least 9000', 'f.cash_max_45m gte 9000'],
  ['If the largest transfer from this account in the 60 minutes before this one is at least 9000', 'f.tr_max_60m gte 9000'],
  ['If the number of different MFS agents this account cashed out through in the 90 minutes before this one, counting this one, is 3 or more', 'f.agents_90m gte 3'],
  ['If at least 4 different accounts, counting this one, have transferred to the same payee in the 15 minutes before this one', 'f.senders_15m gte 4'],
  ['If the number of different accounts that sent transfers to this payee in the 30 minutes before this one, counting this one, is at least 3', 'f.cp_senders_30m gte 3'],
  ['If the number of different accounts that sent transfers to this payee in the 60 minutes before this one, counting this one, is at least 3', 'f.senders_to_cp_60m gte 3'],
  ['If the number of different accounts that sent transfers to this payee in the 60 minutes before this one, not counting this one, is at least 3', 'f.payers_60m gte 3'],
  ['If the device risk score is 80 or more', 'unknown gte 80'],
  ['If the sum being sent is more than 40000 Taka', 'event.amount gt 40000'],
  ['If the customer is 60 or older', 'event.customer.age_band eq "60+"'],
  ['If it happens at 23 o\'clock or later by the Dhaka clock', 'txn.hour gte 23'],
  ['If the customer has never before paid the person receiving this transfer', 'counterparty.is_new eq true'],
  ['If the way the password was most recently reset is "SMS_OTP"', 'f.last_reset_method eq "SMS_OTP"'],
  ['If the amount is at least 300 percent of the customer\'s average monthly outgoing amount', 'txn.amount_pct_of_monthly_avg gte 300'],
  ['If the amount is 300 percent or more of what the customer usually sends out in a month', 'txn.amount_pct_of_monthly_avg gte 300'],
  [`If adding this one to the outgoing payments ${OUT} from the same account in the 30 minutes before it gives a total of at least 70000 Taka`, 'f.out_sum_30m_inc gte 70000'],
  [`If the total of outgoing payments ${OUT} from this account in the 30 minutes before this one, with this one added in, is at least 70000`, 'f.out_sum_30m_inc gte 70000'],
  ['If what the customer wrote on it contains any of these, ignoring case: "urgent", "gift"', 'event.memo contains_any ["urgent","gift"]'],

  ['If it is not the case that both the amount is less than 500 and the rail is BEFTN',
    'not(all(event.amount lt 500, event.rail eq "BEFTN"))'],
  ['If either the amount is at least 9 or the balance is less than 5, and the hour is at least 22',
    'all(any(event.amount gte 9, account.balance lt 5), txn.hour gte 22)'],
  ['If any one of these is true: the amount is at least 9; the customer is elderly; or the rail is NPSB',
    'any(event.amount gte 9, event.customer.segment eq "ELDERLY", event.rail eq "NPSB")'],
  ['If the amount is at least 1000 and either both the customer is a student and the rail is NPSB, or the amount is more than 90000',
    'all(event.amount gte 1000, any(all(event.customer.segment eq "STUDENT", event.rail eq "NPSB"), event.amount gt 90000))'],
];

for (const [condition, expected] of conditions) {
  test(condition, () => {
    const text = `${condition}, hold it as card testing and keep checking the rest.`;
    assert.equal(show(compileRule({ id: 'r', text }).when), expected);
  });
}

test('outcome can come first, with freeze and stop in another sentence', () => {
  const rule = compileRule({
    id: 'r',
    text: 'Decline it as an account takeover and freeze the account when the amount is at least 5. Once that matches, don’t check any further rules.',
  });
  assert.deepEqual(rule.then, { decision: 'DECLINE', reason: 'ACCOUNT_TAKEOVER', freeze: true });
  assert.equal(rule.stop, true);
});

test('passive wording and a missing fraud reason', () => {
  const rule = compileRule({
    id: 'r',
    text: 'This should be approved with no fraud reason if the amount is 5 or less. Keep checking the rest.',
  });
  assert.deepEqual(rule.then, { decision: 'APPROVE', reason: 'NONE', freeze: false });
  assert.equal(rule.stop, false);
});

test('rules are ordered by priority then id; disabled rules are dropped', () => {
  const rule = (id, priority, enabled = true) => ({
    id,
    priority,
    enabled,
    text: 'If the amount is at least 1, hold it as mule activity and keep checking the rest.',
  });
  const { rules } = compileRuleset({
    default: { decision: 'APPROVE', reason: 'NONE' },
    rules: [rule('b', 2), rule('c', 1), rule('a', 2), rule('d', 0, false)],
  });
  assert.deepEqual(rules.map((r) => r.id), ['c', 'a', 'b']);
});
