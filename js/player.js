/* Player: your own body (a runner with detailed hands and no head), and the camera at your eyes.
   The camera follows your head every frame, so walking up, kneeling into the blocks, rising on "Set"
   and driving out all move the view the way your head moves. */

/* ---------------- detailed hands (you see them up close on the start line) ---------------- */

const myKit = { skin: '#c08560', top: '#1b1d20', shorts: '#1b1d20', shoe: '#f2c94c', hair: '#15110e' };
const handSkin = skinMat(myKit.skin);
const nailM = new THREE.MeshPhysicalMaterial({ color: lin('#e0b2a2'), roughness: 0.22, clearcoat: 0.9 });

// one finger bone of length L and radius r, pointing along +z
function phalanx(L, r, tip) {
  return tubeGeo(
    L,
    (t) => [r * (1 - 0.1 * t) * (1 + 0.12 * bump(t, 0, 0.18)), r * 0.86 * (1 - 0.12 * t) * (1 + 0.1 * bump(t, 0, 0.18))],
    { seg: 20, len: 8, cap: 8, capK: tip ? 1 : 0.6 }
  ).rotateX(PI / 2);
}

// hand space: +z along the fingers, +y back of the hand, thumb on +x*side
function makeHand(side) {
  const hand = new THREE.Group();
  hand.add(new THREE.Mesh(
    tubeGeo(0.094, (t) => [lerp(0.033, 0.046, ease(t)), lerp(0.018, 0.0145, t)], { seg: 40, len: 18, cap: 9, capK: 0.55, sq: 3.2 })
      .rotateX(PI / 2),
    handSkin
  ));
  const th = new THREE.Mesh(hiSph, handSkin); // thumb pad
  th.scale.set(0.017, 0.013, 0.032);
  th.position.set(0.024 * side, -0.007, 0.035);
  hand.add(th);

  const fingers = [];
  const xs = [0.031, 0.0105, -0.0105, -0.031];
  const rs = [0.0094, 0.0098, 0.0091, 0.0081];
  const ls = [[0.042, 0.026, 0.021], [0.047, 0.029, 0.023], [0.044, 0.027, 0.022], [0.034, 0.021, 0.018]];
  for (let f = 0; f < 4; f++) {
    const kn = new THREE.Mesh(hiSph, handSkin); // knuckle
    kn.scale.set(rs[f] * 1.05, rs[f] * 0.8, rs[f] * 1.1);
    kn.position.set(xs[f] * side, 0.006, 0.088);
    hand.add(kn);
    let p = new THREE.Group();
    p.position.set(xs[f] * side, 0, 0.088);
    p.rotation.y = xs[f] * side * 3;
    hand.add(p);
    const js = [];
    for (let k = 0; k < 3; k++) {
      const j = new THREE.Group();
      if (k) j.position.z = ls[f][k - 1];
      p.add(j);
      const r = rs[f] * (1 - k * 0.09);
      j.add(new THREE.Mesh(phalanx(ls[f][k] + r * 0.4, r, k === 2), handSkin));
      if (k === 2) {
        const n = new THREE.Mesh(hiSph, nailM);
        n.scale.set(r * 0.72, r * 0.22, ls[f][k] * 0.36);
        n.position.set(0, r * 0.72, ls[f][k] * 0.55);
        j.add(n);
      }
      js.push(j);
      p = j;
    }
    fingers.push(js);
  }

  const tb = new THREE.Group();
  tb.position.set(0.032 * side, -0.008, 0.02);
  tb.rotation.set(0.2, 0.45 * side, 0);
  hand.add(tb);
  const tjs = [], tl = [0.038, 0.03];
  let p = tb;
  for (let k = 0; k < 2; k++) {
    const j = new THREE.Group();
    if (k) j.position.z = tl[0];
    p.add(j);
    const r = 0.012 * (1 - k * 0.1);
    j.add(new THREE.Mesh(phalanx(tl[k] + r * 0.4, r, k === 1), handSkin));
    if (k === 1) {
      const n = new THREE.Mesh(hiSph, nailM);
      n.scale.set(r * 0.7, r * 0.22, tl[k] * 0.38);
      n.position.set(0, r * 0.72, tl[k] * 0.55);
      j.add(n);
    }
    tjs.push(j);
    p = j;
  }
  return { hand, fingers, thumb: tjs };
}

