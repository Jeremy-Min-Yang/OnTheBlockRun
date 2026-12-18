/* Runners: sprinters posed from joint positions every frame. Each one wears the runner.glb model (see model.js),
   whose bones are aimed along these joints; until it loads, or if it can't, they are built from smooth tubes.

   A pose is a set of joints in lane space (x across the lane from its centre, y up, z back from the start line):
   pelvis, chest (between the shoulders), head centre, and per side [left, right] the ankle, toe, wrist and fingertip.
   Knees and elbows are solved with two-bone IK each frame, so poses blend freely without stretching a limb.
   Fixed poses: stand, crouch (hands down), marks (rear knee down), set (hips up). Running is a procedural gait
   driven by distance covered, with speed from a standard sprint curve v(t) = vmax (1 - e^(-t/tau)). */

// segment lengths (m), measured from the bones of runner.glb: thigh, shin, upper arm, forearm, ankle to toe tip,
// wrist to fingertip, hips to the shoulder line, shoulder line to the head centre
const LEN = { th: 0.37, sh: 0.385, ua: 0.31, fa: 0.226, ft: 0.27, hand: 0.2, trunk: 0.545, neck: 0.214 };
const HIPW = 0.094, SHW = 0.147; // half the hip and shoulder widths

// [width, depth] radius profiles for each body part, see tubeGeo()
const PR = {
  thigh: (t) => [lerp(0.084, 0.056, t) + 0.006 * bump(t, 0.3, 0.25), lerp(0.09, 0.054, t) + 0.01 * bump(t, 0.35, 0.25)],
  shin: (t) => [lerp(0.05, 0.03, t) + 0.013 * bump(t, 0.25, 0.2), lerp(0.052, 0.03, t) + 0.018 * bump(t, 0.25, 0.18)],
  uarm: (t) => [lerp(0.05, 0.04, t) + 0.01 * bump(t, 0.42, 0.24), lerp(0.047, 0.037, t) + 0.012 * bump(t, 0.45, 0.22)],
  farm: (t) => [lerp(0.043, 0.029, t) + 0.008 * bump(t, 0.18, 0.2), lerp(0.039, 0.022, t)],
  torso: (t) => [0.15 - 0.02 * bump(t, 0.3, 0.2) + 0.075 * t * t, 0.1 + 0.02 * bump(t, 0.72, 0.25)],
  neck: () => [0.05, 0.052],
  hand: (t) => [lerp(0.03, 0.042, t), lerp(0.016, 0.011, t)],
  shorts: (t) => [lerp(0.092, 0.08, t), lerp(0.097, 0.082, t)],
  shoe: (t) => [lerp(0.04, 0.045, t) * (1 - 0.35 * t * t), lerp(0.05, 0.022, t)],
  hips: () => [0.15, 0.1],
};

/* ---------------- joint sets ---------------- */

const J1 = ['pel', 'chest', 'head'], J2 = ['ank', 'toe', 'wri', 'tip'];
function newJ() {
  const J = {};
  for (const k of J1) J[k] = V(0, 0, 0);
  for (const k of J2) J[k] = [V(0, 0, 0), V(0, 0, 0)];
  return J;
}
function copyJ(d, s) {
  for (const k of J1) d[k].copy(s[k]);
  for (const k of J2) for (let i = 0; i < 2; i++) d[k][i].copy(s[k][i]);
  return d;
}
const cloneJ = (s) => copyJ(newJ(), s);
function lerpJ(d, a, b, t) {
  for (const k of J1) d[k].lerpVectors(a[k], b[k], t);
  for (const k of J2) for (let i = 0; i < 2; i++) d[k][i].lerpVectors(a[k][i], b[k][i], t);
}
function shiftJ(J, x, y, z) {
  for (const k of J1) J[k].x += x, J[k].y += y, J[k].z += z;
  for (const k of J2) for (let i = 0; i < 2; i++) J[k][i].x += x, J[k][i].y += y, J[k][i].z += z;
}

/* ---------------- fixed poses (i = 0 left side at -x, 1 right side at +x) ---------------- */

