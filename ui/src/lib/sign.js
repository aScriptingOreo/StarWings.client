// What is painted on the floor of each ship's pad in the org's hall (lib/showroom.js): the pad itself, and before the ship its
// class, name, owner and numbers.
const FONT = (px) => `600 ${px}px "Barlow Condensed"`;
const [ORANGE, AMBER, WHITE, BLACK] = ['#ff9900', '#ffc400', '#ffffff', '#0a0a0a'];
const WIDE = 1000; // everything below is in these units, whatever the picture's size

const CUT = 34; // two corners of a pad are cut
/**
 * A pad as flat pieces to lay on each other, `[corners, colour, strength]`, y away from the viewer: black all over, framed in its
 * class's `color`, the sign's strip (`share` high) nearest, a ruler (`metres` = how wide the pad is) beside where the ship stands.
 */
export function padShapes(high, share, metres, color) {
  const low = WIDE * share;
  const box = (x, y, wide, tall) => [[x, y], [x + wide, y], [x + wide, y + tall], [x, y + tall]];
  /** The outline, `by` in from the edge. */
  const ring = (by) => {
    const cut = CUT + by * (Math.SQRT2 - 1);
    return [[by, cut], [cut, by], [WIDE - by, by], [WIDE - by, high - cut], [WIDE - cut, high - by], [by, high - by]];
  };
  const [outer, inner] = [ring(0), ring(6)];
  const pieces = [[outer, BLACK, 1]];
  // Where it stands: a hexagon round its middle, marks at the corners.
  const [middle, center] = [WIDE / 2, (low + high) / 2];
  const radius = Math.min(300, (high - low) * 0.4);
  const corner = (side, far) => [middle + far * Math.cos((side * Math.PI) / 3), center + far * Math.sin((side * Math.PI) / 3)];
  for (const [far, thick] of [[radius, 7], [radius - 26, 3]]) {
    for (let side = 0; side < 6; side++) pieces.push([[corner(side, far - thick), corner(side, far), corner(side + 1, far), corner(side + 1, far - thick)], color, 0.35]);
  }
  for (const [x, right] of [[44, 1], [WIDE - 60, -1]]) {
    for (const [y, up] of [[low + 28, 1], [high - 58, -1]]) {
      pieces.push([box(right > 0 ? x : x - 60, y, 60, 5), ORANGE, 1], [box(right > 0 ? x : x - 5, up > 0 ? y : y - 40, 5, 45), ORANGE, 1]);
    }
  }
  // Every 5 m along the right, longer at 20.
  for (let mark = 1; low + (mark * 5 * WIDE) / metres < high - CUT - 10; mark++) {
    const long = mark % 4 ? 12 : 26;
    pieces.push([box(WIDE - 6 - long, low + (mark * 5 * WIDE) / metres, long, 3), color, 0.8]);
  }
  // Hazard stripes along the far edge, as the sign has them along the near one.
  for (let x = 48; x + 20 < WIDE - CUT - 20; x += 26) pieces.push([[[x, high - 28], [x + 12, high - 28], [x + 20, high - 12], [x + 8, high - 12]], color, 1]);
  // The frame, with the bar on its left, and the line between ship and sign.
  outer.forEach((from, at) => pieces.push([[from, outer[(at + 1) % 6], inner[(at + 1) % 6], inner[at]], color, 1]));
  pieces.push([box(3, CUT, 13, high - CUT), color, 1], [box(16, low - 2, WIDE - 16, 4), color, 1]);
  return { pieces, outer };
}

/**
 * Paints a sign on `pen`, a picture `px` wide and `share` as high, clear where nothing is painted. `facts`: `{ name, maker, role, stats: [[label, value]], power }`;
 * `tags`: more of them, `[words, colour]`; `color`: the class's.
 */
export function paintSign(pen, px, share, { name, maker, role, stats, power }, tags, color) {
  const tall = WIDE * share;
  pen.scale(px / WIDE, px / WIDE);
  const path = (points, close = true) => {
    pen.beginPath();
    points.forEach(([x, y], at) => (at ? pen.lineTo(x, y) : pen.moveTo(x, y)));
    if (close) pen.closePath();
  };
  const text = (words, x, y, high, fill, align = 'left') => {
    Object.assign(pen, { font: FONT(high), fillStyle: fill, textAlign: align, textBaseline: 'alphabetic' });
    pen.fillText(words, x, y);
  };
  /** As high as `most`, or as fits `room`. */
  const fits = (words, most, room) => {
    pen.font = FONT(most);
    return Math.min(most, (most * room) / pen.measureText(words).width);
  };
  const hexagon = (x, y, radius) => path([0, 1, 2, 3, 4, 5].map((side) => [x + radius * Math.cos((side * Math.PI) / 3), y + radius * Math.sin((side * Math.PI) / 3)]));

  // Hazard stripes along the near edge, and the maker at their end.
  const [low, high] = [tall - 26, tall - 10];
  const made = maker.toUpperCase();
  pen.fillStyle = color;
  pen.font = FONT(24);
  const end = WIDE - 24 - (made ? pen.measureText(made).width + 16 : 0);
  for (let x = 48; x + 20 < end; x += 26) {
    path([[x, high], [x + 12, high], [x + 20, low], [x + 8, low]]);
    pen.fill();
  }
  text(made, WIDE - 22, tall - 10, 24, ORANGE, 'right');

  // How strong it is, in a hexagon.
  const [middle, center, radius] = [WIDE - 132, tall / 2 - 12, 104];
  const right = power ? middle - radius - 24 : WIDE - 40;
  if (power) {
    Object.assign(pen, { strokeStyle: color, lineWidth: 9 });
    hexagon(middle, center, radius);
    pen.stroke();
    Object.assign(pen, { strokeStyle: ORANGE, lineWidth: 2 });
    hexagon(middle, center, radius - 15);
    pen.stroke();
    text(power, middle, center + 16, fits(power, 74, 140), WHITE, 'center');
    text('POWER', middle, center + 48, 26, ORANGE, 'center');
  }

  // Slanted tags: its class, whose it is, the flagship.
  let left = 40;
  for (const [words, fill] of [[role.toUpperCase(), color], ...tags]) {
    if (!words) continue;
    pen.font = FONT(32);
    const wide = pen.measureText(words).width + 34;
    if (left + wide > right) break;
    path([[left + 12, 22], [left + wide, 22], [left + wide - 12, 60], [left, 60]]);
    pen.fillStyle = fill;
    pen.fill();
    text(words, left + wide / 2, 52, 32, BLACK, 'center');
    left += wide + 2;
  }
  Object.assign(pen, { strokeStyle: ORANGE, lineWidth: 2 });
  path([[left + 8, 41], [right, 41]], false);
  if (left + 8 < right) pen.stroke();

  const big = name.toUpperCase();
  text(big, 38, 164, fits(big, 118, right - 38), WHITE);

  // The numbers, side by side.
  const cell = (right - 40) / Math.max(4, stats.length);
  stats.forEach(([label, value], at) => {
    const x = 40 + at * cell;
    pen.fillStyle = color;
    pen.fillRect(x, 188, 4, 66);
    text(label, x + 14, 208, 23, ORANGE);
    text(value, x + 14, 252, fits(value, 48, cell - 24), WHITE);
  });
}
export { AMBER, ORANGE, WHITE };
