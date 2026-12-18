/* Audio: Web Audio graph, the crowd (sounds/crowd.mp3 plus synthesized murmur), the start gun and recall,
   spikes on the track, wind, and the starter's calls.
   The AudioContext is created on the first race start (needs a user gesture).

   Recorded starter sounds are optional. Drop these into sounds/ and they replace the built-in ones:
     gun.mp3    one starter-gun shot (else a synthesized shot)
     marks.mp3  the starter saying "On your marks" (else the browser's speech voice)
     set.mp3    the starter saying "Set" (else the browser's speech voice)
   Leading silence is skipped automatically, so the shot lands exactly when the reaction clock starts.
   Put each file's credit in SOUND_CREDITS so it shows on the menu.

   Graph:  sources -> bus -> master (mute) -> speakers
           sources -> revIn -> convolver (open stadium: long tail plus echoes off the stands) -> master
           starter's calls -> paIn (stadium PA speaker EQ) -> bus */

let AC = null, master, bus, revIn, paIn, crowdG, crowdFileG, noiseBuf, windG = null;
let muted = false, crowdLevel = 0, crowdTarget = 0.6; // crowdTarget: how loud / excited the crowd should be
try {
  muted = localStorage.getItem('otb-muted') === '1';
} catch (e) {}

// loaded from sounds/<name>.mp3
const SLOTS = ['crowd', 'gun', 'marks', 'set'];
// marks.mp3 and set.mp3 are both cut from this one recording ("get set" trimmed to "set", its "go" left out)
const CALLS_CREDIT = '“On your marks, get set, go!” by onlysounds';
// credit line for each recording you add, shown on the menu, e.g. '“Starter pistol” by Name, via Freesound (CC BY 4.0)'
const SOUND_CREDITS = { gun: 'Sound Effect by u_62htdrvg4y from Pixabay', marks: CALLS_CREDIT, set: CALLS_CREDIT };
const raw = {}, bufs = {}; // raw = fetched bytes, bufs = decoded AudioBuffers
const spans = {}; // {s, e}: first and last audible second of each recording
let crowdSrc = null, callNode = null;

// stadium impulse response: decaying stereo noise with a few slap-back echoes from the stands
function ir(sec) {
  const r = AC.sampleRate, n = Math.floor(r * sec), b = AC.createBuffer(2, n, r);
  const echoes = [[0.19, 0.5], [0.33, 0.32], [0.52, 0.22], [0.86, 0.12]];
  for (let c = 0; c < 2; c++) {
    const d = b.getChannelData(c);
    for (let i = 0; i < n; i++) {
      const t = i / n;
      d[i] = (Math.random() * 2 - 1) * Math.pow(1 - t, 4) * 0.55 * (i < r * 0.02 ? i / (r * 0.02) : 1);
    }
    for (const [at, g] of echoes) {
      const i0 = Math.floor((at + (c ? 0.011 : 0)) * r);
      for (let k = 0; k < r * 0.03 && i0 + k < n; k++) d[i0 + k] += (Math.random() * 2 - 1) * g * Math.exp(-k / (r * 0.006));
    }
  }
  return b;
}

