# Recorded audio and asset provenance

All runtime assets are local. No runtime service is called. The older processed audio files were decoded from local MP3 data and mastered into mono 44.1 kHz MP3s. The project-supplied `gunsounds/` takes are bundled unchanged, including stereo MP3 and WAV; playback gain, distance filtering and reverb are applied by the mixer. Synthetic processing (filtering, mixing, reverberation, sub-bass and loop crossfades) is layered over the older recordings; the underlying reports are real field recordings.

## Project-supplied gunshot recordings

These files are used directly and unchanged from the repository's `gunsounds/` folder: https://github.com/inbeta01xxx32/zarechensk/tree/main/gunsounds. The supplied README does not state a separate author or licence, so no additional licence is inferred here.

- **AKM and AK-74M:** `akm_outdoors.mp3` outdoors and `akm_indoor.wav` indoors. Both weapon definitions share the `ak` sound family, as requested; `akm_auto4shots.mp3` is used for distant rifle-burst ambience.
- **PKM:** `pkm_single.mp3` for each round and `pkm_auto.mp3` for distant machine-gun-burst ambience.
- **SVD Dragunov:** `svd_fire.mp3`.
- **PM Makarov:** `makarov_fire.mp3`.

The mixer applies per-shot gain, distance delay/air absorption and indoor or outdoor reverb. No matching Mosin or RPG recording is present in `gunsounds/`; those families retain the separately documented recordings below.

## Project-supplied grenade recording

`explosionsounds/grenade.mp3` is bundled unchanged from the repository's [explosionsounds folder](https://github.com/inbeta01xxx32/zarechensk/tree/main/explosionsounds). It is used for hand-grenade and VOG detonations. The supplied README does not state an author or licence, so no additional licence is inferred here.

## Recorded firearm reports — CC0 1.0

