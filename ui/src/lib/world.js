// The MAP's world in three.js (pages/MapScene.svelte): planets with their ground, and what stands on and floats around
// them. The camera is lib/map.js's, in perspective: `focal` px before what it looks at, which is where the scene's zero
// lies, as numbers from the system's star would shake on the graphics card.
import * as THREE from 'three';
import { EDGED, PROBE, drop, legible, meshOf, objectOf, outline, unpacked } from './scene.js';

const SPECK = 1.5; // px: a part smaller than this too
const PLACES = 8;
const RIM = 1.15; // the planet's net reaches this far past the view, for what rises into it

// A planet's ground, as the game's terrain shaders make it (server/data/terrain.py has the same math, and explains it): a
// height map of all of it, then 4 km tiles, the ones of the four cells around blended and each shifted by its cell. Colours
// the same way: humidity and temperature, looked up in the body's own table. Without `detail`: a picture and coarse heights.
// Directions (`n`) are the system's axes; `spin` (cosine, sine) turns them into the body's. `noon`: the longitude the camera
// looks at (cosine, sine, turns); longitudes count from there, since the graphics card's `atan` is metres off elsewhere.
// `start`: how far into a tile it is, for the same reason.
const GROUND = `
precision highp sampler2DArray;
uniform vec3 noon, eye, heart, rightward, upward, toward;
uniform vec2 span, influence, spin, lens;
uniform vec4 star; // where it stands, and how much of the light is its own
uniform float sectors, start, radius, base, focal, every, local, tiling, stretch, sea;
uniform bool detail;
uniform sampler2D skin, relief, climate, table, kinds, shifts;
uniform sampler2DArray tiles, hues;
const float WIDE = 4000.0; // m along a tile
float mpp; // m a pixel covers, where it's looked at
float turned; // the longitude last looked at, from noon, in turns
float bow(float value) {
  float size = min(abs(value), 1.0);
  float rest = (((-0.0188236 * size + 0.0747737) * size - 0.2125329) * size + 1.570796327) * sqrt(1.0 - size);
  return sign(value) * (1.570796327 - rest);
}
vec3 own(vec3 n) { return vec3(n.x * spin.x + n.y * spin.y, n.y * spin.x - n.x * spin.y, n.z); }
vec2 globe(vec3 n) {
  turned = atan(n.y * noon.x - n.x * noon.y, n.x * noon.x + n.y * noon.y) / 6.283185307;
  return vec2(fract(noon.z + turned), 0.5 - bow(n.z) / 3.141592654);
}
float cell(ivec2 at) {
  ivec2 size = textureSize(relief, 0);
  return texelFetch(relief, ivec2(at.x % size.x, min(at.y, size.y - 1)), 0).r;
}
float coarse(vec2 spot) {
  ivec2 size = textureSize(relief, 0);
  vec2 at = spot * vec2(size), part = fract(at);
  ivec2 whole = ivec2(floor(at));
  if (detail) { // by hand: the card's own blending has 256 steps, terraces on cells this big
    return mix(mix(cell(whole), cell(whole + ivec2(1, 0)), part.x), mix(cell(whole + ivec2(0, 1)), cell(whole + 1), part.x), part.y);
  }
  // Smoothed: a cubic B-spline in four looks.
  vec2 full = vec2(size), first = floor(at) + 0.5;
  vec2 a = (1.0 - part) * (1.0 - part) * (1.0 - part) / 6.0, d = part * part * part / 6.0;
  vec2 b = (4.0 - 6.0 * part * part + 3.0 * part * part * part) / 6.0, c = 1.0 - a - b - d;
  vec2 low = a + b, high = c + d, from = (first - 1.0 + b / low) / full, to = (first + 1.0 + d / high) / full;
  return low.y * (low.x * textureLod(relief, from, 0.0).r + high.x * textureLod(relief, vec2(to.x, from.y), 0.0).r)
    + high.y * (low.x * textureLod(relief, vec2(from.x, to.y), 0.0).r + high.x * textureLod(relief, to, 0.0).r);
}
/** What the tiles hold at a spot, blended. */
vec2 tiled(sampler2DArray from, vec3 n, vec2 spot, float wide) {
  float side = float(textureSize(from, 0).x), lod = max(0.0, log2(wide * side / WIDE));
  float polar = clamp(n.z * n.z * 10.0 - 1.5, 0.0, 1.0);
  // Past longitude 0 the tiles start anew.
  float again = floor(noon.z + turned);
  vec2 along = vec2(start + turned * 2.0 * tiling - again * fract(2.0 * tiling), spot.y * tiling) + 0.5 / side, flat_ = (n.xy / (1.0 + abs(n.z)) * 0.5 + 0.5) * stretch + 0.5 / side;
  ivec2 size = textureSize(kinds, 0), most = size - 1, moves = textureSize(shifts, 0);
  vec2 at = spot * vec2(size), part = fract(at);
  part = part * part * part * (part * (part * 6.0 - 15.0) + 10.0);
  vec2 sum = vec2(0.0);
  for (int i = 0; i < 4; i++) {
    ivec2 step_ = ivec2(i & 1, i >> 1);
    vec2 near_ = mix(1.0 - part, part, vec2(step_));
    float weight = near_.x * near_.y;
    if (weight < 1e-4) continue;
    ivec2 cell = clamp(ivec2(floor(at)) + step_, ivec2(0), most);
    float kind = floor(texelFetch(kinds, cell, 0).r * 255.0 + 0.5);
    vec2 shift = floor(texelFetch(shifts, cell * moves / size, 0).rg * 255.0 + 0.5) / 256.0;
    if (polar < 1.0) sum += weight * (1.0 - polar) * textureLod(from, vec3(along + shift, kind), lod).rg;
    if (polar > 0.0) sum += weight * polar * textureLod(from, vec3(flat_ + shift, kind), lod).rg;
  }
  return sum;
}
/** Metres above the radius, evened out over 'wide' m. */
float height(vec3 n, float wide) {
  n = own(n);
  vec2 spot = globe(n);
  float h = span.x + coarse(spot) * span.y;
  if (detail && wide < WIDE) h += local * (tiled(tiles, n, spot, wide).x - 0.5);
  return h;
}
vec3 colour(vec3 n) {
  n = own(n);
  vec2 spot = globe(n);
  float across = 6.2831853 * radius;
  if (!detail) return textureLod(skin, spot, max(0.0, log2(mpp * float(textureSize(skin, 0).x) / across))).rgb;
  vec2 air = textureLod(climate, spot, max(0.0, log2(mpp * float(textureSize(climate, 0).x) / across))).rg;
  if (mpp < WIDE) air += (tiled(hues, n, spot, mpp) - 0.5) * influence;
  // The table's fine stripes are speckles from afar; from close up they'd be marble, so they even out.
  float blur = clamp(log2(32.0 / mpp), 0.0, 4.0), rim = 0.5 * exp2(blur) / 128.0;
  return textureLod(table, clamp(air, rim, 1.0 - rim), blur).rgb;
}
`;
// The planet: a net laid over the part of the view it covers ('net', in screen coordinates), each knot cast from the eye
// onto the globe behind it (or onto its edge), then raised. The eye is so far from the body's middle that the hit is found
// from its height over the globe ('over'), or the numbers would drown.
const DEPTHS = `#include <common>
#include <logdepthbuf_pars_vertex>`;
const GLOBE = `${DEPTHS}${GROUND}
uniform vec4 net;
uniform vec2 knots;
uniform vec3 outward;
uniform float far_, over;
out vec3 way;
out vec3 slope;
out vec3 spotted;
out float level;
void main() {
  vec2 spot = net.xy + net.zw * vec2(float(gl_VertexID >> 1), float(gl_InstanceID + (gl_VertexID & 1))) / knots;
  vec3 ray = normalize(rightward * spot.x * lens.x + upward * spot.y * lens.y - toward);
  float down = dot(ray, outward) * far_, c = over * (far_ + radius + base);
  float under = down * down - c;
  vec3 p;
  if (under >= 0.0 && down < 0.0) p = eye + ray * (c / (-down + sqrt(under)));
  else { // beside it: the knot waits on the horizon
    float cosine = min(1.0, (radius + base) / far_);
    vec3 aside = ray - outward * dot(ray, outward);
    aside = normalize(aside + 1e-9 * rightward);
    p = heart + (outward * cosine + aside * sqrt(1.0 - cosine * cosine)) * (radius + base);
  }
  way = normalize(p - heart);
  float wide = length(p - eye) * net.z / knots.x * lens.x;
  mpp = length(p - eye) / focal;
  level = max(height(way, wide), sea);
  slope = vec3(0.0);
  p += way * (level - base);
  spotted = p;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
  #include <logdepthbuf_vertex>
}`;
// A place's own ground: its corners, from the place. `field`: its middle and half its side.
const PATCH = `${DEPTHS}${GROUND}
in vec3 face;
uniform mat3 turn;
uniform vec3 stand, field;
out vec3 way;
out vec3 slope;
out vec3 spotted;
out float level;
void main() {
  vec3 p = turn * position + stand;
  way = p - heart;
  level = length(way) - radius;
  way = normalize(way);
  mpp = length(p - eye) / focal;
  // Toward its rim it becomes the planet's ground, which lacks what builders did to it.
  vec2 off = abs(position.xy - field.xy) / field.z;
  float lift = (height(way, 8.0) - level) * smoothstep(0.8, 0.98, max(off.x, off.y));
  level += lift;
  p += way * lift;
  slope = turn * face;
  spotted = p;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
  #include <logdepthbuf_vertex>
}`;
// Both, painted: lit by its slope, contour lines every 'every' m, water below 'sea'. 'ups', 'easts', 'norths', 'patches':
// where places bring their own ground (which way, its east and north, the middle and half the side): the planet has a hole there.
const TERRAIN = `#include <logdepthbuf_pars_fragment>
${GROUND}${PROBE}
uniform int places;
uniform vec3 ups[${PLACES}], easts[${PLACES}], norths[${PLACES}], patches[${PLACES}];
in vec3 way;
in vec3 slope;
in vec3 spotted;
in float level;
out vec4 fill;
void main() {
  #include <logdepthbuf_fragment>
  vec3 n = normalize(way);
  bool given = slope != vec3(0.0);
  if (!given) for (int i = 0; i < places; i++) {
    vec3 off = (n - ups[i]) * radius;
    if (dot(n, ups[i]) > 0.0 && max(abs(dot(off, easts[i]) - patches[i].x), abs(dot(off, norths[i]) - patches[i].y)) < patches[i].z * 0.98) discard;
  }
  float away_ = length(spotted - eye);
  if (probe > 0.0) { fill = packed(away_); return; }
  mpp = away_ / focal;
  // Slopes are drawn steeper than they are from afar, or nothing would show.
  float steeper = clamp(1.2 + 1.7 * log(max(mpp, 1.0)) / 2.302585, 1.2, 7.0);
  vec3 up = n;
  float h = level;
  bool wet = false;
  if (given) {
    float rise = max(dot(slope, n), 0.05);
    up = normalize(n + (slope / rise - n) * steeper);
  } else {
    float wide = max(mpp * 1.5, detail ? 8.0 : 6.2831853 * radius / float(textureSize(relief, 0).x) * 0.5);
    vec3 east = normalize(abs(n.z) > 0.9999 ? vec3(1.0, 0.0, 0.0) : vec3(-n.y, n.x, 0.0)), north = cross(n, east);
    h = height(n, wide);
    vec2 rise = (vec2(height(normalize(n + east * wide / radius), wide), height(normalize(n + north * wide / radius), wide)) - h) / wide;
    up = normalize(n - (east * rise.x + north * rise.y) * steeper);
  }
  if (h < sea) { h = sea; up = n; wet = true; }
  // The lamp over the viewer's left shoulder, over whatever ground is looked at.
  vec3 lamp = normalize(0.9 * n - 0.75 * rightward + 0.35 * upward + 0.45 * toward);
  float light = 0.28 + 1.0 * max(dot(up, lamp), 0.0);
  if (star.w > 0.0) {
    vec3 sun = normalize(star.xyz - spotted);
    light = mix(light, 0.14 + 1.15 * max(dot(normalize(n + up), sun), 0.0) * smoothstep(-0.05, 0.15, dot(n, sun)), star.w);
  }
  vec3 color = (wet ? vec3(0.02, 0.12, 0.2) : colour(n)) * light * mix(0.45, 1.0, clamp(dot(n, normalize(eye - spotted)) * 2.5, 0.0, 1.0));
  if (every > 0.0 && !wet) {
    float step_ = max(fwidth(h), 1e-3), off = abs(fract(h / every - 0.5) - 0.5) * every / step_;
    color = mix(color, vec3(1.0, 0.77, 0.0), 0.35 * clamp(1.4 - off, 0.0, 1.0) * clamp(every / step_ / 6.0 - 0.5, 0.0, 1.0));
  }
  if (sectors > 0.0) {
    // Lines of lib/sectors.js, each step three times as fine, as far as its sectors are wide enough on screen.
    globe(own(n));
    float south = (1.570796327 - atan(n.z, length(n.xy))) * 3.819718634, fine = 1.0;
    vec2 at = vec2(fract(noon.z + turned + atan(spin.y, spin.x) / 6.283185307) * 24.0, south);
    vec2 pixel = max(vec2(fwidth(turned) * 24.0, fwidth(south)), 1e-9);
    float line = 0.0;
    for (int i = 0; i < 4; i++) {
      vec2 off = abs(fract(at * fine - 0.5) - 0.5) / fine / pixel;
      float shown = i == 0 ? smoothstep(4.0, 20.0, 1.0 / pixel.y) : smoothstep(75.0, 95.0, 1.0 / fine / max(pixel.x, pixel.y));
      line = max(line, shown * (i == 0 ? 0.2 : 0.1) * clamp(1.0 - min(off.x, off.y), 0.0, 1.0));
      fine *= 3.0;
    }
    color = mix(color, vec3(dot(color, vec3(0.333)) > 0.4 ? 0.0 : 0.8), line); // dark on snow
  }
  // Snow must not outshine the names over it.
  fill = vec4(color / (1.0 + 0.85 * color), 1.0);
}`;