function initAudio() {
  if (AC) return;
  const C = window.AudioContext || window.webkitAudioContext;
  if (!C) return;
  try {
    AC = new C();
  } catch (e) {
    AC = null;
    return;
  }
  master = AC.createGain();
  master.gain.value = muted ? 0 : 1;
  master.connect(AC.destination);

  bus = AC.createGain();
  bus.connect(master);

  const rev = AC.createConvolver();
  rev.buffer = ir(3.2);
  revIn = AC.createGain();
  revIn.gain.value = 0.5;
  revIn.connect(rev);
  rev.connect(master);

  // stadium PA colouring for the starter's calls
  {
    const hp = AC.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 180;
    const pk = AC.createBiquadFilter();
    pk.type = 'peaking';
    pk.frequency.value = 2500;
    pk.gain.value = 3;
    pk.Q.value = 0.8;
    hp.connect(pk);
    pk.connect(bus);
    paIn = hp;
  }

  // 4 s of looping white noise, the raw material for most synthesized sounds
  noiseBuf = AC.createBuffer(2, AC.sampleRate * 4, AC.sampleRate);
  for (let c = 0; c < 2; c++) {
    const d = noiseBuf.getChannelData(c);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }

  // recorded crowd
  crowdFileG = AC.createGain();
  crowdFileG.gain.value = 0;
  crowdFileG.connect(bus);

  // synthesized murmur: filtered noise layers plus random voices
  crowdG = AC.createGain();
  crowdG.gain.value = 0;
  crowdG.connect(bus);
  const cs = AC.createGain();
  cs.gain.value = 0.3;
  crowdG.connect(cs);
  cs.connect(revIn);
  const layer = (type, f, q, g) => {
    const s = nz();
    const fl = AC.createBiquadFilter();
    fl.type = type;
    fl.frequency.value = f;
    fl.Q.value = q;
    const gn = AC.createGain();
    gn.gain.value = g;
    s.connect(fl);
    fl.connect(gn);
    gn.connect(crowdG);
    s.start(0, Math.random() * 3);
  };
  layer('bandpass', 650, 0.6, 0.6);
  layer('lowpass', 360, 0.7, 0.75);
  layer('bandpass', 1500, 1.3, 0.2);

  // wind past your ears while you run
  {
    const s = nz();
    const f = AC.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = 500;
    f.Q.value = 0.4;
    windG = AC.createGain();
    windG.gain.value = 0;
    s.connect(f);
    f.connect(windG);
    windG.connect(bus);
    s.start();
  }

  setInterval(audioTick, 60);
  for (const id of SLOTS) if (raw[id]) decodeSlot(id);
}

/* ---------------- synthesized sounds ---------------- */

function nz() {
  const s = AC.createBufferSource();
  s.buffer = noiseBuf;
  s.loop = true;
  return s;
}

function panner(p = rand(-0.9, 0.9)) {
  if (AC.createStereoPanner) {
    const n = AC.createStereoPanner();
    n.pan.value = clamp(p, -1, 1);
    return n;
  }
  return AC.createGain();
}

// one murmuring voice in the crowd
function voice() {
  const t = AC.currentTime, d = rand(0.12, 0.45), s = nz();
  const f1 = AC.createBiquadFilter(), f2 = AC.createBiquadFilter();
  f1.type = f2.type = 'bandpass';
  const a = rand(300, 800);
  f1.frequency.setValueAtTime(a, t);
  f1.frequency.linearRampToValueAtTime(a * rand(0.8, 1.25), t + d);
  f2.frequency.value = rand(1000, 2400);
  f1.Q.value = 6;
  f2.Q.value = 8;
  const g = AC.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(rand(0.6, 1.4), t + 0.04);
  g.gain.setTargetAtTime(0, t + d * 0.6, d * 0.3);
  const p = panner();
  s.connect(f1);
  s.connect(f2);
  f1.connect(g);
  f2.connect(g);
  g.connect(p);
  p.connect(crowdG);
  s.start(t, rand(0, 3.5));
  s.stop(t + d + 0.6);
}

function cough() {
  const t = AC.currentTime, s = nz();
  const f = AC.createBiquadFilter();
  f.type = 'bandpass';
  f.frequency.value = rand(350, 700);
  f.Q.value = 2;
  const g = AC.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(0.08, t + 0.02);
  g.gain.exponentialRampToValueAtTime(0.001, t + 0.25);
  const p = panner();
  s.connect(f);
  f.connect(g);
  g.connect(p);
  p.connect(bus);
  const r = AC.createGain();
  r.gain.value = 0.8;
  g.connect(r);
  r.connect(revIn);
  s.start(t, rand(0, 3));
  s.stop(t + 0.3);
}

// every 60 ms: ease the crowd toward crowdTarget, sprinkle voices and coughs
function audioTick() {
  if (!AC) return;
  const t = AC.currentTime;
  crowdLevel += (crowdTarget - crowdLevel) * 0.09;
  const file = !!bufs.crowd;
  // the recording carries the roar; the synthesized bed fills the quiet moments
  crowdFileG.gain.setTargetAtTime(file ? Math.pow(clamp(crowdLevel, 0, 1.4), 1.6) * 0.75 : 0, t, 0.2);
  crowdG.gain.setTargetAtTime(file ? Math.min(crowdLevel, 0.5) * 0.22 : crowdLevel * 0.3, t, 0.25);
  if (Math.random() < crowdLevel * 0.6) voice();
  if (crowdLevel < 0.2 && Math.random() < 0.01) cough();
}

