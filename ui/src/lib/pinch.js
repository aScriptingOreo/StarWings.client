// Fingers instead of a mouse (phones and tablets over remote access, touch screens).
const RATE = 0.0015; // what a unit of the wheel does there

/** This device is worked with fingers. */
export const coarse = matchMedia('(pointer: coarse)').matches;

/**
 * Two fingers on the map or a model move and zoom it. They come as wheel events that also carry `by` (how much bigger since the
 * last one), `dx`, `dy` (how far their middle went) and `first` (they just landed: hold on to what's between them).
 * Attach it before the element's own wheel listener needs it; call the answer to end it.
 */
export function pinch(node) {
  const fingers = new Map();
  let last = null;
  const between = () => {
    const [a, b] = fingers.values();
    return { far: Math.hypot(a.x - b.x, a.y - b.y) || 1, clientX: (a.x + b.x) / 2, clientY: (a.y + b.y) / 2 };
  };
  const touched = (event) => {
    if (event.pointerType !== 'touch') return;
    if (event.type === 'pointerup' || event.type === 'pointercancel') return void fingers.delete(event.pointerId);
    const landed = event.type === 'pointerdown';
    if (landed && event.isPrimary) fingers.clear(); // no other finger is down, whatever we missed
    if (!landed && !fingers.has(event.pointerId)) return;
    fingers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (fingers.size < 2) return;
    event.stopPropagation(); // or the first finger would turn it meanwhile
    // Markers come and go under the fingers; only now, or a tap would no longer reach them.
    if (landed) for (const id of fingers.keys()) node.setPointerCapture(id);
    const now = between();
    const was = landed ? now : last;
    last = now;
    const { clientX, clientY } = now;
    const by = now.far / was.far;
    node.dispatchEvent(Object.assign(new WheelEvent('wheel', { clientX, clientY, deltaY: -Math.log(by) / RATE, bubbles: true, cancelable: true }), { by, dx: clientX - was.clientX, dy: clientY - was.clientY, first: landed }));
  };
  const kinds = ['pointerdown', 'pointermove', 'pointerup', 'pointercancel'];
  for (const kind of kinds) node.addEventListener(kind, touched, true);
  return () => kinds.forEach((kind) => node.removeEventListener(kind, touched, true));
}

const HOLD = 550; // ms, a little after browsers that do it themselves
const STILL = 10; // px a resting finger may wander
/** A finger held still is a right-click, all over the app: Safari on iPad and iPhone doesn't make it one. Once, at the start. */
export function holding() {
  let timer = null;
  let from = null;
  let made = 0;
  const stop = () => clearTimeout(timer);
  addEventListener('pointerdown', (event) => {
    stop();
    if (event.pointerType !== 'touch' || !event.isPrimary) return;
    from = event;
    timer = setTimeout(() => {
      made = Date.now();
      from.target.dispatchEvent(new MouseEvent('contextmenu', { clientX: from.clientX, clientY: from.clientY, button: 2, bubbles: true, cancelable: true }));
    }, HOLD);
  }, true);
  addEventListener('pointermove', (event) => from && Math.hypot(event.clientX - from.clientX, event.clientY - from.clientY) > STILL && stop(), true);
  for (const kind of ['pointerup', 'pointercancel']) addEventListener(kind, stop, true);
  // The browser's own: ours needn't come, or already did.
  addEventListener('contextmenu', (event) => {
    if (!event.isTrusted) return;
    stop();
    if (Date.now() - made < 1000) (event.preventDefault(), event.stopPropagation());
  }, true);
}