function standPose(J, z) {
  J.pel.set(0, 0.84, z);
  J.chest.set(0, 1.385, z + 0.01);
  J.head.set(0, 1.6, z - 0.01);
  for (let i = 0; i < 2; i++) {
    const sx = i ? 1 : -1;
    J.ank[i].set(sx * 0.12, 0.075, z + 0.04);
    J.toe[i].set(sx * 0.13, 0.02, z - 0.15);
    J.wri[i].set(sx * 0.2, 0.84, z + 0.03);
    J.tip[i].set(sx * 0.21, 0.64, z + 0.01);
  }
}

// hands bridged just behind the start line: thumb and index finger along the line
function bridge(J) {
  for (let i = 0; i < 2; i++) {
    const sx = i ? 1 : -1;
    J.wri[i].set(sx * 0.2, 0.2, 0.1); // a hand length (0.2) up from the fingertips
    J.tip[i].set(sx * 0.27, 0.015, 0.09);
  }
}

// feet on the pedals of the block (see PEDALS in track.js): soles flat on the tilted faces
function feetInBlocks(J) {
  J.ank[0].set(-0.125, 0.2, 0.629);
  J.toe[0].set(-0.125, 0.035, 0.5);
  J.ank[1].set(0.125, 0.2, 0.949);
  J.toe[1].set(0.125, 0.035, 0.82);
}

// squatting in front of the blocks with the hands down, feet wide of the pedals,
// so that marksPose then backs each foot onto its pedal face from the front
function crouchPose(J) {
  J.pel.set(0, 0.5, 0.7);
  J.chest.set(0, 0.66, 0.31);
  J.head.set(0, 0.7, 0.13);
  for (let i = 0; i < 2; i++) {
    const sx = i ? 1 : -1;
    J.ank[i].set(sx * BLOCK_STRADDLE, 0.075, 0.45);
    J.toe[i].set(sx * (BLOCK_STRADDLE + 0.01), 0.02, 0.262); // foot at the model's flat-on-the-ground angle
  }
  bridge(J);
}

// "On your marks": feet in the blocks, rear knee on the track, shoulders over the hands
function marksPose(J, now = 0) {
  J.pel.set(0, 0.56, 0.52);
  J.chest.set(0, 0.7 + Math.sin(now / 700) * 0.004, 0);
  J.head.set(0, 0.6, -0.14);
  feetInBlocks(J);
  bridge(J);
}

// "Set": hips up just above the shoulders, front knee about 90°, rear about 130°, shoulders ahead of the hands
function setPose(J) {
  J.pel.set(0, 0.77, 0.46);
  J.chest.set(0, 0.7, -0.03);
  J.head.set(0, 0.62, -0.22);
  feetInBlocks(J);
  bridge(J);
}

// how far out each foot steps to clear the pedals (their outer edges are 0.19 m from the rail, a shoe is 0.15 m wide)
const BLOCK_STRADDLE = 0.29;

// walk from z0 to z1, straddling the blocks once over them (behind z 1.5)
function walkTo(z0, z1, dur) {
  const t0 = performance.now();
  return (J, now) => {
    const p = clamp((now - t0) / dur, 0, 1), k = Math.min(1, Math.sin(PI * p) * 3), z = lerp(z0, z1, smooth(p));
    standPose(J, z);
    const wide = smooth(clamp((1.9 - z) / 0.4, 0, 1));
    for (let i = 0; i < 2; i++) {
      const sx = i ? 1 : -1;
      J.ank[i].x += sx * (BLOCK_STRADDLE - 0.11) * wide;
      J.toe[i].x += sx * (BLOCK_STRADDLE - 0.125) * wide;
    }
    if (p >= 1) return;
    const ph = ((now - t0) / 1000) * 1.9 * 2 * PI;
    for (let i = 0; i < 2; i++) {
      const q = ph + i * PI, s = Math.sin(q), c = Math.cos(q);
      const lift = Math.max(0, s) * 0.08 * k;
      J.ank[i].y += lift;
      J.toe[i].y += lift * 0.5;
      J.ank[i].z -= c * 0.15 * k;
      J.toe[i].z -= c * 0.15 * k;
      J.wri[i].z += c * 0.07 * k;
      J.tip[i].z += c * 0.07 * k;
    }
    J.pel.y -= Math.abs(Math.sin(ph)) * 0.015 * k;
  };
}

