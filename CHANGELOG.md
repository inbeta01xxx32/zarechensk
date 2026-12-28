# Changelog

## Round 11 — thermal vision for the SVD

Thermal could only be reached through a drone's camera head. The SVD now takes a clip-on thermal
scope in the weapon loadout, so a marksman can see heat through darkness, foliage and smoke without
launching an aircraft.

* **Thermal scope option (SVD only).** The armoury's SVD configuration gains a **THERMAL SCOPE**
  toggle, alongside finish, optic, suppressor and extended magazine. It persists in the saved loadout
  and is sanitized on load, so a non-SVD weapon can never carry it.
* **Toggle with Z while ADS.** With a thermal-fitted SVD, pressing `Z` while ADS-scoped switches the
  view to thermal; press it again to return to the normal optic. This mirrors the drone's `Z` thermal
  toggle. `Z` also turns thermal **off** at any time, even after switching to another weapon.
* **No key clash.** `Z` was the prone toggle; it is now gated so it only goes prone when not
  ADS-scoped and thermal is off, leaving it free for the thermal toggle in exactly the moments that
  matter.
* **Clean transitions.** Thermal switches off automatically when you mount a vehicle, enter a drone or
  missile, or die, and resets on deployment — so it never leaks into a view mode that has no scope.
* **On-screen indicator.** A THERMAL · SVD tag appears under the compass while the scope is active.

## Round 10 — sightings hold before they alert, a terrain grid, and a compass heading

### A sighting actually has to hold now

The non-omniscient AI from Round 9 had a regression: the confirmation gate that was meant to make a visual
contact "hold for a moment before it becomes a confirmed, squad-shareable contact" was dead code. The
hold timer was added and subtracted in the same call, and a trailing `aware = 1` forced every soldier to
full awareness the instant it glimpsed you, so the whole fireteam was alerted on the first frame of sight —
the exact behaviour Round 9 set out to remove.

* **The hold accumulates.** `spotT` now only ticks up during continuous observation and is reset when the
  target is lost, so a real, sustained glimpse confirms and alerts, while a flicker does not.
* **Confirmation is real.** The `aware = 1` that bypassed the gate is gone; a soldier only reaches full
  awareness (and shares the contact) after holding the sighting, exactly as designed.

### A terrain grid on the full map

Aiming artillery or a strike on the big map is a guessing game without coordinates. A **GRID** toggle
(button on the map orders panel) draws a 512 m terrain grid with kilometre labels on the full map, so you
can read off a grid square and place an aim point precisely. The minimap stays clean.

### A compass heading on the map label

The map label now reads `GRID <x> <z> · HDG <bearing>°`, so you always know your heading for navigation
and for calling in fire without glancing at the compass.

## Round 9 — non-omniscient AI, honest blind fire, clean hotkeys, no destructible buildings

### NPCs no longer know where you are the instant you shoot

A rifle shot used to broadcast your exact position to every enemy inside a 260 m radius: the round's report
called `noise()`, which instantly set each soldier's awareness to full and pinned `lastKnown` to your muzzle.
Sniping from distance was punished because the moment a round went out, every distant NPC snapped to you and
opened fire. That is gone.

* **Sound carries a guess, not a lock.** `Game.noise()` now records a *guess* — an estimated area the
  shooter probably is, derived from the sound's direction and distance — and raises awareness only partially.
  It never hands over an exact position, and it never grants a visual lock.
* **A sighting has to hold.** A visual contact now needs to be maintained for a brief moment before it becomes
  a confirmed, squad-shareable contact. A flicker of movement does not instantly alert the whole fireteam.
* **Radio shouts are directions, not tags.** `hearContact()` gives a direction and a rough area, not an exact
  location.
* **Shot noise radius cut.** The player's unsuppressed report radius drops from 260 m to 150 m and the
  suppressed radius from 75 m to 55 m, so a distant suppressed or sniper shot barely registers at all.

### Blind fire shoots at an estimate, not at "where you definitely are"

When an NPC cannot actually see its target, it now fires at the **guess** — the estimated area from the last
sound or glimpse — never at the exact remembered spot. Blind-fire accuracy is cut roughly to a quarter of its
former value, and a guess is abandoned after a few seconds of no fresh evidence, so NPCs stop pumping rounds
into a location they have no eyes on.

### Fireteam hotkeys moved off occupied keys

`N` (night vision) and `H` (bandage) were also the suppress and hold keys. The fireteam order keys are now:

* **Hold position** → **L** (was H)
* **Suppress** → **P** (was N)
* **Flank** → **O** (was J)

`N` is now night vision only, `H` is bandage/jammer only, and `J` is free again. The on-screen controls, the
touch SUPPRESS button and the keybind labels all follow.

### Destructible buildings removed

The sandbox barn, house and tower structures (and the whole `Struct` / `destruction.ts` system) are gone.
They were marginal — buildings you could shoot apart that added no gameplay — so they are deleted outright,
including their bullet-collision, explosion-damage, nuke-damage, shrapnel and cull paths. Explosion shrapnel
that hit *people* is unaffected.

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
