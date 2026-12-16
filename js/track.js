/* Track: saved options (lane), the stadium floor (track, lines, infield) drawn by one shader, painted lane numbers,
   starting blocks, lane number boxes, finish posts, the trackside clock and the advertising boards. */

/* ---------------- options, kept between visits ---------------- */

const opts = { lane: 4 };
try {
  const o = JSON.parse(localStorage.getItem('otb-run-opts') || 'null');
  if (o && o.lane >= 1 && o.lane <= 8) opts.lane = o.lane | 0;
} catch (e) {}

function saveOpts() {
  try {
    localStorage.setItem('otb-run-opts', JSON.stringify(opts));
  } catch (e) {}
}

/* ---------------- layout ----------------
   World units are metres, the track surface is y = 0. The 100 m runs toward -z: start line at z = 0, finish at z = -100.
   Lanes are 1.22 m wide, lane 1 on the inside (left, -x). The home straight is the right side of a standard
   400 m oval (inner radius 36.5 m, straights 84.39 m); the 100 m start sits on the straight's extension. */

const LW = 1.22, NL = 8, TW = LW * NL;
const KERB = -TW / 2; // inner edge of lane 1
const laneX = (l) => KERB + (l - 0.5) * LW;
let ME = opts.lane;
let MX = laneX(ME);
const R_IN = 36.5, CX = KERB - R_IN; // oval centre line x
const Z_FIN = -100, Z_BEND = Z_FIN + 84.39; // straight runs from Z_BEND (near) to Z_FIN (far)
const D0 = R_IN + TW + 7.2; // first row of the stands, measured from the oval centre

/* ---------------- floor shader ----------------
   d = distance outward from the inner kerb (on the oval, or across the straight extensions at each end).
   Infield grass with mowing stripes, the white kerb, red lanes with 5 cm lines, start and finish lines,
   hurdle marks, and the apron out to the stands. Flat floodlight shading plus distance fog. */

const fogU = { uFogColor: { value: AIR.col.clone() }, uFogNear: { value: AIR.near }, uFogFar: { value: AIR.far } };
const F = (x) => x.toFixed(4);

const floor = new THREE.Mesh(
  new THREE.PlaneGeometry(2 * D0 + 4, 84.39 + 2 * D0 + 4).rotateX(-PI / 2),
  new THREE.ShaderMaterial({
    uniforms: fogU,
    extensions: { derivatives: true },
    vertexShader: /* glsl */ `
      varying vec3 vW;
      void main() {
        vec4 w = modelMatrix * vec4(position, 1.);
        vW = w.xyz;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uFogColor;
      uniform float uFogNear, uFogFar;
      varying vec3 vW;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        f = f * f * (3. - 2. * f);
        return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
      }
      // 1 inside a line of width w centred on d = 0, antialiased
      float ln(float d, float w) {
        float fw = fwidth(d) * .8;
        return 1. - smoothstep(w * .5 - fw, w * .5 + fw, abs(d));
      }
      void main() {
        vec2 p = vW.xz;
        float d = length(p - vec2(${F(CX)}, clamp(p.y, ${F(Z_FIN)}, ${F(Z_BEND)}))) - ${F(R_IN)};
        bool ext = (p.y > ${F(Z_BEND)} && p.y < 14.) || (p.y < ${F(Z_FIN)} && p.y > ${F(Z_FIN - 24)});
        bool straight = p.x > ${F(KERB - 0.06)} && p.x < ${F(KERB + TW + 6)};
        if (ext && straight) d = p.x - ${F(KERB)};
        bool onStraight = straight && p.y < 14. && p.y > ${F(Z_FIN - 24)};

        vec3 col;
        float n = noise(p * 9.) * .5 + noise(p * 31.) * .5;
        if (d < -.06) {
          // infield grass, mown in 5 m stripes
          float stripe = mod(floor(p.y / 5.), 2.);
          col = mix(vec3(.035, .16, .04), vec3(.05, .21, .055), stripe) * (.85 + .3 * noise(p * 1.7));
        } else if (d < 0.) {
          col = vec3(.75);                                   // aluminium kerb
        } else if (d < ${F(TW)}) {
          col = vec3(.42, .062, .035) * (.82 + .3 * n);      // lanes
          float L = 0.;
          for (int k = 0; k <= ${NL}; k++) L = max(L, ln(d - clamp(float(k) * ${F(LW)}, .025, ${F(TW - 0.025)}), .05));
          if (onStraight && p.x > ${F(KERB)}) {
            L = max(L, ln(p.y - .025, .05));                 // start line (its front edge is z = 0)
            L = max(L, ln(p.y - ${F(Z_FIN + 0.025)}, .05));  // finish line
            // hurdle marks on the lane lines: 100 m hurdles (yellow) and 110 m hurdles (blue)
            float lx = mod(d + .06, ${F(LW)}) - .06;
            if (abs(lx) < .08) {
              for (int h = 0; h < 10; h++) {
                if (abs(p.y + 13. + float(h) * 8.5) < .04) col = mix(col, vec3(.9, .7, .02), .95);
                if (abs(p.y + 13.72 + float(h) * 9.14) < .04) col = mix(col, vec3(.05, .25, .8), .95);
              }
            }
          }
          col = mix(col, vec3(.8, .8, .78), L);
        } else if (d < ${F(TW + 5.5)}) {
          col = vec3(.34, .055, .035) * (.82 + .3 * n);     // apron
          col = mix(col, vec3(.8), ln(d - ${F(TW + 0.03)}, .05));
        } else {
          col = vec3(.16, .17, .19) * (.85 + .25 * n);       // concrete walkway
        }

        // floodlit: bright in the middle of the stadium, a little darker toward the stands
        float r = length((p - vec2(${F(CX)}, ${F((Z_FIN + Z_BEND) / 2)})) * vec2(1., .7));
        col *= 1.35 - .3 * smoothstep(30., 80., r);
        float fd = length(vW - cameraPosition);
        col = mix(col, uFogColor, smoothstep(uFogNear, uFogFar, fd));
        gl_FragColor = vec4(col, 1.);
        #include <tonemapping_fragment>
        #include <encodings_fragment>
      }`,
  })
);
floor.position.set(CX, 0, (Z_FIN + Z_BEND) / 2);
scene.add(floor);