// Planets and moons as nets of lines, and the orbits: thin air, but what stands before them covers them. `share` of every
// line is drawn so far; `strength`: how strong the near half and the far one are. Inside each net a ball (BALL, SOLID) lit by the star, which hides what's behind.
const NET = `#include <common>
#include <logdepthbuf_pars_vertex>
in float part;
uniform vec3 toward;
out float side, drawn;
void main() {
  drawn = part;
  side = dot(mat3(modelMatrix) * position, toward);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  #include <logdepthbuf_vertex>
}`;
const BALL = `#include <common>
#include <logdepthbuf_pars_vertex>
out vec3 n, spotted;
void main() {
  n = position;
  spotted = (modelMatrix * vec4(position, 1.0)).xyz;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  #include <logdepthbuf_vertex>
}`;
const SOLID = `#include <logdepthbuf_pars_fragment>
uniform vec3 color, sun;
uniform float glow;
in vec3 n, spotted;
out vec4 fill;
void main() {
  #include <logdepthbuf_fragment>
  float light = glow > 0.0 ? glow : 0.07 + 0.3 * max(dot(normalize(n), normalize(sun - spotted)), 0.0);
  fill = vec4(color * light, 0.94);
}`;
const THREAD = `#include <logdepthbuf_pars_fragment>
uniform vec3 color;
uniform vec2 strength;
uniform float share;
in float side, drawn;
out vec4 fill;
void main() {
  #include <logdepthbuf_fragment>
  if (drawn > share) discard;
  fill = vec4(color, side < 0.0 ? strength.y : strength.x);
}`;
/** Circles as pairs of points; each is `(turn) => [x, y, z]`. */
function circles(lines, steps) {
  const [points, parts] = [[], []];
  for (const line of lines) {
    for (let i = 0; i < steps * 2; i++) {
      const part = ((i + 1) >> 1) / steps;
      points.push(...line(part * 2 * Math.PI));
      parts.push(part);
    }
  }
  const made = new THREE.BufferGeometry();
  made.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  made.setAttribute('part', new THREE.Float32BufferAttribute(parts, 1));
  return made;
}
const flatCircle = (t) => [Math.cos(t), Math.sin(t), 0];
const MERIDIANS = [0, 30, 60, 90, 120, 150].map((lon) => (lon * Math.PI) / 180).map((lon) => (t) => [Math.cos(t) * Math.cos(lon), Math.cos(t) * Math.sin(lon), Math.sin(t)]);
const PARALLELS = [-60, -30, 0, 30, 60].map((lat) => (lat * Math.PI) / 180).map((lat) => (t) => [Math.cos(lat) * Math.cos(t), Math.cos(lat) * Math.sin(t), Math.sin(lat)]);

