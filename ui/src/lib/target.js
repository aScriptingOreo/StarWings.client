// Targets called to the wing: chat lines "Target: <name>" and "Target: clear" (`call_target` in app/src/state.rs), so older apps show them as text.
import { callsReady } from './hud.js';

const CALL = /^Target: (.+)$/;
/** A call nobody took back is over after this long. */
const LASTS = 300_000;

export const isCall = (line) => line.channel !== 'org' && CALL.test(line.text);

/** Who calls this wing's targets (`wings.painter`): counts while they are in the wing and linked. As `WingView::painter` in core/src/live.rs. */
export function painterOf(view, wingId) {
  const picked = view.wing?.wings?.find((one) => one.id === wingId)?.painter;
  return (picked && view.wing.members.find((one) => one.memberId === picked && one.wingId === wingId && one.connected)) || null;
}

/** Whether you may call targets, as `may_call` in app/src/state.rs. */
export function mayCall(view, source) {
  const own = view.activeOrg?.wingId;
  const painter = painterOf(view, own);
  return source.local || Boolean(own && (painter ? painter.memberId === view.ownId : callsReady(view.activeOrg.role)));
}

/** The target your wing is on, `{ name, by, memberId, at }`, or null. `source`: `commsSource(view)`. Only its painter calls targets, without one commanders and up. */
export function calledTarget(view, source, now) {
  const own = view.activeOrg?.wingId;
  const member = (id) => source.members.find((one) => one.memberId === id);
  const painter = painterOf(view, own);
  const may = (id) => source.local || (painter ? painter.memberId === id : callsReady(id === view.ownId ? view.activeOrg?.role : member(id)?.role));
  const line = source.chat.findLast((one) => isCall(one) && (source.local || one.wingId === own) && may(one.memberId));
  if (!line || now + source.clockOffset - line.at > LASTS) return null;
  const name = CALL.exec(line.text)[1];
  return name === 'clear' ? null : { name, by: line.name ?? member(line.memberId)?.displayName ?? '', memberId: line.memberId, at: line.at };
}
