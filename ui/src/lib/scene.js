// Draws the survey view (pages/Survey.svelte) on a canvas with WebGL 2: flat-shaded solids, each face one
// plain colour, with the edges of the shapes on top. Same camera as `project` in lib/map.js.

// turn: the part's axes; spot: its position; view: yaw cos/sin, pitch sin/cos; frame: x and y scale, depth.
const PLACE = `#version 300 es
in vec3 at;
in vec3 face;
uniform mat3 turn;
uniform vec3 spot, target, frame;
uniform vec4 view;
uniform float grow, base;
flat out vec3 facing;
void main() {
  vec3 p = turn * at + spot;
  p.z = base + (p.z - base) * grow;
  p -= target;
  facing = turn * face;
  float x = p.x * view.x - p.y * view.y;
  float y = p.x * view.y + p.y * view.x;
  gl_Position = vec4(x * frame.x, (y * view.z + p.z * view.w) * frame.y, (y * view.w - p.z * view.z) * frame.z, 1.0);
}`;
const PAINT = `#version 300 es
precision mediump float;
flat in vec3 facing;
uniform vec4 color;
uniform float plain;
out vec4 ink;
void main() {
  float light = 0.06 + 0.2 * abs(facing.z) + 0.08 * abs(facing.x);
  ink = vec4(color.rgb * mix(light, 1.0, plain), 1.0);
}`;
const STILL = [1, 0, 0, 0, 1, 0, 0, 0, 1];
/** Usual length of a line, metres. */
function edge(lines) {
  let sum = 0;
  for (let at = 0; at < lines.length; at += 6) sum += Math.hypot(lines[at] - lines[at + 3], lines[at + 1] - lines[at + 4], lines[at + 2] - lines[at + 5]);
  return sum / Math.max(1, lines.length / 6);
}
const rgb = (hex) => [1, 3, 5].map((start) => parseInt(hex.slice(start, start + 2), 16) / 255);

/** Puts the meshes on the graphics card; `draw` paints a view, `end` frees it all. Null without WebGL 2. */
export function scene(canvas, { drawn, land, lines, shapes }) {
  const gl = canvas.getContext('webgl2', { antialias: true, alpha: false });
  if (!gl) return null;
  const program = gl.createProgram();
  for (const [type, text] of [[gl.VERTEX_SHADER, PLACE], [gl.FRAGMENT_SHADER, PAINT]]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, text);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.bindAttribLocation(program, 0, 'at');
  gl.bindAttribLocation(program, 1, 'face');
  gl.linkProgram(program);
  gl.useProgram(program);
  const spot = Object.fromEntries(['turn', 'spot', 'target', 'frame', 'view', 'grow', 'base', 'color', 'plain'].map((name) => [name, gl.getUniformLocation(program, name)]));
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
  const meshes = shapes.map((shape) => shape && { solid: upload(shape.solid, true), lines: upload(shape.lines), edge: edge(shape.lines), color: rgb(shape.color) });
  for (const part of drawn) part.axes = part.turn.flat();
  const soil = land && upload(new Float32Array(land.flat(2)));
  const wires = land && upload(new Float32Array(land.flatMap(([a, b, c]) => [...a, ...b, ...b, ...c, ...c, ...a])));
  const rings = land && upload(new Float32Array(lines.flat(2)));
  gl.enable(gl.DEPTH_TEST);
  gl.depthFunc(gl.LEQUAL);
  gl.enable(gl.POLYGON_OFFSET_FILL);
  gl.polygonOffset(1, 1);
  gl.clearColor(0.016, 0.016, 0.016, 1);

  function paint(mode, { array, count }, color, plain, share = 1) {
    gl.uniform4f(spot.color, ...color, 1);
    gl.uniform1f(spot.plain, plain);
    gl.bindVertexArray(array);
    const step = mode === gl.LINES ? 2 : 3;
    gl.drawArrays(mode, 0, Math.ceil((count / step) * share) * step);
  }

  function draw({ view, width, tall, half, ground, contour, grow, hidden, hovered }) {
    const ratio = window.devicePixelRatio || 1;
    const [w, h] = [Math.round(width * ratio), Math.round(tall * ratio)];
    if (canvas.width !== w || canvas.height !== h) [canvas.width, canvas.height] = [w, h];
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.uniform3f(spot.target, ...view.target);
    gl.uniform4f(spot.view, Math.cos(view.yaw), Math.sin(view.yaw), Math.sin(view.pitch), Math.cos(view.pitch));
    gl.uniform3f(spot.frame, (2 * view.scale) / width, (2 * view.scale) / tall, 1 / (half * 8));
    gl.uniformMatrix3fv(spot.turn, false, STILL);
    gl.uniform3f(spot.spot, 0, 0, 0);
    gl.uniform1f(spot.grow, 1);
    gl.uniform1f(spot.base, 0);
    if (land) {
      // A little under the estimate: what stands on it must not sink into it.
      gl.uniform3f(spot.spot, 0, 0, -0.6);
      if (ground === 1) paint(gl.TRIANGLES, soil, [0.03, 0.022, 0.01], 1);
      paint(gl.LINES, wires, [0.22, 0.13, 0.02], 1, ground);
      gl.uniform3f(spot.spot, 0, 0, -0.5);
      paint(gl.LINES, rings, [0.4, 0.3, 0], 1, contour);
    }
    for (const part of drawn) {
      const risen = grow(part);
      const size = part.width * view.scale;
      if (!risen || size < 1.5 || hidden(part)) continue;
      const mesh = meshes[part.shape];
      gl.uniformMatrix3fv(spot.turn, false, part.axes);
      gl.uniform3f(spot.spot, part.x, part.y, part.z);
      gl.uniform1f(spot.grow, risen);
      gl.uniform1f(spot.base, part.base);
      const bright = part === hovered;
      paint(gl.TRIANGLES, mesh.solid, bright ? [1, 1, 1] : mesh.color, 0);
      // Edges a pixel or two long would smear into one blot: they show as you come closer.
      const strength = Math.min(0.85, (mesh.edge * view.scale) / 14);
      if (strength > 0.12) paint(gl.LINES, mesh.lines, bright ? [1, 1, 1] : mesh.color.map((value) => value * Math.max(0.5, strength)), 1);
    }
  }
  return { draw, end: () => gl.getExtension('WEBGL_lose_context')?.loseContext() };
}
