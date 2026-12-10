import { Session } from './session.js';
import { Night } from '../engine/night.js';
import { ApiError } from '../validation/validate.js';

const sessions = new Map();

/** Route a validated event to its night. */
export function submitEvent(event) {
  let session = sessions.get(event.session_id);

  if (!session) {
    if (event.type !== 'SESSION_START') throw new ApiError(400, 'UNKNOWN_SESSION');
    session = new Session(new Night(event.config));
    sessions.set(event.session_id, session);
  }

  // An unknown account makes the event invalid: it must not take a seq slot.
  session.night.assertKnownAccounts(event);
  return session.submit(event);
}
