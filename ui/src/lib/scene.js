// Draws the survey view (pages/Survey.svelte) on a canvas with WebGL 2: flat-shaded solids, each face one
// plain colour, then outlines. Outlines are found in the picture itself, where depth or facing jumps from
// one pixel to the next, so there's one clean line however many edges fall together, and none where
// detail is too fine to draw. Same camera as `project` in lib/map.js.

// turn: the part's axes; spot: its position; band: the levels drawn, from and to, and how far up they're moved; view: yaw cos/sin, pitch sin/cos; frame: x and y scale, depth.
const PLACE = `#version 300 es
in vec3 at;
in vec3 face;
uniform mat3 turn;
uniform vec3 spot, target, frame;
uniform vec4 view;
uniform vec3 band;
uniform float grow, base;
flat out vec3 facing;
out vec2 ground;
out float level;
void main() {
  vec3 p = turn * at + spot;
  p.z = base + (p.z - base) * grow;
  ground = p.xy;
  level = p.z;
  p.z += band.z;
  p -= target;
  facing = turn * face;
  float x = p.x * view.x - p.y * view.y;
  float y = p.x * view.y + p.y * view.x;
  gl_Position = vec4(x * frame.x, (y * view.z + p.z * view.w) * frame.y, (y * view.w - p.z * view.z) * frame.z, 1.0);
}`;
// plain: 1 as is, 0 lit like a building, -1 like the ground, -2 like ground seen from any side (a place on the map). line: the colour of its outlines, black for none.
const PAINT = `#version 300 es
precision highp float;
flat in vec3 facing;
in vec2 ground;
in float level;
uniform vec3 hole, band;
uniform vec4 view;
uniform vec3 color, line;
uniform float plain;
layout(location = 0) out vec4 fill;
layout(location = 1) out vec4 outline;
layout(location = 2) out vec4 side;
void main() {
  if (distance(ground, hole.xy) < hole.z || level < band.x || level > band.y) discard;
  // Faces can be wound either way round: the side that's seen counts.
  vec3 toward = vec3(-view.y * view.w, -view.x * view.w, view.z);
  vec3 seen = dot(facing, toward) < 0.0 ? -facing : facing;
  // One lamp over the viewer's left shoulder, high up: tops, sides and undersides always read apart.
  vec3 lamp = normalize(vec3(-0.55 * view.x, 0.55 * view.y, 0.95) + 0.35 * toward);
  float lit = max(dot(seen, lamp), 0.0);
  float light = 0.045 + 0.37 * lit * lit + 0.05 * max(dot(seen, toward), 0.0);
  if (plain < 0.0) light = plain < -1.5 ? 0.2 + 0.75 * lit : 0.13 + 0.16 * facing.x + 0.12 * facing.y;
  // Where it's cut open (band), what's cut shows bright.
  if (plain == 0.0 && band.y - level < 0.12) light = 0.85;
  fill = vec4(color * mix(light, 1.0, max(plain, 0.0)), 1.0);
  outline = vec4(line, 1.0);
  side = vec4(seen * 0.5 + 0.5, 1.0);
}`;
// A planet, worked out for every pixel: where the line of sight meets its relief, that spot's colour, shaded by its slope,
// with contour lines from closer up. `middle`: right, up and toward the viewer, m; `reach`: m across and up from the middle of the
// view to its edge; `mpp`: m a pixel; `lifts`: where a place's own ground is drawn (its direction, how much higher than the relief), `axes`: its east
// and north, `patches`: the middle and half the side of that ground.
const PLACES = 4;
const GLOBE = `#version 300 es
precision highp float;
uniform vec4 view;
uniform vec3 middle;
uniform vec2 reach, pixels, span;
uniform float radius, range, mpp, every;
uniform sampler2D skin, relief;
uniform int places;
uniform vec4 lifts[${PLACES}];
uniform vec3 easts[${PLACES}], norths[${PLACES}], patches[${PLACES}];
layout(location = 0) out vec4 fill;
layout(location = 1) out vec4 outline;
layout(location = 2) out vec4 side;
vec2 spot(vec3 n) { return vec2(atan(n.y, n.x) / 6.2831853, 0.5 - asin(clamp(n.z, -1.0, 1.0)) / 3.1415927); }
/** Metres above the radius, smoothed (a cubic B-spline in four looks). */
float height(vec3 n) {
  vec2 size = vec2(textureSize(relief, 0)), at = spot(n) * size, part = fract(at), whole = floor(at) + 0.5;
  vec2 a = (1.0 - part) * (1.0 - part) * (1.0 - part) / 6.0, d = part * part * part / 6.0;
  vec2 b = (4.0 - 6.0 * part * part + 3.0 * part * part * part) / 6.0, c = 1.0 - a - b - d;
  vec2 low = a + b, high = c + d, from = (whole - 1.0 + b / low) / size, to = (whole + 1.0 + d / high) / size;
  float h = low.y * (low.x * textureLod(relief, vec2(from.x, from.y), 0.0).r + high.x * textureLod(relief, vec2(to.x, from.y), 0.0).r)
    + high.y * (low.x * textureLod(relief, vec2(from.x, to.y), 0.0).r + high.x * textureLod(relief, vec2(to.x, to.y), 0.0).r);
  h = span.x + h * span.y;
  for (int i = 0; i < places; i++) {
    vec3 off = (n - lifts[i].xyz) * radius;
    float away = max(0.0, length(off) - patches[i].z) / (patches[i].z * 3.0);
    h += lifts[i].w * exp(-away * away);
  }
  return h;
}
void main() {
  vec2 q = (gl_FragCoord.xy / pixels * 2.0 - 1.0) * reach - middle.xy;
  vec3 right = vec3(view.x, -view.y, 0.0), up = vec3(view.y * view.z, view.x * view.z, view.w), near = vec3(-view.y * view.w, -view.x * view.w, view.z);
  float out_ = length(q), r = radius, z = 0.0, h = 0.0;
  if (out_ > radius + span.x + span.y) discard;
  vec3 n = vec3(0.0);
  for (int i = 0; i < 3; i++) {
    r = max(radius + h, out_);
    z = sqrt((r - out_) * (r + out_));
    n = (q.x * right + q.y * up + z * near) / r;
    h = height(n);
  }
  if (out_ > radius + h) discard;
  for (int i = 0; i < places; i++) {
    vec3 off = (n - lifts[i].xyz) * radius;
    if (max(abs(dot(off, easts[i]) - patches[i].x), abs(dot(off, norths[i]) - patches[i].y)) < patches[i].z * 0.995) discard;
  }
  float texel = 6.2831853 * radius / float(textureSize(skin, 0).x);
  float wide = max(mpp * 1.5, texel);
  // How much it rises to the right and up on the screen.
  vec2 slope = (vec2(height(normalize(n + right * wide / radius)), height(normalize(n + up * wide / radius))) - h) / wide;
  vec3 ground = textureLod(skin, spot(n) + 0.5 / vec2(textureSize(skin, 0)), max(0.0, log2(mpp / texel))).rgb;
  // The lamp over the viewer's left shoulder; slopes are drawn steeper than they are, or nothing would show.
  float light = dot(normalize(vec3(-slope * 9.0, 1.0)), normalize(vec3(-0.6, 0.6, 1.1)));
  light = (0.2 + 0.95 * light) * mix(0.35, 1.0, sqrt(z / r));
  vec3 color = ground * light * 0.8;
  if (every > 0.0) {
    float step_ = max(length(slope) * mpp, 1e-4), away = abs(fract(h / every - 0.5) - 0.5) * every / step_;
    color = mix(color, vec3(1.0, 0.77, 0.0), 0.4 * clamp(1.4 - away, 0.0, 1.0) * clamp(every / step_ / 6.0 - 0.5, 0.0, 1.0));
  }
  fill = vec4(color, 1.0);
  outline = vec4(0.0, 0.0, 0.0, 1.0);
  side = vec4(near * 0.5 + 0.5, 1.0);
  gl_FragDepth = clamp(0.5 - (z + middle.z) / (2.0 * range), 0.0, 0.9999);
}`;
const COVER = `#version 300 es
in vec3 at;
void main() { gl_Position = vec4(at, 1.0); }`;
// jump: how much nearer than its neighbours (in depth units) makes a border.
const OUTLINE = `#version 300 es
precision highp float;
uniform sampler2D fills, lines, sides;
uniform highp sampler2D depths;
uniform float jump;
uniform int fine;
out vec4 ink;
float depth(ivec2 at) { return texelFetch(depths, clamp(at, ivec2(0), textureSize(depths, 0) - 1), 0).r; }
vec3 side(ivec2 at) { return texelFetch(sides, clamp(at, ivec2(0), textureSize(sides, 0) - 1), 0).rgb * 2.0 - 1.0; }
const float CREASE = 0.55, STEP = 0.85; // how strong a fold's line is, and one where something stands in front; the outer line is 1
/** How strong a line goes here: where the surface ends or turns sharply between a pixel and its opposite neighbours. */
float edge(ivec2 at, ivec2 step) {
  float here = depth(at), before = depth(at - step), after = depth(at + step);
  // Flat surfaces, however steep, change evenly.
  if (max(before, after) - here > jump && before + after - 2.0 * here > jump) return max(before, after) > 0.99999 ? 1.0 : STEP;
  vec3 own = side(at), next = side(at + step);
  if (dot(own, next) > 0.8 || abs(after - here) > jump * 2.0) return 0.0;
  // A crease needs a pixel or two of plain surface either side; without, it's detail too fine to draw.
  return dot(own, side(at - step)) > 0.9 && dot(next, side(at + step * 2)) > 0.9 ? CREASE : 0.0;
}
/** Whether something well in front ends right beside this pixel: the surface behind it darkens there, so the two come apart. */
bool behind(ivec2 at) {
  float here = depth(at);
  if (here > 0.99999) return false;
  for (int i = 0; i < 8; i++) {
    ivec2 step = ivec2(round(vec2(cos(float(i) * 0.7854), sin(float(i) * 0.7854)) * float(3 * fine)));
    float drop = here - depth(at + step);
    if (drop > jump * 3.0 && drop > 2.0 * abs(depth(at - step) - here)) return true;
  }
  return false;
}
vec3 pixel(ivec2 at) {
  vec3 fill = texelFetch(fills, at, 0).rgb, line = texelFetch(lines, at, 0).rgb;
  if (line == vec3(0.0)) return fill;
  if (behind(at)) fill *= 0.4;
  return mix(fill, line, max(edge(at, ivec2(fine, 0)), edge(at, ivec2(0, fine))));
}
void main() {
  ivec2 at = ivec2(gl_FragCoord.xy) * fine;
  vec3 sum = vec3(0.0);
  for (int y = 0; y < fine; y++) for (int x = 0; x < fine; x++) sum += pixel(at + ivec2(x, y));
  ink = vec4(sum / float(fine * fine), 1.0);
}`;
// The depth of one drawn pixel, as a colour.
const DEPTH = `#version 300 es
precision highp float;
uniform highp sampler2D depths;
uniform ivec2 spot;
out vec4 ink;
void main() {
  uint depth = uint(texelFetch(depths, spot, 0).r * 16777215.0);
  ink = vec4(uvec4(depth >> 16, depth >> 8, depth, 255u) & 255u) / 255.0;
}`;
const STILL = [1, 0, 0, 0, 1, 0, 0, 0, 1];
const NONE = [0, 0, 0];
const WHOLE = [{ low: -1e6, high: 1e6, lift: 0 }];
const TINY = 3; // pixels: the same for a loose bit of one
const SMALL = 4; // pixels: a part smaller than this is a speck, not a shape
const MOST = 9e6; // pixels drawn at most: twice the canvas each way where that fits
/** A flat surface at `level` over the parts of `land` below it. */
const surface = (land, level) => land.filter((points) => points.some(([, , z]) => z < level)).flatMap((points) => points.flatMap(([x, y]) => [x, y, level]));
/** Triangles as x, y, z and the face's direction per corner. */
function faced(triangles) {
  const out = new Float32Array(triangles.length * 18);
  triangles.forEach(([a, b, c], index) => {
    const [u, v] = [b, c].map((point) => point.map((value, axis) => value - a[axis]));
    const cross = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const length = Math.hypot(...cross) || 1;
    [a, b, c].forEach((point, corner) => {
      out.set(point, index * 18 + corner * 6);
      out.set(cross.map((part) => part / length), index * 18 + corner * 6 + 3);
    });
  });
  return out;
}
const rgb = (hex) => [1, 3, 5].map((start) => parseInt(hex.slice(start, start + 2), 16) / 255);