/* ---------------- running gait ----------------
   Angles are measured from straight down, forward positive. One cycle (ph 0..1) is two steps; the right leg runs
   half a cycle behind the left. The thigh swings round c +- amp, the knee folds during the recovery swing, the arms
   swing against the legs, and the whole pose is dropped until the lowest foot touches the track. */

const _k = V(0, 0, 0), _dA = V(0, 0, 0);
const dirA = (a, L) => _dA.set(0, -Math.cos(a) * L, -Math.sin(a) * L);

function gaitPose(J, ph, lean, v) {
  const k9 = Math.min(1, v / 9), slow = Math.min(1, 0.15 + v / 3);
  const c = 0.1 + 0.22 * k9, amp = (0.62 + 0.2 * k9) * slow, aamp = (0.5 + 0.45 * Math.min(1, v / 7)) * slow;
  const kpk = (0.6 + 1.4 * Math.min(1, v / 7)) * slow;
  J.pel.set(0, 0, 0);
  J.chest.set(0, Math.cos(lean) * LEN.trunk, -Math.sin(lean) * LEN.trunk);
  const hl = lean * 0.6;
  J.head.set(0, J.chest.y + Math.cos(hl) * LEN.neck, J.chest.z - Math.sin(hl) * LEN.neck);
  for (let i = 0; i < 2; i++) {
    const sx = i ? 1 : -1, p = ph + i * 0.5, s = Math.sin(2 * PI * p);
    const q = (((p - 0.6) % 1) + 1) % 1; // 0 at toe-off, about .72 at touch-down
    const thA = c + amp * s;
    // knee folds through the recovery swing and stays bent as the thigh comes up, then opens for touch-down
    const knee = q < 0.74
      ? 0.28 + kpk * Math.pow(Math.max(0, Math.sin((PI * q) / 0.74)), 0.7)
      : 0.28 + 0.22 * slow * Math.sin((PI * (q - 0.74)) / 0.26);
    const shA = thA - knee;
    const plant = 0.12 + 0.6 * Math.max(bump(q, 0.03, 0.08), bump(q, 1.03, 0.08));
    _k.set(sx * HIPW, -0.02, 0).add(dirA(thA, LEN.th));
    J.ank[i].copy(_k).add(dirA(shA, LEN.sh));
    J.toe[i].copy(J.ank[i]).add(dirA(shA + PI / 2 - plant, LEN.ft));
    // arm on the same side swings against the leg
    const aA = -lean * 0.85 + 0.12 - aamp * s, el = 1.45 - 0.35 * s;
    _k.set(sx * SHW, -0.035, 0).add(J.chest).add(dirA(aA, LEN.ua));
    J.wri[i].copy(_k).add(dirA(aA + el, LEN.fa));
    J.wri[i].x = sx * (0.16 - 0.04 * Math.max(0, -s));
    J.tip[i].copy(J.wri[i]).add(dirA(aA + el + 0.15, LEN.hand));
  }
  let m = Infinity;
  for (let i = 0; i < 2; i++) m = Math.min(m, J.ank[i].y - 0.075, J.toe[i].y - 0.02);
  shiftJ(J, 0, -m, 0);
}

/* ---------------- building a runner ---------------- */

const KITS = [['#e3262b', '#141414'], ['#ffd400', '#0c4d2a'], ['#1e5fd2', '#f4f4f4'], ['#141414', '#141414'],
  ['#f4f4f4', '#c8102e'], ['#1fae4b', '#ffd400'], ['#ff7a1a', '#1b1d20'], ['#0c2f55', '#0c2f55']]; // [singlet, shorts]
