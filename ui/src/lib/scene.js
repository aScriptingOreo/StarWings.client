// Draws vehicles, crates and interiors with three.js: flat-shaded solids with edge lines, orthographic, the same camera as
// `project` in lib/map.js. The MAP's places (lib/world.js) are built from the same shaders.
import * as THREE from 'three';

const TINY = 3; // px: a loose bit smaller than this is left out
const SMALL = 4; // px: a part smaller than this is a speck, not a shape
export const EDGED = 20; // px: smaller parts have no lines

const DEPTHS = `#include <common>
#include <logdepthbuf_pars_vertex>`;
/** Distance as a colour, for picking: the number's own 32 bits, as exact for a rooftop as across a star system. */
export const PROBE = `
uniform float probe; // 1 while picking, 0 otherwise
vec4 packed(float far_) {
  uint value = floatBitsToUint(far_);
  return vec4(uvec4(value >> 24, value >> 16, value >> 8, value) & 255u) / 255.0;
}`;
/** The distance in a pixel of such a picture; null where nothing is drawn (cleared to white, which is no number). */
export function unpacked(pixel) {
  const value = new DataView(pixel.buffer).getFloat32(0);
  return Number.isFinite(value) ? value : null;
}
// band: the levels drawn, from and to, and how far up they're moved (the object stands that much higher).
const BUILT = `${DEPTHS}
uniform vec3 band;
uniform float upto; // of a crowd: what stands further off isn't drawn
out vec3 seen;
out float level;
void main() {
  vec4 own = vec4(position, 1.0);
  #ifdef USE_INSTANCING
  own = instanceMatrix * own;
  #endif
  level = (modelMatrix * own).z - band.z;
  vec4 spot = modelViewMatrix * own;
  seen = spot.xyz;
  gl_Position = projectionMatrix * spot;
  #include <logdepthbuf_vertex>
  #ifdef USE_INSTANCING
  if (distance(cameraPosition, instanceMatrix[3].xyz) > upto) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  #endif
}`;
// One lamp over the viewer's left shoulder. Where it's cut open (band), what's cut shows bright.
const FILL = `#include <logdepthbuf_pars_fragment>
${PROBE}
uniform vec3 color, band;
in vec3 seen;
in float level;
out vec4 fill;
void main() {
  #include <logdepthbuf_fragment>
  if (level < band.x || level > band.y) discard;
  if (probe > 0.0) { fill = packed(length(seen)); return; }
  vec3 n = normalize(cross(dFdx(seen), dFdy(seen)));
  float lit = max(dot(n, normalize(vec3(-0.55, 0.55, 0.95))), 0.0);
  float light = band.y - level < 0.12 ? 0.85 : 0.07 + 0.34 * lit * lit + 0.07 * max(n.z, 0.0);
  fill = vec4(color * light, 1.0);
}`;
const LINE = `#include <logdepthbuf_pars_fragment>
uniform vec3 color, band;
in float level;
out vec4 fill;
void main() {
  #include <logdepthbuf_fragment>
  if (level < band.x || level > band.y) discard;
  fill = vec4(color, 0.55);
}`;
export const WHOLE = { low: -1e30, high: 1e30, lift: 0 };

const rgb = (hex) => new THREE.Vector3(...[1, 3, 5].map((start) => parseInt(hex.slice(start, start + 2), 16) / 255));

/** A shape (`drawable` in lib/site.js, and a `color`) ready to draw. Its lines are made once it's big enough to show them. */
export function meshOf(shape, probe) {
  if (!shape) return null;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(shape.points, 3));
  geometry.setIndex(new THREE.BufferAttribute(shape.faces, 1));
  geometry.computeBoundingSphere();
  const material = (fragmentShader, more) =>
    new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, uniforms: { probe, color: { value: rgb(shape.color) }, band: { value: new THREE.Vector3(WHOLE.low, WHOLE.high, 0) } }, vertexShader: BUILT, fragmentShader, ...more });
  return {
    geometry,
    sizes: shape.sizes,
    edges: null,
    creases: shape.edges,
    fill: material(FILL, { side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 }),
    line: material(LINE, { transparent: true }),
  };
}
export const drop = (mesh) => mesh && [mesh.geometry, mesh.edges, mesh.fill, mesh.line].forEach((thing) => thing?.dispose());

