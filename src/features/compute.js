import { FEATURES } from './registry.js';
import { KEYS } from './history.js';
import { toSeconds } from '../util/time.js';

/** Value of one feature for the current event; undefined means missing. */
export function computeFeature(name, current, history) {
  const def = FEATURES[name];
  const keyValue = KEYS[def.key](current);
  if (keyValue === undefined) return undefined;

  const now = toSeconds(current.ts);
  const qualifies = (e) => def.types.includes(e.type) && (!def.filter || def.filter(e));

  if (def.agg === 'minsSince' || def.agg === 'latest') {
    for (const { event, at } of history.newestFirst(def.key, keyValue)) {
      if (!qualifies(event)) continue;
      if (def.agg === 'minsSince') return Math.floor((now - at) / 60);
      return event[def.field] ?? undefined;
    }
    return undefined;
  }

  const events = [];
  for (const { event } of history.newestFirst(def.key, keyValue, now - def.window * 60)) {
    if (qualifies(event)) events.push(event);
  }
  if (def.includeCurrent && qualifies(current)) events.push(current);

  const amounts = () => events.map((e) => e.amount).filter((a) => a !== undefined);

  switch (def.agg) {
    case 'count':
      return events.length;
    case 'sum':
      return amounts().reduce((total, a) => total + a, 0);
    case 'max': {
      const values = amounts();
      return values.length ? values.reduce((a, b) => Math.max(a, b)) : undefined;
    }
    case 'distinct': {
      const values = events.map(def.field).filter((v) => v !== undefined);
      return new Set(values).size;
    }
    default:
      return undefined;
  }
}