/* ---------------- painted lane numbers (just past the finish line, readable from the start) ---------------- */

{
  const geo = new THREE.PlaneGeometry(0.9, 0.9).rotateX(-PI / 2);
  for (let l = 1; l <= NL; l++) {
    const t = canvasTex(128, 128, (g, w, h) => {
      g.clearRect(0, 0, w, h);
      g.fillStyle = '#fff';
      g.font = '700 118px "Arial Narrow","Helvetica Neue",Arial,sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(String(l), w / 2, h / 2 + 6);
    });
    const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({
      map: t, transparent: true, roughness: 0.8, color: lin('#d8d8d4'),
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, depthWrite: false,
    }));
    m.position.set(laneX(l), 0.002, Z_FIN - 1.3);
    scene.add(m);
  }
}

/* ---------------- starting blocks ----------------
   An aluminium rail along the lane with two angled pedals. Left foot on the front pedal (its face 0.5 m behind
   the line), right foot on the rear pedal (0.8 m). These spots match the marks / set poses in runners.js. */

const alu = mat('#c3c9cf', { metalness: 0.85, roughness: 0.3 });
const darkM = mat('#15191e', { roughness: 0.6, metalness: 0.2 });
const padM = mat('#22262b', { roughness: 0.95 });
const pedalCol = mat('#1e5fd2', { roughness: 0.4, metalness: 0.3 });
const PEDALS = [{ x: -0.1, z: 0.52 }, { x: 0.1, z: 0.84 }]; // [front (left foot), rear (right foot)]

for (let l = 1; l <= NL; l++) {
  const g = new THREE.Group();
  g.position.x = laneX(l);
  scene.add(g);
  box(0.075, 0.035, 0.95, alu, 0, 0.0175, 0.78, g); // rail
  for (const z of [0.36, 1.2]) box(0.16, 0.012, 0.05, darkM, 0, 0.006, z, g); // spike plates
  for (const P of PEDALS) {
    const pg = new THREE.Group();
    pg.position.set(P.x, 0.035, P.z);
    pg.rotation.x = -0.85; // face tilted back toward the runner
    g.add(pg);
    box(0.13, 0.2, 0.025, pedalCol, 0, 0.1, 0, pg);
    box(0.115, 0.18, 0.012, padM, 0, 0.1, 0.017, pg); // rubber face
    box(Math.abs(P.x) * 2, 0.03, 0.05, alu, -P.x / 2, 0.01, 0.02, pg); // arm out to the rail
  }
  // false-start sensor box and its speaker at the back of the rail, cable off to the side
  box(0.12, 0.08, 0.14, darkM, 0, 0.04, 1.32, g);
  {
    const sp = new THREE.Mesh(new THREE.CircleGeometry(0.03, 20), mat('#3a4048', { roughness: 0.8 }));
    sp.position.set(0, 0.04, 1.391);
    g.add(sp);
  }
  bar([0.06, 0.012, 1.32], [0.6, 0.012, 1.5], 0.006, darkM, g);
}

