/* Game: race state machine, results and stats, the menu / result panel, input, the main loop, and startup.

   state:  'menu' -> 'prep' (introductions) -> 'marks' ("On your marks": walk up, settle into the blocks)
             -> 'set' ("Set": hips up, hold still) -> 'go' (the gun has fired) -> 'ran' (you left the blocks)
             -> 'done' (result shown; the race keeps going behind the panel)
           Moving after "On your marks" and before the gun is a false start, and so is a reaction under 0.100 s:
           World Athletics treats anything quicker as anticipation, not a reaction to the gun. */

const MIN_RT = 0.1;
let state = 'menu';
let raceId = 0; // bumped on every new race / false start so stale timers do nothing
let gunPerf = null; // performance.now() time the gun reaches your ears
let gunNode = null; // scheduled gun, so a false start can cancel it
let canRestart = false;
let raceClock = null; // {t0, stop} for the trackside clock

const panel = $('#panel');
const capEl = $('#cap');
const muteBtn = $('#mute');

/* ---------------- stats, kept between visits ---------------- */

const KEY = 'otb-run-stats-v1';
let stats = { hist: [], best: null, starts: 0 }; // hist: reaction times, -1 for a false start
try {
  const s = JSON.parse(localStorage.getItem(KEY) || 'null');
  if (s && Array.isArray(s.hist)) stats = s;
} catch (e) {}

function saveStats() {
  try {
    localStorage.setItem(KEY, JSON.stringify(stats));
  } catch (e) {}
}

/* ---------------- helpers ---------------- */

// run fn after ms, unless a new race has started in the meantime
function at(ms, fn) {
  const id = raceId;
  setTimeout(() => {
    if (id === raceId) fn();
  }, ms);
}

let capTimer = 0;
function caption(t, bad, ms = 1600) {
  capEl.textContent = t;
  capEl.className = 'on' + (bad ? ' bad' : '');
  clearTimeout(capTimer);
  if (ms) capTimer = setTimeout(() => (capEl.className = ''), ms);
}

function flashRed() {
  const fl = $('#flash');
  fl.style.transition = 'none';
  fl.style.opacity = '.35';
  requestAnimationFrame(() => {
    fl.style.transition = 'opacity .6s';
    fl.style.opacity = '0';
  });
}

/* Move to another lane without reloading: the rival in that lane swaps to yours, and your body,
   the camera and the screen all follow. */
function setLane(l) {
  l = l | 0;
  if (l === ME || l < 1 || l > 8) return;
  const old = ME;
  ME = l;
  MX = laneX(l);
  opts.lane = l;
  saveOpts();
  const o = opps.find((o) => o.lane === l);
  if (o) {
    o.lane = old;
    o.g.position.x = laneX(old);
  }
  me.lane = l;
  me.g.position.x = MX;
  [NAMES[old], NAMES[l]] = [NAMES[l], NAMES[old]];
  drawBoard(null);
  syncLaneText();
}

function syncLaneText() {
  $('#brand span').textContent = '· lane ' + ME;
  const l = $('#lede-lane');
  if (l) l.textContent = 'Lane ' + ME;
}

/* ---------------- race flow ---------------- */

function resetScene() {
  raceId++;
  oppReset();
  meReset();
  drawBoard(null);
  drawClock('0.00');
  raceClock = null;
  gunPerf = null;
  gunNode = null;
}

// walk up, crouch, back into the blocks, settle. d = delay in ms
function intoBlocks(r, d) {
  at(d, () => goPose(r, walkTo(r.J.pel.z, 0.9, 1000), 0));
  at(d + 1000, () => goPose(r, crouchPose, 850));
  at(d + 1850, () => goPose(r, marksPose, 1000));
}

// introductions -> On your marks -> settle -> Set -> random hold -> gun
function startRace() {
  initAudio();
  if (AC && AC.state !== 'running') AC.resume().catch(() => {});
  resetScene();
  state = 'prep';
  canRestart = false;
  panel.classList.add('hide');
  crowdTarget = 1;
  caption('100 m final', false, 1700);
  at(2200, () => {
    crowdTarget = 0.04;
    state = 'marks';
    caption('On your marks', false, 1800);
    starterCall('marks', 'On your marks', null, null);
    intoBlocks(me, 300);
    for (const o of opps) intoBlocks(o, 200 + rand(0, 700));
    at(6100, () => {
      if (state !== 'marks') return;
      const id = raceId;
      starterCall('set', 'Set', () => {
        if (id !== raceId || state !== 'marks') return;
        state = 'set';
        caption('Set', false, 1200);
        goPose(me, setPose, 450);
        for (const o of opps) at(rand(80, 280), () => goPose(o, setPose, rand(400, 520)));
      }, () => {
        if (id !== raceId || state !== 'set') return;
        scheduleGun(rand(1.3, 2.2));
      }, 1600);
    });
  });
}

