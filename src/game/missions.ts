import * as THREE from 'three';
import type { Game } from './game';
import { poi } from './land';
import { rand, V } from './util';
import type { Role } from './ai';
import type { VehKind } from './vehicles';
import type { DroneKind } from './drones';

export type PhaseKind = 'reach' | 'clear' | 'capture' | 'defend' | 'destroy' | 'drone' | 'arty' | 'interact' | 'extract';
export interface Phase { kind: PhaseKind; title: string; text: string; at?: [number, number]; r?: number; hold?: number; count?: number; tag?: string; drone?: DroneKind; hint: string; spawns?: Spawn[]; onStart?: string }
export interface Spawn { kind: 'squad' | 'veh' | 'drone' | 'device'; at: [number, number]; n?: number; role?: Role; order?: 'hold' | 'attack' | 'patrol'; to?: [number, number]; f?: 0 | 1; veh?: VehKind; drone?: DroneKind; yaw?: number; tag?: string; device?: 'jammer' | 'radar'; spread?: number }
export interface MissionDef { id: string; name: string; sub: string; brief: string; sky: 'overcast' | 'day' | 'dusk' | 'night' | 'mist'; weather: 'clear' | 'rain' | 'snow' | 'fog'; winter?: boolean; start: [number, number]; yaw: number; allies: number; difficulty: number; phases: Phase[]; unlock?: string; drones: DroneKind[]; arty: boolean; spawn: Spawn[] }
const E = (x: number, z: number, n = 3, role: Role = 'rifle', order: 'hold' | 'attack' | 'patrol' = 'hold', to?: [number, number]): Spawn => ({ kind: 'squad', at: [x, z], n, role, order, to, f: 1, spread: 14 });
const F = (x: number, z: number, n = 2, order: 'hold' | 'attack' = 'attack', to?: [number, number]): Spawn => ({ kind: 'squad', at: [x, z], n, role: 'rifle', order, to, f: 0, spread: 9 });
const V1 = (veh: VehKind, x: number, z: number, yaw = 0, tag?: string): Spawn => ({ kind: 'veh', at: [x, z], veh, yaw, f: 1, tag, order: 'hold', spread: 0 });
const capture = (title: string, at: [number, number], text: string, spawns?: Spawn[]): Phase => ({ kind: 'capture', title, text, at, r: 22, hold: 18, hint: 'Clear hostiles inside the marked sector and hold it. The ring shows progress.', spawns });