// One shot at AudioContext time t: a crack, a burst of filtered noise and a low thump.
// It plays from the speaker behind every block (yours dry and close, the others a few ms later).
function shotAt(t, level = 1) {
  const out = AC.createGain();
  out.gain.value = level;
  out.connect(bus);
  const r = AC.createGain();
  r.gain.value = bufs.gun ? 0.45 : 1.1; // a recording already carries its own echo
  out.connect(r);
  r.connect(revIn);
  const env = AC.createGain();
  env.connect(out);
  const srcs = [];

  if (bufs.gun) {
    // the recording, started so its first sound lands exactly on t
    const src = AC.createBufferSource();
    src.buffer = bufs.gun;
    src.connect(env);
    src.start(t, Math.max(0, spans.gun.s - 0.002));
    srcs.push(src);
  } else {
    synthShot(t, env, srcs);
    laneSpeakers(env, out); // delayed copies would smear a recording's own echo, so synth only
  }
  return {
    cancel() {
      try {
        env.gain.cancelScheduledValues(0);
        env.gain.value = 0;
        srcs.forEach((s) => s.stop());
      } catch (e) {}
    },
  };
}

// synthesized shot into env: a crack, a burst of filtered noise and a low thump
function synthShot(t, env, srcs) {
  const crack = nz(), ch = AC.createBiquadFilter(), cg = AC.createGain();
  ch.type = 'highpass';
  ch.frequency.value = 1800;
  cg.gain.setValueAtTime(0, t);
  cg.gain.linearRampToValueAtTime(0.9, t + 0.0015);
  cg.gain.exponentialRampToValueAtTime(0.001, t + 0.08);
  crack.connect(ch);
  ch.connect(cg);
  cg.connect(env);
  crack.start(t, rand(0, 3));
  crack.stop(t + 0.1);
  srcs.push(crack);

  const body = nz(), bl = AC.createBiquadFilter(), bg = AC.createGain();
  bl.type = 'lowpass';
  bl.frequency.setValueAtTime(2600, t);
  bl.frequency.exponentialRampToValueAtTime(400, t + 0.3);
  bg.gain.setValueAtTime(0, t);
  bg.gain.linearRampToValueAtTime(1.0, t + 0.002);
  bg.gain.exponentialRampToValueAtTime(0.001, t + 0.38);
  body.connect(bl);
  bl.connect(bg);
  bg.connect(env);
  body.start(t, rand(0, 3));
  body.stop(t + 0.4);
  srcs.push(body);

  const o = AC.createOscillator(), og = AC.createGain();
  o.frequency.setValueAtTime(130, t);
  o.frequency.exponentialRampToValueAtTime(42, t + 0.15);
  og.gain.setValueAtTime(0.9, t);
  og.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
  o.connect(og);
  og.connect(env);
  o.start(t);
  o.stop(t + 0.25);
  srcs.push(o);
}

// the same sound from the speakers behind the other blocks, a few ms later and quieter with distance
function laneSpeakers(env, out) {
  for (let k = 1; k <= 7; k++) {
    for (const sg of [-1, 1]) {
      const lane = ME + sg * k;
      if (lane < 1 || lane > 8) continue;
      const dl = AC.createDelay(0.1), g = AC.createGain(), p = panner(sg * Math.min(1, k * 0.25));
      dl.delayTime.value = Math.hypot(LW * k, 1.2) / 343;
      g.gain.value = 0.4 / k;
      env.connect(dl);
      dl.connect(g);
      g.connect(p);
      p.connect(out);
    }
  }
}

// the start gun at AudioContext time t; returns {cancel}
function gunAt(t) {
  return shotAt(t, 1);
}

// recall: a second gun, two quick shots, after a false start
function recallGun() {
  if (!AC) return;
  shotAt(AC.currentTime + 0.02, 0.85);
  shotAt(AC.currentTime + 0.3, 0.85);
}