// fire the gun `hold` seconds from now; reaction time is measured from when it is heard
function scheduleGun(hold) {
  const lat = AC ? (AC.outputLatency || AC.baseLatency || 0) * 1000 : 0;
  gunPerf = performance.now() + hold * 1000 + lat;
  if (AC) gunNode = gunAt(AC.currentTime + hold);
  at(hold * 1000 + lat, onGun);
}

// the gun: rivals react, the crowd roars, the clock starts
function onGun() {
  if (state !== 'set' && state !== 'ran') return;
  raceClock = { t0: gunPerf, stop: null };
  crowdTarget = 1.35;
  for (const o of opps) {
    o.rt = clamp(0.15 + gauss() * 0.02, 0.115, 0.23);
    const vmax = rand(11.45, 11.9);
    at(o.rt * 1000, () => startRun(o, { vmax }));
  }
  if (state === 'set') {
    state = 'go';
    at(2600, () => {
      if (state === 'go') noReaction();
    });
  }
}

// you pressed go at event time ts
function react(ts) {
  if ((state === 'marks' || state === 'set') && (gunPerf === null || ts < gunPerf)) {
    falseStart();
    return;
  }
  if (state !== 'set' && state !== 'go') return;
  const rt = (ts - gunPerf) / 1000;
  state = 'ran';
  if (rt < MIN_RT) {
    startRun(me, { vmax: 11.7 });
    anticipated(rt);
    return;
  }
  startRun(me, { vmax: 11.7 });
  at(1900, () => {
    stats.starts++;
    const pl = finishRes(rt);
    stats.hist.push(rt);
    if (stats.best === null || rt < stats.best) stats.best = rt;
    saveStats();
    showResult({ kind: 'ok', rt, place: pl });
  });
}

// fill the screen. you = your reaction time or 'DQ'. Returns your place by reaction.
function finishRes(you) {
  const rt = {}, pos = {};
  const f = opps.map((o) => ({ lane: o.lane, rt: o.rt }));
  if (typeof you === 'number') f.push({ lane: ME, rt: you });
  f.sort((a, b) => a.rt - b.rt).forEach((x, i) => {
    rt[x.lane] = x.rt;
    pos[x.lane] = i + 1;
  });
  if (typeof you !== 'number') rt[ME] = you;
  drawBoard({ rt, pos });
  return pos[ME] || null;
}

// stop everyone who is running, then stand them up where they are
function haltAll() {
  for (const r of [me, ...opps]) {
    if (r.run) r.run.stop = true;
  }
  at(1300, () => {
    for (const r of [me, ...opps]) {
      const z = r.J.pel.z;
      goPose(r, (J) => standPose(J, z), 900);
    }
  });
}

// went before the gun: you lurch out, the gun never fires, the recall sounds
function falseStart() {
  state = 'done';
  if (gunNode) gunNode.cancel();
  gunNode = null;
  gunPerf = null;
  stopCalls();
  const id = ++raceId;
  startRun(me, { vmax: 11.7, cap: 3 });
  setTimeout(() => {
    if (id === raceId && me.run) me.run.stop = true;
  }, 420);
  caption('False start', true, 2200);
  flashRed();
  recallGun();
  buzzer();
  ooh();
  crowdTarget = 0.7;
  setTimeout(() => {
    if (id !== raceId) return;
    const z = me.J.pel.z;
    goPose(me, (J) => standPose(J, z), 900);
    for (const o of opps) goPose(o, (J) => standPose(J, 0.9), 1000);
  }, 1200);
  drawBoard({ rt: { [ME]: 'DQ' }, pos: {} });
  stats.starts++;
  stats.hist.push(-1);
  saveStats();
  setTimeout(() => {
    if (id === raceId) showResult({ kind: 'early' });
  }, 1700);
}

// reacted, but faster than humanly possible: the start information system flags it and the race is recalled
function anticipated(rt) {
  at(450, () => {
    recallGun();
    buzzer();
    flashRed();
    caption('False start', true, 2200);
    ooh();
    crowdTarget = 0.7;
    raceClock = null;
    drawClock('0.00');
    haltAll();
  });
  at(2000, () => {
    finishRes('DQ');
    stats.starts++;
    stats.hist.push(-1);
    saveStats();
    showResult({ kind: 'anti', rt });
  });
}

function noReaction() {
  state = 'done';
  finishRes('—');
  caption('Still in the blocks', true, 2000);
  at(800, () => goPose(me, (J) => standPose(J, 0.9), 1000));
  at(1400, () => showResult({ kind: 'none' }));
}

