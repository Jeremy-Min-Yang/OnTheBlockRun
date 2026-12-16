/* Stadium: night sky, the bowl of stands that follows the oval, the crowd, floodlight masts,
   the big screen (drawBoard) and the scene lighting. */

/* ---------------- night sky ---------------- */

{
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(800, 32, 16),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      vertexShader: /* glsl */ `
        varying vec3 vD;
        void main() {
          vD = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 vD;
        void main() {
          float h = clamp(vD.y, 0., 1.);
          // glow of the floodlights low in the sky, deep blue overhead
          vec3 c = mix(vec3(.075, .1, .16), vec3(.006, .012, .03), pow(h, .45));
          gl_FragColor = vec4(c, 1.);
          #include <tonemapping_fragment>
          #include <encodings_fragment>
        }`,
    })
  );
  sky.position.set(CX, 0, (Z_FIN + Z_BEND) / 2);
  sky.renderOrder = -1;
  scene.add(sky);
}

/* ---------------- the oval path ----------------
   ovalAt(D, s): the point at arc length s on the loop D metres from the oval's centre line,
   with its outward normal. s = 0 is the near end of the home straight; the loop runs down the
   home straight, round the far bend, up the back straight and round the near bend. */

const STRAIGHT = Z_BEND - Z_FIN;
const ovalLen = (D) => 2 * STRAIGHT + 2 * PI * D;
function ovalAt(D, s, out) {
  s = ((s % ovalLen(D)) + ovalLen(D)) % ovalLen(D);
  const A = PI * D;
  if (s < STRAIGHT) return out.set(CX + D, Z_BEND - s, 1, 0);
  s -= STRAIGHT;
  if (s < A) {
    const a = s / D;
    return out.set(CX + D * Math.cos(a), Z_FIN - D * Math.sin(a), Math.cos(a), -Math.sin(a));
  }
  s -= A;
  if (s < STRAIGHT) return out.set(CX - D, Z_FIN + s, -1, 0);
  s -= STRAIGHT;
  const a = PI + s / D;
  return out.set(CX + D * Math.cos(a), Z_BEND - D * Math.sin(a), Math.cos(a), -Math.sin(a));
}
const o4 = new THREE.Vector4(); // (x, z, normal x, normal z)

/* ---------------- stands ----------------
   ROWS stepped rows swept round the oval (a riser and a seat tread per row), coloured in blocks of seats.
   Every occupied seat goes into `seats` as [x, y, z, rotationY] for the crowd. */

const ROWS = 24, ROW_D = 0.85, ROW_H = 0.45, WALL_H = 1.3;
const rowD = (r) => D0 + r * ROW_D, rowTop = (r) => WALL_H + r * ROW_H;
const TOP_D = rowD(ROWS), TOP_Y = rowTop(ROWS - 1);
const seats = [];
{
  const pos = [], col = [], idx = [];
  const N = 320; // samples round the loop (same arc fraction at every row so the quads line up)
  const cSeat = [lin('#1b4e8a'), lin('#c8102e'), lin('#1b4e8a'), lin('#e8e8e8')];
  const cRise = lin('#20262e'), cWall = lin('#0d2a4a'), c = new THREE.Color();
  const quad = (a, b, cc, dd, colr) => {
    const i = pos.length / 3;
    for (const p of [a, b, cc, dd]) {
      pos.push(p[0], p[1], p[2]);
      col.push(colr.r, colr.g, colr.b);
    }
    idx.push(i, i + 1, i + 2, i, i + 2, i + 3);
  };
  for (let r = 0; r < ROWS; r++) {
    const d0 = rowD(r), d1 = d0 + ROW_D, y0 = r ? rowTop(r - 1) : 0, y1 = rowTop(r);
    for (let k = 0; k < N; k++) {
      const s0 = k / N, s1 = (k + 1) / N;
      const P = (D, s) => {
        ovalAt(D, s * ovalLen(D), o4);
        return [o4.x, o4.y];
      };
      const a0 = P(d0, s0), a1 = P(d0, s1), b0 = P(d1, s0), b1 = P(d1, s1);
      // riser (faces the field) and tread (faces up)
      quad([a0[0], y0, a0[1]], [a0[0], y1, a0[1]], [a1[0], y1, a1[1]], [a1[0], y0, a1[1]], r ? cRise : cWall);
      const block = Math.floor(k / 10) % 4;
      c.copy(cSeat[block]).multiplyScalar(0.75 + 0.25 * ((r + k) % 2));
      quad([a0[0], y1, a0[1]], [b0[0], y1, b0[1]], [b1[0], y1, b1[1]], [a1[0], y1, a1[1]], c);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  scene.add(new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, side: THREE.DoubleSide })));

  // back wall above the top row
  const wall = [], wi = [];
  for (let k = 0; k <= N; k++) {
    ovalAt(TOP_D, (k / N) * ovalLen(TOP_D), o4);
    wall.push(o4.x, TOP_Y, o4.y, o4.x, TOP_Y + 3.2, o4.y);
    if (k < N) wi.push(2 * k, 2 * k + 1, 2 * k + 3, 2 * k, 2 * k + 3, 2 * k + 2);
  }
  const wg = new THREE.BufferGeometry();
  wg.setAttribute('position', new THREE.Float32BufferAttribute(wall, 3));
  wg.setIndex(wi);
  wg.computeVertexNormals();
  scene.add(new THREE.Mesh(wg, mat('#0e1520', { roughness: 0.9, side: THREE.DoubleSide })));

  // seats: 0.72 m apart along each row, 85% occupied
  for (let r = 0; r < ROWS; r++) {
    const D = rowD(r) + 0.3, L = ovalLen(D);
    for (let s = rand(0, 0.7); s < L; s += 0.72) {
      if (Math.random() > 0.85) continue;
      ovalAt(D, s, o4);
      seats.push([o4.x + rand(-0.05, 0.05), rowTop(r), o4.y + rand(-0.05, 0.05), Math.atan2(o4.z, o4.w)]);
    }
  }
}

