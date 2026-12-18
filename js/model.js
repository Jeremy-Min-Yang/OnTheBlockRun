/* The runner model: runner.glb, a low-poly rigged sprinter exported from Blender (deform bones only, no animation).

   Every frame each bone is aimed along the joints runners.js solves (pelvis, chest, head, hips, knees, ankles, toes,
   shoulders, elbows, wrists, fingertips), so the fixed poses and the running gait all drive it. The skeleton sizes
   in runners.js (LEN, HIPW, SHW) are this model's own, so its limbs land on those joints.

   Model space: the file's axes, +y up, the runner facing +z, its left side at +x. The model sits in the runner's
   group turned half a turn, so lane space (facing -z, left at -x) maps to model space as (x, y, z) -> (-x, y, -z).

   A bone's +y runs along it. For each limb segment the rotation takes its rest direction and its hinge axis (the
   knee or elbow axis) to the posed ones, so knees and elbows bend the right way and nothing twists.
   Until the file loads, or if it can't, the runners keep their built-in tube bodies. */

let RM = null; // the loaded model: { scene, rest, ... }

const SIDE = ['L', 'R']; // runners.js side 0 (left, lane -x) is the model's .L side
const _ma = Array.from({ length: 12 }, () => V(0, 0, 0));
const _mq = Array.from({ length: 8 }, () => new THREE.Quaternion());
const _mm = new THREE.Matrix4(), _mbx = V(0, 0, 0), _mbz = V(0, 0, 0);

// lane space <-> model space (the same flip both ways)
const toA = (p, out) => out.set(-p.x, p.y, -p.z);

// rotation of the frame whose +y is d and whose +x is n made square to d
function frameQ(d, n, out) {
  _mbx.copy(n).addScaledVector(d, -n.dot(d)).normalize();
  _mbz.crossVectors(_mbx, d);
  _mm.makeBasis(_mbx, d, _mbz);
  return out.setFromRotationMatrix(_mm);
}

// colours each runner's kit takes over, by material name in the file
const KIT_MATS = { 'skin.002': 'skin', 'shirt green.002': 'top', 'short.002': 'shorts', 'hairs.002': 'hair', 'shoes green.002': 'shoe' };

function loadRunnerModel() {
  if (!THREE.GLTFLoader || !THREE.SkeletonUtils) return;
  new THREE.GLTFLoader().load('runner.glb', (g) => {
    // drop the armature's small turn in the file and bind the skin again at the true rest pose
    const arm = g.scene.getObjectByName('runner-rigged');
    if (!arm) return;
    arm.position.set(0, 0, 0);
    arm.quaternion.identity();
    g.scene.updateMatrixWorld(true);
    const meshes = [];
    g.scene.traverse((o) => {
      if (o.isSkinnedMesh) meshes.push(o);
    });
    if (!meshes.length) return;
    for (const m of meshes) m.bind(m.skeleton);

    // rest position, rotation and direction of every bone, in model space
    const rest = {};
    arm.traverse((o) => {
      if (!o.isBone) return;
      const q = o.getWorldQuaternion(new THREE.Quaternion());
      rest[o.name] = { p: new THREE.Vector3().setFromMatrixPosition(o.matrixWorld), q, d: V(0, 1, 0).applyQuaternion(q) };
    });
    const R = { scene: g.scene, rest, leg: [], arm: [], sole: [[], []] };
    // the joints runners.js uses, at rest: pelvis between the hips (0.02 above them), chest between the shoulders
    // (0.035 above them), head centre
    R.restPel = V(0, rest['DEF-thighL'].p.y + 0.02, rest['DEF-thighL'].p.z);
    R.restChest = V(0, rest['DEF-upper_armL'].p.y + 0.035, rest['DEF-upper_armL'].p.z);
    R.restHead = rest['DEF-spine006'].p.clone().add(V(0, 0.097, -0.011));
    R.qT0 = frameQ(R.restChest.clone().sub(R.restPel).normalize(), XA, new THREE.Quaternion());
    R.n0Neck = R.restHead.clone().sub(rest['DEF-spine004'].p).normalize();
    for (const S of SIDE) {
      // knee hinge axis at rest: the model's +x (the legs are straight); elbow axis: across the arm and forward
      R.leg.push({
        th: frameQ(rest['DEF-thigh' + S].d, XA, new THREE.Quaternion()),
        sh: frameQ(rest['DEF-shin' + S].d, XA, new THREE.Quaternion()),
        ft: frameQ(rest['DEF-foot' + S].d, XA, new THREE.Quaternion()),
      });
      const n0 = rest['DEF-upper_arm' + S].d.clone().cross(ZA).normalize();
      R.arm.push({
        ua: frameQ(rest['DEF-upper_arm' + S].d, n0, new THREE.Quaternion()),
        fa: frameQ(rest['DEF-forearm' + S].d, n0, new THREE.Quaternion()),
        hd: frameQ(rest['DEF-hand' + S].d, n0, new THREE.Quaternion()),
      });
    }
    // the shoe: every vertex carried by a foot or toe bone, as an offset from the ankle at rest (for keepOffPedals)
    {
      const v = V(0, 0, 0), seen = new Set(), get = (a, k, c) => [a.getX, a.getY, a.getZ, a.getW][c].call(a, k);
      for (const m of meshes) {
        const pos = m.geometry.attributes.position, si = m.geometry.attributes.skinIndex, sw = m.geometry.attributes.skinWeight;
        for (let k = 0; k < pos.count; k++) {
          let best = 0, bi = 0;
          for (let c = 0; c < 4; c++) {
            const w = get(sw, k, c);
            if (w > best) {
              best = w;
              bi = get(si, k, c);
            }
          }
          const bn = m.skeleton.bones[bi].name, s = /^DEF-(foot|toe)([LR])$/.exec(bn);
          if (!s) continue;
          v.fromBufferAttribute(pos, k).applyMatrix4(m.matrixWorld);
          const key = s[2] + v.toArray().map((x) => x.toFixed(3)).join();
          if (seen.has(key)) continue; // the file repeats a vertex for each material it touches
          seen.add(key);
          R.sole[s[2] === 'L' ? 0 : 1].push(v.clone().sub(rest['DEF-foot' + s[2]].p));
        }
      }
    }
    RM = R;
    for (const r of opps) attachModel(r, {});
    attachModel(me, { noHead: true, noHands: true });
  }, undefined, () => {});
}

