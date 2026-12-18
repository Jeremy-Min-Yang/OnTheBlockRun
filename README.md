# OnTheBlockRun

A 3D sprint-start reaction game (Three.js r128), the running version of OnTheBlockSwim. You see a 100 m final through a sprinter's eyes in the starting blocks of a floodlit stadium. Settle in on "On your marks", rise on "Set", then press Space or tap the instant the gun fires. Moving before the gun is a false start, and so is reacting in under 0.100 s: World Athletics counts anything faster as a guess.

Run it from a local web server. The page fetches `sounds/crowd.mp3`, which browsers block when you open the file directly:

```sh
python3 -m http.server 8000   # then open http://localhost:8000
```

The folder is self-contained, so it can be deployed on its own (for example as a separate Vercel project with this folder as its root).

## Files

| File | What it does |
|------|--------------|
| `index.html` | Page markup and the script load order |
| `css/style.css` | Vignette, caption, menu and result panel (same look as the swim game) |
| `js/core.js` | Math helpers, renderer, scene, camera, `box` / `bar` / `tubeGeo` / `orient` geometry helpers |
| `js/track.js` | Saved lane, track layout constants, the floor shader (lanes, lines, infield, hurdle marks), starting blocks, lane boxes, finish posts, trackside clock, trackside wall |
| `js/stadium.js` | Night sky, stands swept round the oval, the crowd (bounce in the vertex shader), floodlight masts, big screen (`drawBoard`), lighting |
| `js/effects.js` | Floodlight glow, camera flashes in the stands, blob shadows |
| `js/runners.js` | Procedural sprinters: joint poses (stand, crouch, marks, set), two-bone IK, running gait, sprint speed curve, the 7 rivals |
| `js/player.js` | Your body with detailed hands, and the camera at your eyes |
| `js/audio.js` | Web Audio graph, crowd, start gun and recall, spikes, wind, starter's calls (recordings or browser speech) |
| `js/game.js` | Race state machine, results and stats, menu / result panel, input, main loop, startup |
| `favicon.svg` | Tab icon shared by the series |
| `vendor/three.min.js` | three.js r128 (MIT), hosted locally so no third-party CDN sees visitors |
| `vercel.json` | Privacy and security headers for hosting on Vercel |
| `sounds/crowd.mp3` | Looping crowd |
| `sounds/gun.mp3` | Start gun: Sound Effect by u_62htdrvg4y from Pixabay (Pixabay Content License) |

## Starter sounds

The gun is a recording (`sounds/gun.mp3`). The starter's calls, "On your marks" and "Set", use your browser's speech voice. If a file is missing, the game falls back to a synthesized gun or the speech voice. To use recordings of the calls, add them to `sounds/` and add their names to `SLOTS` at the top of `js/audio.js`:

- `marks.mp3`: the starter saying "On your marks"
- `set.mp3`: the starter saying "Set"

Leading and trailing silence is found and skipped automatically, so reaction time is measured from the first sound of the shot. The calls play through a stadium PA filter and reverb. Put each file's credit in `SOUND_CREDITS` at the top of `js/audio.js`; the menu shows it. Only use recordings whose licence allows it (your own, CC0, or CC BY with the credit filled in).

The `js/` files are plain scripts that share one global scope, so their order in `index.html` matters: each file can use anything defined in the files loaded before it. Startup runs from the end of `game.js`.

Race flow: `menu` → `prep` → `marks` (walk up, settle into the blocks) → `set` (hold still) → `go` (gun) → `ran` → `done`.

The runners have no model file: each body is built from tubes and posed every frame from a handful of joints (pelvis, chest, head, ankles, toes, wrists, fingertips), with knees and elbows solved by IK. Speed follows `v(t) = vmax (1 − e^(−t/τ))`, which gives a realistic 100 m time of about 9.9 s.

## Privacy

The game collects nothing. Your lane, mute setting and start history are saved only in your own browser (`localStorage`) and never leave your device. The page loads every file from this site, with no analytics, cookies, fonts or CDN requests to anyone else. The starter's calls use your browser's built-in speech voice.
