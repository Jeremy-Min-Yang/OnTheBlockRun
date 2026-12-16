/* Core: small math helpers, the renderer / scene / camera, and geometry helpers shared by every file.
   All js/ files are classic scripts that share one global scope, loaded in order from index.html. */

const $ = (s) => document.querySelector(s);
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const lerp = (a, b, t) => a + (b - a) * t;
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2); // cubic ease-in-out
const smooth = (t) => t * t * (3 - 2 * t);
const rand = (a, b) => a + Math.random() * (b - a);
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const PI = Math.PI;

// standard normal random number (Box-Muller)
function gauss() {
  let u = 0, v = 0;
  while (!u) u = Math.random();
  while (!v) v = Math.random();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

if (!window.THREE) {
  $('#panel').innerHTML =
    '<h1>On the blocks</h1><p class="lede">The 3D engine could not load. Check your connection and reload.</p>';
  throw new Error('three missing');
}

/* ---------------- renderer, scene, camera ---------------- */

const canvas = $('#c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 1.75));
renderer.outputEncoding = THREE.sRGBEncoding;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.2;

const scene = new THREE.Scene();

// night air: fog and background colour
const AIR = { col: new THREE.Color(0x0a1222), near: 140, far: 520 };
scene.background = AIR.col.clone();
scene.fog = new THREE.Fog(AIR.col.getHex(), AIR.near, AIR.far);

const camera = new THREE.PerspectiveCamera(75, 1, 0.03, 900);
camera.rotation.order = 'YXZ';

function resize() {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  // portrait screens: widen the vertical FOV so the horizontal view stays about the same
  camera.fov = camera.aspect < 1
    ? Math.min(100, (2 * Math.atan(Math.tan((50 * PI) / 180) / camera.aspect) * 180) / PI)
    : 75;
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
resize();

/* ---------------- materials, textures, primitives ---------------- */

const lin = (c) => new THREE.Color(c).convertSRGBToLinear();
const mat = (c, o = {}) =>
  new THREE.MeshStandardMaterial(Object.assign({ color: lin(c), roughness: 0.7, metalness: 0 }, o));
// skin with a light sheen of sweat
const skinMat = (c) =>
  new THREE.MeshPhysicalMaterial({ color: lin(c), roughness: 0.5, clearcoat: 0.18, clearcoatRoughness: 0.45 });

function box(w, h, d, m, x, y, z, parent = scene) {
  const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
  b.position.set(x, y, z);
  parent.add(b);
  return b;
}

// texture drawn with a 2D canvas: draw(ctx, w, h)
function canvasTex(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.encoding = THREE.sRGBEncoding;
  t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  return t;
}

const sphGeo = new THREE.SphereGeometry(1, 24, 18);
const hiSph = new THREE.SphereGeometry(1, 40, 30);
const railGeo = new THREE.CylinderGeometry(1, 1, 1, 16);

// cylinder of radius r from point a to point b ([x,y,z] arrays)
function bar(a, b, r, m, parent) {
  const A = V(...a), B = V(...b);
  const me = new THREE.Mesh(railGeo, m);
  me.position.copy(A).add(B).multiplyScalar(0.5);
  me.scale.set(r, A.distanceTo(B), r);
  me.quaternion.setFromUnitVectors(V(0, 1, 0), B.clone().sub(A).normalize());
  parent.add(me);
  return me;
}

/* ---------------- smooth anatomical tubes ----------------
   tubeGeo builds a tube of height H along +y. prof(t) gives the [width, depth] radii at t in 0..1,
   both ends get rounded caps. sq > 2 squares off the cross-section (superellipse). */
const bump = (t, c, w) => Math.exp(-(((t - c) / w) ** 2));

function tubeGeo(H, prof, { seg = 24, len = 16, cap = 8, capK = 1, sq = 2 } = {}) {
  const rings = [];
  const [bx, bz] = prof(0), [tx, tz] = prof(1);
  const b0 = Math.min(bx, bz) * capK, t0 = Math.min(tx, tz) * capK;

  // each ring: [y, radiusX, radiusZ]
  for (let k = 1; k < cap; k++) {
    const a = -PI / 2 + (PI / 2) * k / cap;
    rings.push([Math.sin(a) * b0, bx * Math.cos(a), bz * Math.cos(a)]);
  }
  for (let j = 0; j <= len; j++) {
    const t = j / len, [rx, rz] = prof(t);
    rings.push([t * H, rx, rz]);
  }
  for (let k = 1; k < cap; k++) {
    const a = (PI / 2) * k / cap;
    rings.push([H + Math.sin(a) * t0, tx * Math.cos(a), tz * Math.cos(a)]);
  }

  const pos = [0, -b0, 0], idx = [], e = 2 / sq;
  for (const [y, rx, rz] of rings) {
    for (let i = 0; i < seg; i++) {
      const th = (2 * PI * i) / seg, c = Math.cos(th), sn = Math.sin(th);
      pos.push(rx * Math.sign(c) * Math.abs(c) ** e, y, rz * Math.sign(sn) * Math.abs(sn) ** e);
    }
  }
  const R = rings.length, top = 1 + R * seg;
  pos.push(0, H + t0, 0);

  const B = (r) => 1 + r * seg; // first vertex index of ring r
  for (let i = 0; i < seg; i++) {
    const n = (i + 1) % seg;
    idx.push(0, B(0) + i, B(0) + n);
    for (let r = 0; r < R - 1; r++) {
      const a = B(r) + i, b = B(r) + n, c = B(r + 1) + n, d = B(r + 1) + i;
      idx.push(a, c, b, a, d, c);
    }
    idx.push(B(R - 1) + i, top, B(R - 1) + n);
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// Point a tube mesh (built with height `nominal`) from A to B, with its local x turned toward `side`.
const _om = new THREE.Matrix4(), _ox = V(0, 0, 0), _oy = V(0, 0, 0), _oz = V(0, 0, 0);
function orient(mesh, A, B, side, nominal) {
  _oy.subVectors(B, A);
  const L = _oy.length() || 1e-4;
  _oy.multiplyScalar(1 / L);
  _ox.copy(side).addScaledVector(_oy, -side.dot(_oy));
  if (_ox.lengthSq() < 1e-6) _ox.set(0, 0, 1).addScaledVector(_oy, -_oy.z);
  _ox.normalize();
  _oz.crossVectors(_ox, _oy);
  _om.makeBasis(_ox, _oy, _oz);
  mesh.quaternion.setFromRotationMatrix(_om);
  mesh.position.copy(A);
  mesh.scale.set(1, L / nominal, 1);
}
const XA = V(1, 0, 0);