// dress a runner in the model. o.noHead / o.noHands: shrink those away (your own view; you keep the detailed hands)
function attachModel(r, o) {
  const root = THREE.SkeletonUtils.clone(RM.scene);
  root.rotation.y = PI;
  r.g.add(root);
  const b = {};
  root.traverse((x) => {
    if (x.isBone) b[x.name] = x;
    if (x.isSkinnedMesh) {
      x.frustumCulled = false; // the bones move far from where the bounds were measured
      x.material = x.material.clone();
      const k = KIT_MATS[x.material.name];
      if (k && r.kit[k]) x.material.color.copy(lin(r.kit[k]));
    }
  });
  if (o.noHead) b['DEF-spine006'].scale.setScalar(0.001);
  if (o.noHands) for (const S of SIDE) b['DEF-hand' + S].scale.setScalar(0.001);
  r.mdl = { root, b, wri: [V(0, 0, 0), V(0, 0, 0)], elb: [V(0, 0, 0), V(0, 0, 0)], footQ: [new THREE.Quaternion(), new THREE.Quaternion()], ank: [V(0, 0, 0), V(0, 0, 0)] };
  // put the tube body away
  for (const m of [r.torso, r.hips, r.neck]) m.me.visible = false;
  r.head.visible = false;
  for (const L of r.legs) for (const k of ['th', 'sh', 'sl', 'shoe']) L[k].me.visible = false;
  for (const A of r.arms) {
    A.ua.me.visible = A.fa.me.visible = A.delt.visible = false;
    if (A.hand) A.hand.me.visible = false;
  }
  solveAndPose(r);
}

// rest -> posed rotation for a segment: frame(d, n) * inverse(rest frame), then world = that * rest rotation
function segQ(d, n, rest0, restQ, out) {
  return frameQ(d, n, out).multiply(_mq[7].copy(rest0).invert()).multiply(restQ);
}

const TORSO_BONES = ['DEF-spine', 'DEF-pelvisL', 'DEF-pelvisR', 'DEF-breastL', 'DEF-breastR', 'DEF-shoulderL', 'DEF-shoulderR'];

