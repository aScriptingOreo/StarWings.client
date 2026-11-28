// Visor curve: the overlay is drawn as if on a concave cylinder around the pilot's head, like the
// game's visor HUD. Bending grows with distance from the screen's centre, so a widget in the middle
// barely bends (both of its sides a little) and one at the edge bends hard.
//
// A widget is cut into thin vertical strips; each one gets the projective transform (matrix3d) that
// maps its flat rectangle onto its slice of the cylinder. Neighbouring strips share their edges, so
// the result reads as one smooth surface.

// Eye distance for a 90° horizontal FOV. ponytail: fixed; add a setting if the game's FOV slider
// turns out to change how its visor bends.
const FOV = Math.PI / 2;
const MAX_STRIPS = 24;
// Angle one strip may span before its kink shows.
const STEP = 0.008;

/**
 * Strips for a widget of `w`×`h` px whose layout puts it at fraction `ax`/`ay` of a `W`×`H` screen
 * (the same 0–1 that picks its anchor). `curve` is the visorCurve setting (0–0.4).
 * Returns `[{ x0, x1, matrix }]` in widget px: strip `x0..x1` is drawn with CSS `matrix`.
 * `single` keeps one strip (one copy of the content), for widgets that take input.
 */
export function strips({ W, H, w, h, ax, ay, curve, single = false }) {
  if (!curve || !w || !h || !W || !H) return [{ x0: 0, x1: w, matrix: null }];
  const P = W / 2 / Math.tan(FOV / 2);
  const R = P / (2 * curve);
  const cx = W / 2;
  const cy = H / 2;
  // Where the cylinder puts a flat screen point, and how much it is magnified there.
  const project = (X, Y) => {
    const phi = (X - cx) / R;
    const m = P / (P - R * (1 - Math.cos(phi)));
    return [cx + R * Math.sin(phi) * m, cy + (Y - cy) * m, m];
  };
  // The widget's anchor stays where the layout put it, at its own size; the rest bends around it.
  const left = ax * (W - w);
  const top = ay * (H - h);
  const [axS, ayS, am] = project(left + ax * w, top + ay * h);
  const map = (x, y) => {
    const [sx, sy] = project(left + x, top + y);
    return [ax * w + (sx - axS) / am, ay * h + (sy - ayS) / am];
  };

  const n = single ? 1 : Math.min(MAX_STRIPS, Math.max(1, Math.ceil(w / R / STEP)));
  const edges = Array.from({ length: n + 1 }, (_, i) => (w * i) / n);
  const tops = edges.map((x) => map(x, 0));
  const bottoms = edges.map((x) => map(x, h));
  // Keep the bent widget on screen, as the flat one is.
  const all = [...tops, ...bottoms];
  const shift = (lo, hi, min, max) => (lo < min ? min - lo : hi > max ? max - hi : 0);
  const dx = shift(Math.min(...all.map((p) => p[0])), Math.max(...all.map((p) => p[0])), -left, W - left);
  const dy = shift(Math.min(...all.map((p) => p[1])), Math.max(...all.map((p) => p[1])), -top, H - top);
  const at = (p) => [p[0] + dx, p[1] + dy];

  return edges.slice(0, n).map((x0, i) => ({
    x0,
    x1: edges[i + 1],
    matrix: homography(x0, edges[i + 1], h, at(tops[i]), at(tops[i + 1]), at(bottoms[i + 1]), at(bottoms[i])),
  }));
}

/** CSS matrix3d taking rectangle x0..x1 × 0..h to quad p0 p1 p2 p3 (clockwise from top left). */
export function homography(x0, x1, h, [X0, Y0], [X1, Y1], [X2, Y2], [X3, Y3]) {
  // Unit square → quad (Heckbert).
  const dx1 = X1 - X2, dx2 = X3 - X2, dx3 = X0 - X1 + X2 - X3;
  const dy1 = Y1 - Y2, dy2 = Y3 - Y2, dy3 = Y0 - Y1 + Y2 - Y3;
  const det = dx1 * dy2 - dx2 * dy1;
  const g = (dx3 * dy2 - dx2 * dy3) / det;
  const k = (dx1 * dy3 - dx3 * dy1) / det;
  const a = X1 - X0 + g * X1, b = X3 - X0 + k * X3, c = X0;
  const d = Y1 - Y0 + g * Y1, e = Y3 - Y0 + k * Y3, f = Y0;
  // Then rectangle → unit square: u = (x - x0) / sw, v = y / h.
  const sw = x1 - x0;
  const col = (p, q, r) => [p / sw, q / h, r - (p * x0) / sw];
  const [m00, m01, m02] = col(a, b, c);
  const [m10, m11, m12] = col(d, e, f);
  const [m20, m21, m22] = col(g, k, 1);
  const r = (v) => +v.toFixed(9);
  return `matrix3d(${[m00, m10, 0, m20, m01, m11, 0, m21, 0, 0, 1, 0, m02, m12, 0, m22].map(r).join(',')})`;
}