/** How many corners of a mesh to draw at `scale`: its loose parts big enough to be a shape there, always at least the biggest. */
export function legible({ geometry, sizes }, scale) {
  if (!sizes?.length) return geometry.index.count;
  let at = sizes.length - 1;
  while (at > 0 && sizes[at][0] * scale < TINY) at--;
  return sizes[at][1];
}

/**
 * One drawing of `mesh`: `userData` says how much of it (`count`), which levels (`band`) and whether it has lines
 * (`lined`, through `outline`). Objects share their mesh's material, so each tells it its own just before it's drawn.
 */
export function objectOf(mesh) {
  const object = new THREE.Mesh(mesh.geometry, mesh.fill);
  object.matrixAutoUpdate = false;
  object.userData = { mesh, count: Infinity, band: WHOLE, lines: null };
  object.onBeforeRender = () => {
    mesh.geometry.setDrawRange(0, object.userData.count);
    tell(mesh.fill, object.userData.band);
  };
  return object;
}
function tell(material, { low, high, lift }) {
  material.uniforms.band.value.set(low, high, lift);
  material.uniformsNeedUpdate = true;
}
export function outline(object, lined) {
  const data = object.userData;
  if (lined && !data.lines) {
    data.mesh.edges ??= new THREE.BufferGeometry().setAttribute('position', data.mesh.geometry.attributes.position).setIndex(new THREE.BufferAttribute(data.mesh.creases(), 1));
    data.lines = new THREE.LineSegments(data.mesh.edges, data.mesh.line);
    data.lines.onBeforeRender = () => tell(data.mesh.line, data.band);
    object.add(data.lines);
  }
  if (data.lines) data.lines.visible = lined;
}

/**
 * `count` drawings of a mesh from `meshOf` at once, however many: `[solids, lines, place]`, `place` holding their matrices.
 * Its buffers are its own, so it can go while the mesh stays.
 */
export function crowdOf({ geometry, creases, fill, line }, count) {
  const place = new THREE.InstancedBufferAttribute(new Float32Array(count * 16), 16);
  const made = [[THREE.Mesh, geometry.index.array, fill], [THREE.LineSegments, creases(), line]].map(([Kind, index, like]) => {
    const own = new THREE.InstancedBufferGeometry().setIndex(new THREE.BufferAttribute(index, 1));
    own.setAttribute('position', new THREE.BufferAttribute(geometry.attributes.position.array, 3)).setAttribute('instanceMatrix', place);
    own.instanceCount = count;
    const material = like.clone();
    material.defines = { USE_INSTANCING: '' };
    material.uniforms.upto = { value: 1e30 };
    return Object.assign(new Kind(own, material), { frustumCulled: false });
  });
  return [...made, place];
}