export const MISSIONS: MissionDef[] = [
  {
    id: 'trenches', name: '01 · Grey Earth', sub: 'West Trench Line · 06:40', brief: 'A mechanised push is forming opposite our trench. Learn the ground, put an FPV into their command vehicle, then take and hold the eastern parapet.', sky: 'mist', weather: 'fog', start: [-438, -262], yaw: -1.57, allies: 3, difficulty: 0.85, arty: false, drones: ['fpv', 'fiber', 'recon'],
    spawn: [F(-444, -268, 2), E(-350, -262, 3), E(-350, -210, 3, 'mg'), V1('uaz', -305, -276, 0.3, 'cmd'), V1('uaz', -322, -246, 0.4)],
    phases: [
      { kind: 'reach', title: 'Move to the forward dugout', text: 'Follow the communication trench east. Keep below the parapet; the fog will not hide you for long.', at: [-386, -300], r: 8, hint: 'WASD move · Shift sprint · C crouch · Z prone · H bandage. Stay in the trench.' },
      { kind: 'drone', drone: 'fpv', title: 'Destroy the command UAZ with an FPV drone', text: 'A light truck is coordinating their assault behind the eastern line. Launch an FPV and put it into the vehicle.', tag: 'cmd', at: [-305, -276], hint: 'Press 5 for FPV (or 6 for fibre-optic). Mouse steers, W/S forward, Space/Ctrl altitude. LMB or X detonates. F returns to your body.' },
      { kind: 'clear', title: 'Clear the eastern trench', text: 'The assault squad is moving. Cross with your fireteam and clear the eastern trench between the two wire belts.', at: [-150, -245], r: 74, hint: 'Your squad follows you. V changes fire mode, R reloads, G throws a grenade. Q/E lean around cover.' },
      { kind: 'defend', title: 'Hold the eastern parapet', text: 'Counterattack inbound. Hold the captured trench until the relief section arrives.', at: [-150, -245], r: 34, hold: 75, hint: 'Use the revetments. PKM and SVD are on keys 2 and 3; RPG-7 on 4. Ammo crates replenish reserves.', spawns: [E(-62, -290, 4, 'rifle', 'attack', [-150, -245]), E(-60, -190, 3, 'mg', 'attack', [-150, -245])] },
      { kind: 'destroy', title: 'Stop the BMP', text: 'A BMP-2 is approaching down the road. Hit the side or rear with the RPG, or use another drone.', tag: 'bmp', at: [30, -260], hint: 'The frontal plate is tough. Aim for the flank, or dive an FPV onto the roof. Tank guns have visible tracers.', spawns: [{ kind: 'veh', veh: 'bmp', at: [30, -260], yaw: 1.57, f: 1, tag: 'bmp', order: 'attack', to: [-150, -245], spread: 0 }] },
      { kind: 'extract', title: 'Hand over the line', text: 'The relief section has arrived. Return to the marked dugout.', at: [-430, -300], r: 10, hint: 'Mission complete when you reach the dugout.' },
    ],
  },
  {
    id: 'crossing', name: '02 · The Volkhovka Crossing', sub: 'Volkhovka Bridge · 17:20', brief: 'Two armoured columns are converging on the only intact bridge. Get a reconnaissance drone overhead, designate targets for the battery, and keep the crossing closed.', sky: 'dusk', weather: 'clear', start: [150, -50], yaw: -1.57, allies: 4, difficulty: 1, arty: true, drones: ['fpv', 'fiber', 'recon', 'bomber', 'shahed'],
    spawn: [F(150, -38, 3), E(320, -150, 4), E(330, -40, 3, 'mg'), V1('tank', 370, -100, 1.6, 'armour'), V1('bmp', 390, -160, 1.5, 'armour'), V1('uaz', 335, -185, 1.6)],
    phases: [
      { kind: 'drone', drone: 'recon', title: 'Mark the armoured column', text: 'Launch the recon quad, climb above the far bank and mark both armoured vehicles.', tag: 'armour', count: 2, hint: 'Press 7 for recon. Mouse or Q/E turns, wheel zooms, Z thermal, G marks what is under the reticle. Marked contacts are shared with the squad.' },
      { kind: 'arty', title: 'Call fire on the marked armour', text: 'The battery is ready. Request a fire mission on one of your marked vehicles.', hint: 'With the recon drone active, press X to call artillery on the selected mark. Shells arrive after the ballistic delay. Correct with a second mark.', count: 1 },
      { kind: 'destroy', title: 'Break the armoured column', text: 'Finish the tanks and BMP before they reach the bridge.', tag: 'armour', at: [212, -92], hint: 'Artillery, RPG-7 and drones all work. A near miss will not kill a tank: put the round on it.' },
      { kind: 'defend', title: 'Close the crossing', text: 'A second wave is crossing the fields. Hold the west end of the bridge.', at: [164, -78], r: 42, hold: 90, hint: 'Watch the tree line. Bomber drones carry six 82 mm bombs; recon can drop grenades with RMB.', spawns: [E(400, -20, 5, 'rifle', 'attack', [164, -78]), E(400, -210, 4, 'rifle', 'attack', [164, -78]), V1('tank', 470, -100, 1.57, 'wave2'), V1('bmp', 450, -30, 1.57, 'wave2')] },
      { kind: 'extract', title: 'Withdraw to the dugout', text: 'The bridge is denied. Withdraw to the bunker south-east of the crossing.', at: [260, -66], r: 12, hint: 'Extraction point is marked in green.' },
    ],
  },
  {
    id: 'sosnovka', name: '03 · Sosnovka', sub: 'Sosnovka village · 09:10 · rain', brief: 'Enemy drone teams are using the village as a screen. Clear the outer farms, destroy their two jammers, then take the main street with your fireteam.', sky: 'overcast', weather: 'rain', start: [-1100, 425], yaw: -1.4, allies: 4, difficulty: 1.1, arty: true, drones: ['fpv', 'fiber', 'recon', 'bomber', 'shahed'],
    spawn: [F(-1080, 430, 3), E(-940, 400, 4), E(-850, 500, 4, 'mg'), E(-900, 590, 3, 'dmr'), { kind: 'device', at: [-850, 415], device: 'jammer', f: 1, tag: 'jam1' }, { kind: 'device', at: [-930, 575], device: 'jammer', f: 1, tag: 'jam2' }, V1('uaz', -870, 470, 0.4), V1('truck', -950, 440, 0.4)],
    phases: [
      { kind: 'capture', title: 'Take the western farmsteads', text: 'Move along the road and clear the first houses. Rain muffles footsteps but the mud will slow vehicles.', at: [-985, 440], r: 30, hold: 16, hint: 'Houses are enterable. Doors and windows provide real cover; 7.62 mm can penetrate timber.' },
      { kind: 'destroy', title: 'Destroy the southern jammer', text: 'A vehicle-mounted jammer is denying our video links south of the main street.', tag: 'jam1', at: [-850, 415], hint: 'Jammers degrade analogue FPV and recon links. Fibre-optic drones are immune. Destroy the mast or the vehicle beneath it.' },
      { kind: 'destroy', title: 'Destroy the northern jammer', text: 'The second jammer is on the north side of the village, protected by a marksman.', tag: 'jam2', at: [-930, 575], hint: 'Use houses for concealment. The SVD is on key 3; hold Shift while aiming to steady it.' },
      { ...capture('Secure Sosnovka', [-900, 480], 'Clear the main street and hold the village centre.', [E(-760, 470, 5, 'rifle', 'attack', [-900, 480]), V1('bmp', -790, 400, 2.8, 'villagebmp')]), spawns: [E(-760, 470, 5, 'rifle', 'attack', [-900, 480]), V1('bmp', -790, 400, 2.8, 'villagebmp')] },
      { kind: 'extract', title: 'Regroup at the western road', text: 'Sosnovka is ours. Exfiltrate with the fireteam.', at: [-1090, 440], r: 12, hint: 'Return to the start point.' },
    ],
  },
  {
    id: 'blacksky', name: '04 · Black Sky', sub: 'Height 112.4 · 23:50', brief: 'A radar on Height 112.4 is guiding their night bombers. Infiltrate with a thermal recon drone, silence the radar, and survive the response.', sky: 'night', weather: 'clear', start: [610, 1140], yaw: 0.2, allies: 3, difficulty: 1.2, arty: true, drones: ['fpv', 'fiber', 'recon', 'bomber', 'shahed'],
    spawn: [F(615, 1135, 2), E(640, 1050, 4), E(660, 990, 3, 'mg'), E(610, 970, 3, 'dmr'), { kind: 'device', at: [637, 1001], device: 'radar', f: 1, tag: 'radar' }, { kind: 'drone', at: [680, 1060], drone: 'bomber', f: 1 }, V1('uaz', 670, 1030, 1.2)],
    phases: [
      { kind: 'reach', title: 'Infiltrate the southern tree line', text: 'Move quietly to the foot of the height. Your night-vision goggles amplify available light; thermals see through the dark, not through walls.', at: [628, 1090], r: 18, hint: 'N toggles night vision. Use a drone with Z for thermal. Enemy detection range is reduced at night.' },
      { kind: 'destroy', title: 'Destroy the radar', text: 'The radar is inside the hilltop compound. An FPV through the doorway, a bomb, or an RPG will do it.', tag: 'radar', at: [637, 1001], hint: 'Night bombers are audible before they are visible. Shoot them down or break line of sight inside the bunker.' },
      { kind: 'defend', title: 'Survive the counterattack', text: 'The garrison has called for help. Hold the compound until extraction is clear.', at: [640, 1010], r: 55, hold: 80, hint: 'Use the bunkers and trench ring. Enemy drones avoid jamming only if fibre-controlled.', spawns: [E(560, 900, 5, 'rifle', 'attack', [640, 1010]), E(740, 1080, 5, 'rifle', 'attack', [640, 1010]), { kind: 'drone', at: [760, 1120], drone: 'fpv', f: 1 }, V1('bmp', 720, 900, 0, 'nightbmp')] },
      { kind: 'extract', title: 'Exfiltrate south', text: 'Leave the height and reach the extraction vehicle.', at: [620, 1180], r: 14, hint: 'Do not linger on the skyline.' },
    ],
  },
  {
    id: 'longfront', name: '05 · The Long Front', sub: 'Kombinat No. 7 · winter · 07:00', brief: 'The final assault: cross the rail yards, destroy the armoured reserve, seize the factory halls and break the counterattack in deep snow.', sky: 'overcast', weather: 'snow', winter: true, start: [1100, 420], yaw: -1.1, allies: 5, difficulty: 1.25, arty: true, drones: ['fpv', 'fiber', 'recon', 'bomber', 'shahed'],
    spawn: [F(1110, 425, 4), E(1190, 460, 5), E(1240, 520, 4, 'mg'), E(1330, 470, 4, 'dmr'), E(1370, 600, 4, 'at'), V1('tank', 1300, 620, 0, 'reserve'), V1('tank', 1370, 640, 0.2, 'reserve'), V1('bmp', 1280, 570, 0.2, 'reserve')],
    phases: [
      { kind: 'capture', title: 'Cross the rail yard', text: 'Snow exposes movement. Advance between the workshops and secure the western gate.', at: [1190, 480], r: 30, hold: 18, hint: 'Vehicles throw less dust but tracks are slower off-road. Use the factory walls to mask tank fire.' },
      { kind: 'destroy', title: 'Destroy the armoured reserve', text: 'Two T-72s and a BMP are hull-down behind the foundry.', tag: 'reserve', at: [1330, 610], hint: 'Coordinate artillery and drones. A tank hit from the front may survive; a top attack will not.' },
      { ...capture('Seize the main foundry', [1280, 540], 'Enter the main hall and clear it.', [E(1290, 540, 5, 'rifle', 'hold'), E(1350, 540, 4, 'mg', 'hold')]), r: 25, spawns: [E(1290, 540, 5), E(1350, 540, 4, 'mg')] },
      { kind: 'defend', title: 'Break the final counterattack', text: 'Everything they have left is moving on the foundry. Hold for two minutes.', at: [1290, 540], r: 58, hold: 110, hint: 'Rearm at crates, rotate your drone types, and keep moving between halls.', spawns: [E(1430, 420, 6, 'rifle', 'attack', [1290, 540]), E(1420, 720, 6, 'rifle', 'attack', [1290, 540]), E(1180, 700, 4, 'mg', 'attack', [1290, 540]), V1('tank', 1450, 610, 1.57, 'final'), V1('bmp', 1410, 470, 1.57, 'final'), { kind: 'drone', at: [1400, 650], drone: 'fpv', f: 1 }, { kind: 'drone', at: [1440, 560], drone: 'bomber', f: 1 }] },
      { kind: 'extract', title: 'Operation complete', text: 'Reach the southern gate. The front has moved.', at: [1180, 700], r: 16, hint: 'Final extraction.' },
    ],
  },
];