const SKINS = ['#e9b98f', '#c68642', '#8d5524', '#d9a066', '#f1c9a5', '#a86b3c', '#6f4325', '#4a2c1a'];
const SHOES = ['#f2f2f2', '#ff3d8b', '#33d17a', '#ffd400', '#00b3e6', '#ff7a1a'];
const HAIRS = ['#15110e', '#2b1d14', '#0b0b0b', '#4a3222', '#1d1a17'];

const hairGeo = new THREE.SphereGeometry(1, 24, 12, 0, PI * 2, 0, PI * 0.52);

// kit: {skin, top, shorts, shoe, hair}. o.hi = smoother tubes; o.noHands / o.noHead for your own body.
function makeRunner(lane, kit, o = {}) {
  const g = new THREE.Group();
  g.position.x = laneX(lane);
  scene.add(g);
  const skin = skinMat(kit.skin), top = mat(kit.top, { roughness: 0.55 }), shorts = mat(kit.shorts, { roughness: 0.5 });
  const shoe = mat(kit.shoe, { roughness: 0.45 });
  const Q = o.hi ? { seg: 32, len: 14, cap: 8 } : { seg: 14, len: 7, cap: 4 };
  const T = (prof, m, H, x = {}) => {
    const me = new THREE.Mesh(tubeGeo(H, prof, Object.assign({}, Q, x)), m);
    g.add(me);
    return { me, H };
  };
  const r = { lane, g, kit, J: newJ(), tr: null, target: null, run: null, knee: [V(0, 0, 0), V(0, 0, 0)], elbow: [V(0, 0, 0), V(0, 0, 0)] };
  r.torso = T(PR.torso, top, 0.5, { capK: 0.45, sq: 2.4, seg: Q.seg + 6 });
  r.hips = T(PR.hips, shorts, 0.16, { capK: 0.5 });
  r.neck = T(PR.neck, skin, 0.12);
  r.legs = [0, 1].map(() => ({
    th: T(PR.thigh, skin, LEN.th), sh: T(PR.shin, skin, LEN.sh), sl: T(PR.shorts, shorts, 0.17, { capK: 0.4 }),
    shoe: T(PR.shoe, shoe, 0.25, { capK: 0.8 }),
  }));
  r.arms = [0, 1].map(() => {
    const delt = new THREE.Mesh(hiSph, skin);
    delt.scale.set(0.058, 0.064, 0.062);
    g.add(delt);
    return { ua: T(PR.uarm, skin, LEN.ua), fa: T(PR.farm, skin, LEN.fa), hand: o.noHands ? null : T(PR.hand, skin, LEN.hand), delt };
  });

  // head: skull, hair, nose, ears. Group origin at the head centre, +y up the neck, face toward -z
  const h = new THREE.Group();
  g.add(h);
  {
    const sk = new THREE.Mesh(hiSph, skin);
    sk.scale.set(0.088, 0.112, 0.1);
    h.add(sk);
    const hr = new THREE.Mesh(hairGeo, mat(kit.hair, { roughness: 0.85 }));
    hr.scale.set(0.094, 0.112, 0.106);
    hr.position.set(0, 0.012, 0.006);
    h.add(hr);
    const nose = new THREE.Mesh(sphGeo, skin);
    nose.scale.set(0.013, 0.021, 0.015);
    nose.position.set(0, -0.02, -0.098);
    h.add(nose);
    for (const s of [-1, 1]) {
      const ear = new THREE.Mesh(sphGeo, skin);
      ear.scale.set(0.012, 0.024, 0.017);
      ear.position.set(s * 0.087, -0.005, 0.005);
      h.add(ear);
    }
  }
  r.head = h;
  if (o.noHead) {
    h.visible = false;
    r.neck.me.visible = false;
  }
  r.shadow = makeShadow(g);
  r.hshadow = [makeShadow(g), makeShadow(g)]; // contact shadows under the hands on the track
  return r;
}

/* ---------------- solving and posing ---------------- */