/** Puts the meshes on the graphics card; `draw` paints a view, `pick` finds what it shows, `end` frees it all. Null without WebGL. */
export function scene(canvas, { drawn, shapes }) {
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  } catch (error) {
    console.error('scene', error);
    return null;
  }
  renderer.setClearColor(0x040404);
  const probe = { value: 0 };
  const meshes = shapes.map((shape) => meshOf(shape, probe));
  const world = new THREE.Scene();
  const camera = new THREE.OrthographicCamera();
  const pool = new Map(); // mesh → its objects, as many as one view has needed
  const single = new THREE.WebGLRenderTarget(1, 1);
  const basis = [0, 1, 2].map(() => new THREE.Vector3());
  let look = null;

  /** `bands`: the levels drawn (`low`, `high`, `lift`), of all parts, of a `wing` or of one `part`; `open`: only what faces you. */
  function draw({ view, width, tall, half, bands = [WHOLE], lines = true }) {
    renderer.setPixelRatio(window.devicePixelRatio || 1);
    renderer.setSize(width, tall, false);
    const [cos, sin, up, along] = [Math.cos(view.yaw), Math.sin(view.yaw), Math.sin(view.pitch), Math.cos(view.pitch)];
    const toward = new THREE.Vector3(-sin * along, -cos * along, up);
    const eye = new THREE.Vector3(...view.target).addScaledVector(toward, half * 4);
    camera.matrix.makeBasis(new THREE.Vector3(cos, -sin, 0), new THREE.Vector3(sin * up, cos * up, along), toward).setPosition(eye);
    camera.matrix.decompose(camera.position, camera.quaternion, camera.scale);
    camera.updateMatrixWorld();
    [camera.left, camera.right, camera.top, camera.bottom] = [-width / 2, width / 2, tall / 2, -tall / 2].map((value) => value / view.scale);
    [camera.near, camera.far] = [0, half * 8];
    camera.updateProjectionMatrix();

    world.clear();
    const used = new Map();
    for (const band of bands) {
      for (const part of band.part ? [band.part] : drawn) {
        if (band.wing !== undefined && (part.wing !== band.wing || part.box.high[2] < band.low || part.box.low[2] > band.high)) continue;
        if (part.width * view.scale < SMALL) continue;
        const mesh = meshes[part.shape];
        const at = used.get(mesh) ?? 0;
        used.set(mesh, at + 1);
        if (!pool.has(mesh)) pool.set(mesh, []);
        const object = (pool.get(mesh)[at] ??= objectOf(mesh));
        basis.forEach((axis, i) => axis.fromArray(part.turn ? part.turn[i] : part.axes, part.turn ? 0 : i * 3));
        object.matrix.makeBasis(...basis).setPosition(part.x, part.y, part.z + band.lift);
        object.matrixWorldNeedsUpdate = true;
        object.userData.band = band;
        object.userData.count = legible(mesh, view.scale);
        mesh.fill.side = band.open ? THREE.FrontSide : THREE.DoubleSide;
        outline(object, lines && part.width * view.scale > EDGED);
        world.add(object);
      }
    }
    look = { width, tall, half, scale: view.scale };
    renderer.render(world, camera);
  }

  /** How near (m toward the viewer, from the target) the last picture is at `x`, `y` (0-1, from the top left). Null where it's empty. */
  function pick(x, y) {
    if (!look || x < 0 || y < 0 || x >= 1 || y >= 1) return null;
    const { width, tall, half } = look;
    const hidden = [];
    world.traverse((object) => object.isLineSegments && object.visible && (hidden.push(object), (object.visible = false)));
    camera.setViewOffset(width, tall, x * width, y * tall, 1, 1);
    probe.value = 1;
    renderer.setRenderTarget(single);
    renderer.setClearColor(0xffffff);
    renderer.render(world, camera);
    const out = new Uint8Array(4);
    renderer.readRenderTargetPixels(single, 0, 0, 1, 1, out);
    renderer.setRenderTarget(null);
    renderer.setClearColor(0x040404);
    probe.value = 0;
    camera.clearViewOffset();
    for (const object of hidden) object.visible = true;
    const length = unpacked(out);
    if (length === null) return null;
    // Counted from the eye's point: what's off to the side is taken back off.
    const aside = Math.hypot((x - 0.5) * width, (y - 0.5) * tall) / look.scale;
    return half * 4 - Math.sqrt(Math.max(0, length ** 2 - aside ** 2));
  }

  return {
    draw,
    pick,
    /** Another mesh, later: its number, for a part's `shape`. */
    add: (shape) => meshes.push(meshOf(shape, probe)) - 1,
    end: () => (meshes.forEach(drop), single.dispose(), renderer.dispose(), renderer.forceContextLoss()),
  };
}