The legacy processed single-take cuts in **Sidekick Sounds** (https://github.com/blkpanfa/sidekick-sounds) remain in the bundle for families without supplied replacements and for direct effects. Their manifest identifies the original **Free Firearm Sound Library** recordings by Ben Jaszczak, Brian Nelson, Kevin Heras and Matthew Nanney (https://opengameart.org/content/the-free-firearm-sound-library). The takes were trimmed at their onsets, filtered, levelled and encoded locally as mono 44.1 kHz MP3s. Far layers are filtered versions of those same takes. The project-supplied takes above are separate from this CC0 statement.

- **Legacy AKM / AK-74M takes:** AK-47 near and mid takes (`ak-47-near-shot1–4`, `ak-47-mid-shot1–2`). The current supplied AKM path uses the project recordings above; no exact AK-74M recording is claimed.
- **Legacy PKM takes:** PPSh-41 near/mid takes (`ppsh-near-shot1–3`, `ppsh-mid-shot1`), retained in the asset bundle. This is a stand-in, not a PKM recording.
- **Legacy/direct SVD takes:** Tikka T3 near/mid takes (`tikka-near-shot1–2`, `tikka-mid-shot1`), a disclosed bolt-action stand-in.
- **Mosin M91/30:** Mosin-Nagant near/mid takes (`mosin-nagant-near-shot1–3`, `mosin-nagant-mid-shot1`).
- **Legacy PM Makarov takes:** Walther PPQ 9 mm near/mid takes (`walther-ppq-near-shot1–3`, `walther-ppq-mid-shot1`), a disclosed stand-in retained in the asset bundle.
- **RPG-7V2:** Atlesque's CC0 processed `shot-rpg-1` and `shot-rpg-2` (https://github.com/atlesque/mbp-scrum-city). Those files combine a Mossberg 190 report from the Free Firearm Sound Library above, `boost_0.mp3` by **ezduzziteh** (https://opengameart.org/content/boost-or-launch-or-thruster-sound-effect), and `missile.wav` by **mikeask** (https://opengameart.org/content/missile-sound). They are not represented as an actual RPG-7 firing recording; the processing chain is documented by Atlesque.

## Recorded explosions — CC0 1.0

The `exp0–exp3` and `exp_far0–exp_far2` files are processed from the USC Cinema / Sunset Editorial explosion collections preserved on the Internet Archive:
- https://archive.org/details/SSE_Library_EXPLOSIONS — **CC0 1.0 Universal**.
- https://archive.org/details/Red_Library_Explosions — **CC0 1.0 Universal**.

The local processing chain is the OpenSpace game's CC0 `vehicle_boom` set (https://github.com/wr-max52/openspace-game), mixed to mono, high-passed at 30 Hz, trimmed to three seconds and encoded here. The archive licence pages were checked directly; the recordings are real explosion takes, not synthesized booms.

## Freesound CC0 previews (source ID / author ID as hosted)
Drone motors: 383852/2278166, 854466/71257, 677833/5287430, 680584/9405507.
Distant battle: 404334/6090639, 823852/10983022, 675591/2524442.
Artillery: 486027/2524442. (The current `exp*` explosion files use the USC/Sunset Editorial sources listed above instead.)
Vehicle engines: 187676/71257, 186934/545448. Bullet crack/flyby: 855248/71257, 505238/150886.
Ricochets: 345413/4038846, 392975/5937039, 30932/15696. Shell: 773860/15468302.
Body falls: 504626/4437257, 504617/7704891. Wind/field: 370808/2774517, 579557/1166611. Rain: 371710/6512973.
Impact/foley: 789388/15956618, 319222/3443504, 319229/3443504.
Radio: 760245/16236894, 47646/545448. Pain grunts: 547209/129727, 874593/13888274, 554443/6512859, 517847/11074083.
Original previews: `https://cdn.freesound.org/previews/<first three digits>/<id>_<author>-hq.mp3`.

## OpenGameArt
- AKM mesh and 4K PBR set: https://opengameart.org/content/akm — CC0.
- Various small arms (Dragunov): https://opengameart.org/content/various-small-arms-assault-rifles-sniper-pistol — CC0 / CC-BY 3.0 as listed by the author.
- Elite equipped soldier: https://opengameart.org/content/elite-soldier-model — hackcraft.de and LeeZH, CC-BY 3.0. Re-rigged, retextured, decimated and animated with a compatible Mixamo skeleton in this project.
- First-person arm mesh: three.js Soldier.glb (Mixamo-derived), arms isolated and recoloured.
- Gun reload sounds: SpringySpringo, CC0, https://opengameart.org/content/gun-reload-sounds and https://opengameart.org/content/gun-reload-sound-effects
- Fantozzi footsteps, CC0: https://opengameart.org/content/fantozzis-footsteps-grasssand-stone
- Corsica_S snow footsteps, CC0: https://opengameart.org/content/42-snow-and-gravel-footsteps

## Poly Haven — CC0 1.0
Ground: withered_grass, forest_leaves_02, brown_mud_03, dirt, asphalt_04, snow_02.
Structures: weathered_plank_siding, wood_planks_grey, worn_brick_wall, red_brick_03, concrete_wall_007, rusty_corrugated_iron, grey_plaster_02, damaged_plaster, green_metal_rust.
Foliage atlas: fir_tree_01, pine_tree_01, shrub_03, grass_medium_01 photographs and alpha maps; composed into new cards with RGB alpha-edge bleed.
Skies: overcast_soil_puresky, kloofendal_48d_partly_cloudy_puresky, belfast_sunset_puresky, qwantani_night_puresky, kloofendal_misty_morning_puresky.
Props: ammo_box, old_military_crate, concrete_road_barrier, Barrel_01, cement_bag, tree_stump_01.
Scanned firearms (CC0): service_pistol (PM Makarov stand-in) and bolt_action_rifle_7_62 (Mosin M38 stand-in) — decimated to 2.9k / 3.4k triangles, accessories removed and textures reduced to 512 / 768 px.

## Real weapon and aircraft models

The following assets are redistributed with their original attribution and licence. Geometry was reoriented/scaled or split for first-person, infantry and projectile use; some textures were resized and embedded in standalone GLB files. Materials and attachment points were adapted for the game. No endorsement by the authors is implied.

### CC0 1.0 — realistic aircraft

Source: https://github.com/civ-clone/models-realistic-cc0 — `models/bomber.glb`, dedicated to the public domain under CC0 1.0. Author **dom111 / civ.one**. The repository and embedded GLB metadata state that this model was AI-generated in Meshy on a paid plan and dedicated to the public domain. It is used as the realistic four-engine strategic bomber, scaled and reoriented for gameplay. No national insignia or real-unit endorsement is implied.

The Shahed-like fixed-wing drone is an original procedural gameplay approximation in `src/game/models.ts` (delta wing, fuselage, wingtip rudders and an animated two-blade pusher propeller), not an exact Shahed-136 CAD asset and not the civ flying-wing mesh.

### CC BY 4.0 — Aegis Protocol collection

Source: https://github.com/Langspan/aegis-protocol — `assets/CREDITS.txt` and `assets/models/`.
Licence: https://creativecommons.org/licenses/by/4.0/

- **Low-Poly PKM** — TastyTony. https://sketchfab.com/3d-models/626082c669c740efa06e03c63b7bc2d9 — 14.2k→3.4k triangles; 1.19 m; shared weapon atlas.
- **AK-74M** — FJH. https://sketchfab.com/3d-models/9084c3bae8224d338103997bc3101480 — 17.6k→3.3k triangles; shared weapon atlas.
- **SVD** (infantry model) — WillyG99. https://sketchfab.com/3d-models/d4a9412275aa4974b146ad8ce9dc5fc2 — 40.5k→3.4k triangles; shared weapon atlas.

### CC BY 4.0 — Kalkune 16 collection

Source: https://github.com/edgarMeinart/kalkune-16 — `web/public/LICENSE_weapons.txt`, `web/public/weapons.glb`, `blender/tex/props/`.
Licence: https://creativecommons.org/licenses/by/4.0/

- **RPG-7 Animations / RPG-7 and PG-7V** — TheParaziT. https://sketchfab.com/3d-models/rpg-7-animations-f2bef085e0164a34a4b090c73dcdc3f5
- **Pistol Makarov PM** — Sir Erdees. https://sketchfab.com/3d-models/pistol-makarov-pm-b5a06d8ebdcb4c228c3298038606f787
- **SVD_FULL / SVD with PSO-1** (first-person model) — binh6675. https://sketchfab.com/3d-models/svd-full-306d7c8a716f411cb73e28dfaaa16581

### Mosin-Nagant M91/30 — MIT

- **Mosin-Nagant M91/30** — The Blender 3D Modeling Workshop contributors, copyright 2026. https://github.com/Teerth-Sonawani/blender-3d-modeling-workshop — `models/mosin-nagant-m91-30/exports/mosin-nagant-m91-30.glb`. Source: `LICENSE`. The model was converted to a material-grouped standalone GLB and its textures were reduced.

```
MIT License

Copyright (c) 2026 The Blender 3D Modeling Workshop contributors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

Terrain, buildings, ground vehicles, drones, camouflage, particle atlas, ballistics, ragdolls and AI are generated by this prototype. Setting and factions are fictional.

## Procedural additions (no external assets)

- **HMMWV M998 (Humvee)** — the imported Project Chrono scan (`hmmwv_chassis.obj` / `hmmwv_tire_left.obj`, https://github.com/projectchrono/chrono, BSD-3-Clause) was trialled as the player-drivable Humvee and then dropped: its 4 mm triangle soup (24k faces, 3 m slivers, no normals/UVs) rendered as a black inside-out web in game, so the vehicle is now built from the same primitives as the UAZ/Ural. The Chrono attribution is kept here for that earlier trial; no Chrono geometry ships in the build.
- **Blood spray, floor pools, ragdoll shape-matching and the 10× SVD scope overlay** — procedural (`src/game/effects.ts`, `src/game/rig.ts`, `src/ui/Hud.tsx`).