/* ---------------- lane number boxes behind the blocks ---------------- */

{
  const boxGeo = new THREE.BoxGeometry(0.34, 0.36, 0.34);
  for (let l = 1; l <= NL; l++) {
    const t = canvasTex(128, 128, (g, w, h) => {
      g.fillStyle = '#f2f2ee';
      g.fillRect(0, 0, w, h);
      g.fillStyle = '#111';
      g.font = '700 104px "Arial Narrow","Helvetica Neue",Arial,sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(String(l), w / 2, h / 2 + 6);
    });
    const m = new THREE.Mesh(boxGeo, mat(0xffffff, { map: t, roughness: 0.6 }));
    m.position.set(laneX(l), 0.18, 3.4);
    scene.add(m);
  }
}

/* ---------------- finish posts and photo-finish camera ---------------- */

{
  const post = mat('#f4f4f2', { roughness: 0.5 });
  const blk = mat('#111', { roughness: 0.5 });
  for (const x of [KERB - 0.35, KERB + TW + 0.35]) {
    bar([x, 0, Z_FIN], [x, 1.4, Z_FIN], 0.04, post, scene);
    for (let k = 0; k < 4; k++) box(0.085, 0.12, 0.085, blk, x, 0.2 + k * 0.32, Z_FIN);
  }
  // photo-finish camera on a tall tripod, on the infield side of the line
  const cx = KERB - 2.5;
  bar([cx, 0, Z_FIN], [cx, 3.2, Z_FIN], 0.05, darkM, scene);
  box(0.3, 0.25, 0.4, darkM, cx, 3.35, Z_FIN);
}

/* ---------------- trackside clock (just past the finish, outside lane 8) ---------------- */

const clockC = document.createElement('canvas');
clockC.width = 512;
clockC.height = 160;
const clockTex = new THREE.CanvasTexture(clockC);
clockTex.encoding = THREE.sRGBEncoding;
let clockShown = '';
function drawClock(s) {
  if (s === clockShown) return;
  clockShown = s;
  const g = clockC.getContext('2d');
  g.fillStyle = '#05070a';
  g.fillRect(0, 0, 512, 160);
  g.fillStyle = '#ffd400';
  g.font = '700 132px "Arial Narrow","Helvetica Neue",Arial,sans-serif';
  g.textAlign = 'right';
  g.textBaseline = 'middle';
  g.fillText(s, 490, 86);
  clockTex.needsUpdate = true;
}
drawClock('0.00');
{
  const x = KERB + TW + 2.6, z = Z_FIN - 4;
  box(2.5, 0.85, 0.25, darkM, x, 2.1, z);
  const s = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 0.75), new THREE.MeshBasicMaterial({ map: clockTex, toneMapped: false }));
  s.position.set(x, 2.1, z + 0.13);
  s.rotation.y = -0.25;
  s.position.x -= 0.03;
  scene.add(s);
  bar([x, 0, z], [x, 1.7, z], 0.06, darkM, scene);
}

/* ---------------- advertising boards along the home straight (outer side) ---------------- */

{
  const t = canvasTex(1024, 64, (g, w, h) => {
    const segs = [['#0c2f55', '#ffd400', 'ON THE BLOCKS'], ['#1b1d20', '#ffffff', '100 m · FINAL'], ['#ffd400', '#0c2f55', 'REACT TO THE GUN']];
    const sw = w / segs.length;
    segs.forEach(([bg, fg, txt], i) => {
      g.fillStyle = bg;
      g.fillRect(i * sw, 0, sw, h);
      g.fillStyle = fg;
      g.font = '700 38px "Arial Narrow","Helvetica Neue",Arial,sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(txt, i * sw + sw / 2, h / 2 + 2);
    });
  });
  t.wrapS = THREE.RepeatWrapping;
  const L = Z_BEND - Z_FIN - 2;
  t.repeat.set(L / 14, 1);
  const m = new THREE.Mesh(
    new THREE.PlaneGeometry(L, 0.9),
    new THREE.MeshStandardMaterial({ map: t, emissive: lin('#ffffff'), emissiveMap: t, emissiveIntensity: 0.9, roughness: 0.5 })
  );
  m.rotation.y = -PI / 2;
  m.position.set(CX + D0 - 1.2, 0.5, (Z_FIN + Z_BEND) / 2);
  scene.add(m);
  box(0.1, 1, L, darkM, CX + D0 - 1.13, 0.5, (Z_FIN + Z_BEND) / 2);
}
