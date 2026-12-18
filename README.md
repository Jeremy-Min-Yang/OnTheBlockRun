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
| `js/runners.js` | Sprinters as joints: poses (stand, crouch, marks, set), two-bone IK, running gait, sprint speed curve, keeping shoes off the pedals, the 7 rivals; built-in tube bodies until the model loads |
| `js/model.js` | Loads `runner.glb`, dresses each runner in it with their kit colours, and aims its bones along the joints every frame |
| `js/player.js` | Your body with detailed hands, and the camera at your eyes |
| `js/audio.js` | Web Audio graph, crowd, start gun and recall, spikes, wind, starter's calls (recordings or browser speech) |
| `js/game.js` | Race state machine, results and stats, menu / result panel, input, main loop, startup |
| `favicon.svg` | Tab icon shared by the series |
| `vendor/three.min.js` | three.js r128 (MIT), hosted locally so no third-party CDN sees visitors |
| `vendor/GLTFLoader.js`, `vendor/SkeletonUtils.js` | three.js r128 add-ons (MIT) for loading and copying the model |
| `runner.glb` | The runner model: low-poly, rigged, exported from `runner.blend` in Blender (glTF, deform bones only) |
| `vercel.json` | Privacy and security headers for hosting on Vercel |
| `sounds/crowd.mp3` | Looping crowd |
| `sounds/gun.mp3` | Start gun: Sound Effect by u_62htdrvg4y from Pixabay (Pixabay Content License) |
| `sounds/marks.mp3`, `sounds/set.mp3` | Starter's calls, cut from “On your marks, get set, go!” by onlysounds |

## Starter sounds

The gun is a recording (`sounds/gun.mp3`). The starter's calls are recordings too, both cut from one clip, “On your marks, get set, go!” by onlysounds: "get set" is trimmed to just "Set", and its "go" is left out because the gun starts the race. If a file is missing, the game falls back to a synthesized gun or your browser's speech voice. The files are:

- `marks.mp3`: the starter saying "On your marks"
- `set.mp3`: the starter saying "Set"

Leading and trailing silence is found and skipped automatically, so reaction time is measured from the first sound of the shot. The calls play through a stadium PA filter and reverb. Put each file's credit in `SOUND_CREDITS` at the top of `js/audio.js`; the menu shows it. Only use recordings whose licence allows it (your own, CC0, or CC BY with the credit filled in).

The `js/` files are plain scripts that share one global scope, so their order in `index.html` matters: each file can use anything defined in the files loaded before it. Startup runs from the end of `game.js`.

Race flow: `menu` → `prep` → `marks` (walk up, settle into the blocks) → `set` (hold still) → `go` (gun) → `ran` → `done`.

Every runner wears the same rigged model (`runner.glb`) in their own kit colours. Nothing is animated in the file: each frame the game poses a handful of joints (pelvis, chest, head, ankles, toes, wrists, fingertips), solves knees and elbows by IK, and aims the model's bones along them. The skeleton sizes in `js/runners.js` are the model's own. Your own view keeps detailed hands and hides your head. Speed follows `v(t) = vmax (1 − e^(−t/τ))`, which gives a realistic 100 m time of about 9.9 s.

## Privacy

The game collects nothing. Your lane, mute setting and start history are saved only in your own browser (`localStorage`) and never leave your device. The page loads every file from this site, with no analytics, cookies, fonts or CDN requests to anyone else. If a starter recording is missing, the calls use your browser's built-in speech voice.