// The sectors' lines on a globe without ground: every 15 degrees.
const turns = (count, line) => Array.from({ length: count }, (_, i) => line((i * Math.PI) / 12));
const GRID = [
  ...turns(12, (lon) => (t) => [Math.cos(t) * Math.cos(lon), Math.cos(t) * Math.sin(lon), Math.sin(t)]),
  ...turns(11, (south) => (t) => [Math.sin(south + Math.PI / 12) * Math.cos(t), Math.sin(south + Math.PI / 12) * Math.sin(t), Math.cos(south + Math.PI / 12)]),
];

const range = (metres) => {
  let [low, high] = [Infinity, -Infinity];
  for (const value of metres) [low, high] = [Math.min(low, value), Math.max(high, value)];
  return [low, high - low || 1];
};

const DIM = 0.35; // how bright the sky is: markers and panels have to read over it
const SKY = `
precision highp float;
uniform sampler2D picture;
uniform vec3 rightward, upward, toward;
uniform vec2 lens;
in vec2 spot;
out vec4 fill;
void main() {
  vec3 ray = normalize(rightward * spot.x * lens.x + upward * spot.y * lens.y - toward);
  vec2 uv = vec2(atan(ray.y, ray.x) / 6.2831853 + 0.5, acos(clamp(ray.z, -1.0, 1.0)) / 3.1415927);
  fill = vec4(max(texture(picture, uv).rgb * ${DIM}, vec3(0.0157)), 1.0);
}`;

