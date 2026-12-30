// The grid of the overlay's layout mode, which widgets stick to while they are dragged.

/**
 * Px between two lines on a side `room` px long: about 24 of the screen's own pixels, so more of them on a sharper screen whatever
 * Windows' scaling, and always such that both ends and the middle are lines.
 */
export const pitch = (room) => room / (2 * Math.max(1, Math.round((room * (globalThis.devicePixelRatio ?? 1)) / 48)));

/**
 * Where something `size` px long, dragged to `at`, ends up on a side `room` px long: centred when it is about in the middle, else
 * with the edge nearer to its end of the screen on a line. `start`: always the edge it starts with (a list that grows downward).
 */
export function snap(at, size, room, start = false) {
  const step = pitch(room);
  const line = (value) => Math.round(value / step) * step;
  if (start) return line(at);
  const off = at + size / 2 - room / 2;
  if (Math.abs(off) < step / 2) return (room - size) / 2;
  return off < 0 ? line(at) : line(at + size) - size;
}
