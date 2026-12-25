# Recorded audio and asset provenance

All runtime assets are local. No runtime service is called. Audio was decoded from local MP3 data and mastered into mono 44.1/32 kHz MP3s. Synthetic processing (filtering, mixing, reverberation, sub-bass and loop crossfades) is layered over the recordings; the underlying reports are real field recordings.

## The Free Firearm Sound Library — CC0 1.0
Ben Jaszczak, Brian Nelson, Kevin Heras and Matthew Nanney.
https://opengameart.org/content/the-free-firearm-sound-library
- AKM close reports: AK-47/C_28P.wav, four onsets at 0.609, 3.253, 6.016, 9.154 s.
- AKM mid layer: AK-47/C_31P.wav at 0.354 and 4.415 s.
- PKM close reports: Mosin Nagant/M_21P.wav at 1.033, 5.019, 9.154 s; mid layer M_26P.wav at 6.101 s.
- SVD close reports: Mosin Nagant takes layered with Tikka/W_29P.wav at 0.574 s.
- Pistol handling reference: PPSh/P_30P.wav at 0.968 s.
Far reports are air-filtered and echo-processed versions of the same recordings, not unrelated stock effects.

## Freesound CC0 previews (source ID / author ID as hosted)
Drone motors: 383852/2278166, 854466/71257, 677833/5287430, 680584/9405507.
Distant battle: 404334/6090639, 823852/10983022, 675591/2524442.
Artillery: 486027/2524442. Explosions: 165808/2872744, 530163/8338966, 674910/2524442, 523224/10770856, 879283/19512113, 209769/2012390, 149966/2514850.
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

- **HMMWV M998 (Humvee)** — chassis and tyre meshes from the Project Chrono HMMWV model (`data/vehicle/hmmwv/hmmwv_chassis.obj`, `hmmwv_tire_left.obj`), source https://github.com/projectchrono/chrono, licence BSD-3-Clause (Project Chrono contributors). Decimated to 24k faces (body) and 2.4k faces (tyre), converted from Chrono axes (X forward, Z up) to game axes (-Z forward, Y up, ground at y=0), tyre scaled to a 0.47 m radius. Stored as `src/assets/models/humvee_body.glb` and `humvee_wheel.glb`.
- **Blood spray, floor pools, ragdoll shape-matching and the 10× SVD scope overlay** — procedural (`src/game/effects.ts`, `src/game/rig.ts`, `src/ui/Hud.tsx`).
