# Changelog

## Round 7 — the guns get their materials back

Reported: *"the gun models have no color except AKM"*. It was true, and it was mine.

| weapon | what it was rendering | why |
| --- | --- | --- |
| AKM | correct | the only model that carries a real scanned UV atlas, untouched |
| Mosin | correct (walnut + steel factors) | untouched |
| AK-74M, PKM, low-poly SVD | a single flat grey | an earlier round of mine replaced the atlas with `vertexColors: true, color: 0x4a4d44` on a mesh whose `COLOR_0` is just crevice shading (0.38 / 1.0), so every surface multiplied down to the same dead grey |
| SVD, PM, RPG | a "parts mosaic" | those three GLBs ship a synthetic wall-of-glyphs atlas, not a real texture — at 0.4 m from the eye that reads as brown noise, i.e. no colour |

What exists now:

* one generated gun surface — 256² parkerised grain, brushing, sparse scratches, with its gradient as a
  normal map and a roughness tile for the same UVs. Seamless (periodic by construction), so the AK-74M's
  atlas UVs sample it without seams, and the tint is carried by the material colour, so one set of tiles
  serves every weapon and every part
* the AK-74M / PKM / low-poly SVD use it *with* their `COLOR_0` crevice shading multiplied in
* the SVD, PM and RPG get one material per mesh — receiver, polished carrier, magazine, optic, olive
  launcher body — through a new `flattenParts()` that keeps a group per mesh, so parts that share a single
  material in the source file stay separate here
* the mosaic textures are gone from those three GLBs entirely (texture references stripped, geometry
  verified unchanged accessor by accessor), which also drops 6.4 MB of dead texture decoding per load
* the unused placeholder atlas and its extracted copies are deleted (`weapons_atlas_*`, `w_pm_*`,
  `w_svd_*`, `w_rpg7_*`, `pg7v_*` ≈ 3.5 MB of source, 480 KB of build)

Untouched on purpose: the AKM, the Mosin, the PG-7V rocket (its texture is a proper hand-authored atlas),
every prop, the arms, the vehicles and all terrain.

## Round 6 — campaign fix, records, deeper orders, a sky that moves

### The campaign stopped at phase 5 of operation 01

Operation 01 ("Trenches") phase 5 is *Stop the BMP*: a `destroy` phase tagged `bmp`. The BMP itself was
spawned by the **defend** phase that comes before it, and with no tag, so the phase had nothing to watch.
Killing the BMP fired `mission.event('destroy', v)` with an untagged vehicle, the tag set stayed full, and
the phase could never advance — the operation was unfinishable at checkpoint 5.

* the BMP is now spawned by the destroy phase it belongs to, tagged `bmp`, attacking the trench from the
  road at `[30, −260]`;
* destroy and drone objectives resolve from **world state** (`Game.aliveTag`) as well as from kill events,
  so a target killed before the phase starts, or never tagged at all, can no longer deadlock a mission.

Verified by driving `Mission` through the phase with a fake world: the phase holds while the BMP is alive
and advances on the frame it dies.

### After-action debrief and a service record

* the end screen is now a debrief: time, infantry, vehicles, drones, accuracy, damage taken, score, cause
  of death, and a **PERSONAL BEST** mark on any stat that beat the record in the same run
* `src/game/career.ts` keeps per-operation runs, wins, best time, best score, best kills and best accuracy,
  plus running totals, in `localStorage` (`zarechensk.career`); losses are recorded too
* **SERVICE RECORD** in the main menu: totals and a per-operation table, with a two-step clear

### Sandbox scenarios and shareable links

* six scenarios (`src/game/scenarios.ts`): trench defence, tank duel, drone hunt, night raid, winter
  crossing, fire mission. Each is a battle configuration *plus* scripted opening spawns, so a tank duel
  actually puts two T-72s and a BMP on the field
* **COPY SHARE LINK** encodes the configuration (and the scenario) into `#s=…`; opening that URL drops you
  straight into the sandbox with the sender's sliders, seed and scenario

### Squad command with more than "go there"

* **SUPPRESS AREA** (`N`): the fireteam holds, faces the beaten zone and keeps half-strength bursts going
  into it whether or not anyone is visible
* **FLANK POSITION** (`J`): each man takes a lateral waypoint off the straight line first, then assaults
  the objective from the side
* **POP SMOKE** (`K`): the team throws smoke onto the coordinate, not onto itself
* **SEND VEHICLE**: the friendly hull nearest the point drives there and holds
* a `focus` point biases target selection toward the ground a soldier was given
* new map buttons for all of them, and `H` for hold; mount / dismount are unchanged

### A sky that moves

* **LIVING SKY** option (sandbox, and any scenario): light advances mist → overcast → day → dusk → night
  every 150 s, with exposure ramped over six seconds rather than snapped, and weather fronts (clear / rain
  / fog, snow in winter) roll in every 100–170 s; AI sight range follows

### Cheap wins

* **radio log**: the last six transmissions, stamped `T+mm:ss`, in the corner; the full forty are kept
* **rebindable keys**: every action, rebound by translating physical keys to logical ones in `Input`, so no
  call site changed; bindings live in `zarechensk.binds`, and the field manual has the editor
* **touch**: crouch, assault, suppress, map and drone buttons, plus haptics and safe-area insets