// spikes biting into the track. Loud for your own feet, quieter with distance for the others.
const _fsV = V(0, 0, 0);
function footstep(r, v) {
  if (!AC || muted) return;
  const mine = r === me;
  let gain = 0.55, pan = 0;
  if (!mine) {
    _fsV.set(r.g.position.x + r.J.pel.x, 0.3, r.J.pel.z);
    const d = _fsV.distanceTo(camera.position);
    gain = 0.4 / (1 + d * 0.8);
    if (gain < 0.015) return;
    pan = clamp((r.g.position.x - camera.position.x) / 4, -1, 1);
  }
  gain *= 0.6 + 0.4 * Math.min(1, v / 8);
  const t = AC.currentTime, s = nz(), f = AC.createBiquadFilter(), g = AC.createGain(), p = panner(pan);
  f.type = 'bandpass';
  f.frequency.value = rand(2200, 3400);
  f.Q.value = 1.4;
  g.gain.setValueAtTime(gain, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + 0.045);
  s.connect(f);
  f.connect(g);
  g.connect(p);
  p.connect(bus);
  s.start(t, rand(0, 3));
  s.stop(t + 0.06);
  if (mine) {
    const o = AC.createOscillator(), og = AC.createGain();
    o.frequency.setValueAtTime(90, t);
    o.frequency.exponentialRampToValueAtTime(50, t + 0.06);
    og.gain.setValueAtTime(0.35, t);
    og.gain.exponentialRampToValueAtTime(0.001, t + 0.08);
    o.connect(og);
    og.connect(bus);
    o.start(t);
    o.stop(t + 0.1);
  }
}

function setWind(v) {
  if (windG) windG.gain.setTargetAtTime(Math.pow(clamp(v / 12, 0, 1), 2) * 0.22, AC.currentTime, 0.15);
}

// false start buzzer under the recall
function buzzer() {
  if (!AC) return;
  const t = AC.currentTime + 0.5, g = AC.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(0.12, t + 0.02);
  g.gain.setValueAtTime(0.12, t + 0.6);
  g.gain.linearRampToValueAtTime(0, t + 0.65);
  const lp = AC.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 1400;
  lp.connect(g);
  g.connect(bus);
  g.connect(revIn);
  for (const f of [140, 147]) {
    const o = AC.createOscillator();
    o.type = 'sawtooth';
    o.frequency.value = f;
    o.connect(lp);
    o.start(t);
    o.stop(t + 0.7);
  }
}

// the crowd's disappointed "ooh" after a false start
function ooh() {
  if (!AC) return;
  const t = AC.currentTime, s = nz();
  const g = AC.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(0.5, t + 0.3);
  g.gain.linearRampToValueAtTime(0, t + 1.7);
  for (const [a, b, q] of [[700, 430, 5], [1150, 820, 6]]) {
    const f = AC.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.setValueAtTime(a, t);
    f.frequency.linearRampToValueAtTime(b, t + 1.5);
    f.Q.value = q;
    s.connect(f);
    f.connect(g);
  }
  g.connect(bus);
  g.connect(revIn);
  s.start(t, rand(0, 2));
  s.stop(t + 1.8);
}

/* ---------------- the starter's calls ---------------- */

// best available English text-to-speech voice
function pickVoice() {
  const vs = (window.speechSynthesis && speechSynthesis.getVoices()) || [];
  const prefs = [/Ryan.*Natural/i, /Thomas.*Natural/i, /Guy.*Natural/i, /Christopher.*Natural/i, /Eric.*Natural/i,
    /Natural.*English/i, /Google UK English Male/i, /Daniel/i, /Google US English/i, /Arthur|George|Mark|David/i];
  for (const re of prefs) {
    const v = vs.find((x) => re.test(x.name) && /^en/i.test(x.lang));
    if (v) return v;
  }
  return vs.find((x) => /^en/i.test(x.lang)) || null;
}
if (window.speechSynthesis) speechSynthesis.getVoices(); // start loading the voice list early

// Speak text. onStart runs when the voice begins (or right away without speech), onEnd when it has finished
// (also after a timeout, in case speech never reports back).
function say(text, onStart, onEnd, maxMs = 2600) {
  let started = false, done = false;
  const st = () => {
    if (!started) {
      started = true;
      if (onStart) onStart();
    }
  };
  const fin = () => {
    st();
    if (!done) {
      done = true;
      if (onEnd) onEnd();
    }
  };
  const S = window.speechSynthesis;
  if (muted || !S || !window.SpeechSynthesisUtterance) {
    st();
    setTimeout(fin, 900);
    return;
  }
  try {
    const u = new SpeechSynthesisUtterance(text);
    const v = pickVoice();
    if (v) {
      u.voice = v;
      u.lang = v.lang;
    } else u.lang = 'en-GB';
    const good = v && /Natural|Google|Daniel/i.test(v.name);
    u.rate = good ? 0.9 : 0.8;
    u.pitch = good ? 0.92 : 0.75;
    u.volume = 1;
    u.onstart = st;
    u.onend = fin;
    u.onerror = fin;
    S.cancel();
    S.speak(u);
    setTimeout(st, 500);
    setTimeout(fin, maxMs);
  } catch (e) {
    st();
    setTimeout(fin, 900);
  }
}