/** `world` draws a view, `skin` and `place` put a planet's looks and a place's meshes up for it, `pick` finds what it shows, `end` frees it all. */
export function world(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, logarithmicDepthBuffer: true });
  renderer.setPixelRatio(window.devicePixelRatio || 1);
  renderer.setClearColor(0x040404);
  renderer.sortObjects = true;
  const camera = new THREE.PerspectiveCamera();
  const planets = new THREE.Scene();
  const built = new THREE.Scene();
  const probe = { value: 0 };
  const shared = { probe, eye: { value: new THREE.Vector3() }, rightward: { value: new THREE.Vector3() }, upward: { value: new THREE.Vector3() }, toward: { value: new THREE.Vector3() }, lens: { value: new THREE.Vector2() }, focal: { value: 1 }, sectors: { value: 0 } };

  // Behind everything, one triangle over the whole view.
  const behind = new THREE.Scene();
  const sky = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3, depthTest: false, depthWrite: false, fragmentShader: SKY,
    vertexShader: 'out vec2 spot; void main() { spot = position.xy; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    uniforms: { picture: { value: null }, rightward: shared.rightward, upward: shared.upward, toward: shared.toward, lens: shared.lens },
  });
  const screen = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  behind.add(Object.assign(new THREE.Mesh(screen, sky), { frustumCulled: false }));
  /** The sky from now on: a picture (ImageBitmap) all around, top = up, its middle the way of X, Y right of it. Null for none. */
  function under(picture) {
    sky.uniforms.picture.value?.dispose();
    const texture = picture && new THREE.Texture(picture);
    if (texture) Object.assign(texture, { wrapS: THREE.RepeatWrapping, minFilter: THREE.LinearFilter, generateMipmaps: false, flipY: false, needsUpdate: true });
    sky.uniforms.picture.value = texture;
  }

  const nets = new THREE.Scene();
  const [net, circle, grid] = [circles([...MERIDIANS, ...PARALLELS], 96), circles([flatCircle], 256), circles(GRID, 96)];
  const thread = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3, transparent: true, depthWrite: false, vertexShader: NET, fragmentShader: THREAD,
    uniforms: { toward: shared.toward, color: { value: new THREE.Color() }, strength: { value: new THREE.Vector2() }, share: { value: 1 } },
  });
  const ball_ = new THREE.SphereGeometry(0.995, 96, 48); // just under the lines
  const solid = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3, transparent: true, vertexShader: BALL, fragmentShader: SOLID,
    uniforms: { color: { value: new THREE.Color() }, sun: { value: new THREE.Vector3() }, glow: { value: 0 } },
  });
  const tint = (uniform, color) => uniform.value.setRGB(...[1, 3, 5].map((start) => parseInt(color.slice(start, start + 2), 16) / 255), THREE.LinearSRGBColorSpace);
  /** The body inside a net; they share a material like the lines do. */
  function fillIn(matrix, color, glow) {
    const body = new THREE.Mesh(ball_, solid);
    body.matrixAutoUpdate = false;
    body.matrix.copy(matrix);
    body.frustumCulled = false;
    body.renderOrder = -1;
    body.onBeforeRender = () => {
      tint(solid.uniforms.color, color);
      solid.uniforms.glow.value = glow;
      solid.uniformsNeedUpdate = true;
    };
    nets.add(body);
  }
  /** `geometry` as lines, placed by `matrix`. They share a material: each tells it its own just before it's drawn. */
  function spin(geometry, matrix, color, strength, share) {
    const lines = new THREE.LineSegments(geometry, thread);
    lines.matrixAutoUpdate = false;
    lines.matrix.copy(matrix);
    lines.frustumCulled = false;
    lines.onBeforeRender = () => {
      tint(thread.uniforms.color, color);
      thread.uniforms.strength.value.set(...strength);
      thread.uniforms.share.value = share;
      thread.uniformsNeedUpdate = true;
    };
    nets.add(lines);
  }

  const own = () => ({
    ...shared,
    ...Object.fromEntries(['noon', 'heart', 'outward', 'stand', 'field'].map((name) => [name, { value: new THREE.Vector3() }])),
    ...Object.fromEntries(['span', 'influence', 'spin', 'knots'].map((name) => [name, { value: new THREE.Vector2() }])),
    ...Object.fromEntries(['start', 'radius', 'base', 'every', 'local', 'tiling', 'stretch', 'sea', 'far_', 'over'].map((name) => [name, { value: 0 }])),
    ...Object.fromEntries(['skin', 'relief', 'climate', 'table', 'kinds', 'shifts', 'tiles', 'hues'].map((name) => [name, { value: null }])),
    net: { value: new THREE.Vector4() },
    star: { value: new THREE.Vector4() },
    turn: { value: new THREE.Matrix3() },
    detail: { value: false },
    places: { value: 0 },
    ...Object.fromEntries(['ups', 'easts', 'norths', 'patches'].map((name) => [name, { value: Array.from({ length: PLACES }, () => new THREE.Vector3()) }])),
  });
  const ground = (vertexShader) => new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, uniforms: own(), vertexShader, fragmentShader: TERRAIN, side: THREE.DoubleSide });

  /**
   * A net of `knots` cells, a row an instance: its corners are worked out by the shader, so only their order is listed.
   * Kept until the planet needs another size.
   */
  function netting(skin, [across, down]) {
    if (skin.net?.userData.across !== across) {
      skin.net?.dispose();
      skin.net = new THREE.InstancedBufferGeometry();
      skin.net.userData.across = across;
      const corners = [];
      for (let i = 0; i < across; i++) corners.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 2, i * 2 + 1, i * 2 + 3);
      skin.net.setIndex(corners);
    }
    skin.net.instanceCount = down;
    return skin.net;
  }

  function sampled(made, { blend = THREE.LinearFilter, mips = false, wraps = false } = {}) {
    made.wrapS = THREE.RepeatWrapping;
    made.wrapT = wraps ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
    made.magFilter = blend;
    made.minFilter = mips ? THREE.LinearMipmapLinearFilter : blend;
    made.generateMipmaps = mips;
    made.flipY = false;
    made.unpackAlignment = 1;
    made.needsUpdate = true;
    return made;
  }
  const flat = (data, [across, down], format, type, how) => sampled(new THREE.DataTexture(data, across, down, format, type), how);
  const stacked = (layers, side, format, type, how) => {
    const data = new layers[0].constructor(layers[0].length * layers.length);
    layers.forEach((layer, index) => data.set(layer, index * layer.length));
    const made = new THREE.DataArrayTexture(data, side, side, layers.length);
    made.format = format;
    made.type = type;
    return sampled(made, how);
  };

  /** A planet's looks: `image` (a bitmap), `relief` (lib/planet.js) or null, and how far it's turned (degrees); `detail` adds the rest, for closer up. */
  function skin(image, relief, turn) {
    const metres = relief?.metres ?? new Float32Array([0]);
    const span = range(metres);
    const picture = sampled(new THREE.Texture(image), { mips: true });
    const heights = flat(Float32Array.from(metres, (value) => (value - span[0]) / span[1]), relief?.size ?? [1, 1], THREE.RedFormat, THREE.FloatType);
    const rough = { skin: picture, relief: heights };
    const made = { rough, span, turn, sea: relief?.sea, fine: null, material: ground(GLOBE), patch: ground(PATCH) };
    /** `ground` and its `tiles`, both from lib/planet.js. */
    made.detail = ({ heights, climate, table, kinds, shift, influence, tiling, stretch, local, sea }, tiles) => {
      const [byte, near] = [THREE.UnsignedByteType, { blend: THREE.NearestFilter }];
      const { size, air } = tiles[0];
      const colours = new Uint8Array((table.length / 3) * 4).fill(255);
      for (let i = 0; i < table.length; i++) colours[i + Math.floor(i / 3)] = table[i];
      made.fine = {
        skin: picture, influence, tiling, stretch, local, sea,
        span: [0, 1],
        relief: flat(heights.metres, heights.size, THREE.RedFormat, THREE.FloatType, near),
        climate: flat(climate.data, climate.size, THREE.RGFormat, byte, { mips: true }),
        table: flat(colours, [128, 128], THREE.RGBAFormat, byte, { mips: true }),
        kinds: flat(kinds.data, kinds.size, THREE.RedFormat, byte, near),
        shifts: flat(shift.data, shift.size, THREE.RGFormat, byte, near),
        // Half floats: the card can make the smaller sizes of those itself.
        tiles: stacked(tiles.map((tile) => Uint16Array.from(tile.heights[0], THREE.DataUtils.toHalfFloat)), size, THREE.RedFormat, THREE.HalfFloatType, { mips: true, wraps: true }),
        hues: stacked(tiles.map((tile) => tile.climate[0]), air, THREE.RGFormat, byte, { mips: true, wraps: true }),
      };
    };
    made.coarsen = () => {
      for (const [name, one] of Object.entries(made.fine ?? {})) if (one?.isTexture && one !== rough[name]) one.dispose();
      made.fine = null;
    };
    made.end = () => (made.coarsen(), picture.dispose(), heights.dispose(), made.material.dispose(), made.patch.dispose(), made.net?.dispose());
    return made;
  }

  /** A place for `world`: its meshes and, where it has one, its ground (`settle` in lib/planet.js), in its own axes. */
  function place(shapes, land) {
    const meshes = shapes.map((shape) => meshOf(shape, probe));
    let soil = null;
    if (land) {
      soil = new THREE.BufferGeometry();
      const corners = new THREE.InterleavedBuffer(land, 6);
      soil.setAttribute('position', new THREE.InterleavedBufferAttribute(corners, 3, 0));
      soil.setAttribute('face', new THREE.InterleavedBufferAttribute(corners, 3, 3));
    }
    return { meshes, soil, objects: [], end: () => (meshes.forEach(drop), soil?.dispose()) };
  }

  const kept = new Set(); // the places whose objects are in the scene
  const basis = [0, 1, 2].map(() => new THREE.Vector3());

  /** One part of a site, `spot` from what's looked at. */
  function stand(site, part, index, spot) {
    let object = site.objects[index];
    if (!object) built.add((object = site.objects[index] = objectOf(site.meshes[part.shape])));
    basis.forEach((axis, i) => axis.fromArray(part.axes, i * 3));
    object.matrix.makeBasis(...basis).setPosition(...spot);
    object.matrixWorldNeedsUpdate = true;
    object.visible = true;
    return object;
  }

  let look = null; // the last picture: how it was seen, for `pick`

  /**
   * `view` is the camera of lib/map.js, `width` and `tall` px. `balls` (`skin`, `radius`, `at`, `base`: about how high the ground
   * is in the middle of the view, `every` m between contours) and `sites` (`place`, `parts` with `at`, `axes` and `width`,
   * `at`, `axes`, `patch`, `ball` it stands on, `share` drawn so far). `wires` are bodies as nets of lines and `rings` orbits
   * (`at`, `radius`, `color`, `glow` for a star), `star` where the light comes from (null: none), `share` of them drawn. `sectors`: with the lines of lib/sectors.js, on the bodies `grids` (`at`, `radius`) as nets. Every `at` counts from what the camera looks at.
   */
  function draw({ view, width, tall, balls, sites, wires, rings, grids = [], sectors = false, star = null, share: plotted }) {
    renderer.setSize(width, tall, false);
    const [cos, sin, up, along] = [Math.cos(view.yaw), Math.sin(view.yaw), Math.sin(view.pitch), Math.cos(view.pitch)];
    const toward = new THREE.Vector3(-sin * along, -cos * along, up);
    const flatRight = new THREE.Vector3(cos, -sin, 0);
    const flatOver = new THREE.Vector3(sin * up, cos * up, along);
    const [c, s] = [Math.cos(view.roll ?? 0), Math.sin(view.roll ?? 0)];
    const rightward = flatRight.clone().multiplyScalar(c).addScaledVector(flatOver, -s);
    const upward = flatOver.clone().multiplyScalar(c).addScaledVector(flatRight, s);
    const distance = view.focal / view.scale;
    const eye = toward.clone().multiplyScalar(distance);

    // Far enough for any of it: the depth buffer counts in logarithms, so near things keep their precision.
    let far = distance * 4;
    for (const ball of [...balls, ...wires, ...rings, ...grids]) far = Math.max(far, eye.distanceTo(new THREE.Vector3(...ball.at)) + ball.radius);
    for (const site of sites) far = Math.max(far, eye.distanceTo(new THREE.Vector3(...site.at)) + 20_000);
    camera.fov = (2 * Math.atan(tall / 2 / view.focal) * 180) / Math.PI;
    camera.aspect = width / tall;
    camera.near = 0.5;
    camera.far = far;
    camera.position.copy(eye);
    camera.up.copy(upward);
    camera.matrix.makeBasis(rightward, upward, toward).setPosition(eye);
    camera.matrix.decompose(camera.position, camera.quaternion, camera.scale);
    camera.updateMatrixWorld();
    camera.updateProjectionMatrix();

    shared.eye.value.copy(eye);
    shared.rightward.value.copy(rightward);
    shared.upward.value.copy(upward);
    shared.toward.value.copy(toward);
    shared.lens.value.set(width / 2 / view.focal, tall / 2 / view.focal);
    shared.focal.value = view.focal;
    shared.sectors.value = sectors ? 1 : 0;

    planets.clear();
    for (const ball of balls) {
      const { skin, radius, at, base } = ball;
      const heart = new THREE.Vector3(...at);
      const out = eye.clone().sub(heart);
      const gap = out.length();
      const looked = skin.fine ?? skin.rough;
      // The ground in the middle of the view: what the camera looks at, or, with that deep inside, what's in front of it.
      const [left, ahead] = Math.hypot(...at) > radius / 2 ? [-at[0], -at[1]] : [toward.x, toward.y];
      const around = Math.hypot(left, ahead);
      const spin = ((skin.turn ?? 0) * Math.PI) / 180;
      const [cs, sn] = [Math.cos(spin), Math.sin(spin)];
      const [x, y] = around ? [(left * cs + ahead * sn) / around, (ahead * cs - left * sn) / around] : [1, 0];
      const set = (material) => {
        const u = material.uniforms;
        for (const name of ['skin', 'relief', 'climate', 'table', 'kinds', 'shifts', 'tiles', 'hues']) u[name].value = looked[name] ?? null;
        u.spin.value.set(cs, sn);
        u.noon.value.set(x, y, Math.atan2(y, x) / (2 * Math.PI));
        const along = (Math.atan2(y, x) / Math.PI) * (skin.fine?.tiling ?? 0);
        u.start.value = along - Math.floor(along);
        u.detail.value = Boolean(skin.fine);
        u.span.value.set(...(skin.fine?.span ?? skin.span));
        u.influence.value.set(...(skin.fine?.influence ?? [0, 0]));
        u.radius.value = radius;
        // The star's light while it's a globe; from closer up the lamp takes over: no place in the dark, and the files don't say what time it is there.
        const wide = (radius * view.focal) / gap / Math.min(width, tall);
        u.star.value.set(...(star ?? [0, 0, 0]), star ? Math.max(0, Math.min(1, (1.6 - wide) / 0.9)) : 0);
        u.base.value = base;
        u.every.value = ball.every;
        u.local.value = skin.fine?.local ?? 0;
        u.tiling.value = skin.fine?.tiling ?? 0;
        u.stretch.value = skin.fine?.stretch ?? 0;
        u.sea.value = (skin.fine ?? skin).sea ?? -1e9;
        u.heart.value.copy(heart);
        u.outward.value.copy(out).divideScalar(gap);
        u.far_.value = gap;
        u.over.value = gap - radius - base;
        return u;
      };
      const u = set(skin.material);
      const holes = sites.filter((site) => site.ball === ball && site.place.soil).slice(0, PLACES);
      u.places.value = holes.length;
      holes.forEach(({ axes, patch }, i) => {
        u.ups.value[i].set(...axes[2]);
        u.easts.value[i].set(...axes[0]);
        u.norths.value[i].set(...axes[1]);
        u.patches.value[i].set(...patch);
      });
      // The part of the view it covers, with what rises into it.
      const ahead_ = -out.clone().negate().dot(toward);
      let box = [-RIM, -RIM, RIM, RIM];
      if (ahead_ > radius * 1.05) {
        const middle = [-out.dot(rightward), -out.dot(upward)].map((value, axis) => value / ahead_ / shared.lens.value.getComponent(axis));
        const size = [0, 1].map((axis) => ((radius * 1.05) / Math.sqrt(ahead_ ** 2 - (radius * 1.05) ** 2) / shared.lens.value.getComponent(axis)) * (1 + Math.abs(middle[axis] * shared.lens.value.getComponent(axis)) ** 2));
        box = [Math.max(-RIM, middle[0] - size[0]), Math.max(-RIM, middle[1] - size[1]), Math.min(RIM, middle[0] + size[0]), Math.min(RIM, middle[1] + size[1])];
      }
      if (box[0] >= box[2] || box[1] >= box[3]) continue;
      const knots = [((box[2] - box[0]) * width) / 8, ((box[3] - box[1]) * tall) / 8].map((value) => Math.max(16, Math.min(420, Math.round(value))));
      u.net.value.set(box[0], box[1], box[2] - box[0], box[3] - box[1]);
      u.knots.value.set(...knots);
      const globe = new THREE.Mesh(netting(skin, knots), skin.material);
      globe.frustumCulled = false;
      planets.add(globe);
    }
    for (const { place, at, axes, ball, patch } of sites) {
      if (!place.soil || !ball) continue;
      const material = ball.skin.patch;
      const u = material.uniforms;
      for (const [name, uniform] of Object.entries(ball.skin.material.uniforms)) {
        if (name in shared || name === 'turn' || name === 'stand' || name === 'field') continue;
        u[name].value = uniform.value;
      }
      // Several places on one body share this material: each is told apart just before it's drawn.
      const soil = new THREE.Mesh(place.soil, material);
      soil.onBeforeRender = () => {
        u.turn.value.set(axes[0][0], axes[1][0], axes[2][0], axes[0][1], axes[1][1], axes[2][1], axes[0][2], axes[1][2], axes[2][2]);
        u.stand.value.set(...at);
        u.field.value.set(...patch);
        material.uniformsNeedUpdate = true;
      };
      soil.frustumCulled = false;
      planets.add(soil);
    }

    for (const site of kept) for (const object of site.objects) if (object) object.visible = false;
    for (const site of sites) {
      const { place, parts, at, share } = site;
      kept.add(place);
      parts.forEach((part, index) => {
        const spot = [at[0] + part.at[0], at[1] + part.at[1], at[2] + part.at[2]];
        const gap = Math.hypot(spot[0] - eye.x, spot[1] - eye.y, spot[2] - eye.z);
        const scale = view.focal / Math.max(1, gap - part.width / 2); // px a metre, there
        if (part.width * scale < SPECK) return;
        const object = stand(place, part, index, spot);
        object.userData.count = Math.ceil((legible(object.userData.mesh, scale) / 3) * share) * 3;
        outline(object, part.width * scale > EDGED && share === 1);
      });
    }
    // Places let go of, or not asked for: their objects leave.
    for (const place of [...kept]) {
      if (sites.some((site) => site.place === place)) continue;
      for (const object of place.objects) if (object) built.remove(object);
      place.objects = [];
      kept.delete(place);
    }
    nets.clear();
    const placed = new THREE.Matrix4();
    for (const { at, radius, color } of rings) spin(circle, placed.makeScale(radius, radius, radius).setPosition(...at), color, [0.22, 0.22], plotted);
    for (const { at, radius } of grids) spin(grid, placed.makeScale(radius, radius, radius).setPosition(...at), '#cccccc', [0.14, 0], plotted);
    solid.uniforms.sun.value.set(...(star ?? [0, 0, 0]));
    for (const { at, radius, color, glow = 0 } of wires) {
      fillIn(placed.makeScale(radius, radius, radius).setPosition(...at), color, glow);
      spin(net, placed.makeScale(radius, radius, radius).setPosition(...at), color, [0.45, 0.12], plotted);
      // Its outline: the circle where the eye's lines touch the ball.
      const heart = new THREE.Vector3(...at);
      const out = eye.clone().sub(heart);
      const gap = out.length();
      if (gap <= radius) continue;
      out.divideScalar(gap);
      const reach = radius * Math.sqrt(1 - (radius / gap) ** 2);
      const right = new THREE.Vector3().crossVectors(upward, out).normalize();
      placed.makeBasis(right, new THREE.Vector3().crossVectors(out, right), out).scale(new THREE.Vector3(reach, reach, reach)).setPosition(heart.addScaledVector(out, radius ** 2 / gap));
      spin(circle, placed, color, [0.8, 0.8], plotted);
    }
    look = { width, tall, toward, focal: view.focal, distance };
    paint();
  }

  function paint() {
    renderer.autoClear = false;
    renderer.clear();
    if (sky.uniforms.picture.value && !probe.value) renderer.render(behind, camera);
    renderer.render(planets, camera);
    renderer.render(built, camera);
    if (!probe.value) renderer.render(nets, camera); // no hold for the pointer
  }

  const single = new THREE.WebGLRenderTarget(1, 1);
  /** How near (m toward the viewer, from the target) the last picture is at `x`, `y` (0-1, from the top left). Null where it's empty. */
  function pick(x, y) {
    if (!look || x < 0 || y < 0 || x >= 1 || y >= 1) return null;
    const { width, tall, focal, distance } = look;
    const hidden = [];
    built.traverse((object) => object.isLineSegments && object.visible && (hidden.push(object), (object.visible = false)));
    camera.setViewOffset(width, tall, x * width, y * tall, 1, 1);
    probe.value = 1;
    renderer.setRenderTarget(single);
    renderer.setClearColor(0xffffff);
    paint();
    const out = new Uint8Array(4);
    renderer.readRenderTargetPixels(single, 0, 0, 1, 1, out);
    renderer.setRenderTarget(null);
    renderer.setClearColor(0x040404);
    probe.value = 0;
    camera.clearViewOffset();
    for (const object of hidden) object.visible = true;
    const length = unpacked(out);
    if (length === null) return null;
    // From the eye along the line through the spot; `depth` counts along the middle one.
    const off = Math.hypot((x - 0.5) * width, (y - 0.5) * tall, focal) / focal;
    return distance - length / off;
  }

  return {
    world: draw,
    under,
    skin,
    place,
    pick,
    end: () => (under(null), sky.dispose(), screen.dispose(), ball_.dispose(), solid.dispose(), net.dispose(), circle.dispose(), grid.dispose(), thread.dispose(), renderer.dispose(), renderer.forceContextLoss()),
  };
}
