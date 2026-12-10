// Every timestamp is "YYYY-MM-DDTHH:MM:SS+06:00" (Dhaka time, whole seconds).
const TIMESTAMP = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})\+06:00$/;
const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

function isRealDate(y, m, d) {
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

export function isTimestamp(value) {
  const match = typeof value === 'string' && TIMESTAMP.exec(value);
  if (!match) return false;
  const [, y, m, d, hh, mm, ss] = match.map(Number);
  return isRealDate(y, m, d) && hh < 24 && mm < 60 && ss < 60;
}

export function isDate(value) {
  const match = typeof value === 'string' && DATE.exec(value);
  if (!match) return false;
  const [, y, m, d] = match.map(Number);
  return isRealDate(y, m, d);
}

/** Epoch seconds of a valid timestamp. */
export function toSeconds(ts) {
  return Date.parse(ts) / 1000;
}

/** Hour on a Dhaka clock, 0-23. */
export function dhakaHour(ts) {
  return Number(ts.slice(11, 13));
}

/** "YYYY-MM-DDTHH" - one analyst-capacity bucket. */
export function dhakaHourKey(ts) {
  return ts.slice(0, 13);
}

/** Calendar days from `date` to the Dhaka date of `ts`. */
export function calendarDaysBetween(date, ts) {
  return Math.round((Date.parse(ts.slice(0, 10)) - Date.parse(date)) / 86_400_000);
}
