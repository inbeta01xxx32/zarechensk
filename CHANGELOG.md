# Changelog

## Round 8 — the broad material change is reverted; AK-74M and PKM only

The previous attempt rebuilt the materials for five weapons and, in doing so, changed the look of guns that
were fine. It is reverted in full: every model file, texture and material is byte-identical to the state
before it (the three weapon GLBs and the texture directory were compared against the earlier commit), so the
SVD, PM, RPG, Mosin, AKM, PG-7V and every prop render exactly as they did.

The actual defect was narrower than I first thought: **only the AK-74M and PKM** were flat, because their
model ships UVs for an atlas the repository does not have and the fallback tint was `0x4a4d44`. Multiplied
by their `COLOR_0` crevice shading (0.38 in recesses, 1.0 on outer surfaces) that put most of the rifle
under 0.12 in sRGB — one dead grey.

That tint is now `0xa8ad97` at metalness 0.66 / roughness 0.48, so the receivers, barrels and the belt box
read as parkerised steel again while the baked shading still darkens the recesses. One line, one material,
nothing else touched. The low-poly SVD carried by infantry shares this material and brightens with it.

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
