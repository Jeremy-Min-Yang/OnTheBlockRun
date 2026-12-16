/* Effects: point-sprite particles. Glow round the floodlights, camera flashes in the stands, blob shadows. */

// soft round dot used by every particle system
const dotTex = canvasTex(64, 64, (g) => {
  const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  r.addColorStop(0, 'rgba(255,255,255,1)');
  r.addColorStop(0.4, 'rgba(255,255,255,.6)');
  r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r;
  g.fillRect(0, 0, 64, 64);
});

/* ---------------- floodlight glow ---------------- */

{
  const g = new THREE.BufferGeometry().setFromPoints(lightPts);
  const p = new THREE.Points(g, new THREE.PointsMaterial({
    size: 5, map: dotTex, color: new THREE.Color(0.9, 0.88, 0.8), transparent: true, opacity: 0.55,
    depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
  }));
  p.frustumCulled = false;
  scene.add(p);
}

/* ---------------- camera flashes in the stands ---------------- */

const FN = 140;
const fPos = new Float32Array(FN * 3), fCol = new Float32Array(FN * 3), fT = new Float32Array(FN);
for (let i = 0; i < FN; i++) {
  const s = pick(seats);
  fPos.set([s[0], s[1] + 0.9, s[2]], i * 3);
}
const fGeo = new THREE.BufferGeometry();
fGeo.setAttribute('position', new THREE.BufferAttribute(fPos, 3));
fGeo.setAttribute('color', new THREE.BufferAttribute(fCol, 3));
const flashPts = new THREE.Points(
  fGeo,
  new THREE.PointsMaterial({
    size: 1.1, map: dotTex, vertexColors: true, transparent: true, depthWrite: false,
    blending: THREE.AdditiveBlending,
  })
);
flashPts.frustumCulled = false;
scene.add(flashPts);

// rate = flashes per second per camera
function updateFlashes(dt, rate) {
  for (let i = 0; i < FN; i++) {
    if (fT[i] <= 0 && Math.random() < rate * dt) fT[i] = 0.09;
    fT[i] -= dt;
    const v = fT[i] > 0 ? 2.5 : 0;
    fCol[i * 3] = fCol[i * 3 + 1] = fCol[i * 3 + 2] = v;
  }
  fGeo.attributes.color.needsUpdate = true;
}

/* ---------------- blob shadows under the runners ---------------- */

const shadowGeo = new THREE.PlaneGeometry(1, 1).rotateX(-PI / 2);
const shadowMat = new THREE.MeshBasicMaterial({
  map: dotTex, color: 0x000000, transparent: true, opacity: 0.45, depthWrite: false,
  polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
});
function makeShadow(parent) {
  const m = new THREE.Mesh(shadowGeo, shadowMat);
  m.position.y = 0.003;
  m.renderOrder = 1;
  parent.add(m);
  return m;
}
