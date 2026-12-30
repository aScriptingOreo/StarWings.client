// Two fingers on the map or a model zoom as the wheel would between them (remote access on phones and tablets).
const RATE = 0.0015; // what a unit of the wheel does there

/** Attach it before the element's own wheel listener needs it; call the answer to end it. */
export function pinch(node) {
  const fingers = new Map();
  let apart = 0;
  const spread = () => {
    const [a, b] = fingers.values();
    return { far: Math.hypot(a.x - b.x, a.y - b.y) || 1, clientX: (a.x + b.x) / 2, clientY: (a.y + b.y) / 2 };
  };
  const touched = (event) => {
    if (event.pointerType !== 'touch') return;
    if (event.type === 'pointerup' || event.type === 'pointercancel') return void fingers.delete(event.pointerId);
    if (event.type === 'pointermove' && !fingers.has(event.pointerId)) return;
    fingers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (fingers.size < 2) return;
    event.stopPropagation(); // or the first finger would turn it meanwhile
    const { far, clientX, clientY } = spread();
    if (event.type === 'pointermove') node.dispatchEvent(new WheelEvent('wheel', { clientX, clientY, deltaY: -Math.log(far / apart) / RATE, bubbles: true, cancelable: true }));
    apart = far;
  };
  const kinds = ['pointerdown', 'pointermove', 'pointerup', 'pointercancel'];
  for (const kind of kinds) node.addEventListener(kind, touched, true);
  return () => kinds.forEach((kind) => node.removeEventListener(kind, touched, true));
}