/** A linked program and where its uniforms are. Null (and a console error) if it doesn't build. */
function build(gl, vertex, fragment, names) {
  const program = gl.createProgram();
  for (const [type, text] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, text);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) console.error('survey shader', gl.getShaderInfoLog(shader));
    gl.attachShader(program, shader);
  }
  gl.bindAttribLocation(program, 0, 'at');
  gl.bindAttribLocation(program, 1, 'face');
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  return { program, spot: Object.fromEntries(names.map((name) => [name, gl.getUniformLocation(program, name)])) };
}

/** Puts the meshes on the graphics card; `draw` paints a view, `pick` finds what it shows, `end` frees it all. Null without WebGL 2. */
export function scene(canvas, { drawn, land, lines, grid, sea, hole = NONE, shapes }) {
  const gl = canvas.getContext('webgl2', { antialias: false, alpha: false });
  if (!gl) return null;
  const solid = build(gl, PLACE, PAINT, ['turn', 'spot', 'target', 'frame', 'view', 'grow', 'base', 'color', 'line', 'plain', 'hole', 'band']);
  const over = build(gl, COVER, OUTLINE, ['fills', 'lines', 'sides', 'depths', 'jump', 'fine']);
  const probe = build(gl, COVER, DEPTH, ['depths', 'spot']);
  let globe = null; // the map's: built when first drawn
  if (!solid || !over || !probe) return null;
  const { spot } = solid;
  /** `faced`: x, y, z and the face's direction per corner; otherwise x, y, z. */
  const upload = (values, faced = false) => {
    const array = gl.createVertexArray();
    gl.bindVertexArray(array);
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, values, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, faced ? 24 : 0, 0);
    if (faced) {
      gl.enableVertexAttribArray(1);
      gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 24, 12);
    }
    return { array, buffer, count: values.length / (faced ? 6 : 3) };
  };
  const mesh = (shape) => shape && { solid: upload(shape.solid, true), color: rgb(shape.color), sizes: shape.sizes };
  const meshes = shapes.map(mesh);
  /** How many corners of a mesh to draw at `scale`: its loose parts big enough to be a shape there, always at least the biggest. */
  function legible({ solid: { count }, sizes }, scale) {
    if (!sizes?.length) return count;
    let [low, high] = [1, sizes.length];
    while (low < high) {
      const middle = (low + high) >> 1;
      if (sizes[middle][0] * scale < TINY) high = middle;
      else low = middle + 1;
    }
    return sizes[low - 1][1];
  }
  for (const part of drawn) part.axes = part.turn.flat();
  // Real ground (`grid`) is shaded by its slope; estimated ground is one colour.
  const soil = land && (grid ? upload(faced(land), true) : upload(new Float32Array(land.flat(2))));
  const water = grid && sea != null && upload(new Float32Array(surface(land, sea)));
  const wires = land && upload(new Float32Array(grid ?? land.flatMap(([a, b, c]) => [...a, ...b, ...b, ...c, ...c, ...a])));
  const rings = lines.map((ring) => ({ mesh: upload(new Float32Array(ring.lines.flat(2))), color: rgb(ring.color) }));
  const screen = upload(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]));
  gl.depthFunc(gl.LEQUAL);
  gl.clearColor(0.016, 0.016, 0.016, 1);

  // What the solids are drawn into: their colours, their outlines' colours, their sides, their depth.
  const frame = gl.createFramebuffer();
  const layers = [gl.RGBA8, gl.RGBA8, gl.RGBA8, gl.DEPTH_COMPONENT24].map((format) => ({ format, texture: null }));
  let held = '';
  function resize(w, h) {
    if (held === `${w} ${h}`) return;
    held = `${w} ${h}`;
    gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
    layers.forEach((layer, index) => {
      gl.deleteTexture(layer.texture);
      layer.texture = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, layer.texture);
      gl.texStorage2D(gl.TEXTURE_2D, 1, layer.format, w, h);
      for (const name of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, name, gl.NEAREST);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, index < 3 ? gl.COLOR_ATTACHMENT0 + index : gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, layer.texture, 0);
    });
    gl.drawBuffers([0, 1, 2].map((index) => gl.COLOR_ATTACHMENT0 + index));
  }

  function paint(mode, { array, count }, color, plain, share = 1, line = NONE) {
    gl.uniform3f(spot.color, ...color);
    gl.uniform3f(spot.line, ...line);
    gl.uniform1f(spot.plain, plain);
    gl.bindVertexArray(array);
    const step = mode === gl.LINES ? 2 : 3;
    gl.drawArrays(mode, 0, Math.ceil((count / step) * share) * step);
  }

  /** Clears for a picture of `view`, `half` × 8 m deep either way. */
  function begin(view, width, tall, half) {
    const ratio = window.devicePixelRatio || 1;
    const [w, h] = [Math.max(1, Math.round(width * ratio)), Math.max(1, Math.round(tall * ratio))];
    if (canvas.width !== w || canvas.height !== h) [canvas.width, canvas.height] = [w, h];
    const fine = w * h * 4 <= MOST ? 2 : 1;
    const thin = fine === 2 ? 1.7 : 1; // lines are a drawn pixel wide: half a shown one
    resize(w * fine, h * fine);
    gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
    gl.viewport(0, 0, w * fine, h * fine);
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.POLYGON_OFFSET_FILL);
    gl.useProgram(solid.program);
    gl.clearBufferfv(gl.COLOR, 0, [0.016, 0.016, 0.016, 1]);
    gl.clearBufferfv(gl.COLOR, 1, [0, 0, 0, 1]);
    gl.clearBufferfv(gl.COLOR, 2, [0.5, 0.5, 0.5, 1]);
    gl.clearBufferfv(gl.DEPTH, 0, [1]);
    gl.uniform3f(spot.target, ...view.target);
    gl.uniform4f(spot.view, Math.cos(view.yaw), Math.sin(view.yaw), Math.sin(view.pitch), Math.cos(view.pitch));
    gl.uniform3f(spot.frame, (2 * view.scale) / width, (2 * view.scale) / tall, 1 / (half * 8));
    gl.uniformMatrix3fv(spot.turn, false, STILL);
    gl.uniform1f(spot.grow, 1);
    gl.uniform1f(spot.base, 0);
    gl.uniform3f(spot.band, WHOLE[0].low, WHOLE[0].high, 0);
    return { w, h, fine, thin };
  }

  function draw({ view, width, tall, half, ground, contour, grow, hidden, hovered, bands = WHOLE, edge = 0.12 }) {
    const { w, h, fine, thin } = begin(view, width, tall, half);
    if (land) {
      gl.uniform3f(spot.hole, ...hole);
      // A little under an estimate: what stands on it must not sink into it.
      const under = grid ? 0 : -0.6;
      gl.uniform3f(spot.spot, 0, 0, under);
      gl.polygonOffset(3, 6); // lines on it stay whole
      if (ground === 1) paint(gl.TRIANGLES, soil, grid ? [0.5, 0.3, 0.07] : [0.03, 0.022, 0.01], grid ? -1 : 1);
      if (water && ground === 1) paint(gl.TRIANGLES, water, [0, 0.07, 0.1], 1);
      gl.uniform3f(spot.spot, 0, 0, under + 0.05);
      paint(gl.LINES, wires, [0.22, 0.13, 0.02].map((value) => value * thin), 1, ground);
      gl.uniform3f(spot.spot, 0, 0, under + 0.1);
      for (const { mesh, color } of rings) paint(gl.LINES, mesh, color.map((value) => Math.min(1, value * 0.5 * thin)), 1, contour);
    }
    gl.polygonOffset(0, 0);
    gl.uniform3f(spot.hole, ...NONE);
    for (const band of bands) {
      gl.uniform3f(spot.band, band.low, band.high, band.lift);
      if (band.open) gl.enable(gl.CULL_FACE); // only what faces you: a cave without its ceiling
      for (const part of band.part ? [band.part] : drawn) {
        if (band.wing !== undefined && (part.wing !== band.wing || part.box.high[2] < band.low || part.box.low[2] > band.high)) continue;
        const risen = grow(part);
        if (!risen || part.width * view.scale < SMALL || hidden(part)) continue;
        const mesh = meshes[part.shape];
        gl.uniformMatrix3fv(spot.turn, false, part.axes);
        gl.uniform3f(spot.spot, part.x, part.y, part.z);
        gl.uniform1f(spot.grow, risen);
        gl.uniform1f(spot.base, part.base);
        const color = part === hovered ? [1, 1, 1] : mesh.color;
        // Small on the screen: its outlines calm down into its fill.
        const strength = Math.min(0.9, 0.45 + (part.width * view.scale) / 350);
        paint(gl.TRIANGLES, { array: mesh.solid.array, count: legible(mesh, view.scale) }, color, 0, 1, color.map((value) => Math.max(0.01, value * strength)));
      }
      gl.disable(gl.CULL_FACE);
    }
    finish({ w, h, fine }, Math.max(edge, 2 / view.scale) / (half * 16));
  }

  /** Puts what was drawn on the canvas, with its outlines. */
  function finish({ w, h, fine }, jump) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, w, h);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.POLYGON_OFFSET_FILL);
    gl.useProgram(over.program);
    layers.forEach((layer, index) => {
      gl.activeTexture(gl.TEXTURE0 + index);
      gl.bindTexture(gl.TEXTURE_2D, layer.texture);
      gl.uniform1i(over.spot[['fills', 'lines', 'sides', 'depths'][index]], index);
    });
    // At least `edge` m nearer, and further out what a couple of pixels cover; depth runs over 16 halves.
    gl.uniform1f(over.spot.jump, jump);
    gl.uniform1i(over.spot.fine, fine);
    gl.bindVertexArray(screen.array);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.activeTexture(gl.TEXTURE0);
  }
  const single = gl.createFramebuffer();
  const pixel = gl.createRenderbuffer();
  gl.bindRenderbuffer(gl.RENDERBUFFER, pixel);
  gl.renderbufferStorage(gl.RENDERBUFFER, gl.RGBA8, 1, 1);
  gl.bindFramebuffer(gl.FRAMEBUFFER, single);
  gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, pixel);

  /** How near (m toward the viewer, from the target) the last picture is at `x`, `y` (0-1, from the top left). Null where it's empty. */
  function pick(x, y, half) {
    const [w, h] = held.split(' ').map(Number);
    if (!w || x < 0 || y < 0 || x >= 1 || y >= 1) return null;
    gl.bindFramebuffer(gl.FRAMEBUFFER, single);
    gl.viewport(0, 0, 1, 1);
    gl.disable(gl.DEPTH_TEST);
    gl.useProgram(probe.program);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, layers[3].texture);
    gl.uniform1i(probe.spot.depths, 0);
    gl.uniform2i(probe.spot.spot, Math.floor(x * w), h - 1 - Math.floor(y * h));
    gl.bindVertexArray(screen.array);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    const out = new Uint8Array(4);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, out);
    const depth = ((out[0] << 16) | (out[1] << 8) | out[2]) / 16777215;
    return depth > 0.99999 ? null : (1 - 2 * depth) * half * 8;
  }
  /** A planet's looks for `world`: `image` (a bitmap) and `relief` (lib/site.js), or null. */
  function skin(image, relief) {
    const texture = (wrap) => {
      const made = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, made);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, wrap);
      return made;
    };
    gl.activeTexture(gl.TEXTURE0);
    const colors = texture(gl.LINEAR_MIPMAP_LINEAR);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, image);
    gl.generateMipmap(gl.TEXTURE_2D);
    const heights = texture(gl.LINEAR);
    let [low, high] = [Infinity, -Infinity];
    for (const metres of relief?.metres ?? [0]) [low, high] = [Math.min(low, metres), Math.max(high, metres)];
    const span = [low, high - low || 1];
    const values = Float32Array.from(relief?.metres ?? [0], (metres) => (metres - span[0]) / span[1]);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R16F, ...(relief?.size ?? [1, 1]), 0, gl.RED, gl.FLOAT, values);
    return { colors, heights, span, end: () => [colors, heights].forEach((made) => gl.deleteTexture(made)) };
  }

  /** A place for `world`: its meshes and, where it has one, its ground (triangles) and contours, in its own axes. */
  function place({ shapes, land, lines }) {
    const own = { meshes: shapes.map(mesh), soil: land && upload(faced(land), true), rings: (lines ?? []).map((ring) => ({ mesh: upload(new Float32Array(ring.lines.flat(2))), color: rgb(ring.color) })) };
    const all = [...own.meshes.map((one) => one?.solid), own.soil, ...own.rings.map((ring) => ring.mesh)].filter(Boolean);
    return { ...own, end: () => all.forEach(({ array, buffer }) => (gl.deleteVertexArray(array), gl.deleteBuffer(buffer))) };
  }

  /**
   * The map from any distance: `balls` (`skin`, `radius`, `at`, `every` m between contours, `lifts`) and `sites` (`place`, `parts` with
   * `at`, `axes` and `width`, `at`, `axes`, `color` of the ground, `share` drawn so far). Every `at` counts from what the
   * camera looks at: numbers this big would shake on the graphics card.
   */
  function world({ view, width, tall, half, balls, sites }) {
    const { w, h, fine, thin } = begin({ ...view, target: NONE }, width, tall, half);
    globe ??= build(gl, COVER, GLOBE, ['view', 'middle', 'reach', 'pixels', 'span', 'radius', 'range', 'mpp', 'every', 'skin', 'relief', 'places', 'lifts', 'easts', 'norths', 'patches']);
    const [cos, sin, up, along] = [Math.cos(view.yaw), Math.sin(view.yaw), Math.sin(view.pitch), Math.cos(view.pitch)];
    const seen = ([x, y, z]) => [x * cos - y * sin, (x * sin + y * cos) * up + z * along, z * up - (x * sin + y * cos) * along];
    if (globe && balls.length) {
      gl.useProgram(globe.program);
      const at = globe.spot;
      gl.uniform4f(at.view, cos, sin, up, along);
      gl.uniform2f(at.reach, width / 2 / view.scale, tall / 2 / view.scale);
      gl.uniform2f(at.pixels, w * fine, h * fine);
      gl.uniform1f(at.range, half * 8);
      gl.uniform1f(at.mpp, 1 / view.scale);
      gl.uniform1i(at.skin, 0);
      gl.uniform1i(at.relief, 1);
      gl.bindVertexArray(screen.array);
      for (const ball of balls) {
        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, ball.skin.heights);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, ball.skin.colors);
        gl.uniform3f(at.middle, ...seen(ball.at));
        gl.uniform2f(at.span, ...ball.skin.span);
        gl.uniform1f(at.radius, ball.radius);
        gl.uniform1f(at.every, ball.every);
        const lifts = ball.lifts.slice(0, PLACES);
        gl.uniform1i(at.places, lifts.length);
        if (lifts.length) {
          gl.uniform4fv(at.lifts, lifts.flatMap(({ up, lift }) => [...up, lift]));
          gl.uniform3fv(at.easts, lifts.flatMap(({ east }) => east));
          gl.uniform3fv(at.norths, lifts.flatMap(({ north }) => north));
          gl.uniform3fv(at.patches, lifts.flatMap(({ patch }) => patch));
        }
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }
      gl.useProgram(solid.program);
    }
    gl.uniform3f(spot.hole, ...NONE);
    gl.uniform3f(spot.band, -1e30, 1e30, 0);
    for (const { place, parts, at, axes, color, share } of sites) {
      const own = axes.flat();
      const lifted = (metres) => gl.uniform3f(spot.spot, ...at.map((value, axis) => value + axes[2][axis] * metres));
      gl.uniformMatrix3fv(spot.turn, false, own);
      if (place.soil) {
        lifted(0);
        gl.polygonOffset(3, 6);
        paint(gl.TRIANGLES, place.soil, color, -2);
        lifted(0.1);
        for (const ring of place.rings) paint(gl.LINES, ring.mesh, ring.color.map((value) => Math.min(1, value * 0.4 * thin)), 1, share);
        gl.polygonOffset(0, 0);
      }
      for (const part of parts) {
        const big = part.width * view.scale;
        if (big < SMALL) continue;
        const spotted = at.map((value, axis) => value + part.at[axis]);
        const [x, y] = seen(spotted);
        if (Math.abs(x) * view.scale > width / 2 + big || Math.abs(y) * view.scale > tall / 2 + big) continue;
        const mesh = place.meshes[part.shape];
        gl.uniformMatrix3fv(spot.turn, false, part.axes);
        gl.uniform3f(spot.spot, ...spotted);
        const strength = Math.min(0.9, 0.45 + big / 350);
        paint(gl.TRIANGLES, { array: mesh.solid.array, count: legible(mesh, view.scale) }, mesh.color, 0, share, mesh.color.map((value) => Math.max(0.01, value * strength)));
      }
    }
    finish({ w, h, fine }, Math.max(0.3, 2 / view.scale) / (half * 16));
  }
  /** Another mesh, later: its number, for a part's `shape`. */
  const add = (shape) => meshes.push(mesh(shape)) - 1;
  return { draw, world, skin, place, pick, add, end: () => gl.getExtension('WEBGL_lose_context')?.loseContext() };
}
