# Performance

The game is GPU-bound. Almost every millisecond of frame time is spent drawing: shadows, grass, post
processing and the number of pixels on screen. The simulation — soldiers, ballistics, AI, physics and, in
multiplayer, the replication layer — is a rounding error next to that (`npm run bench:net`: 0.06 ms at 48
entities, 0.21 ms at 330).

## What changed after the "even the menu is laggy" report

| what was wrong | what it does now |
| --- | --- |
| the main menu rendered the whole battlefield at gameplay quality — full resolution, AO, bloom, MSAA, shadows every other frame — at display refresh rate, with no frame governor | the menu renders at 62 % of the pixels, with post-processing off, shadows frozen and a 30 fps cap; the budget is handed back the moment you deploy |
| every launch called `settings()` with `quality: 'high'`, which **overwrote the tier the renderer had calibrated for the machine** | QUALITY defaults to `AUTO · MATCH MY HARDWARE`: the calibrated tier stands, and the governor keeps adjusting it |
| the quality governor only dropped a tier once dynamic resolution was already pinned at 0.56 | it now drops a tier as soon as resolution is below 0.8 and the frame is still over 23 ms, and sooner at 0.6 |
| the build inlined 34 MB of models and textures as base64 into one 30 MB `index.html`; the browser parsed all of it and kept it in the JS heap | `npm run build` ships a 448-byte `index.html`, a 1.6 MB script and 23 MB of separate, cacheable assets that are fetched in parallel and never live in the JS heap |
| 71 audio clips were fetched and decoded in one `Promise.all` burst | six at a time, so the main thread stays responsive while the audio loads |

## If it still runs slow

1. Look at the bottom-right tag: **FPS · frame ms**. Under ~40 FPS the tag turns red.
2. Open the field menu → SETTINGS.
   * **QUALITY** — `low` if you are on integrated graphics. `AUTO` re-measures and can be trusted.
   * **RENDER RESOLUTION** — the cheapest lever there is. 75 % is close to invisible; 50 % is a big win.
   * **DYNAMIC RESOLUTION** — leave on. It trims pixels when frame time rises and gives them back when it falls. Geometry and simulation are untouched.
3. Close other tabs, and do not run two copies of the game in one browser: each window renders the whole
   battle, so a second window halves both frame rates.
4. A 60 Hz display only needs 16.7 ms per frame. If the tag reads 30 FPS / 33 ms, the renderer is the
   bottleneck, not the network — see `MULTIPLAYER.md` for the network readout.

## Build shapes

* `npm run build` — the normal build that GitHub Pages serves: small HTML + separate cached assets.
* `npm run build:single` — one self-contained `index.html` with every asset base64-inlined (~30 MB). It is
  convenient to hand around on a stick, but it loads slowly and costs memory, so it is not the default.