/* ---------------- panel UI ---------------- */

const fmt = (x) => x.toFixed(3);
const ORD = ['', '1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th'];

// stats row and the bar chart of the last 16 starts (colour by reaction: great < 0.15 s, good < 0.20 s, slow, false start)
function statHTML() {
  const ok = stats.hist.filter((x) => x > 0), last = ok.slice(-5);
  const avg = last.length ? last.reduce((a, b) => a + b, 0) / last.length : null;
  const fs = stats.hist.filter((x) => x < 0).length;
  const h = stats.hist.slice(-16);
  const mx = Math.max(0.3, ...h.filter((x) => x > 0));
  const bar = (x) => x < 0
    ? '<i class="fs" style="height:100%" data-t="False start" aria-label="False start"></i>'
    : `<i class="${x < 0.15 ? 'great' : x < 0.2 ? 'good' : 'slow'}${x === stats.best ? ' best' : ''}" style="height:${Math.round((x / mx) * 100)}%" data-t="${fmt(x)} s" aria-label="${fmt(x)} s"></i>`;
  const bars = h.length
    ? `<div class="bars" aria-label="Your last starts, taller is slower">${h.map(bar).join('')}</div>`
    : '';
  return `<div class="stats">
      <div><b>${stats.best !== null ? fmt(stats.best) + ' s' : '—'}</b>Best reaction</div>
      <div><b>${avg !== null ? fmt(avg) + ' s' : '—'}</b>Average of last ${last.length || 5}</div>
      <div><b>${stats.starts}</b>Starts</div>
      <div><b>${fs}</b>False starts</div>
    </div>${bars}`;
}

// segmented button group for the options
const seg = (id, label, items) =>
  `<span class="ol" id="${id}">${label}</span><div class="seg" role="group" aria-labelledby="${id}">${items.join('')}</div>`;

function showMenu() {
  const laneBtns = [1, 2, 3, 4, 5, 6, 7, 8].map(
    (l) => `<button type="button" data-lane="${l}" aria-pressed="${l === ME}">${l}</button>`
  );
  panel.innerHTML = `<h1>On the blocks</h1>
    <p class="lede"><span id="lede-lane">Lane ${ME}</span>, 100 m final. Settle into your blocks on <i>On your marks</i>, rise and hold still on <i>Set</i>, and go the instant the gun fires.</p>
    <p class="hint">Press <kbd>Space</kbd>, click or tap to go. Move before the gun, or less than 0.100 s after it, and you're out. Turn your sound up: the start is a sound, not a light.</p>
    ${stats.starts ? statHTML() : ''}
    <div class="opts">
      <div class="opt">${seg('ol-lane', 'Lane', laneBtns)}</div>
    </div>
    <div class="row"><button class="btn" id="go" type="button">To the blocks</button><span class="hint">or press <kbd>Space</kbd></span></div>
    <p class="credits" id="credits">${creditsHTML()}</p>`;
  panel.classList.remove('hide');
  canRestart = true;

  $('#go').onclick = (e) => {
    e.currentTarget.blur();
    startRace();
  };
  panel.querySelectorAll('[data-lane]').forEach((b) => (b.onclick = () => {
    b.blur();
    setLane(+b.dataset.lane);
    panel.querySelectorAll('[data-lane]').forEach((x) => x.setAttribute('aria-pressed', String(+x.dataset.lane === ME)));
  }));
}

// r.kind: 'ok' (valid start), 'anti' (under 0.100 s), 'early' (moved before the gun), 'none' (never went)
function showResult(r) {
  let head, verdict = '';
  if (r.kind === 'ok') {
    head = `<div class="big">${fmt(r.rt)}<small>s</small></div><span class="lbl">Reaction to the gun</span>`;
    const v = r.rt < 0.12 ? 'Right on the limit.'
      : r.rt < 0.15 ? 'Elite. That is a final-winning start.'
      : r.rt < 0.2 ? 'Quicker than most people.'
      : r.rt < 0.26 ? 'A touch late.'
      : 'The field is already gone.';
    verdict = `<p class="verdict">${v}</p>
      <p class="hint">${ORD[r.place]} of 8 to react${stats.best === r.rt ? ' · new personal best' : ''}</p>
      <p class="hint">Sprint finalists usually react in 0.12–0.17 s. Sensors in the blocks time the first push on the pedals; anything under 0.100 s counts as a false start.</p>`;
  } else if (r.kind === 'anti') {
    head = `<div class="big bad">False start</div>`;
    verdict = `<p class="verdict">${fmt(r.rt)} s is faster than a human can react to the gun (under 0.100 s), so it counts as a guess. Disqualified.</p>`;
  } else if (r.kind === 'early') {
    head = `<div class="big bad">False start</div>`;
    verdict = `<p class="verdict">You went before the gun. Disqualified.</p>`;
  } else {
    head = `<div class="big bad">No start</div>`;
  }

  panel.innerHTML = `${head}${verdict}${statHTML()}
    <div class="row">
      <button class="btn" id="go" type="button">Race again</button>
      <button class="chip" id="opts" type="button">Lane</button>
      <span class="hint"><kbd>Space</kbd> to go again · timed from the gun to your press; Bluetooth audio adds delay</span>
    </div>`;
  panel.classList.remove('hide');
  $('#go').onclick = (e) => {
    e.currentTarget.blur();
    startRace();
  };
  $('#opts').onclick = (e) => {
    e.currentTarget.blur();
    resetScene();
    state = 'menu';
    crowdTarget = 0.6;
    showMenu();
  };
  canRestart = false;
  setTimeout(() => (canRestart = true), 700); // so a late press doesn't instantly restart
  state = 'done';
}