const KNEE_POLE = [V(-0.12, -0.1, -1).normalize(), V(0.12, -0.1, -1).normalize()];
const ELB_POLE = [V(-0.45, -0.25, 1).normalize(), V(0.45, -0.25, 1).normalize()];
const _iu = V(0, 0, 0), _ipv = V(0, 0, 0), _ic = V(0, 0, 0);

// two-bone IK: joint B between root A and end C, bent toward `pole`. Pulls C in if out of reach; returns the pull.
function ik(A, C, l1, l2, pole, B) {
  _iu.subVectors(C, A);
  const L = _iu.length() || 1e-4;
  _iu.multiplyScalar(1 / L);
  const Lc = clamp(L, Math.abs(l1 - l2) + 1e-3, l1 + l2 - 1e-3);
  _ic.set(0, 0, 0);
  if (Lc !== L) {
    _ic.copy(C);
    C.copy(A).addScaledVector(_iu, Lc);
    _ic.subVectors(C, _ic);
  }
  const a = (l1 * l1 - l2 * l2 + Lc * Lc) / (2 * Lc), h = Math.sqrt(Math.max(0, l1 * l1 - a * a));
  _ipv.copy(pole).addScaledVector(_iu, -pole.dot(_iu));
  if (_ipv.lengthSq() < 1e-8) _ipv.set(0, 1, 0);
  _ipv.normalize();
  B.copy(A).addScaledVector(_iu, a).addScaledVector(_ipv, h);
  return _ic;
}

// orient a group: position P, local +y along `up`, local x as close to world x as possible
const _gm = new THREE.Matrix4(), _gx = V(0, 0, 0), _gz = V(0, 0, 0);
function aimY(obj, P, up) {
  _gx.set(1, 0, 0).addScaledVector(up, -up.x).normalize();
  _gz.crossVectors(_gx, up);
  _gm.makeBasis(_gx, up, _gz);
  obj.quaternion.setFromRotationMatrix(_gm);
  obj.position.copy(P);
}

const _up = V(0, 0, 0), _nd = V(0, 0, 0), _pa = V(0, 0, 0), _pb = V(0, 0, 0), _hip = V(0, 0, 0), _sh = V(0, 0, 0), _fv = V(0, 0, 0);
const ZA = V(0, 0, 1);
function solveAndPose(r) {
  const J = r.J;
  // the torso is rigid: keep the chest LEN.trunk from the pelvis (the head moves with it)
  _up.subVectors(J.chest, J.pel).normalize();
  _pa.copy(J.chest);
  J.chest.copy(J.pel).addScaledVector(_up, LEN.trunk);
  J.head.add(_pa.subVectors(J.chest, _pa));
  orient(r.hips.me, _pa.copy(J.pel).addScaledVector(_up, -0.06), _pb.copy(J.pel).addScaledVector(_up, 0.1), XA, r.hips.H);
  orient(r.torso.me, _pa.copy(J.pel).addScaledVector(_up, -0.02), _pb.copy(J.chest).addScaledVector(_up, 0.03), XA, r.torso.H);
  _nd.subVectors(J.head, J.chest).normalize();
  orient(r.neck.me, _pa.copy(J.chest).addScaledVector(_up, -0.04), _pb.copy(J.chest).addScaledVector(_nd, 0.1), XA, r.neck.H);
  aimY(r.head, J.head, _nd);

  for (let i = 0; i < 2; i++) {
    const sx = i ? 1 : -1, L = r.legs[i], A = r.arms[i];
    _hip.copy(J.pel).addScaledVector(_up, -0.02);
    _hip.x += sx * HIPW;
    J.toe[i].add(ik(_hip, J.ank[i], LEN.th, LEN.sh, KNEE_POLE[i], r.knee[i]));
    orient(L.th.me, _hip, r.knee[i], XA, L.th.H);
    orient(L.sh.me, r.knee[i], J.ank[i], XA, L.sh.H);
    orient(L.sl.me, _pa.copy(_hip).addScaledVector(_up, 0.03), _pb.lerpVectors(_hip, r.knee[i], 0.36), XA, L.sl.H);
    // shoe from the heel (below and behind the ankle) to the toe
    _fv.subVectors(J.toe[i], J.ank[i]).normalize();
    _pa.subVectors(J.ank[i], r.knee[i]).normalize().multiplyScalar(0.045).add(J.ank[i]).addScaledVector(_fv, -0.06);
    orient(L.shoe.me, _pa, J.toe[i], XA, L.shoe.H);

    _sh.copy(J.chest).addScaledVector(_up, -0.035);
    _sh.x += sx * SHW;
    J.tip[i].add(ik(_sh, J.wri[i], LEN.ua, LEN.fa, ELB_POLE[i], r.elbow[i]));
    orient(A.ua.me, _sh, r.elbow[i], XA, A.ua.H);
    orient(A.fa.me, r.elbow[i], J.wri[i], XA, A.fa.H);
    if (A.hand) orient(A.hand.me, J.wri[i], J.tip[i], ZA, A.hand.H);
    A.delt.position.copy(_sh);
  }

  // blob shadow under the body, stretched along the lane
  r.shadow.position.set(J.pel.x, 0.003, (J.pel.z + J.chest.z) / 2 + 0.05);
  const spread = Math.abs(J.ank[0].z - J.ank[1].z);
  r.shadow.scale.set(0.75, 1, 0.8 + spread + Math.abs(J.chest.z - J.pel.z) * 0.8);
  for (let i = 0; i < 2; i++) {
    const hs = r.hshadow[i], w = J.wri[i], k = clamp(1 - w.y / 0.4, 0, 1);
    hs.visible = k > 0;
    hs.position.set((w.x + J.tip[i].x) / 2, 0.004, (w.z + J.tip[i].z) / 2 + 0.01);
    hs.scale.set(0.22 * k + 0.05, 1, 0.16 * k + 0.04);
  }
  if (r.mdl) poseModel(r);
  if (r.onPose) r.onPose(r);
}