/* ---------------- your body ---------------- */

const me = makeRunner(ME, myKit, { hi: true, noHands: true, noHead: true });
me.hands = [makeHand(-1), makeHand(1)]; // [left, right]
for (const h of me.hands) me.g.add(h.hand);

// Hands: on the track they bridge (back of the hand toward the line, fingers out, thumb in);
// off the ground they turn palms-in like a sprinter's arm swing.
const _hf = V(0, 0, 0), _hb = V(0, 0, 0), _hbs = V(0, 0.3, -1).normalize(), _hx = V(0, 0, 0), _hm = new THREE.Matrix4();
me.onPose = (r) => {
  for (let i = 0; i < 2; i++) {
    const sx = i ? 1 : -1, H = r.hands[i], w = r.mdl ? r.mdl.wri[i] : r.J.wri[i]; // on the model's wrist once it has loaded
    _hf.subVectors(r.J.tip[i], w).normalize();
    const br = clamp(1 - (w.y - 0.2) / 0.3, 0, 1);
    _hb.set(sx, 0, 0).lerp(_hbs, br);
    _hb.addScaledVector(_hf, -_hb.dot(_hf)).normalize();
    _hx.crossVectors(_hb, _hf);
    _hm.makeBasis(_hx, _hb, _hf);
    H.hand.quaternion.setFromRotationMatrix(_hm);
    // this hand reaches 0.17 m, the model's 0.2: in the bridge slide it down onto the track
    H.hand.position.copy(w).addScaledVector(_hf, Math.max(0, w.distanceTo(r.J.tip[i]) - 0.17) * br);
    const curl = lerp(0.35, 0.12, br);
    for (const js of H.fingers) {
      js[0].rotation.x = curl * 0.5;
      js[1].rotation.x = curl * 1.1;
      js[2].rotation.x = curl * 0.6;
    }
    H.thumb[0].rotation.x = curl * 0.3;
    H.thumb[1].rotation.x = curl * 0.5;
  }
};

function meReset() {
  goPose(me, (J) => standPose(J, STAND_Z), 0);
  updateRunner(me, performance.now(), 0);
  camSnap = true;
}

/* ---------------- camera at your eyes ----------------
   Face direction comes from the neck (chest -> head): in the set position your head points down the track and
   you look at the line between your hands. Height and pitch are smoothed a little so the running bob stays gentle. */

const look = { x: 0, y: 0, tx: 0, ty: 0 }; // mouse look, smoothed toward tx/ty
let camSnap = true, camY = 0, camPitch = 0;
const _eye = V(0, 0, 0), _cn = V(0, 0, 0), _cf = V(0, 0, 0);

function updateCamera(dt, still) {
  const J = me.J;
  _cn.subVectors(J.head, J.chest).normalize();
  _cf.set(0, _cn.z, -_cn.y); // face direction, square to the neck
  _eye.copy(J.head).addScaledVector(_cf, 0.085).addScaledVector(_cn, 0.03);
  _eye.x += me.g.position.x;
  let pitch = Math.atan2(_cf.y, -_cf.z);
  // head tipped down past vertical (in the blocks): the eyes look a little ahead, at the line and the track
  pitch += clamp((-pitch - 1.1) / 0.8, 0, 1) * 0.3;
  if (camSnap) {
    camY = _eye.y;
    camPitch = pitch;
    camSnap = false;
  }
  const k = Math.min(1, dt * 14);
  camY += (_eye.y - camY) * k;
  camPitch += (pitch - camPitch) * Math.min(1, dt * 10);
  camera.position.set(_eye.x, camY, _eye.z);
  camera.rotation.set(camPitch - look.y * 0.13 * still, -look.x * 0.3 * still, 0);
  camera.updateMatrixWorld();
}
