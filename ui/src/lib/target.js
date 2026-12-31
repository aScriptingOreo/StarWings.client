// Targets called to the wing: chat lines "Target: <name>" and "Target: clear" (`call_target` in app/src/state.rs), so older apps show them as text.
import { callsReady } from './hud.js';

const CALL = /^Target: (.+)$/;
/** A call nobody took back is over after this long. */
const LASTS = 300_000;

export const isCall = (line) => line.channel !== 'org' && CALL.test(line.text);

/** The target your wing is on, `{ name, by, memberId, at }`, or null. `source`: `commsSource(view)`. Only commanders and up call targets. */
export function calledTarget(view, source, now) {
  const own = view.activeOrg?.wingId;
  const member = (id) => source.members.find((one) => one.memberId === id);
  const may = (id) => source.local || callsReady(id === view.ownId ? view.activeOrg?.role : member(id)?.role);
  const line = source.chat.findLast((one) => isCall(one) && (source.local || one.wingId === own) && may(one.memberId));
  if (!line || now + source.clockOffset - line.at > LASTS) return null;
  const name = CALL.exec(line.text)[1];
  return name === 'clear' ? null : { name, by: line.name ?? member(line.memberId)?.displayName ?? '', memberId: line.memberId, at: line.at };
}