/* ---------------- animation ---------------- */

const TJ = newJ(), GJ = newJ();

// blend from the current pose to target fn(J, now) over dur ms (0 = jump there)
function goPose(r, fn, dur) {
  r.run = null;
  r.target = fn;
  r.tr = dur ? { from: cloneJ(r.J), t0: performance.now(), dur } : null;
}

// leave the blocks now. o can override vmax / tau (s) / cap (top speed limit, for a false start)
function startRun(r, o = {}) {
  r.run = Object.assign({
    t0: performance.now(), d: 0, v: 0, ph: 0.45, lean: 0.8, vmax: 11.7, tau: 1.25, cap: Infinity,
    stop: false, fin: null, z0: r.J.pel.z, from: cloneJ(r.J),
  }, o);
  r.tr = null;
}

function runStep(r, now, dt) {
  const R = r.run, t = (now - R.t0) / 1000;
  if (R.stop || R.d >= 100) R.v = Math.max(0, R.v - (R.stop ? 7 : 3.2) * dt);
  else R.v = Math.min(R.cap, R.vmax * (1 - Math.exp(-t / R.tau)));
  R.d += R.v * dt;
  if (R.fin === null && R.d >= 100) R.fin = t - (R.d - 100) / Math.max(R.v, 1);
  const ph0 = R.ph;
  R.ph += (R.v / (2 * (0.55 + 0.165 * R.v))) * dt;
  // a foot lands at phase .3 (left) and .8 (right)
  for (const p of [0.3, 0.8]) if (Math.floor(R.ph - p) !== Math.floor(ph0 - p)) footstep(r, R.v);
  const leanT = R.stop || R.d > 100 ? 0.04 : 0.1 + 0.68 * Math.exp(-R.d / 8);
  R.lean += (leanT - R.lean) * Math.min(1, dt * 6);
  gaitPose(GJ, R.ph, R.lean, R.v);
  shiftJ(GJ, 0, 0, R.z0 - R.d);
  const u = clamp(t / 0.32, 0, 1);
  if (u < 1) lerpJ(r.J, R.from, GJ, smooth(u));
  else copyJ(r.J, GJ);
}