// aim every bone of r's model along r.J (called at the end of solveAndPose)
function poseModel(r) {
  const J = r.J, M = r.mdl, b = M.b, R = RM, rs = R.rest;
  // torso: one rigid turn from rest, taking the pelvis -> chest line and the hip axis (lane x) to the pose
  const pel = toA(J.pel, _ma[0]), d = toA(J.chest, _ma[1]).sub(pel).normalize();
  const qT = frameQ(d, XA, _mq[0]).multiply(_mq[1].copy(R.qT0).invert());
  const place = (name, out) => out.copy(rs[name].p).sub(R.restPel).applyQuaternion(qT).add(pel);
  for (const n of TORSO_BONES) {
    place(n, b[n].position);
    b[n].quaternion.copy(qT).multiply(rs[n].q);
  }
  // neck and head: turn from the torso's neck line toward the head
  {
    const neck = place('DEF-spine004', _ma[2]);
    const nd0 = _ma[3].copy(R.n0Neck).applyQuaternion(qT), nd = toA(J.head, _ma[4]).sub(neck).normalize();
    const w4 = _mq[2].setFromUnitVectors(nd0, nd).multiply(qT).multiply(rs['DEF-spine004'].q);
    b['DEF-spine004'].quaternion.copy(_mq[3].copy(qT).multiply(rs['DEF-spine003'].q).invert()).multiply(w4);
  }

  for (let i = 0; i < 2; i++) {
    const S = SIDE[i];
    // leg: hip from the torso, knee and ankle as solved
    {
      const hip = place('DEF-thigh' + S, _ma[2]);
      const knee = toA(r.knee[i], _ma[3]), ank = toA(J.ank[i], _ma[4]);
      const dTh = _ma[5].subVectors(knee, hip).normalize(), dSh = _ma[6].subVectors(ank, knee).normalize();
      const dFt = toA(J.toe[i], _ma[7]).sub(ank).normalize();
      const n = _ma[8].crossVectors(dTh, dSh).addScaledVector(XA, 0.05).normalize(); // knee axis (lane x when straight)
      const L = R.leg[i];
      const wTh = segQ(dTh, n, L.th, rs['DEF-thigh' + S].q, _mq[2]);
      const wSh = segQ(dSh, n, L.sh, rs['DEF-shin' + S].q, _mq[3]);
      const wFt = segQ(dFt, XA, L.ft, rs['DEF-foot' + S].q, _mq[4]); // level side to side, whatever the knee does
      b['DEF-thigh' + S].position.copy(hip);
      b['DEF-thigh' + S].quaternion.copy(wTh);
      b['DEF-shin' + S].quaternion.copy(_mq[5].copy(wTh).invert()).multiply(wSh);
      b['DEF-foot' + S].quaternion.copy(_mq[5].copy(wSh).invert()).multiply(wFt);
      // for modelSole: the foot's turn from rest and where its ankle is
      M.footQ[i].copy(wFt).multiply(_mq[5].copy(rs['DEF-foot' + S].q).invert());
      M.ank[i].copy(knee).addScaledVector(dSh, LEN.sh);
    }
    // arm: shoulder from the torso, elbow solved here from it (the torso can differ a little from r.J's shoulders)
    {
      const sh = place('DEF-upper_arm' + S, _ma[2]);
      const wri = toA(J.wri[i], _ma[3]), elb = M.elb[i];
      ik(sh, wri, LEN.ua, LEN.fa, toA(ELB_POLE[i], _ma[4]), elb); // pulls wri in if it is out of reach
      const dUa = _ma[5].subVectors(elb, sh).normalize(), dFa = _ma[6].subVectors(wri, elb).normalize();
      const dHd = toA(J.tip[i], _ma[7]).sub(wri).normalize();
      const n = _ma[8].crossVectors(dUa, dFa).addScaledVector(_ma[9].crossVectors(dUa, ZA), 0.05).normalize(); // elbow axis
      const A = R.arm[i];
      const wUa = segQ(dUa, n, A.ua, rs['DEF-upper_arm' + S].q, _mq[2]);
      const wFa = segQ(dFa, n, A.fa, rs['DEF-forearm' + S].q, _mq[3]);
      const wHd = segQ(dHd, n, A.hd, rs['DEF-hand' + S].q, _mq[4]);
      b['DEF-upper_arm' + S].position.copy(sh);
      b['DEF-upper_arm' + S].quaternion.copy(wUa);
      b['DEF-forearm' + S].quaternion.copy(_mq[5].copy(wUa).invert()).multiply(wFa);
      b['DEF-hand' + S].quaternion.copy(_mq[5].copy(wFa).invert()).multiply(wHd);
      toA(wri, M.wri[i]); // where the wrist really is, in lane space (your detailed hands go here)
    }
  }
}

// call fn(p) with every shoe point of side i, in lane space, as last posed
const _sp = V(0, 0, 0);
function modelSole(r, i, fn) {
  const M = r.mdl, q = M.footQ[i], a = M.ank[i];
  for (const o of RM.sole[i]) {
    _sp.copy(o).applyQuaternion(q).add(a);
    _sp.set(-_sp.x, _sp.y, -_sp.z);
    fn(_sp);
  }
}

loadRunnerModel();