// A starter's call: the recording sounds/<id>.mp3 through the PA if there is one, else the speech voice.
// onStart runs as the voice begins, onEnd when it has finished.
function starterCall(id, text, onStart, onEnd, maxMs) {
  if (AC && bufs[id] && !muted) {
    const S = spans[id], src = AC.createBufferSource(), g = AC.createGain();
    src.buffer = bufs[id];
    src.connect(g);
    g.connect(paIn);
    const r = AC.createGain();
    r.gain.value = 0.6;
    g.connect(r);
    r.connect(revIn);
    src.start(AC.currentTime + 0.02, Math.max(0, S.s - 0.02));
    callNode = src;
    setTimeout(() => onStart && onStart(), 40);
    setTimeout(() => onEnd && onEnd(), (S.e - S.s) * 1000 + 80);
    return;
  }
  say(text, onStart, onEnd, maxMs);
}

// silence the starter mid-call (false start)
function stopCalls() {
  if (callNode) {
    try {
      callNode.stop();
    } catch (e) {}
    callNode = null;
  }
  if (window.speechSynthesis) speechSynthesis.cancel();
}

/* ---------------- sound files ---------------- */

async function loadSounds() {
  await Promise.all(SLOTS.map(async (id) => {
    try {
      const r = await fetch('sounds/' + id + '.mp3');
      if (r.ok && /audio|octet-stream/i.test(r.headers.get('content-type') || '')) {
        raw[id] = await r.arrayBuffer();
        if (AC) await decodeSlot(id);
      }
    } catch (e) {}
  }));
}

// {s, e}: first and last sample in the first maxSec seconds louder than rel x the peak there
function span(b, rel, maxSec = 30) {
  const sr = b.sampleRate, n = Math.min(b.length, Math.floor(sr * maxSec));
  const ch = [...Array(b.numberOfChannels)].map((_, c) => b.getChannelData(c));
  let pk = 0;
  for (let i = 0; i < n; i++) for (const d of ch) pk = Math.max(pk, Math.abs(d[i]));
  let s = 0, e = n - 1;
  if (pk > 0) {
    const th = pk * rel, lvl = (i) => Math.max(...ch.map((d) => Math.abs(d[i])));
    while (s < n - 1 && lvl(s) <= th) s++;
    while (e > s && lvl(e) <= th) e--;
  }
  return { s: s / sr, e: e / sr };
}

async function decodeSlot(id) {
  try {
    bufs[id] = await AC.decodeAudioData(raw[id].slice(0));
  } catch (e) {
    delete bufs[id];
    return;
  }
  if (id !== 'crowd') {
    spans[id] = span(bufs[id], id === 'gun' ? 0.1 : 0.02);
    return;
  }
  // the crowd: one endless loop; its level follows crowdLevel in audioTick
  const b = bufs.crowd, lead = span(b, 0.02, 3).s;
  crowdSrc = AC.createBufferSource();
  crowdSrc.buffer = b;
  crowdSrc.loop = true;
  crowdSrc.loopStart = Math.min(b.duration - 1, lead + 2.5);
  crowdSrc.loopEnd = b.duration - 0.05;
  crowdSrc.connect(crowdFileG);
  crowdSrc.start(AC.currentTime + 0.05, crowdSrc.loopStart);
}

// menu credit line: the crowd, then each starter recording that loaded, else what stands in for it
function creditsHTML() {
  const c = (id, fallback) => (raw[id] ? SOUND_CREDITS[id] || 'recording in sounds/' + id + '.mp3' : fallback);
  const calls = raw.marks || raw.set
    ? 'Starter: ' + [c('marks', 'browser speech voice'), c('set', 'browser speech voice')].filter((x, i, a) => a.indexOf(x) === i).join(', ')
    : "Starter's calls use your browser's speech voice";
  return `<b>Sound credits</b> · Crowd: “Stadium Roar (concert)” by MrMark81, via Pixabay · ${calls} · Gun: ${c('gun', 'made for this game')} · Spikes and other effects made for this game.`;
}