/* ---------------- spectators ----------------
   Two instanced meshes (bodies, heads), one instance per seat. The bounce runs in the vertex shader:
   uEx is the crowd's excitement (0 quiet .. ~1.35 roaring); above 0.85 people jump. */

const crowdU = { uT: { value: 0 }, uEx: { value: 0 } };
function crowdMat(o) {
  const m = mat(0xffffff, o);
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uT = crowdU.uT;
    sh.uniforms.uEx = crowdU.uEx;
    sh.vertexShader = 'attribute float aPh;\nuniform float uT, uEx;\n' + sh.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      float amp = .5 + fract(aPh * 7.13) * .8;
      float jump = clamp(uEx - .85, 0., 1.);
      transformed.y += .03 * uEx * sin(uT * 2.2 + aPh) + jump * (.2 + .16 * max(0., sin(uT * 8. * amp + aPh))) * amp;`
    );
  };
  return m;
}
const NS = seats.length;
{
  const bodyGeo = new THREE.CylinderGeometry(0.17, 0.2, 0.55, 7, 1).translate(0, 0.27, 0);
  const headGeo = new THREE.SphereGeometry(0.105, 8, 6).translate(0, 0.68, 0);
  const ph = new THREE.InstancedBufferAttribute(new Float32Array(NS), 1);
  for (let i = 0; i < NS; i++) ph.setX(i, Math.random() * 6.28);
  bodyGeo.setAttribute('aPh', ph);
  headGeo.setAttribute('aPh', ph);
  const bodyIM = new THREE.InstancedMesh(bodyGeo, crowdMat({ roughness: 0.85 }), NS);
  const headIM = new THREE.InstancedMesh(headGeo, crowdMat({ roughness: 0.7 }), NS);
  const shirts = ['#e63946', '#f1faee', '#1d3557', '#ffb703', '#219ebc', '#2a9d8f', '#fb8500',
    '#8338ec', '#ffffff', '#222831', '#ef476f', '#06d6a0', '#3a86ff', '#d62828'];
  const skins = ['#f1c27d', '#e0ac69', '#c68642', '#8d5524', '#ffdbac', '#5c3a21', '#d4a373'];
  const o = new THREE.Object3D(), c = new THREE.Color();
  for (let i = 0; i < NS; i++) {
    const s = seats[i];
    o.position.set(s[0], s[1], s[2]);
    o.rotation.set(0, s[3], 0);
    o.updateMatrix();
    bodyIM.setMatrixAt(i, o.matrix);
    headIM.setMatrixAt(i, o.matrix);
    // a third of the crowd wears the colour of their block of seats, so fan groups show
    const zone = Math.floor((s[2] + 200) / 14) + Math.floor((s[0] + 200) / 14);
    c.set(Math.random() < 0.35 ? shirts[(zone * 7 + 3) % shirts.length] : pick(shirts)).convertSRGBToLinear();
    bodyIM.setColorAt(i, c);
    c.set(pick(skins)).convertSRGBToLinear();
    headIM.setColorAt(i, c);
  }
  scene.add(bodyIM, headIM);
}

/* ---------------- floodlight masts (one behind each bend, both sides) ---------------- */

const lightPts = []; // glow positions for effects.js
{
  const steel = mat('#3a4552', { metalness: 0.6, roughness: 0.45 });
  const lampM = new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 3.9, 3.6) });
  const lampGeo = new THREE.BoxGeometry(0.9, 0.9, 0.3);
  const centre = V(CX, 0, (Z_FIN + Z_BEND) / 2);
  for (const [a, zc] of [[PI * 0.25, Z_FIN], [PI * 0.75, Z_FIN], [PI * 1.25, Z_BEND], [PI * 1.75, Z_BEND]]) {
    const D = TOP_D + 9;
    const x = CX + D * Math.cos(a), z = zc - D * Math.sin(a), H = 50;
    bar([x, 0, z], [x, H, z], 0.7, steel, scene);
    const head = new THREE.Group();
    head.position.set(x, H + 3, z);
    head.lookAt(centre);
    head.rotateX(-0.1);
    scene.add(head);
    box(11, 7, 0.5, steel, 0, 0, -0.3, head);
    for (let i = 0; i < 9; i++) {
      for (let j = 0; j < 5; j++) {
        const L = new THREE.Mesh(lampGeo, lampM);
        L.position.set(-4.8 + i * 1.2, -2.6 + j * 1.3, 0.1);
        head.add(L);
        if ((i + j) % 2 === 0) lightPts.push(head.localToWorld(V(-4.8 + i * 1.2, -2.6 + j * 1.3, 1.2)));
      }
    }
    head.updateMatrixWorld(true);
  }
}

/* ---------------- big screen ----------------
   A canvas texture on a screen over the home-straight stand near the finish, angled toward the start,
   redrawn by drawBoard(): start list before the race, reaction times after. */

const boardC = document.createElement('canvas');
boardC.width = 1024;
boardC.height = 456;
const bctx = boardC.getContext('2d');
const boardTex = new THREE.CanvasTexture(boardC);
boardTex.encoding = THREE.sRGBEncoding;
boardTex.anisotropy = 8;
{
  const g = new THREE.Group();
  g.position.set(CX + D0 + 6, 13.5, -86);
  g.rotation.y = Math.atan2(-g.position.x, -g.position.z); // face the start line
  scene.add(g);
  box(25, 11.5, 0.8, mat('#111418', { metalness: 0.4, roughness: 0.5 }), 0, 0, -0.45, g);
  const s = new THREE.Mesh(new THREE.PlaneGeometry(24, 10.7), new THREE.MeshBasicMaterial({ map: boardTex, toneMapped: false }));
  g.add(s);
  const steel = mat('#2a333d', { metalness: 0.5, roughness: 0.5 });
  for (const x of [-8, 8]) bar([x, -5.7, -0.6], [x, -13.5, -0.6], 0.35, steel, g);
}

// NAMES[lane]; "You" sits in your lane
const NAMES = ['', 'D. Brooks', 'K. Asante', 'L. Hoffmann', 'You', 'T. Nakamura', 'M. Ferreira', 'J. Clarke', 'S. Okafor'];
if (ME !== 4) {
  NAMES[4] = NAMES[ME];
  NAMES[ME] = 'You';
}

// res: null for the start list, or {rt, pos} keyed by lane (rt a number or 'DQ')
function drawBoard(res) {
  const g = bctx, W = 1024, H = 456, F = '"Arial Narrow","Helvetica Neue",Arial,sans-serif';
  g.fillStyle = '#02050a';
  g.fillRect(0, 0, W, H);
  g.fillStyle = '#0c2f55';
  g.fillRect(0, 0, W, 76);

  g.textBaseline = 'middle';
  g.font = '700 46px ' + F;
  g.fillStyle = '#ffd400';
  g.textAlign = 'left';
  g.fillText('100 m · final', 26, 39);
  g.textAlign = 'right';
  g.fillStyle = '#fff';
  g.fillText(res ? 'Reaction' : 'Start list', W - 26, 39);

  g.font = '600 26px ' + F;
  g.fillStyle = '#7fa6c8';
  g.textAlign = 'left';
  g.fillText('Lane', 34, 100);
  g.fillText('Name', 130, 100);
  g.textAlign = 'right';
  g.fillText('RT', 800, 100); // reaction time, gun to first push on the pedals
  g.fillText('Pos', 960, 100);

  for (let l = 1; l <= 8; l++) {
    const y = 136 + (l - 1) * 40, you = l === ME;
    if (you) {
      g.fillStyle = 'rgba(255,212,0,.16)';
      g.fillRect(14, y - 19, W - 28, 38);
    }
    g.fillStyle = you ? '#ffd400' : '#fff';
    g.font = '700 34px ' + F;
    g.textAlign = 'left';
    g.fillText(String(l), 48, y);
    g.fillText(NAMES[l], 130, y);
    if (res) {
      g.textAlign = 'right';
      const r = res.rt[l];
      g.fillStyle = r === 'DQ' ? '#ff4a3d' : you ? '#ffd400' : '#fff';
      g.fillText(typeof r === 'number' ? r.toFixed(3) : r || '', 800, y);
      if (res.pos[l]) {
        g.fillStyle = you ? '#ffd400' : '#fff';
        g.fillText(String(res.pos[l]), 960, y);
      }
    }
  }
  boardTex.needsUpdate = true;
}
drawBoard(null);

/* ---------------- lighting ---------------- */

scene.add(new THREE.HemisphereLight(0xe8eeff, 0x4a2a1e, 0.85));
const sun = new THREE.DirectionalLight(0xfff6ea, 1.0); // the floodlights behind you, high up
sun.position.set(20, 40, 30);
scene.add(sun);
const fill = new THREE.DirectionalLight(0xdfe8ff, 0.45); // and the ones ahead
fill.position.set(-30, 40, -120);
scene.add(fill);
scene.add(new THREE.AmbientLight(0x9fb0c8, 0.15));