/* ---------------- sound toggle and input ---------------- */

function syncMute() {
  muteBtn.textContent = muted ? 'Sound off' : 'Sound on';
  muteBtn.setAttribute('aria-pressed', String(!muted));
  if (AC) master.gain.setTargetAtTime(muted ? 0 : 1, AC.currentTime, 0.05);
}

muteBtn.onclick = (e) => {
  muted = !muted;
  try {
    localStorage.setItem('otb-muted', muted ? '1' : '0');
  } catch (_) {}
  syncMute();
  e.currentTarget.blur();
  if (muted && window.speechSynthesis) speechSynthesis.cancel();
};

const racing = () => state === 'marks' || state === 'set' || state === 'go';

// Space / Enter: start a race from the menu, go during a race. M: mute.
addEventListener('keydown', (e) => {
  if (e.code === 'KeyM') {
    muteBtn.click();
    return;
  }
  if (e.code !== 'Space' && e.code !== 'Enter') return;
  const ae = document.activeElement;
  if (ae && ae.tagName === 'BUTTON' && !racing()) return; // let the button handle it
  e.preventDefault();
  if (e.repeat) return;
  if (state === 'menu' || state === 'done') {
    if (canRestart) startRace();
    return;
  }
  react(e.timeStamp);
});

canvas.addEventListener('pointerdown', (e) => {
  if (e.button > 0) return;
  if (racing()) {
    e.preventDefault();
    react(e.timeStamp);
  }
});

addEventListener('pointermove', (e) => {
  if (e.pointerType === 'mouse') {
    look.tx = (e.clientX / innerWidth - 0.5) * 2;
    look.ty = (e.clientY / innerHeight - 0.5) * 2;
  }
});

/* ---------------- main loop ---------------- */

let last = performance.now(), ex = 0; // ex = smoothed crowd excitement

function loop(now) {
  requestAnimationFrame(loop);
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  const t = now / 1000;

  look.x += (look.tx - look.x) * 0.06;
  look.y += (look.ty - look.y) * 0.06;

  for (const o of opps) updateRunner(o, now, dt);
  updateRunner(me, now, dt);
  const still = state === 'set' || state === 'go' ? 0.2 : state === 'marks' ? 0.5 : 1; // hold still in the blocks
  updateCamera(dt, still);
  if (AC) setWind(me.run ? me.run.v : 0);

  // trackside clock: runs from the gun, stops when the first runner crosses the line
  if (raceClock) {
    let fin = null;
    for (const r of [me, ...opps]) if (r.run && r.run.fin !== null) fin = fin === null ? r.run.t0 + r.run.fin * 1000 : Math.min(fin, r.run.t0 + r.run.fin * 1000);
    if (fin !== null && raceClock.stop === null) raceClock.stop = fin;
    const end = raceClock.stop !== null ? raceClock.stop : now;
    drawClock(Math.max(0, (end - raceClock.t0) / 1000).toFixed(raceClock.stop !== null ? 2 : 1));
  }

  ex += (crowdTarget - ex) * Math.min(1, dt * 2.5);
  crowdU.uT.value = t;
  crowdU.uEx.value = ex;
  updateFlashes(dt, state === 'marks' || state === 'set' ? 0 : ex > 1 ? 3 : 0.4);
  renderer.render(scene, camera);
}

/* ---------------- startup ---------------- */

syncMute();
loadSounds().then(() => {
  const c = $('#credits');
  if (c) c.innerHTML = creditsHTML();
});
meReset();
syncLaneText();
showMenu();
requestAnimationFrame(loop);
