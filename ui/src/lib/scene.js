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
// plain: 1 as is, 0 lit like a building, -1 like the ground. line: the colour of its outlines, black for none.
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
  if (plain < 0.0) light = 0.13 + 0.16 * facing.x + 0.12 * facing.y;
  // Where it's cut open (band), what's cut shows bright.
  if (plain == 0.0 && band.y - level < 0.12) light = 0.85;
  fill = vec4(color * mix(light, 1.0, max(plain, 0.0)), 1.0);
  outline = vec4(line, 1.0);
  side = vec4(seen * 0.5 + 0.5, 1.0);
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
  if (!solid || !over || !probe) return null;
  const { spot } = solid;
  /** `faced`: x, y, z and the face's direction per corner; otherwise x, y, z. */
  const upload = (values, faced = false) => {
    const array = gl.createVertexArray();
    gl.bindVertexArray(array);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, values, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, faced ? 24 : 0, 0);
    if (faced) {
      gl.enableVertexAttribArray(1);
      gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 24, 12);
    }
    return { array, count: values.length / (faced ? 6 : 3) };
  };
  const meshes = shapes.map((shape) => shape && { solid: upload(shape.solid, true), color: rgb(shape.color), sizes: shape.sizes });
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

  function draw({ view, width, tall, half, ground, contour, grow, hidden, hovered, bands = WHOLE, edge = 0.12 }) {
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
    gl.uniform1f(over.spot.jump, Math.max(edge, 2 / view.scale) / (half * 16));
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
  return { draw, pick, end: () => gl.getExtension('WEBGL_lose_context')?.loseContext() };
}