// A foot may not go behind the face of its pedal (PEDALS in track.js; left foot front pedal, right foot rear).
// The toe, ankle, heel and three points along the sole each keep a clearance in front of the face plane: the shoe's thickness there, a little under
// what the marks / set poses have, so feet already resting on the faces are never moved. If one would be behind,
// the whole foot is pushed out along the face normal. Only points level with the pedal count, so a foot well behind
// or beside the blocks is left alone.
const PED_CA = Math.cos(PEDAL_ANGLE), PED_SA = Math.sin(PEDAL_ANGLE);
const PED_CLEAR = [0.024, 0.074, 0.05, 0.044, 0.037, 0.031]; // toe, ankle, heel, sole 1/4, 1/2, 3/4 from heel to toe
const _hl = V(0, 0, 0), _sd = V(0, 0, 0), _fd = V(0, 0, 0), _s1 = V(0, 0, 0), _s2 = V(0, 0, 0), _s3 = V(0, 0, 0);
// With the model on, its real shoe is used instead (modelSole in model.js): every sole point keeps 3 mm.
// Run after solveAndPose (it needs the knees). Returns true if a foot moved.
function keepOffPedals(r) {
  const J = r.J, knees = r.knee;
  let moved = false;
  for (let i = 0; i < 2; i++) {
    const P = PEDALS[i];
    const z0 = (0.012 * PED_CA - P.c) / PED_SA, a0 = 0.012 * PED_SA + z0 * PED_CA; // face bottom edge, along the face
    let need = 0;
    const test = (p, clear) => {
      if (Math.abs(p.x - P.x) > 0.115) return;
      const al = p.y * PED_SA + p.z * PED_CA, d = p.y * PED_CA - p.z * PED_SA - P.c;
      if (al < a0 - 0.06 || al > a0 + PEDAL_LEN + 0.06 || d < -0.12) return;
      need = Math.max(need, clear - d);
    };
    if (r.mdl) modelSole(r, i, (p) => test(p, 0.003));
    else {
      _sd.subVectors(J.ank[i], knees[i]).normalize(); // along the shin
      _fd.subVectors(J.toe[i], J.ank[i]).normalize();
      _hl.copy(J.ank[i]).addScaledVector(_sd, 0.045).addScaledVector(_fd, -0.06); // heel, as solveAndPose builds the shoe
      _s1.lerpVectors(_hl, J.toe[i], 0.25);
      _s2.lerpVectors(_hl, J.toe[i], 0.5);
      _s3.lerpVectors(_hl, J.toe[i], 0.75);
      [J.toe[i], J.ank[i], _hl, _s1, _s2, _s3].forEach((p, k) => test(p, PED_CLEAR[k]));
    }
    if (need > 0) {
      for (const p of [J.ank[i], J.toe[i]]) {
        p.y += need * PED_CA;
        p.z -= need * PED_SA;
      }
      moved = true;
    }
  }
  return moved;
}

function updateRunner(r, now, dt) {
  if (r.run) runStep(r, now, dt);
  else if (r.target) {
    r.target(TJ, now);
    if (r.tr) {
      const p = clamp((now - r.tr.t0) / r.tr.dur, 0, 1);
      lerpJ(r.J, r.tr.from, TJ, ease(p));
      if (p >= 1) r.tr = null;
    } else copyJ(r.J, TJ);
  }
  solveAndPose(r);
  if (keepOffPedals(r)) solveAndPose(r);
}

/* ---------------- the seven rivals ---------------- */

const STAND_Z = 2.1; // where everyone waits, between the blocks and the lane number boxes
const opps = [];
for (let l = 1; l <= 8; l++) {
  if (l === ME) continue;
  const [top, shorts] = KITS[l - 1];
  const o = makeRunner(l, { skin: pick(SKINS), top, shorts, shoe: pick(SHOES), hair: pick(HAIRS) });
  o.rt = 0;
  opps.push(o);
}

function oppReset() {
  for (const o of opps) {
    o.rt = 0;
    goPose(o, (J) => standPose(J, STAND_Z), 0);
    updateRunner(o, performance.now(), 0);
  }
}
oppReset();