export class Mission {
  index = 0; hold = 0; complete = false; count = 0; killedTags = new Set<string>(); private doneTags = new Set<string>(); time = 0;
  constructor(public g: Game, public def: MissionDef, checkpoint = 0) { this.index = checkpoint; }
  get phase() { return this.def.phases[this.index]; }
  start() { this.g.msg(this.def.name + ' — ' + this.def.sub, 'radio', 6); this.g.msg(this.def.brief, 'info', 12); this.begin(); }
  begin() {
    const g = this.g, p = this.phase; this.hold = 0; this.count = 0; if (!p) { this.finish(); return; }
    if (p.kind === 'destroy' || p.kind === 'drone') { const tags = new Set<string>(); if (p.tag) for (const t of p.tag.split(',')) tags.add(t); this.doneTags = tags; }
    for (const s of p.spawns ?? []) g.spawn(s); g.radio(p.title); g.msg(p.text, 'info', 9); g.setObjective();
  }
  /** Phase-local event hooks, all driven by actual game state. */
  event(e: string, o?: unknown) {
    const g = this.g, p = this.phase; if (!p || this.complete) return;
    if (e === 'kill' && p.kind === 'clear') this.count++;
    if (e === 'destroy' && (p.kind === 'destroy' || p.kind === 'drone')) {
      const tag = (o as { tag?: string }).tag; if (tag && this.doneTags.has(tag)) { this.doneTags.delete(tag); if (p.kind === 'drone') this.next(); }
    }
    if (e === 'dronekill' && p.kind === 'drone' && p.tag && this.doneTags.size === 0) this.next();
    if (e === 'mark' && p.kind === 'drone' && p.drone === 'recon') { const tag = (o as string | undefined); if (!p.tag || !tag || p.tag.includes(tag)) { this.count++; if (this.count >= (p.count ?? 1)) this.next(); } }
    if (e === 'arty' && p.kind === 'arty') { this.count++; if (this.count >= (p.count ?? 1)) this.next(); }
    void g;
  }
  update(dt: number) {
    if (this.complete) return; this.time += dt; const g = this.g, p = this.phase; if (!p) return; const at = p.at, r = p.r ?? 15; const inside = at ? Math.hypot(g.player.pos.x - at[0], g.player.pos.z - at[1]) < r : true;
    if (p.kind === 'reach' || p.kind === 'extract') { if (inside) this.next(); }
    else if (p.kind === 'destroy') { if (this.doneTags.size === 0 || ![...this.doneTags].some(t => g.aliveTag(t))) this.next(); }
    else if (p.kind === 'clear') { if (inside && g.enemiesNear(V(at![0], 0, at![1]), r) === 0) this.next(); }
    else if (p.kind === 'capture' || p.kind === 'defend') { const clear = g.enemiesNear(V(at![0], 0, at![1]), r) === 0; const valid = p.kind === 'defend' ? inside : inside && clear; this.hold = Math.max(0, this.hold + (valid ? dt : -dt * 0.4)); if (this.hold >= (p.hold ?? 20)) this.next(); }
  }
  next() { const g = this.g; g.audio.play('squelch', { bus: 'ui', gain: 0.7 }); g.msg('OBJECTIVE COMPLETE', 'good', 4); this.index++; g.checkpoint = this.index; if (this.index >= this.def.phases.length) this.finish(); else this.begin(); }
  finish() { if (this.complete) return; this.complete = true; const g = this.g; g.missionComplete(); }
  status(): { text: string; progress: number } { const p = this.phase; if (!p) return { text: 'Complete', progress: 1 }; if (p.kind === 'capture' || p.kind === 'defend') return { text: `${Math.ceil(Math.max(0, (p.hold ?? 20) - this.hold))} s · ${this.hold > 0 ? 'HOLDING' : 'CONTESTED'}`, progress: this.hold / (p.hold ?? 20) }; if (p.kind === 'destroy') return { text: `${p.tag ? p.tag.split(',').length - this.doneTags.size : this.count} targets remaining`, progress: 0 }; if (p.kind === 'clear') return { text: `${this.g.enemiesNear(V(p.at![0], 0, p.at![1]), p.r ?? 20)} hostiles in sector`, progress: 0 }; return { text: '', progress: 0 }; }
}
export function missionAt(id: string) { return MISSIONS.find(m => m.id === id)!; }
export const randomSpawnPoint = (id: string) => { const p = poi(id); const a = rand(6.28), d = rand(10, p.r); return [p.x + Math.cos(a) * d, p.z + Math.sin(a) * d] as [number, number]; };
export type { THREE };
