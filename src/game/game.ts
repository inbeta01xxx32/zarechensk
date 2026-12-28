import * as THREE from 'three';
import { Audio } from './audio';
import { World, type Quality } from './world';
import { models as assetModels, flatten } from './assets';
import { Player } from './player';
import { Soldier, type Role } from './ai';
import { VEH, Vehicle, type VehKind } from './vehicles';
import { Missile } from './missile';
import { CAMERAS, Drone, DRONE, PAYLOADS, type CameraId, type DroneKind, type PayloadId } from './drones';
import { Ballistics, Projectiles, GUN, type Target } from './combat';
import { Ragdoll, Rig } from './rig';
import { View } from './post';
import { U } from './fx';
import { poi, POIS, ROADS, WATER } from './land';
import { clamp, gauss, lerp, pick, rand, rng, smooth, V } from './util';
import { Mission, MISSIONS, type Spawn } from './missions';
import { recordRun, type Career, type RunStats } from './career';
import { scenarioById } from './scenarios';
import { readLoadout, saveLoadout, type Loadout } from './loadout';
import { Bomber } from './bomber';
import { ClipRecorder, clampClipSeconds, DEFAULT_CLIP_SECONDS, downloadBlob } from './recorder';

const BINDS_KEY = 'zarechensk.binds';
/** logical action key -> physical key the player chose. Empty string means "use the default". */
export type Binds = Record<string, string>;
export const DEFAULT_BINDS: Record<string, string> = {
  KeyW: 'KeyW', KeyA: 'KeyA', KeyS: 'KeyS', KeyD: 'KeyD', ShiftLeft: 'ShiftLeft', Space: 'Space', ControlLeft: 'ControlLeft',
  KeyQ: 'KeyQ', KeyE: 'KeyE', KeyR: 'KeyR', KeyC: 'KeyC', KeyZ: 'KeyZ', KeyV: 'KeyV', KeyG: 'KeyG', KeyT: 'KeyT', KeyH: 'KeyH',
  KeyF: 'KeyF', KeyN: 'KeyN', KeyP: 'KeyP', KeyL: 'KeyL', KeyO: 'KeyO', KeyB: 'KeyB', KeyK: 'KeyK', KeyM: 'KeyM', KeyX: 'KeyX', KeyU: 'KeyU', KeyY: 'KeyY',
};
export const BIND_LABELS: Record<string, string> = {
  KeyW: 'FORWARD', KeyA: 'LEFT', KeyS: 'BACK', KeyD: 'RIGHT', ShiftLeft: 'SPRINT / HOLD BREATH', Space: 'JUMP / STAND', ControlLeft: 'PRONE',
  KeyQ: 'LEAN LEFT', KeyE: 'LEAN RIGHT', KeyR: 'RELOAD', KeyC: 'CROUCH', KeyZ: 'FIRE MODE', KeyV: 'DRONE / NIGHT VISION', KeyG: 'GRENADE',
  KeyT: 'SMOKE', KeyH: 'BANDAGE / JAMMER', KeyF: 'INTERACT / VEHICLE', KeyN: 'NIGHT VISION', KeyP: 'FIRETEAM SUPPRESS',
  KeyL: 'FIRETEAM HOLD', KeyO: 'FIRETEAM FLANK', KeyB: 'FIRETEAM ASSAULT', KeyK: 'FIRETEAM SMOKE', KeyM: 'TACTICAL MAP', KeyX: 'DETONATE / ARTY', KeyU: 'DRONE HANGAR', KeyY: 'CYCLE WEAPON',
};
export function loadBinds(): Binds { try { const o = JSON.parse(localStorage.getItem(BINDS_KEY) ?? '{}') as Binds; return o && typeof o === 'object' ? o : {}; } catch { return {}; } }
export function saveBinds(b: Binds) { try { localStorage.setItem(BINDS_KEY, JSON.stringify(b)); } catch { /* private mode */ } }
export const bindName = (c: string) => c.replace(/^Key/, '').replace(/^Digit/, '').replace('Left', ' L').replace('Right', ' R').replace('Arrow', '') || c;

/**
 * Keyboard and mouse state.
 *
 * Rebinding works by translating at the edge: a physical key press is mapped to the logical code the rest
 * of the game asks about, so every action in the game is rebindable without touching a single call site.
 */
class Input {
  keys = new Set<string>(); keysHit = new Set<string>(); mx = 0; my = 0; wheel = 0; lmb = false; rmb = false; locked = false; private clipRequested = false;
  binds: Binds = loadBinds(); private rev = new Map<string, string>();
  private reindex() { this.rev.clear(); for (const [k, v] of Object.entries(this.binds)) if (v && v !== k) this.rev.set(v, k); }
  setBinds(b: Binds) { this.binds = b; saveBinds(b); this.reindex(); this.keys.clear(); this.keysHit.clear(); }
  private alias(code: string) { return this.rev.get(code) ?? code; }
  constructor(public el: HTMLElement) {
    this.reindex();
    addEventListener('keydown', e => {
      if (e.code === 'F4') { if (!e.repeat) this.clipRequested = true; e.preventDefault(); return; }
      const c = this.alias(e.code); if (!this.keys.has(c)) this.keysHit.add(c); this.keys.add(c); if (['Space', 'Tab', 'KeyQ', 'KeyE'].includes(c)) e.preventDefault();
    }); addEventListener('keyup', e => { if (e.code !== 'F4') this.keys.delete(this.alias(e.code)); }); addEventListener('blur', () => { this.keys.clear(); this.lmb = this.rmb = false; this.clipRequested = false; });
    el.addEventListener('mousedown', e => { if (!this.locked) return; if (e.button === 0) this.lmb = true; if (e.button === 2) this.rmb = true; }); addEventListener('mouseup', e => { if (e.button === 0) this.lmb = false; if (e.button === 2) this.rmb = false; }); el.addEventListener('contextmenu', e => e.preventDefault());
    addEventListener('mousemove', e => { if (this.locked) { this.mx += e.movementX; this.my += e.movementY; } }); addEventListener('wheel', e => { this.wheel += e.deltaY; }, { passive: true }); document.addEventListener('pointerlockchange', () => { this.locked = document.pointerLockElement === el; if (!this.locked) { this.keys.clear(); this.lmb = this.rmb = false; } });
  }
  down(k: string) { return this.keys.has(k); } hit(k: string) { return this.keysHit.has(k); }
  takeClipRequest() { const requested = this.clipRequested; this.clipRequested = false; return requested; }
  flush() { this.keysHit.clear(); this.mx = this.my = this.wheel = 0; }
  /** Touch controls write into the same state as keyboard/mouse. */
  touch = false; private tMove = { x: 0, y: 0 };
  touchMove(x: number, y: number) { this.touch = true; this.tMove.x = x; this.tMove.y = y; const set = (k: string, on: boolean) => { if (on) { if (!this.keys.has(k)) this.keysHit.add(k); this.keys.add(k); } else this.keys.delete(k); }; set('KeyW', y < -0.28); set('KeyS', y > 0.28); set('KeyA', x < -0.28); set('KeyD', x > 0.28); set('ShiftLeft', Math.hypot(x, y) > 0.88); }
  touchLook(dx: number, dy: number) { this.touch = true; this.mx += dx; this.my += dy; }
  press(k: string) { this.touch = true; if (!this.keys.has(k)) this.keysHit.add(k); this.keys.add(k); }
  release(k: string) { this.keys.delete(k); }
  tap(k: string) { this.press(k); setTimeout(() => this.release(k), 90); }
  setLmb(b: boolean) { this.touch = true; this.lmb = b; } setRmb(b: boolean) { this.touch = true; this.rmb = b; }
}
export interface Corpse { rig: Rig; rag: Ragdoll; f: 0 | 1; gun: string; looted: boolean }
export interface Device extends Target { tag: string; dev: 'jammer' | 'radar'; group: THREE.Group; deadT: number }
export interface Settings { sens: number; fov: number; volume: number; quality: Quality; bob: number; res: number; bright?: number; clipSeconds: number }
export type CmdMode = 'attack' | 'defend' | 'suppress' | 'flank' | 'smoke' | 'mount' | 'dismount' | 'drive';

export interface GameConfig { mode: 'campaign' | 'sandbox'; mission?: string; checkpoint?: number; sky: 'overcast' | 'day' | 'dusk' | 'night' | 'mist'; weather: 'clear' | 'rain' | 'snow' | 'fog'; winter: boolean; infinite: boolean; bottomless: boolean; difficulty: number; allies: number; enemies: number; seed: number; /** sandbox scenario id (see scenarios.ts) */ scenario?: string; /** let the sky and the weather move during the battle */ dayCycle?: boolean }

interface SpawnArea { x: number; z: number; r?: number }
interface TrenchPoint { x: number; z: number; nx: number; nz: number }
interface SandboxDeployment { start: THREE.Vector3; destination: THREE.Vector3; yaw: number }
interface TransportCutscene { ural: Vehicle; start: THREE.Vector3; end: THREE.Vector3; playerEnd: THREE.Vector3; elapsed: number; duration: number }

/** A tactical warhead: predicted ring shown on the map, and the rings of effect inside it. Never rationed. */
export const NUKE = { r: 420, kill: 190, hot: 300, inj: 560, cd: 0 };
/** The three things the special-weapon rack can put on a coordinate. */
export type StrikeMode = 'nuke' | 'icbm' | 'cruise' | 'missile' | 'bomber';
export const STRIKE: Record<StrikeMode, { label: string; short: string; r: number; info: string }> = {
  nuke: { label: 'Tactical nuclear warhead', short: 'NUCLEAR', r: 420, info: 'Airburst to ground burst. Total destruction to 190 m, casualties to 560 m. Leaves a crater, fires and a smoke column for minutes.' },
  icbm: { label: 'Ballistic MIRV salvo', short: 'ICBM', r: 120, info: 'Four independently targeted re-entry vehicles falling near-vertical on the aim point. Under ten seconds from release to impact.' },
  cruise: { label: 'Cruise missile salvo', short: 'CRUISE', r: 90, info: 'Four terrain-following missiles running in low from off-map. Visible the whole way in: watch the trails cross the horizon.' },
  missile: { label: 'Manually piloted cruise missile', short: 'MISSILE', r: 70, info: 'Launch one cruise missile and take the controls: mouse steers, W/S sets throttle, Space/Ctrl trims altitude. X detonates; F returns to your body.' },
  bomber: { label: 'Strategic bomber · nuclear gravity bomb', short: 'BOMBER', r: 420, info: 'A four-engine bomber makes one bomb run and releases a nuclear gravity bomb on the lead. You watch the aircraft, the bomb and the flash.' },
};

export class Game {
  input: Input; audio = new Audio(); recorder: ClipRecorder; clipSeconds = DEFAULT_CLIP_SECONDS; player: Player; bul: Ballistics; projs: Projectiles; soldiers: Soldier[] = []; vehicles: Vehicle[] = []; drones: Drone[] = []; devices: Device[] = []; rags: Corpse[] = []; private shrap: { p: THREE.Vector3; v: THREE.Vector3; life: number; dmg: number; by: Target | null }[] = []; mission: Mission | null = null; cfg!: GameConfig;
  droneCfg: { airframe: DroneKind; payload: PayloadId; camera: CameraId } = (() => {
    const base = { airframe: 'fpv' as DroneKind, payload: 'pg7' as PayloadId, camera: 'analog' as CameraId };
    try {
      const raw = JSON.parse(localStorage.getItem('zarechensk.drone') ?? '{}') as Partial<typeof base>;
      const out = { ...base, ...raw };
      if (!(out.airframe in DRONE)) out.airframe = base.airframe;
      if (!(out.payload in PAYLOADS)) out.payload = base.payload;
      if (!(out.camera in CAMERAS)) out.camera = base.camera;
      return out;
    } catch { return base; }
  })();
  loadout: Loadout = readLoadout();
  time = 0; running = false; paused = false; dead = false; victory = false; piloting: Drone | null = null; missilePilot: Missile | null = null; availableDrones: DroneKind[] = ['fpv', 'fiber', 'recon', 'bomber', 'shahed']; infinite = true; bottomless = false; god = false; noclip = false; aiErr = 1; dmgK = 1; sight = 330; night = false; sens = 1; fov = 78; bobK = 1; checkpoint = 0; stats = { kills: 0, droneKills: 0, shots: 0, vehKills: 0, score: 0, taken: 0, dronesLost: 0, start: 0 }; debrief: { run: RunStats; beats: string[]; career: Career } | null = null; skyRing: GameConfig['sky'][] = []; private skyT = 0; private weatherT = 0; private exFade: { from: number; to: number; k: number } | null = null;
  private shared: ({ p: THREE.Vector3; t: number } | null)[] = [null, null]; private smokes: { p: THREE.Vector3; t: number; k: number }[] = []; private fires: { p: THREE.Vector3; t: number; s: number }[] = [];
  private sandboxRnd: () => number = Math.random; private sandboxDeployment: SandboxDeployment | null = null; transport: TransportCutscene | null = null;
  // ── strategic strike
  nukeArm = false; nukePoint: THREE.Vector3 | null = null; nukeT = -1; nukeCd = 0; nukeFlash = 0; panic = 0; strikeMode: StrikeMode = 'nuke'; strikes: Missile[] = []; bombers: Bomber[] = []; shot = 0; private nukeBeep = 0; private warBed = 1; private nukeCloud: { p: THREE.Vector3; t: number } | null = null; private nukeColT = 0;
  marks: { p: THREE.Vector3; id: number; tag?: string; t: number }[] = []; /** the last forty transmissions, newest last: the radio log panel reads this */ radioLog: { text: string; kind: string; at: number }[] = []; private markId = 1; selectedMark = 0; artyCd = 0; private artyQueue: { p: THREE.Vector3; t: number; f: 0 | 1; done?: boolean }[] = []; private coverGrid = new Map<string, THREE.Vector3[]>(); private grid = new Map<string, Soldier[]>(); private cullT = 0; private battleT = 0; private freeT = 0; private hitT = 0; private hitKill = false; shakeV = 0; boreHit: THREE.Vector3 | null = null; private last = 0; private raf = 0; private hudT = 0; onHud?: () => void; onEnd?: (win: boolean) => void; onPause?: (tab?: string) => void; private messages: { text: string; kind: string; t: number; at: number }[] = []; map!: HTMLCanvasElement; mapImg!: HTMLCanvasElement; nvg = false; thermal = false; terrainGrid = false; deathWhy = ''; private missionSpawned = new Set<Spawn>(); supply: THREE.Vector3[] = []; private supplyGroup = new THREE.Group();
  constructor(public w: World) {
    this.input = new Input(w.gl.domElement);
    this.recorder = new ClipRecorder(w.gl.domElement, this.audio);
    this.recorder.onError = message => this.msg(message, 'warn', 4);
    this.recorder.onSaved = filename => this.msg(`Clip saved to downloads · ${filename}`, 'good', 4);
    this.recorder.onEnd = () => this.w.setRecording(false);
    this.player = new Player(this); this.player.init(); this.bul = new Ballistics(this); this.projs = new Projectiles(this); w.scene.add(this.supplyGroup);
    w.fx.onShell = p => { if (p.distanceToSquared(w.cam.position) < 64) this.audio.play('shell', { pos: p, gain: 0.25, rate: rand(0.8, 1.3) }); };
    // rebinding happens from a menu; the running game picks the new table up when it changes
    addEventListener('zarechensk.binds', () => this.input.setBinds(loadBinds()));
    document.addEventListener('pointerlockchange', () => { if (!document.pointerLockElement && this.running && !this.paused && !this.dead && !this.victory) this.pause(); });
    const kick = () => { if (!this.paused) this.audio.kick(); }; addEventListener('pointerdown', kick, { passive: true }); addEventListener('keydown', kick); addEventListener('touchstart', kick, { passive: true });
  }
  // partial objects are legal: sandbox tools and the harness change one knob at a time
  settings(s: Partial<Settings>) {
    if (s.sens != null) this.sens = s.sens; if (s.fov != null) this.fov = s.fov; if (s.bob != null) this.bobK = s.bob;
    if (s.volume != null) this.audio.setVolume(s.volume); if (s.quality) this.w.setQuality(s.quality); if (s.res != null) this.w.setRes(s.res);
    if (s.clipSeconds != null) { this.clipSeconds = clampClipSeconds(s.clipSeconds); this.recorder.setDuration(this.clipSeconds); }
    this.w.setExposure(s.bright ?? 1);
  }
  async initAudio(progress: (f: number) => void) { await this.audio.init(progress); this.audio.bed('amb_wind', 0.25); this.audio.bed('amb_battle', 0.1); }
  /**
   * Decode the recorded audio while the player is still looking at the loading screen.
   *
   * The clips have to be decoded into buffers before a shot can play, and that used to happen after the
   * click on "initialise audio" — a second wait, with its own progress bar, right when the player wanted
   * to get in. The context starts suspended and is resumed by that same click, so nothing is audible
   * early; only the decoding moves off the critical path.
   */
  preloadAudio() { void this.audio.init(() => {}).catch((e) => console.warn('[audio] preload failed', e)); }
  lock() { try { const r = this.w.gl.domElement.requestPointerLock() as unknown as Promise<void> | undefined; r?.catch?.(() => {}); } catch { /* touch devices have no pointer lock */ } this.audio.resume(); }

  start(cfg: GameConfig) {
    this.input.takeClipRequest(); this.audio.kick(); this.resetWorld(); clearTimeout(this.endT); this.endT = undefined; this.deathT = 0; this.cfg = cfg; this.infinite = cfg.infinite; this.bottomless = cfg.bottomless; this.night = cfg.sky === 'night'; this.aiErr = 1.15 / cfg.difficulty; this.dmgK = 0.62 / cfg.difficulty; this.sight = cfg.sky === 'night' ? 260 : cfg.weather === 'fog' ? 150 : cfg.weather === 'snow' ? 240 : 350; this.w.env(cfg.sky, cfg.weather, cfg.winter); this.w.post.u.mode.value = View.Normal; U.uThermal.value = 0; this.thermal = false; this.nvg = false; this.dead = this.victory = false; this.time = 0; this.checkpoint = cfg.checkpoint ?? 0; this.stats = { kills: 0, droneKills: 0, shots: 0, vehKills: 0, score: 0, taken: 0, dronesLost: 0, start: performance.now() }; this.debrief = null; this.player.reset(); this.audio.war = cfg.mode === 'sandbox' ? 0.55 : 0.8;
    if (cfg.mode === 'campaign') { const d = MISSIONS.find(m => m.id === cfg.mission) ?? MISSIONS[0]; this.availableDrones = d.drones; if (!this.availableDrones.includes(this.droneCfg.airframe)) this.droneCfg.airframe = this.availableDrones[0]; this.mission = new Mission(this, d, this.checkpoint); this.player.place(d.start[0], d.start[1], d.yaw); for (const s of d.spawn) this.spawn(s); for (let i = 0; i < this.checkpoint; i++) for (const s of d.phases[i].spawns ?? []) this.spawn(s); this.mission.start(); }
    else {
      this.mission = null; this.availableDrones = ['fpv', 'fiber', 'recon', 'bomber', 'shahed'];
      this.refreshSandboxRng(); this.sandboxDeployment = this.randomSandboxDeployment();
      const d = this.sandboxDeployment; this.player.place(d.start.x, d.start.z, d.yaw); this.startSandbox();
    }
    // a living sky: the light crosses the district and the weather turns while the fight goes on
    this.skyRing = []; this.exFade = null;
    if (cfg.dayCycle) { const ring: GameConfig['sky'][] = ['mist', 'overcast', 'day', 'dusk', 'night']; const i = Math.max(0, ring.indexOf(cfg.sky)); this.skyRing = [...ring.slice(i), ...ring.slice(0, i)]; this.skyT = 150; this.weatherT = rand(80, 140); }
    // a scenario is a battle configuration plus a scripted opening: the same spawns arrive from a link
    const sc = scenarioById(cfg.scenario);
    if (sc && cfg.mode === 'sandbox') { for (const c of sc.spawns) this.sandbox(c); this.msg(`SCENARIO · ${sc.name.toUpperCase()} — ${sc.blurb}`, 'radio', 9); }
    if (cfg.mode === 'sandbox' && !this.transport) this.beginSandboxTransport(this.sandboxDeployment?.destination);
    this.buildCover(); this.makeMap(); this.running = true; this.paused = false; this.last = performance.now(); cancelAnimationFrame(this.raf); this.raf = requestAnimationFrame(this.frame); this.msg(cfg.mode === 'sandbox' ? 'FREE BATTLE · 16 km² · F6 sandbox tools · M map (Shift-click to redeploy)' : 'Mission started', 'info', 7);
  }
  resetWorld() {
    this.recorder?.cancel();
    if (this.transport) this.cancelTransport();
    for (const s of this.soldiers) s.remove(); this.soldiers = []; for (const v of this.vehicles) v.remove(); this.vehicles = []; for (const d of [...this.drones]) d.remove(); this.drones = []; for (const d of this.devices) this.w.scene.remove(d.group); this.devices = [];
    for (const r of this.rags) { this.w.scene.remove(r.rig.mesh, r.rig.gun); r.rig.skel.dispose(); } this.rags = []; this.shrap.length = 0; this.bul.clear(); this.projs.clear(); this.marks = []; this.artyQueue = []; this.smokes = []; this.fires = []; this.piloting = null; this.missilePilot = null; this.coverGrid.clear(); this.shared = [null, null]; this.audio.stopAll(); this.supplyGroup.clear(); this.supply = []; this.missionSpawned.clear(); this.playerBody = null; this.deathT = 0; this.w.fx.resetDecals();
    // a fresh battle starts with a safed warhead and a clear screen
    this.nukeArm = false; this.nukePoint = null; this.nukeT = -1; this.nukeCd = 0; this.nukeFlash = 0; this.nukeCloud = null; this.panic = 0; this.w.post.u.white.value = 0;
    for (const m of this.strikes) m.dispose(); this.strikes = []; for (const b of this.bombers) b.dispose(); this.bombers = []; this.strikeMode = 'nuke'; this.shot = 0;
  }
  dispose() { this.running = false; cancelAnimationFrame(this.raf); this.resetWorld(); this.audio.stopAll(); }

  // ───────────────────────────── spawning and world queries
  spawn(s: Spawn): unknown {
    if (this.missionSpawned.has(s)) return null; this.missionSpawned.add(s); const p = V(s.at[0], 0, s.at[1]); const f = s.f ?? 1; const yaw = s.yaw ?? rand(-3, 3);
    if (s.kind === 'squad') { const out: Soldier[] = []; for (let i = 0; i < (s.n ?? 1); i++) { const role = i === 0 && s.role === 'rifle' ? 'rifle' : s.role ?? 'rifle'; const q = p.clone().add(V(gauss() * (s.spread ?? 12) * 0.5, 0, gauss() * (s.spread ?? 12) * 0.5)); const so = this.addSoldier(q, f, role, s.order ?? 'hold', s.to ? V(s.to[0], 0, s.to[1]) : undefined); if (s.order === 'patrol' && so) so.droneT = rand(4, 16); out.push(so); } return out; }
    if (s.kind === 'veh') { const v = this.addVehicle(s.veh ?? 'uaz', p, yaw, f); if (s.tag) v.tag = s.tag; if (s.to) { v.order = { p: V(s.to[0], 0, s.to[1]), r: 22 }; v.path = this.route(v.pos, v.order.p); } return v; }
    if (s.kind === 'drone') { p.y = this.w.land.h(p.x, p.z) + 32; const d = new Drone(this, s.drone ?? 'fpv', p, yaw, f, true); this.drones.push(d); return d; }
    if (s.kind === 'device') { const d = this.addDevice(s.device ?? 'jammer', p, yaw, f, s.tag ?? 'device'); return d; } return null;
  }
  addSoldier(p: THREE.Vector3, f: 0 | 1, role: Role, order: 'hold' | 'attack' | 'patrol' | 'follow' = 'hold', to?: THREE.Vector3) { const s = new Soldier(this, p, f, role); if (order === 'follow') s.order = { kind: 'follow', who: this.player, r: 8 }; else if (order === 'attack' && to) s.order = { kind: 'attack', p: to, r: 16 }; else s.order = { kind: 'hold', p: p.clone(), r: 22 }; this.soldiers.push(s); return s; }
  addVehicle(t: VehKind, p: THREE.Vector3, yaw: number, f: 0 | 1) { const v = new Vehicle(this, t, p, yaw, f); this.vehicles.push(v); return v; }
  addDevice(dev: 'jammer' | 'radar', p: THREE.Vector3, yaw: number, f: 0 | 1, tag: string): Device {
    const v = this.addVehicle(dev === 'jammer' ? 'uaz' : 'truck', p, yaw, f); v.static = true; v.driver = null; v.tag = tag; const g = new THREE.Group(); const mat = this.w.build.mats.dark; const box = (x: number, y: number, z: number, sx: number, sy: number, sz: number) => { const m = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), mat); m.position.set(x, y, z); m.castShadow = true; g.add(m); return m; };
    if (dev === 'jammer') { box(0, 2.4, 0.8, 0.07, 3.2, 0.07); box(0, 3.7, 0.8, 1.6, 0.06, 0.06); for (const s of [-1, 1]) box(s * 0.65, 3.5, 0.8, 0.18, 0.75, 0.09); } else { box(0, 3.2, 1, 0.16, 4, 0.16); const dish = new THREE.Mesh(new THREE.SphereGeometry(1.9, 20, 10, 0, 6.28, 0, 0.95), this.w.build.mats.metal); dish.rotation.x = 1.5; dish.position.set(0, 5.4, 0.6); g.add(dish); box(0, 2.2, 1.6, 2.4, 2.2, 1.4); }
    v.root.add(g); const d: Device = { kind: 'veh', f, alive: true, pos: v.pos, vel: v.vel, tag, dev, group: g, deadT: 0, chest: (o: THREE.Vector3) => o.set(v.pos.x, v.pos.y + 2.6, v.pos.z) };
    const self = d; Object.defineProperty(d, 'alive', { get: () => v.alive }); const oh = v.hurt.bind(v); v.hurt = (dmg, pt, by, heat) => { oh(dmg, pt, by, heat); if (!v.alive) self.deadT = this.time; }; this.devices.push(d); return d;
  }
  /** Soldiers in the 16 m grid cells around a point, for cheap shrap hit tests. */
  private nearSoldiers(x: number, z: number, r: number): Soldier[] { const out: Soldier[] = []; for (let cx = Math.floor((x - r) / 16); cx <= (x + r) / 16; cx++) for (let cz = Math.floor((z - r) / 16); cz <= (z + r) / 16; cz++) { const a = this.grid.get(`${cx}|${cz}`); if (a) for (const s of a) if (s.alive && Math.hypot(s.pos.x - x, s.pos.z - z) < r) out.push(s); } return out;
  }
  private static SKY: Record<string, number> = { day: 1, overcast: 0.82, dusk: 0.55, mist: 0.55, night: 0.2 };
  private static WX: Record<string, number> = { clear: 1, rain: 0.8, snow: 0.86, fog: 0.6 };
  /** How well an unaided eye can pick a man out of the ground: sky and weather both cut into it. 1 = clear noon. */
  get sightK() { const c = this.cfg; if (!c) return 1; return clamp((Game.SKY[c.sky] ?? 1) * (Game.WX[c.weather] ?? 1), 0.07, 1); }
  targets(f: 0 | 1): Target[] { const a: Target[] = []; for (const s of this.soldiers) if (s.alive && !s.inVeh && s.f !== f) a.push(s); for (const v of this.vehicles) if (v.alive && v.f !== f) a.push(v); for (const d of this.drones) if (!d.gone && d.alive && d.f !== f) a.push(d); for (const d of this.devices) if (d.alive && d.f !== f) a.push(d); if (f === 1 && this.player.alive) a.push(this.player); return a; }
  /** LOS plus soft smoke occlusion; the target itself is not a static collider. */
  clear(a: THREE.Vector3, b: THREE.Vector3, _t?: Target) { if (!this.w.phys.los(a, b)) return false; for (const s of this.smokes) { if (s.t < 3) continue; const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z, L = dx * dx + dy * dy + dz * dz; const k = clamp(((s.p.x - a.x) * dx + (s.p.y - a.y) * dy + (s.p.z - a.z) * dz) / L, 0, 1); const ex = a.x + dx * k - s.p.x, ey = a.y + dy * k - s.p.y, ez = a.z + dz * k - s.p.z; if (ex * ex + ey * ey * 0.3 + ez * ez < s.k * s.k) return false; } return true; }
  alert(s: Soldier, t: Target) {
    this.shared[s.f] = { p: t.pos.clone(), t: this.time };
    for (const o of this.soldiers) if (o !== s && o.alive && o.f === s.f && o.pos.distanceToSquared(s.pos) < 90 * 90) o.hearContact(t.pos, this.time); if (s.f === 0 && s.pos.distanceTo(this.player.pos) < 70 && Math.random() < 0.25) this.msg(`Fireteam: contact ${this.bearing(t.pos)}`, 'radio', 2); }
  threatDir(f: 0 | 1, p: THREE.Vector3) { const c = this.shared[f]; if (c && this.time - c.t < 30) return c.p; let best: Target | null = null, bd = 1e9; for (const t of this.targets(f)) { const d = t.pos.distanceToSquared(p); if (d < bd) { bd = d; best = t; } } return best?.pos ?? p.clone().add(V(f ? -200 : 200, 0, 0)); }
  /** A sound carries direction and distance, not an exact tag. The soldier turns toward the noise, remembers
   *  a *guess* of where the shooter probably is, and gains only partial awareness — he still has to spot the
   *  target visually to lock on and fire accurately. This is what stops a distant sniper being pinpointed the
   *  instant a round goes out. */
  noise(p: THREE.Vector3, r: number, f: 0 | 1, who: Target | null) { for (const s of this.soldiers) { if (!s.alive || s.f === f || s.pos.distanceToSquared(p) > r * r) continue; if (s.aware < 0.95) { s.guess.copy(p); s.guessT = this.time; s.guessE = clamp(1 - s.pos.distanceTo(p) / Math.max(1, r), 0.2, 1); s.lastKnown.copy(p); s.lastT = this.time; s.aware = Math.min(0.95, s.aware + 0.34); if (!s.target && who) { s.target = who; s.seen = 0; } } } }
  private cgKey(x: number, z: number) { return `${Math.floor(x / 16)}|${Math.floor(z / 16)}`; }
  private buildCover() {
    const add = (p: THREE.Vector3) => { const k = this.cgKey(p.x, p.z); let a = this.coverGrid.get(k); if (!a) this.coverGrid.set(k, a = []); a.push(p); }; for (const p of this.w.build.cover) add(p.clone().setY(this.w.phys.floor(p.x, p.z, p.y + 2, 2)));
    for (const line of this.w.land.trenchLines) for (const [x, z] of line) add(V(x, this.w.phys.floor(x, z, 100, 0), z));
    for (const v of this.vehicles) if (!v.alive) add(v.pos.clone());
    this.supplyPoints = [...this.w.build.interiors.filter((_, i) => i % 9 === 0).slice(0, 45), ...this.w.build.cover.filter((_, i) => i % 43 === 0).slice(0, 40)]; this.buildSupplies();
  }
  coverNear(p: THREE.Vector3, r: number): THREE.Vector3[] { const out: THREE.Vector3[] = []; for (let x = Math.floor((p.x - r) / 16); x <= (p.x + r) / 16; x++) for (let z = Math.floor((p.z - r) / 16); z <= (p.z + r) / 16; z++) { const a = this.coverGrid.get(`${x}|${z}`); if (a) for (const q of a) if (Math.abs(q.x - p.x) < r && Math.abs(q.z - p.z) < r) out.push(q); } return out; }
  coverTaken(p: THREE.Vector3, self: Soldier) { const a = this.grid.get(this.cgKey(p.x, p.z)); if (!a) return false; for (const s of a) if (s !== self && s.alive && s.pos.distanceToSquared(p) < 2.1) return true; return false; }
  separate(s: Soldier) { const a = this.grid.get(this.cgKey(s.pos.x, s.pos.z)); if (a) for (const o of a) { if (o === s || !o.alive) continue; const dx = s.pos.x - o.pos.x, dz = s.pos.z - o.pos.z, d = Math.hypot(dx, dz); if (d < 0.52 && d > 0.001) { const k = (0.52 - d) * 0.5; s.pos.x += dx / d * k; s.pos.z += dz / d * k; } } for (const v of this.vehicles) if (v.alive) v.push(s.pos, 0.35); }
  private regrid() { this.grid.clear(); for (const s of this.soldiers) if (s.alive && !s.inVeh) { const k = this.cgKey(s.pos.x, s.pos.z); let a = this.grid.get(k); if (!a) this.grid.set(k, a = []); a.push(s); } }
  /** Is anything carrying this mission tag still alive? Destroy objectives resolve from world state, not events. */
  aliveTag(tag: string) {
    for (const v of this.vehicles) if (v.alive && v.tag === tag) return true;
    for (const d of this.devices) if (d.alive && d.tag === tag) return true;
    for (const d of this.drones) if (d.alive && (d as { tag?: string }).tag === tag) return true;
    return false;
  }
  enemiesNear(p: THREE.Vector3, r: number, f: 0 | 1 = 1) { let n = 0; for (const s of this.soldiers) if (s.alive && s.f === f && Math.hypot(s.pos.x - p.x, s.pos.z - p.z) < r) n++; for (const v of this.vehicles) if (v.alive && v.f === f && Math.hypot(v.pos.x - p.x, v.pos.z - p.z) < r) n++; return n; }

  /** Physical bullet/rocket query against soldiers, vehicles, drones and the player. */
  hitBody(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, max: number, who: Target | null, f: 0 | 1, pad = 0): { t: number; hit: (dmg: number, p: THREE.Vector3, dir: THREE.Vector3, b: unknown) => void } | null {
    let best = max, out: { t: number; hit: (dmg: number, p: THREE.Vector3, dir: THREE.Vector3, b: unknown) => void } | null = null;
    const sphere = (cx: number, cy: number, cz: number, r: number) => { const rx = cx - ox, ry = cy - oy, rz = cz - oz, t = rx * dx + ry * dy + rz * dz; if (t < -r || t > best + r) return -1; const d2 = rx * rx + ry * ry + rz * rz - t * t; if (d2 > r * r) return -1; const q = t - Math.sqrt(Math.max(0, r * r - d2)); return q >= 0 && q < best ? q : -1; };
    for (const s of this.soldiers) {
      if (!s.alive || s.inVeh || s === who || s.f === f) continue; const h = s.prone > 0.5 ? 0.45 : 1.75 - s.crouch * 0.42; const rx = s.pos.x - ox, rz = s.pos.z - oz, ry = s.pos.y + h * 0.5 - oy; const tc = rx * dx + ry * dy + rz * dz; if (tc < -1 || tc > best + 1 || rx * rx + ry * ry + rz * rz - tc * tc > 1.3) continue;
      const head = sphere(s.pos.x, s.pos.y + h - 0.08, s.pos.z, 0.14 + pad), chest = sphere(s.pos.x, s.pos.y + h * 0.73, s.pos.z, 0.28 + pad), hip = sphere(s.pos.x, s.pos.y + h * 0.53, s.pos.z, 0.24 + pad), leg = sphere(s.pos.x, s.pos.y + h * 0.25, s.pos.z, 0.23 + pad); const t = head >= 0 ? head : Math.min(...[chest, hip, leg].filter(q => q >= 0)); if (!isFinite(t) || t < 0 || t >= best) continue; const part = head >= 0 ? 'head' : leg >= 0 && chest < 0 && hip < 0 ? 'leg' : 'body'; best = t; out = { t, hit: (d, p, dir, b) => { if (b && (b as { who?: Target }).who === this.player) { this.player.hits++; this.hitmark(!s.alive || s.hp - d * (part === 'head' ? 4 : 0.85) <= 0); } this.w.fx.impact('flesh', p, V(-dx, -dy, -dz), 1); this.w.fx.blood(p, { x: dx, y: dy, z: dz }, part === 'head' ? 1.6 : 1); s.hurt(d, p, dir, who, part); } };
    }
    for (const v of this.vehicles) { if (v === who || v.f === f) continue; const t = v.ray(ox, oy, oz, dx, dy, dz, best, pad); if (t >= 0 && t < best) { best = t; out = { t, hit: (d, p, _dir, b) => { const heat = !b || (b as { pen?: number }).pen === undefined; v.hurt(d, p, who, heat); if (!heat) this.w.fx.impact('metal', p, V(-dx, -dy, -dz), 1); if (who === this.player) { this.player.hits++; if (v.type === 'uaz' || v.type === 'truck' || v.type === 'humvee') this.hitmark(false); } } }; } }
    for (const d of this.drones) { if (d.gone || d === who || d.f === f) continue; const t = sphere(d.pos.x, d.pos.y, d.pos.z, DRONE[d.type].r + 0.32 + pad); if (t >= 0 && t < best) { best = t; out = { t, hit: (dm, _p, _di) => { if (who === this.player) this.player.hits++; d.hurt(dm, who); } }; } }
    if (f === 1 && this.player.alive && who !== this.player && !this.player.veh ) { const h = this.player.eyeH(); for (const [hh, r, mul] of [[h - 0.06, 0.17, 1.4], [h * 0.68, 0.31, 1], [h * 0.3, 0.24, 0.7]] as const) { const t = sphere(this.player.pos.x, this.player.pos.y + hh, this.player.pos.z, r + pad); if (t >= 0 && t < best) { best = t; out = { t: t, hit: (d, _p, _di) => { this.w.fx.blood(V(ox, oy, oz).addScaledVector(V(dx, dy, dz), t), { x: dx, y: dy, z: dz }, 1.2); this.player.hurt(d * mul * this.dmgK, V(ox, oy, oz), who, 'gunfire'); } }; } } }
    else if (f === 1 && this.player.veh && this.player.veh.alive && who !== this.player.veh) { const v = this.player.veh; const t = v.ray(ox, oy, oz, dx, dy, dz, best, pad); if (t >= 0 && t < best) { best = t; out = { t, hit: (d, p, _di, b) => { const heat = !b || (b as { pen?: number }).pen === undefined; v.hurt(d, p, who, heat); if (!heat && Math.random() < 0.14) this.player.hurt(d * 0.35, p, who, 'spall'); } }; } }
    return out;
  }

  /**
   * Living sky: advance the light through mist → overcast → day → dusk → night and roll weather fronts in.
   * The exposure ramps over six seconds instead of snapping, so the change reads as the sun moving rather
   * than a preset switch. Everything else (fog, sun angle, shadow direction) follows the same `env()` call
   * the presets use, so the look at any instant is one of the tuned presets.
   */
  private updateSky(dt: number) {
    if (this.exFade) { const f = this.exFade; f.k = Math.min(1, f.k + dt / 6); this.w.post.u.ex.value = lerp(f.from, f.to, f.k); if (f.k >= 1) this.exFade = null; }
    if (!this.skyRing.length) return;
    this.skyT -= dt; this.weatherT -= dt;
    if (this.skyT <= 0) {
      this.skyT = 150; const from = this.w.post.u.ex.value;
      const next = this.skyRing[this.skyRing.indexOf(this.cfg.sky) + 1] ?? this.skyRing[0];
      this.cfg.sky = next; this.w.env(next, this.cfg.weather, this.cfg.winter); this.night = next === 'night';
      this.sight = next === 'night' ? 260 : this.cfg.weather === 'fog' ? 150 : this.cfg.weather === 'snow' ? 240 : 350;
      this.exFade = { from, to: this.w.post.u.ex.value, k: 0 };
      this.msg(`LIGHT CHANGING · ${next.toUpperCase()}`, 'radio', 4);
    }
    if (this.weatherT <= 0) {
      this.weatherT = rand(100, 170);
      const pool: GameConfig['weather'][] = this.cfg.winter ? ['clear', 'snow', 'fog'] : ['clear', 'rain', 'fog'];
      const next = pool.filter(w => w !== this.cfg.weather)[rand(0, 1) ? 0 : Math.min(1, pool.length - 1)] ?? 'clear';
      this.cfg.weather = next; this.w.env(this.cfg.sky, next, this.cfg.winter);
      this.sight = this.night ? 260 : next === 'fog' ? 150 : next === 'snow' ? 240 : 350;
      this.msg(`WEATHER FRONT · ${next.toUpperCase()}`, 'radio', 4);
    }
  }

  // ───────────────────────────── damage and effects
  explode(p: THREE.Vector3, size: number, _f: 0 | 1, who: Target | null, noFx = false, grenade = false) {
    const ground = p.y - this.w.land.h(p.x, p.z) < 1.4; const crater = ground && size >= 0.5; if (!noFx) { this.w.fx.blast(p, size, ground); this.audio.explosion(p, size, grenade); }
    // Lethal radius must keep growing with the charge: the old curve flattened (and even shrank) above
    // size 3, so a 100 kg bomb killed less ground than a hand grenade.
    const kill = 2.6 * Math.pow(size, 0.85), inj = kill * 3.1, shrap = kill * 4.5; if (crater) { const r = clamp(1.15 * Math.pow(size, 0.62), 0.6, 6.2); this.w.land.addCrater(p.x, p.z, r, r * 0.34); this.w.terrain.stamp(p.x, p.z, r * 1.8); this.w.flora.dirty = true; }
    for (const s of this.soldiers) { if (!s.alive || s.inVeh) continue; const c = s.chest(V()); const d = c.distanceTo(p); if (d > shrap) continue; const clear = this.w.phys.ray(p.x, p.y + 0.2, p.z, (c.x - p.x) / d, (c.y - p.y - 0.2) / d, (c.z - p.z) / d, Math.max(0.1, d - 0.25)); let dmg = d < kill ? 220 * (1 - d / kill * 0.65) : d < inj ? 90 * (1 - (d - kill) / (inj - kill)) : 0; if (clear) dmg *= 0.12; if (!clear && d < shrap && Math.random() < 0.32 * (1 - d / shrap)) dmg = Math.max(dmg, rand(35, 95)); if (s.pos.y < p.y - 0.8 && d < inj * 1.2) dmg *= 0.35; if (dmg > 0) { if (who === this.player) this.hitmark(s.hp <= dmg); s.hurt(dmg, c, c.clone().sub(p).normalize(), who); } else if (d < inj * 1.5) s.supp = 1; }
    for (const r of this.rags) if (!r.rag.asleep) { const d = r.rag.p[0].distanceTo(p); if (d < inj * 1.5) r.rag.blast(p, size * 120); }
    for (const v of this.vehicles) { if (!v.alive) continue; const d = v.chest(V()).distanceTo(p); if (d < inj * 1.8) { let dm = size * 220 / Math.max(2, d * d); if (v.type === 'tank' && d > 2.5) dm *= 0.25; v.hurt(dm, p, who, true); } }
    for (const d of this.drones) if (!d.gone && d.pos.distanceTo(p) < inj * 1.2) d.hurt(200 * (1 - d.pos.distanceTo(p) / (inj * 1.2)), who);
    // shrapnel: only simulated near the listener (distant blasts are hidden by terrain anyway)
    if (!noFx && (who === this.player || p.distanceToSquared(this.w.cam.position) < 340 * 340)) { const n = clamp(Math.round((7 + 26 * size) * this.w.fx.quality), 0, 34); for (let i = 0; i < n; i++) { const a = rand(6.28), e = rand(-0.25, 1.3), sp = rand(18, 40) + size * rand(20, 55); this.shrap.push({ p: p.clone(), v: V(Math.cos(a) * Math.cos(e), Math.sin(e), Math.sin(a) * Math.cos(e)).multiplyScalar(sp), life: rand(0.5, 1.3), dmg: 22 + size * 55, by: who }); } if (this.shrap.length > 120) this.shrap.splice(0, this.shrap.length - 120); }
    const pd = this.player.chest(V()).distanceTo(p); if (pd < inj * 1.5 && !this.player.veh) { let dm = pd < kill ? 230 * (1 - pd / kill * 0.55) : 100 * (1 - (pd - kill) / (inj - kill)); if (!this.w.phys.los(p, this.player.pos)) dm *= 0.15; if (dm > 0) this.player.hurt(dm * 0.75, p, who, 'blast'); this.audio.concuss(clamp(1 - pd / (inj * 1.4), 0, 1) * 1.2); }
    this.shake(clamp(1.65 * size / (pd + 3), 0, size >= 6 ? 1 : 0.8)); this.w.flora.trees.length && this.w.phys.forTrees(p.x, p.z, kill * 0.9, t => { if (t.r < 0.35 && Math.random() < 0.55) this.w.flora.fell(t, p.x, p.z); });
    if (size >= 1 && ground && Math.random() < 0.5) { const n = size >= 6 ? 3 : 1; for (let i = 0; i < n; i++) this.fires.push({ p: p.clone().add(V(rand(-4, 4) * (size / 8), 0, rand(-4, 4) * (size / 8))), t: rand(9, 22) * (size >= 6 ? 1.8 : 1), s: clamp(size * 0.22, 0.4, 1.9) }); } if (who === this.player && size >= 3) this.stats.score += 50;
  }
  hitmark(kill: boolean) { this.hitT = 0.35; this.hitKill = kill; if (kill) this.audio.play('click', { bus: 'ui', gain: 0.4, rate: 1.5 }); }
  shake(k: number) { this.shakeV = Math.min(1, this.shakeV + k); }
  killed(s: Soldier, by: Target | null) {
    // a body dropping in front of you is worth more than any radio call
    for (const o of this.soldiers) if (o !== s && o.alive && o.f === s.f && o.pos.distanceToSquared(s.pos) < 20 * 20) o.moraleHit();
    if (s.f === 1) { if (by === this.player || (by && this.piloting && !this.piloting.ai)) { this.stats.kills++; this.player.kills++; this.stats.score += 100; } this.mission?.event('kill', s); } else if (by === this.player) this.stats.score -= 100; }
  vehKilled(v: Vehicle, by: Target | null) { if (v.f === 1) { this.stats.vehKills++; this.stats.score += 400; this.msg(`${v.tag ? 'TARGET DESTROYED' : 'VEHICLE DESTROYED'} · ${v.type.toUpperCase()}`, 'good', 3); this.mission?.event('destroy', v); if (by && !this.piloting?.ai && (by === this.player || (by as unknown) === this.piloting)) this.mission?.event('dronekill', v); } }
  droneKilled(by: Target | null) { this.stats.droneKills++; this.stats.score += 150; if (by === this.player) this.msg('HOSTILE DRONE DOWN', 'good', 2); }
  droneGone(d: Drone) { if (d.f === 0) this.stats.dronesLost++; if (this.piloting === d) { this.piloting = null; this.player.vm.root.visible = !this.player.veh && this.player.alive; this.w.post.u.mode.value = View.Normal; U.uThermal.value = 0; this.thermal = false; this.w.post.u.sig.value = 1; this.msg('Drone link closed', 'info', 2); if (this.w?.cam) { this.w.cam.fov = this.fov; this.w.cam.updateProjectionMatrix(); } } }
  /** Map orders: click a teammate to select, click ground to send the selected teammate (or the nearby fireteam) to attack or defend. */
  cmdMode: CmdMode = 'attack'; selMate: Soldier | null = null; cmdMarks: { x: number; z: number; kind: CmdMode; t: number }[] = [];
  mapClick(x: number, z: number) {
    if (this.dead) return;
    // an armed warhead owns the map cursor: the next click is the aim point
    if (this.nukeArm && this.nukeT <= 0) { this.setNukePoint(x, z); return; }
    let mate: Soldier | null = null, bd = 60; for (const s of this.soldiers) if (s.alive && s.f === 0) { const d = Math.hypot(s.pos.x - x, s.pos.z - z); if (d < bd) { bd = d; mate = s; } }
    if (mate) { this.selMate = this.selMate === mate ? null : mate; this.msg(this.selMate ? 'Teammate selected · click ground to order' : 'Teammate deselected', 'radio', 2); this.audio.play('squelch', { bus: 'ui', gain: 0.5 }); return; }
    const kind = this.cmdMode, at = V(x, 0, z); at.y = this.w.land.h(x, z);
    if (kind === 'mount') { this.orderMount(x, z); return; } if (kind === 'dismount') { this.orderDismount(x, z); return; } if (kind === 'drive') { this.orderVehicle(x, z); return; }
    this.orderTeam(kind, at, this.selMate && this.selMate.alive ? this.selMate : null);
    this.cmdMarks = this.cmdMarks.filter(c => this.time - c.t < 180); this.cmdMarks.push({ x, z, kind, t: this.time }); if (this.cmdMarks.length > 8) this.cmdMarks.shift();
  }
  /** Give one man or the whole fireteam an order at a world point. */
  orderTeam(kind: CmdMode, at: THREE.Vector3, sel: Soldier | null) {
    const team = sel ? [sel] : this.soldiers.filter(s => s.alive && s.f === 0 && s.pos.distanceTo(this.player.pos) < 260);
    if (!team.length) { this.msg('No friendlies in range to order', 'radio', 3); return; }
    if (kind === 'smoke') {
      // pop smoke on the point rather than on the man: the team throws it and then keeps its head down
      for (const s of team) {
        const p = s.eye(V()), dx = at.x - p.x, dz = at.z - p.z, L = Math.max(1, Math.hypot(dx, dz)), T = clamp(L / 14, 0.8, 2);
        const v = V(dx / T, (at.y - p.y) / T + 4.9 * T, dz / T);
        this.projs.add('smoke', p, v, s.f, s, 2.6);
      }
      this.msg(`${sel ? 'Teammate' : 'Fireteam'}: smoke on that point`, 'radio', 3); this.audio.play('squelch', { bus: 'ui', gain: 0.6 });
      return;
    }
    if (kind === 'suppress') {
      for (const s of team) { s.command({ kind: 'suppress', p: at.clone(), r: 22 }); s.focus = at.clone(); }
      this.msg(`${sel ? 'Teammate' : 'Fireteam'}: suppressing that area`, 'radio', 3); this.audio.play('squelch', { bus: 'ui', gain: 0.6 });
    } else if (kind === 'flank') {
      // go round the side: the waypoint sits off the straight line from the squad to the objective, on
      // the side each man is already on, so the fireteam splits and arrives from two directions
      team.forEach((s, i) => {
        const dx = at.x - s.pos.x, dz = at.z - s.pos.z, len = Math.hypot(dx, dz) || 1;
        const perp = V(-dz / len, 0, dx / len).multiplyScalar(38 * (i % 2 === 0 ? 1 : -1));
        const via = V(at.x + perp.x, this.w.land.h(at.x + perp.x, at.z + perp.z), at.z + perp.z);
        s.command({ kind: 'flank', p: at.clone(), r: 14, via }); s.focus = via;
      });
      this.msg(`${sel ? 'Teammate' : 'Fireteam'}: flanking that position`, 'radio', 3); this.audio.play('squelch', { bus: 'ui', gain: 0.6 });
    } else for (const s of team) s.command(kind === 'attack' ? { kind: 'attack', p: at.clone(), r: 14 } : { kind: 'hold', p: at.clone(), r: 14 });
    if (kind === 'attack' || kind === 'defend') this.msg(`${sel ? 'Teammate' : 'Fireteam'}: ${kind === 'attack' ? 'attack' : 'defend'} marked grid`, 'radio', 3); this.audio.play('squelch', { bus: 'ui', gain: 0.6 });
  }
  playerDied(by: Target | null, why: string) {
    if (this.dead) return; // bleeding out after the killing hit must not re-run the death sequence
    this.dead = true; this.deathWhy = why + (by && 'type' in by ? ' · ' + (by as { type?: string }).type : ''); if (this.piloting) { this.piloting.piloted = false; this.piloting = null; this.w.post.u.mode.value = View.Normal; U.uThermal.value = 0; this.thermal = false; this.w.post.u.sig.value = 1; } if (this.missilePilot) this.endMissilePilot(false); this.audio.concuss(0.7);
    this.player.vm.root.visible = false; this.spawnPlayerBody(by); this.deathT = 0; this.recordRunStats(false);
    clearTimeout(this.endT); this.endT = setTimeout(() => this.onEnd?.(false), 2600);
  }
  /** The player's own body goes limp (with a brief reactive jerk) instead of vanishing. */
  private spawnPlayerBody(by: Target | null) {
    const pl = this.player, rig = new Rig(0); rig.place(pl.pos.x, pl.pos.y, pl.pos.z, pl.yaw); this.w.scene.add(rig.mesh); rig.setLod(false);
    rig.pose(0.016, { speed: 0, fwd: 1, crouch: 0, prone: 0, aim: 0, pitch: 0, gun: 'ak', reload: 0, lean: 0, flinch: 1, noGun: true });
    const rag = new Ragdoll(rig, this.w.phys, V(0, 0, 0), { tone: 0.3 }); const dir = by && 'pos' in by ? pl.pos.clone().sub((by as Target).pos).setY(0.2).normalize() : V(-Math.sin(pl.yaw), 0.2, -Math.cos(pl.yaw));
    rag.impulse(pl.pos.clone().add(V(0, 1.2, 0)), dir, 120, 0.7); rag.origin.copy(pl.pos); this.playerBody = rag;
    this.addCorpse({ rig, rag, f: 0, gun: 'ak', looted: true }); this.w.fx.bloodPool(pl.pos, 1.6);
    // a fixed shoulder-height vantage of the body, reached over the first second
    const a = pl.yaw + 2.3; this.deathCamPos.set(pl.pos.x + Math.sin(a) * 4.6, pl.pos.y + 2.2, pl.pos.z + Math.cos(a) * 4.6); this.deathCamFrom.copy(this.w.cam.position);
  }
  /** Corpse list is bounded: the oldest body is retired once the field is littered. */
  addCorpse(c: Corpse) {
    this.rags.push(c); if (this.rags.length > 40) { const o = this.rags.shift()!; if (o.rag === this.playerBody) this.playerBody = null; this.w.scene.remove(o.rig.mesh, o.rig.gun); o.rig.skel.dispose(); }
  }
  private playerBody: Ragdoll | null = null; private deathT = 0; private endT: ReturnType<typeof setTimeout> | undefined; private deathCamPos = V(); private deathCamFrom = V();
  /** Slow push-in on the corpse instead of a frozen first-person camera. */
  private deathCam(dt: number) {
    const rag = this.playerBody; if (!rag) return; const cam = this.w.cam; this.deathT += dt;
    const k = smooth(0, 1, Math.min(1, this.deathT / 1.2)), hip = rag.p[0], at = rag.p[1];
    cam.position.set(lerp(this.deathCamFrom.x, this.deathCamPos.x, k), lerp(this.deathCamFrom.y, this.deathCamPos.y, k), lerp(this.deathCamFrom.z, this.deathCamPos.z, k));
    cam.position.y += Math.sin(this.deathT * 9) * 0.008 * this.shakeV;
    cam.lookAt(at.x, at.y, at.z); cam.fov = lerp(this.fov, 58, k); cam.updateProjectionMatrix();
    void hip;
  }
  /** In drone mode the operator's body is shown at their position, idling. */
  private ghost?: Rig;
  private ghostBody(dt: number) {
    if ((!this.piloting && !this.missilePilot) || this.dead || !this.player.alive) { if (this.ghost) this.ghost.mesh.visible = false; return; }
    if (!this.ghost) { this.ghost = new Rig(0); this.w.scene.add(this.ghost.mesh); this.ghost.gun.visible = false; }
    const G = this.ghost, pl = this.player; G.mesh.visible = true; G.place(pl.pos.x, pl.pos.y, pl.pos.z, pl.yaw); G.setLod(false);
    G.pose(dt, { speed: 0, fwd: 1, crouch: 0, prone: 0, aim: 0, pitch: 0, gun: 'ak', reload: 0, lean: 0, flinch: 0, noGun: true });
  }
  /**
   * Fold the finished run into the career store and keep it for the debrief screen. Called on a win and
   * on a death, so a lost attempt is remembered too — the records screen counts attempts, not just wins.
   */
  recordRunStats(win: boolean) {
    const t = Math.round((performance.now() - this.stats.start) / 1000);
    const p = this.player, m = this.mission?.def;
    const run: RunStats = {
      mission: m?.id ?? (this.cfg?.mode ?? 'sandbox'), name: m?.name ?? 'Free battle', win, time: t,
      kills: this.stats.kills, vehKills: this.stats.vehKills, droneKills: this.stats.droneKills, dronesLost: this.stats.dronesLost,
      shots: p.shots, hits: p.hits, accuracy: p.shots > 0 ? p.hits / p.shots : 0, taken: Math.round(this.stats.taken),
      score: this.stats.score, phases: this.mission ? this.mission.index : 0, phasesTotal: m?.phases.length ?? 0,
      cause: win ? undefined : this.deathWhy, at: Date.now(),
    };
    const { career, beats } = recordRun(run);
    this.debrief = { run, beats, career };
  }
  missionComplete() { this.victory = true; const t = Math.round((performance.now() - this.stats.start) / 1000); const save = JSON.parse(localStorage.getItem('zarechensk.progress') ?? '{}') as { unlocked?: number; best?: Record<string, number> }; const i = MISSIONS.findIndex(m => m.id === this.mission?.def.id); save.unlocked = Math.max(save.unlocked ?? 0, Math.min(MISSIONS.length - 1, i + 1)); save.best ??= {}; save.best[this.mission!.def.id] = Math.max(save.best[this.mission!.def.id] ?? 0, this.stats.score); localStorage.setItem('zarechensk.progress', JSON.stringify(save)); this.recordRunStats(true); this.msg(`OPERATION COMPLETE · ${t}s · ${this.stats.kills} KILLS`, 'good', 8); clearTimeout(this.endT); this.endT = setTimeout(() => this.onEnd?.(true), 1500); }
  backblast(p: THREE.Vector3, d: THREE.Vector3) { for (let i = 0; i < 22; i++) this.w.fx.spawn(i % 2, p.x, p.y, p.z, d.x * rand(2, 9) + gauss(), d.y * rand(2, 9) + gauss(), d.z * rand(2, 9) + gauss(), rand(0.5, 1.4), 0.3, 2, 0.5, 0.46, 0.4, 0.35, 1, 2, 0, 0.8); this.audio.play('exp2', { pos: p, gain: 0.35, rate: 1.4 }); }
  throwAt(s: Soldier, at: THREE.Vector3) { const p = s.eye(V()), d = at.clone().sub(p), L = Math.hypot(d.x, d.z); const T = clamp(L / 14, 0.8, 2); const v = V(d.x / T, d.y / T + 4.9 * T, d.z / T); this.projs.add('frag', p, v, s.f, s, 2.6); this.audio.play('click', { pos: p, gain: 0.4 }); }
  smoke(p: THREE.Vector3) { this.smokes.push({ p: p.clone(), t: 0, k: 1 }); this.audio.play('exp2', { pos: p, gain: 0.25, rate: 1.8 }); }
  jamAt(p: THREE.Vector3, f: 0 | 1) { let j = 0; if (f === 1 && this.player.ewOn && p.distanceTo(this.player.pos) < 60) j = Math.max(j, 0.75 * (1 - p.distanceTo(this.player.pos) / 75)); for (const d of this.devices) if (d.alive && d.dev === 'jammer' && d.f !== f) { const q = p.distanceTo(d.pos); if (q < 170) j = Math.max(j, 0.9 * (1 - q / 190)); } for (const s of this.soldiers) if (s.alive && s.f !== f && s.ewOn && s.pos.distanceTo(p) < 60) j = Math.max(j, 0.7); return clamp(j, 0, 0.98); }
  incoming(p: THREE.Vector3, f: 0 | 1) { for (const d of this.drones) if (d.alive && !d.gone && d.f !== f && d.pos.distanceTo(p) < 55 && d.pos.y < p.y + 40) return d; return null; }
  enemyDroneOk() { return this.drones.filter(d => d.f === 1 && !d.gone).length < 5; }
  launchAi(s: Soldier) { const p = s.pos.clone().add(V(0, 3, 0)); const d = new Drone(this, 'fpv', p, s.yaw, 1, true); this.drones.push(d); this.msg('Radio: hostile FPV launched', 'warn', 3); }
  warnDrone() { if (this.time - this.lastWarn > 7) { this.lastWarn = this.time; this.msg('FPV INBOUND · BREAK LINE OF SIGHT', 'warn', 3); this.audio.play('squelch', { bus: 'ui', gain: 0.5 }); } }
  lastWarn = -99;
  stepSurf(p: THREE.Vector3): 'd' | 's' | 'w' { if (this.w.sky.id && U.uSnow.value > 0.5) return 'w'; return this.w.land.ctrlAt(p.x, p.z, 0) > 100 ? 's' : 'd'; }

  // ───────────────────────────── drones, marks, artillery
  setDroneCfg(c: Partial<{ airframe: DroneKind; payload: PayloadId; camera: CameraId }>) { Object.assign(this.droneCfg, c); localStorage.setItem('zarechensk.drone', JSON.stringify(this.droneCfg)); }
  setLoadout(l: Loadout) { this.loadout = l; saveLoadout(l); this.player.applyLoadout(); this.msg(`Loadout saved: ${l.name}`, 'good', 3); }
  launchDrone(type?: DroneKind) {
    const t = type ?? this.droneCfg.airframe; if (this.dead || this.missilePilot || this.player.veh && this.player.gunner) return; if (this.piloting) { this.exitDrone(); return; }
    if (!this.availableDrones.includes(t)) { this.msg(`${DRONE[t].name} is not available in this operation`, 'warn', 3); return; }
    if (PAYLOADS[this.droneCfg.payload].mass > DRONE[t].lift) { this.msg(`${PAYLOADS[this.droneCfg.payload].short} is too heavy for the ${DRONE[t].short} · ${DRONE[t].lift} kg lift · fit a higher-lift airframe`, 'warn', 4); return; }
    const p = this.player.pos.clone().add(V(0, 1.4, 0)); const d = new Drone(this, t, p, this.player.yaw, 0, false); d.payload = this.droneCfg.payload; d.payloadCount = PAYLOADS[d.payload].count; d.camBay = this.droneCfg.camera; d.piloted = true; d.thermal = CAMERAS[d.camBay].thermal; this.drones.push(d); d.external = t === 'shahed'; this.piloting = d; this.player.ads = 0; this.player.vm.root.visible = false; this.w.post.u.mode.value = t === 'recon' || t === 'bomber' || t === 'shahed' ? View.Recon : View.FPV; U.uThermal.value = 0; this.thermal = false; this.w.post.u.sig.value = 1; this.w.cam.fov = DRONE[t].fov; this.w.cam.updateProjectionMatrix(); this.msg(`${DRONE[t].name} airborne · ${PAYLOADS[d.payload].name} · F to return${t === 'fpv' || t === 'fiber' ? ' · V acro · LMB/X detonate' : ' · RMB drop · G mark'}${t === 'shahed' ? ' · MOUSE steer · W/S throttle · SPACE/CTRL climb' : ''}${d.camBay === 'thermal' ? ' · Z thermal' : ''}`, 'info', 6);
  }
  exitDrone() { const d = this.piloting; if (!d) return; d.piloted = false; d.stick = { x: 0, y: 0, z: 0, mx: 0, my: 0 }; d.thr = 0.4; this.piloting = null; this.w.post.u.mode.value = View.Normal; U.uThermal.value = 0; this.thermal = false; this.w.post.u.sig.value = 1; this.player.vm.root.visible = !this.player.veh && this.player.alive; this.w.cam.fov = this.fov; this.w.cam.updateProjectionMatrix(); this.msg(d.type === 'shahed' ? 'Fixed-wing link released · aircraft continuing' : 'Goggles off. Drone holding position', 'info', 2); }
  detonate() { const d = this.piloting; if (d && (d.type === 'fpv' || d.type === 'fiber')) d.boom(d.pos); }
  markAtReticle() {
    const c = this.w.cam, d = V(0, 0, -1).applyQuaternion(c.quaternion); const h = this.w.phys.ray(c.position.x, c.position.y, c.position.z, d.x, d.y, d.z, 1400); let p = h ? V(h.x, h.y, h.z) : c.position.clone().addScaledVector(d, 400); let tag: string | undefined; const e = this.hitBody(c.position.x, c.position.y, c.position.z, d.x, d.y, d.z, h ? h.t + 1 : 1400, this.piloting, 0, 1.4); if (e) { const veh = [...this.vehicles].filter(v => v.alive && v.f === 1).sort((a, b) => a.chest(V()).distanceTo(p) - b.chest(V()).distanceTo(p))[0]; if (veh && veh.chest(V()).distanceTo(p) < 8) { p = veh.chest(V()); tag = veh.tag; veh.marked = 90; } }
    const near = this.marks.find(m => m.p.distanceTo(p) < 25); if (near) { near.p.copy(p); near.t = this.time; this.selectedMark = near.id; } else { const m = { p, id: this.markId++, tag, t: this.time }; this.marks.push(m); this.selectedMark = m.id; }
    this.audio.play('squelch', { bus: 'ui', gain: 0.6 }); this.msg(`Target marked ${tag ? '[' + tag + '] ' : ''}· grid ${this.gridRef(p)} · shared with fireteam`, 'good', 3); this.mission?.event('mark', tag); for (const s of this.soldiers) if (s.alive && s.pos.distanceTo(p) < 160) s.marked = 90;
  }
  callArty() {
    const m = this.marks.find(x => x.id === this.selectedMark) ?? this.marks[this.marks.length - 1]; if (!m) { this.msg('No marked target. Use recon + G first', 'warn'); return; } if (this.cfg.mode === 'campaign' && !this.mission?.def.arty) { this.msg('No battery available in this operation', 'warn'); return; } if (this.artyCd > 0) { this.msg(`Battery reloading · ${Math.ceil(this.artyCd)} s`, 'warn'); return; } this.artyCd = this.infinite ? 22 : 75; for (let i = 0; i < 6; i++) this.artyQueue.push({ p: m.p.clone().add(V(gauss() * 11, 0, gauss() * 11)), t: 5.5 + i * 0.85, f: 0 }); this.msg(`Fire mission: six 152 mm rounds, grid ${this.gridRef(m.p)}. Splash in 6 seconds.`, 'radio', 5); this.audio.play('squelch', { bus: 'ui', gain: 0.8 }); this.mission?.event('arty'); this.stats.score += 25;
  }
  // ───────────────────────────── special weapons
  /** Arm a canister: the map then decides where it lands. Nothing here is rationed. */
  setStrikeMode(m: StrikeMode) {
    if (this.strikeMode === m && this.nukeArm) { this.nukeArm = false; this.msg(`${STRIKE[m].label} safed`, 'info', 2); return; }
    this.strikeMode = m; this.nukeArm = true;
    this.msg(`${STRIKE[m].label} selected · click the map to place the aim point`, 'warn', 4);
    this.audio.play('click', { bus: 'ui', gain: 0.6 });
  }
  armNuke() {
    const m = this.strikeMode;
    this.nukeArm = !this.nukeArm;
    if (!this.nukeArm) { this.nukePoint = null; this.nukeT = -1; this.msg(`${STRIKE[m].label} safed`, 'info', 2); }
    else this.msg(`${STRIKE[m].label} armed · click the map to place the aim point`, 'warn', 4);
    this.audio.play('click', { bus: 'ui', gain: 0.6 });
  }
  setNukePoint(x: number, z: number) {
    if (!this.nukeArm || this.nukeT > 0) return;
    const p = this.nukePoint = V(x, this.w.land.h(x, z), z);
    const inside = this.soldiers.filter(s => s.alive && s.pos.distanceTo(p) < STRIKE[this.strikeMode].r).length;
    this.msg(`Aim point ${this.gridRef(p)} · ${STRIKE[this.strikeMode].label} · ${inside} personnel inside`, 'warn', 5);
    this.audio.play('squelch', { bus: 'ui', gain: 0.5 });
  }
  /** Start the countdown. Zero means "as soon as the operator is clear". */
  startNuke(seconds: number) {
    if (!this.nukePoint) { this.msg('Place the aim point on the map first', 'warn', 3); return; }
    if (this.nukeT > 0) return;
    this.strikeMode = 'nuke';
    this.nukeT = Math.max(0.5, seconds); this.nukeBeep = 99;
    // the whole battlefield stops shooting: everyone inside the ring is running, everyone outside is watching
    this.warBed = this.audio.war; this.panic = Math.max(this.panic, this.nukeT + 20); this.audio.war = 0;
    this.radio(seconds > 2 ? `Nuclear release authorised. Impact in ${Math.round(seconds)} seconds. Every unit inside the ring is breaking contact.` : 'Nuclear release authorised. Impact imminent.');
    this.mission?.event('nuke', 'release');
  }
  nukeNow() { this.startNuke(4); }
  abortNuke() {
    if (this.nukeT > 0) { this.nukeT = -1; this.msg('Release aborted · warhead safed', 'good', 3); this.panic = Math.min(this.panic, 4); return; }
    this.nukeArm = false; this.nukePoint = null; this.msg('Safed', 'info', 2);
  }
  /**
   * Fire the selected canister. The nuclear one has a countdown; the ballistic and cruise salvos are
   * launched at once and take their own time to arrive, which is the countdown you watch in the sky.
   */
  launchStrike() {
    const p = this.nukePoint; if (!p) { this.msg('Place the aim point on the map first', 'warn', 3); return; }
    if (this.strikeMode !== 'nuke' && this.strikes.length > 20) { this.msg('Airspace saturated · wait for impact', 'warn', 3); return; }
    if (this.strikeMode === 'nuke') { this.nukeNow(); return; }
    if (this.strikeMode === 'icbm') this.launchICBM(p);
    else if (this.strikeMode === 'cruise') this.launchCruise(p);
    else if (this.strikeMode === 'missile') this.launchMissile(p);
    else this.launchBomber(p);
  }
  /** Four MIRV re-entry vehicles on a near-vertical descent onto the aim point. */
  launchICBM(p: THREE.Vector3) {
    const n = 4;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * 6.28 + rand(0.5), spread = i === 0 ? 0 : rand(18, 46);
      const t = V(p.x + Math.cos(a) * spread, 0, p.z + Math.sin(a) * spread); t.y = this.w.land.h(t.x, t.z);
      const from = V(t.x + rand(-300, 300), t.y + rand(1500, 1900), t.z + rand(-300, 300));
      this.strikes.push(new Missile(this, 'icbm', t, from, rand(235, 290), 16));
    }
    this.nukeArm = false; this.nukePoint = null;
    this.radio(`Ballistic release confirmed. ${n} re-entry vehicles on the aim point. Impact in under ten seconds.`);
    this.audio.play('launch', { bus: 'ui', gain: 0.5, rate: 0.55 });
    this.mission?.event('nuke', 'icbm');
  }
  /** Four cruise missiles running in low from the map edge, terrain-hugging to the point. */
  launchCruise(p: THREE.Vector3) {
    const n = 4;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * 6.28 + 0.6, spread = i === 0 ? 0 : rand(10, 26);
      const t = V(p.x + Math.cos(a) * spread, 0, p.z + Math.sin(a) * spread); t.y = this.w.land.h(t.x, t.z);
      const back = 2400 + i * 260, start = V(t.x + Math.cos(a + 2.2) * back, 0, t.z + Math.sin(a + 2.2) * back);
      start.y = this.w.land.h(start.x, start.z) + rand(70, 130);
      this.strikes.push(new Missile(this, 'cruise', t, start, 235, 11));
    }
    this.nukeArm = false; this.nukePoint = null;
    this.radio('Cruise salvo away. Four missiles inbound, terrain-following. Impact in under twenty seconds.');
    this.audio.play('launch', { bus: 'ui', gain: 0.45, rate: 0.8 });
    this.mission?.event('nuke', 'cruise');
  }
  /** One missile, now under the operator's direct control instead of an automatic flight profile. */
  launchMissile(p: THREE.Vector3) {
    if (this.missilePilot) { this.msg('Manual missile link already active', 'warn', 3); return; }
    if (this.piloting) this.exitDrone();
    const a = rand(6.28), back = 1600;
    const from = V(p.x + Math.cos(a) * back, this.w.land.h(p.x + Math.cos(a) * back, p.z + Math.sin(a) * back) + 180, p.z + Math.sin(a) * back);
    const to = V(p.x, this.w.land.h(p.x, p.z), p.z), missile = new Missile(this, 'cruise', to, from, 220, 18);
    missile.enableManual(); this.strikes.push(missile); this.missilePilot = missile; this.nukeArm = false; this.nukePoint = null;
    this.player.ads = 0; this.player.vm.root.visible = false; this.w.post.u.mode.value = View.Normal; U.uThermal.value = 0; this.thermal = false; this.w.post.u.sig.value = 1; this.w.cam.fov = 70; this.w.cam.updateProjectionMatrix();
    this.radio('Manual cruise missile away. Mouse steers, W/S throttle, Space/Ctrl climb or dive, X detonate, F return to your body.');
    this.audio.play('launch', { bus: 'ui', gain: 0.45, rate: 0.85 });
    this.mission?.event('nuke', 'missile');
  }
  missileEnded(m: Missile) { if (this.missilePilot === m) this.endMissilePilot(false); }
  endMissilePilot(continueFlight = true) {
    if (!this.missilePilot) return; this.missilePilot = null; this.player.vm.root.visible = !this.player.veh && this.player.alive; this.w.post.u.mode.value = View.Normal; U.uThermal.value = 0; this.thermal = false; this.w.cam.fov = this.fov; this.w.cam.updateProjectionMatrix(); this.w.post.u.sig.value = 1;
    if (continueFlight) this.msg('Back at your body · missile continuing on its last heading', 'info', 3);
  }
  /** A bomber run: the aircraft is visible, the bomb is visible, and the weapon is nuclear. */
  launchBomber(p: THREE.Vector3) {
    const a = rand(6.28), back = 5200, alt = 430;
    const to = V(p.x, this.w.land.h(p.x, p.z), p.z);
    const from = V(p.x + Math.cos(a) * back, to.y + alt, p.z + Math.sin(a) * back);
    this.bombers.push(new Bomber(this, to, from, 185, alt, true));
    this.nukeArm = false; this.nukePoint = null;
    this.radio('Bomber airborne, cleared hot. One weapon, nuclear, on the aim point. Aircraft will run in from off-map.');
    this.mission?.event('nuke', 'bomber');
  }
  /** Anything incoming a soldier should be running from, or null. */
  blastThreat(p: THREE.Vector3) {
    const n = this.nukePoint;
    if (this.nukeT > 0 && n && p.distanceTo(n) < NUKE.r + 70) return n;
    for (const m of this.strikes) if (m.alive && m.eta < 8 && p.distanceTo(m.target) < 75) return m.target;
    return null;
  }
  /** Nobody fires while this is true: the countdown and the minutes after the flash. */
  get ceasefire() { return this.panic > 0; }
  /** Fires are public so ordnance can seed them. */
  addFire(p: THREE.Vector3, t: number, s: number) { this.fires.push({ p: p.clone(), t, s }); }

  /** F4 records a short clip; pressing it again stops early and saves the completed file. */
  toggleClip() {
    if (!this.running) return;
    const status = this.recorder.status;
    if (status.saving) { this.msg('Clip is being saved', 'info', 2); return; }
    if (this.paused && !status.active) { this.msg('Resume combat to start a clip', 'info', 2); return; }
    if (status.active) {
      if (this.recorder.stop()) this.msg('Clip stopping · download starts when encoding finishes', 'info', 3);
      return;
    }
    // Resize before captureStream() so the encoder never inherits a high-DPI canvas. The world
    // keeps the player's preset untouched and restores the normal render size from recorder.onEnd.
    this.w.setRecording(true);
    try {
      if (this.recorder.start(this.clipSeconds)) this.msg(`Recording ${this.clipSeconds}s clip · F4 to stop`, 'good', 3);
      else this.w.setRecording(false);
    } catch {
      this.recorder.cancel();
      this.w.setRecording(false);
      this.msg('Could not start video recording', 'warn', 4);
    }
  }

  /** Save the current frame as a PNG into the browser's download folder. */
  screenshot() { this.shot = 1; }
  private capture() {
    this.shot = 0;
    const gl = this.w.gl.domElement;
    try {
      const c = document.createElement('canvas'); c.width = gl.width; c.height = gl.height;
      const x = c.getContext('2d')!; x.drawImage(gl, 0, 0);
      // burnt-in slate: the file has to identify itself once it is on disk
      const h = c.height, pad = Math.round(h * 0.022), fs = Math.max(11, Math.round(h * 0.019));
      x.font = `${fs}px "PT Mono", monospace`; x.textBaseline = 'bottom';
      const line = `ZARECHENSK · ${this.cfg.mission?.toUpperCase() ?? this.cfg.mode.toUpperCase()} · ${this.gridRef(this.player.pos)} · T+${Math.floor(this.time / 60)}:${String(Math.floor(this.time % 60)).padStart(2, '0')}`;
      x.fillStyle = 'rgba(0,0,0,.45)'; x.fillRect(0, h - fs - pad * 2, Math.min(c.width, x.measureText(line).width + pad * 2), fs + pad * 2);
      x.fillStyle = 'rgba(232,236,226,.92)'; x.fillText(line, pad, h - pad);
      const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
      // PNG encoding is asynchronous; do not base64-encode a large canvas on the game loop.
      c.toBlob(blob => {
        if (!blob) { this.msg('Screenshot failed', 'warn', 3); return; }
        downloadBlob(blob, `zarechensk-${stamp}.png`);
        this.msg('Screenshot saved to downloads', 'good', 3);
      }, 'image/png');
    } catch { this.msg('Screenshot failed', 'warn', 3); }
  }

  /** The damage half of a detonation: everything inside the rings, and the fires left behind. */
  nukeBlast(p: THREE.Vector3) {
    const chest = V(), dir = V();
    for (const s of this.soldiers) {
      if (!s.alive) continue; const d = s.pos.distanceTo(p); if (d > NUKE.inj) continue;
      s.chest(chest); dir.copy(chest).sub(p).normalize();
      if (d < NUKE.kill) { s.hurt(9999, chest, dir, this.player); continue; }
      if (d < NUKE.hot) { s.hurt(rand(180, 520) * (1 - (d - NUKE.kill) / (NUKE.hot - NUKE.kill)), chest, dir, this.player); continue; }
      s.hurt(rand(25, 110) * (1 - (d - NUKE.hot) / (NUKE.inj - NUKE.hot)), chest, dir, this.player); s.supp = 1;
    }
    for (const v of this.vehicles) {
      if (!v.alive) continue; const c = v.chest(V()), d = c.distanceTo(p); if (d > NUKE.inj * 1.15) continue;
      v.hurt(d < NUKE.kill ? 9999 : d < NUKE.hot ? 700 * (1 - d / NUKE.hot) + 90 : 260 * (1 - d / (NUKE.inj * 1.15)), c, this.player, true);
    }
    for (const d of this.drones) if (!d.gone && d.pos.distanceTo(p) < NUKE.hot * 1.2) d.hurt(999, this.player);
    for (const r of this.rags) if (!r.rag.asleep) r.rag.blast(p, 500);
    // you do not get a front-row seat for free
    const pd = this.player.pos.distanceTo(p);
    if (this.player.alive && !this.player.veh) {
      if (pd < NUKE.kill * 1.2) this.player.hurt(9999, p, null, 'blast');
      else if (pd < NUKE.hot * 1.3) this.player.hurt(260 * (1 - pd / (NUKE.hot * 1.3)), p, null, 'blast');
      else if (pd < NUKE.inj) this.player.hurt(45, p, null, 'blast');
    }
    for (let i = 0; i < 30; i++) { const a = rand(6.28), k = rand(12, NUKE.hot * 0.9); this.fires.push({ p: V(p.x + Math.cos(a) * k, 0, p.z + Math.sin(a) * k), t: rand(80, 230), s: rand(1.6, 4.4) }); }
  }
  /** The part of a detonation every peer sees: dish in the ground, flash, fireball, sound. */
  nukeFxAt(p: THREE.Vector3) {
    p.y = this.w.land.h(p.x, p.z);
    this.nukeFlash = 1; this.w.post.u.white.value = 1; this.panic = Math.max(this.panic, 26);
    // ground: a shallow kilometre-wide dish, scorched ctrl texture, flattened trees
    this.w.land.addCrater(p.x, p.z, 82, 34); this.w.terrain.stamp(p.x, p.z, 180); this.w.flora.dirty = true;
    this.w.fx.nuclear(p, NUKE.r); this.audio.nuke(p); this.shake(1);
    this.nukeCloud = { p: p.clone(), t: 0 };
  }
  detonateNuke() {
    const p = this.nukePoint; if (!p) return;
    p.y = this.w.land.h(p.x, p.z);
    this.nukeT = -1; this.nukeArm = false; this.nukePoint = null; this.nukeCd = NUKE.cd;
    this.nukeFxAt(p);
    this.nukeBlast(p);
    this.stats.score += 500; this.msg('NUCLEAR DETONATION · grid ' + this.gridRef(p), 'warn', 9);
    this.mission?.event('nuke', 'boom');
  }
  /** Rising smoke column and embers, kept alive for a couple of minutes after the burst. */
  private nukeColumn(dt: number) {
    const c = this.nukeCloud!; c.t += dt; if (c.t > 150) { this.nukeCloud = null; return; }
    if (c.p.distanceToSquared(this.w.cam.position) > 2600 * 2600) return;
    this.nukeColT -= dt; if (this.nukeColT > 0) return; this.nukeColT = 0.085;
    const a = rand(6.28), r0 = rand(0, 20 + Math.min(60, c.t * 0.55)), h = rand(0, 55 + Math.min(210, c.t * 2.4));
    const k = Math.min(1, c.t / 6);
    this.w.fx.spawn(Math.random() < 0.55 ? 1 : 0, c.p.x + Math.cos(a) * r0, c.p.y + h, c.p.z + Math.sin(a) * r0,
      Math.cos(a) * rand(0.3, 3), rand(3, 11), Math.sin(a) * rand(0.3, 3), rand(7, 14), rand(10, 22) * (0.6 + k), rand(36, 105), 0.32, 0.3, 0.28, 0.36, 0.5, 0.16, 0, 0.35);
    if (c.t < 40 && Math.random() < 0.22) this.w.fx.fire(V(c.p.x + rand(-70, 70), c.p.y + rand(0, 9), c.p.z + rand(-70, 70)), rand(2, 5));
  }

  private fireArty(p: THREE.Vector3, f: 0 | 1) { const src = p.clone().add(V(f === 0 ? -900 : 900, rand(700, 950), rand(-250, 250))); const T = Math.sqrt(2 * src.y / 9.81) * 1.12; const v = V((p.x - src.x) / T, (p.y - src.y) / T + 4.9 * T, (p.z - src.z) / T); this.projs.add('arty', src, v, f, f === 0 ? this.player : null, T + 5); }
  gridRef(p: THREE.Vector3) { return `${String(Math.floor((p.x + 2048) / 100)).padStart(2, '0')} ${String(Math.floor((p.z + 2048) / 100)).padStart(2, '0')}`; }
  bearing(p: THREE.Vector3) { const a = (Math.atan2(p.x - this.player.pos.x, -(p.z - this.player.pos.z)) * 180 / Math.PI + 360) % 360; return `${Math.round(a)}° ${p.distanceTo(this.player.pos) | 0} m`; }
  /** Whatever pressing F would do right now, or null. Cheap enough to run every frame for the prompt. */
  private interactTarget() {
    const p = this.player.pos; let best: { d: number; f: () => void; t: string } | null = null;
    // reach the hull, not the pivot: a Humvee pivot sits over a metre behind its nose, so a plain
    // radius check left you standing next to the bonnet with no prompt at all
    for (const v of this.vehicles) if (v.alive && (v.driver !== 'ai' || (v.f === 0 && v.crew.length > 0))) { const d = v.pos.distanceTo(p); if ((v.contains(p, 3.2) || d < 2.6) && (!best || d < best.d)) best = { d, f: () => this.player.enterVehicle(v), t: 'Enter ' + v.type.toUpperCase() }; }
    for (const s of this.supplyPoints) { const d = s.distanceTo(p); if (d < 2.6 && (!best || d < best.d)) best = { d, f: () => this.resupply(s), t: 'Resupply ammunition and drones' }; }
    for (const r of this.rags) { const d = r.rag.p[0].distanceTo(p); if (d < 2.4 && !r.looted && (!best || d < best.d)) best = { d, f: () => { r.looted = true; const s = this.player.slots.find(x => x.id === r.gun); if (s && !this.infinite) s.spare = Math.min(s.spare + 1, 12); this.player.nades = Math.min(6, this.player.nades + 1); this.player.kits = Math.min(4, this.player.kits + 1); this.msg('Recovered ammunition, grenade and bandage', 'good'); }, t: 'Search body' }; }
    return best;
  }
  private updateHint() {
    this.interactHint = this.missilePilot ? 'Return to your body' : this.piloting ? 'Goggles off' : this.player.veh ? 'Exit ' + this.player.veh.type.toUpperCase() : this.interactTarget()?.t ?? '';
  }
  interact() {
    if (this.missilePilot) { this.endMissilePilot(); return; }
    if (this.piloting) { this.exitDrone(); return; } if (this.player.veh) { this.player.exitVehicle(); return; }
    this.interactTarget()?.f(); this.updateHint();
  }
  /** Turn the player's SVD thermal scope off — called when mounting a vehicle, where the scope is not in use. */
  disableThermal() { if (!this.thermal) return; this.thermal = false; U.uThermal.value = 0; this.w.post.u.mode.value = View.Normal; }
  interactHint = ''; supplyPoints: THREE.Vector3[] = [];
  private buildSupplies() {
    if (!assetModels.ammo_box) return; const { geo, mat } = flatten(assetModels.ammo_box); const im = new THREE.InstancedMesh(geo, mat, this.supplyPoints.length); const M = new THREE.Matrix4();
    this.supplyPoints.forEach((p, i) => { p.y = this.w.phys.floor(p.x, p.z, p.y + 3, 3); M.makeRotationY(i * 2.4).scale(new THREE.Vector3(1.6, 1.6, 1.6)).setPosition(p.x, p.y + 0.01, p.z); im.setMatrixAt(i, M); }); im.castShadow = im.receiveShadow = true; this.supplyGroup.add(im);
  }
  resupply(_p: THREE.Vector3) { for (const s of this.player.slots) s.spare = Math.min(12, s.spare + 3); this.player.nades = Math.min(6, this.player.nades + 3); this.player.smokes = Math.min(4, this.player.smokes + 2); this.player.kits = Math.min(4, this.player.kits + 2); this.player.ew = 1; this.audio.play('mag_in', { gain: 0.7 }); this.msg('Resupplied · ammunition, grenades, bandages and drone batteries', 'good', 3); }
  route(a: THREE.Vector3, b: THREE.Vector3): THREE.Vector3[] {
    const out: THREE.Vector3[] = []; let best = 1e9, R = ROADS[0]; for (const r of ROADS) { for (const p of r.pts) { const d = Math.hypot(p[0] - a.x, p[1] - a.z); if (d < best) { best = d; R = r; } } } if (best > 100) { out.push(b.clone()); return out; }
    let i0 = 0, i1 = 0, d0 = 1e9, d1 = 1e9; R.pts.forEach((p, i) => { const d = Math.hypot(p[0] - a.x, p[1] - a.z); if (d < d0) { d0 = d; i0 = i; } const e = Math.hypot(p[0] - b.x, p[1] - b.z); if (e < d1) { d1 = e; i1 = i; } }); const st = Math.sign(i1 - i0) || 1; out.push(V(R.pts[i0][0], 0, R.pts[i0][1])); for (let i = i0 + st; i !== i1 + st && i > 0 && i < R.pts.length; i += st * 6) out.push(V(R.pts[i][0], 0, R.pts[i][1])); out.push(b.clone()); return out;
  }

  // ───────────────────────────── sandbox
  /** A fresh seed makes each deployment different without changing the scenario's configured seed. */
  private refreshSandboxRng() { const fresh = (Math.random() * 0xffffffff) >>> 0; this.sandboxRnd = rng((fresh ^ (this.cfg?.seed ?? 1)) >>> 0); }

  /** Sample the centre of a generated trench segment, optionally near a map area. */
  private trenchPoint(rnd: () => number, near?: SpawnArea, avoid?: THREE.Vector3, minDistance = 0): TrenchPoint | null {
    const land = this.w.land, segments = land.trenches; if (!segments.length) return null;
    const pool = near ? segments.filter(s => {
      const r = near.r ?? 180, x0 = Math.min(s[0], s[2]) - r, x1 = Math.max(s[0], s[2]) + r, z0 = Math.min(s[1], s[3]) - r, z1 = Math.max(s[1], s[3]) + r;
      return near.x >= x0 && near.x <= x1 && near.z >= z0 && near.z <= z1;
    }) : segments;
    const candidates = pool.length ? pool : segments;
    const pointAt = (s: [number, number, number, number], t: number): TrenchPoint | null => {
      const dx = s[2] - s[0], dz = s[3] - s[1], len = Math.hypot(dx, dz); if (len < 2) return null;
      const x = s[0] + dx * t, z = s[1] + dz * t;
      if (avoid && Math.hypot(x - avoid.x, z - avoid.z) < minDistance) return null;
      if (land.baseAt(x, z) <= WATER + 0.2 || !land.inTrench(x, z)) return null;
      return { x, z, nx: -dz / len, nz: dx / len };
    };
    for (let i = 0; i < 64; i++) { const s = candidates[Math.floor(rnd() * candidates.length)], p = pointAt(s, 0.06 + rnd() * 0.88); if (p) return p; }
    // Random samples can miss a short valid section. Walk every segment at several points before
    // declaring the terrain unsuitable; never substitute a point merely near a trench.
    for (const segmentPool of [candidates, segments]) {
      for (const s of segmentPool) for (let j = 1; j < 10; j++) { const p = pointAt(s, j / 10); if (p) return p; }
    }
    return null;
  }

  private randomSandboxDeployment(): SandboxDeployment {
    const rnd = this.sandboxRnd, a = this.trenchPoint(rnd);
    const b = this.trenchPoint(rnd, undefined, a ? V(a.x, 0, a.z) : undefined, 90) ?? this.trenchPoint(rnd);
    let start: THREE.Vector3, destination: THREE.Vector3;
    if (a && b) { start = V(a.x + a.nx * 7, 0, a.z + a.nz * 7); destination = V(b.x, 0, b.z); }
    else {
      const p = POIS[Math.floor(rnd() * POIS.length)], q = POIS[Math.floor(rnd() * POIS.length)];
      start = this.groundNear(V(p.x, 0, p.z), rnd, p.r); destination = this.groundNear(V(q.x, 0, q.z), rnd, q.r);
    }
    return { start, destination, yaw: Math.atan2(-(destination.x - start.x), -(destination.z - start.z)) };
  }

  /** A dry, non-trench point around a deployment, used for vehicles and other sandbox props. */
  private groundNear(center: THREE.Vector3, rnd: () => number, radius = 70): THREE.Vector3 {
    const land = this.w.land;
    for (let i = 0; i < 40; i++) {
      const a = rnd() * Math.PI * 2, d = 12 + rnd() * radius, x = clamp(center.x + Math.cos(a) * d, -2000, 2000), z = clamp(center.z + Math.sin(a) * d, -2000, 2000);
      if (land.baseAt(x, z) <= WATER || land.inTrench(x, z)) continue;
      return V(x, land.h(x, z), z);
    }
    const x = clamp(center.x + 20, -2000, 2000), z = clamp(center.z + 20, -2000, 2000); return V(x, land.h(x, z), z);
  }

  /** Both factions use the same trench sampler; no radial or merely-nearby spawn fallback in normal play. */
  private spawnSandboxInfantry(f: 0 | 1, role: Role, near?: SpawnArea): Soldier | null {
    const p = this.trenchPoint(this.sandboxRnd, near) ?? this.trenchPoint(this.sandboxRnd);
    if (!p) { console.warn('[sandbox] no dry trench point available; infantry spawn skipped'); return null; }
    return this.addSoldier(V(p.x, 0, p.z), f, role);
  }

  private startSandbox() {
    const c = this.cfg, rnd = this.sandboxRnd, zones = [poi('west'), poi('east'), poi('most'), poi('sosnovka'), poi('zarechensk')];
    for (let f = 0 as 0 | 1; f <= 1; f = (f + 1) as 0 | 1) {
      const count = f ? c.enemies : c.allies;
      for (let i = 0; i < count; i++) {
        const z = zones[i % zones.length], role: Role = i % 7 === 0 ? 'mg' : i % 9 === 0 ? 'dmr' : i % 11 === 0 ? 'at' : 'rifle';
        const s = this.spawnSandboxInfantry(f, role, z), target = zones[(zones.indexOf(z) + 1) % zones.length];
        if (s) s.order = { kind: 'attack', p: V(target.x, 0, target.z), r: 35 };
      }
    }
    const playerTeam = this.soldiers.filter(s => s.f === 0 && s.pos.distanceTo(this.player.pos) < 180).slice(0, 4); for (const s of playerTeam) s.order = { kind: 'follow', who: this.player, r: 9 };
    const base = this.sandboxDeployment?.start ?? this.player.pos;
    for (const [i, t] of (['tank', 'bmp', 'uaz', 'truck'] as VehKind[]).entries()) {
      const f = (i % 2) as 0 | 1, v = this.addVehicle(t, this.groundNear(base, rnd, 100), rnd() * Math.PI * 2, f);
      if (i < 2) { const target = zones[(i + 1) % zones.length]; v.order = { p: V(target.x, 0, target.z), r: 20 }; v.path = this.route(v.pos, v.order.p); } else v.driver = null;
    }
    this.addVehicle('uaz', this.groundNear(base, rnd, 35), rnd() * Math.PI * 2, 0).driver = null;
    this.addVehicle('tank', this.groundNear(base, rnd, 50), rnd() * Math.PI * 2, 0).driver = null;
    for (let i = 0; i < 3; i++) { const p = this.groundNear(base, rnd, 180), d = new Drone(this, i === 2 ? 'bomber' : 'fpv', V(p.x, 45, p.z), rnd() * Math.PI * 2, 1, true); this.drones.push(d); }
    // Props follow the randomized deployment instead of anchoring the battle to West Trench Line.
    this.msg('Free battle is live across the trench line. All systems unlocked.', 'info', 5);
  }
  /** Keep the transport hull on dry ground and out of the trench it is delivering the player to. */
  private vehiclePoint(p: THREE.Vector3, toward: THREE.Vector3, forceOffset = false): THREE.Vector3 {
    const land = this.w.land;
    if (!forceOffset && !land.inTrench(p.x, p.z) && land.baseAt(p.x, p.z) > WATER) return p.clone();
    const dx = toward.x - p.x, dz = toward.z - p.z, len = Math.hypot(dx, dz) || 1, nx = -dz / len, nz = dx / len;
    for (const side of [1, -1]) {
      const x = clamp(p.x + nx * 6 * side, -2000, 2000), z = clamp(p.z + nz * 6 * side, -2000, 2000);
      if (land.baseAt(x, z) > WATER && !land.inTrench(x, z)) return V(x, 0, z);
    }
    return V(clamp(p.x + 6, -2000, 2000), 0, clamp(p.z + 6, -2000, 2000));
  }

  /** A short, non-interactive Ural-4320 ride used for every sandbox deployment and redeployment. */
  private beginSandboxTransport(destination?: THREE.Vector3) {
    if (this.cfg?.mode !== 'sandbox' || !this.player.alive) return;
    if (this.transport) this.cancelTransport();
    if (this.player.veh) this.player.exitVehicle();
    let playerEnd = destination?.clone();
    if (!playerEnd) { const p = this.trenchPoint(this.sandboxRnd); playerEnd = p ? V(p.x, 0, p.z) : this.player.pos.clone().add(V(rand(-80, 80), 0, rand(-80, 80))); }
    playerEnd.y = this.w.land.h(playerEnd.x, playerEnd.z);
    const start = this.vehiclePoint(this.player.pos, playerEnd), end = this.vehiclePoint(playerEnd, start, true);
    if (start.distanceTo(end) < 8) {
      const dx = end.x - start.x, dz = end.z - start.z, len = Math.hypot(dx, dz);
      const a = len > 0.01 ? Math.atan2(-dx, -dz) : this.player.yaw;
      end.set(clamp(end.x - Math.sin(a) * 12, -2000, 2000), 0, clamp(end.z - Math.cos(a) * 12, -2000, 2000));
    }
    const yaw = Math.atan2(-(end.x - start.x), -(end.z - start.z));
    const ural = this.addVehicle('truck', start, yaw, 0); start.copy(ural.pos);
    ural.driver = null; ural.order = null; ural.path = []; ural.taxi = false; ural.speed = 0;
    this.player.enterVehicle(ural); this.player.pos.copy(ural.pos); this.player.pos.y += 0.4; this.player.yaw = yaw; this.player.pitch = -0.08;
    this.transport = { ural, start: start.clone(), end: end.clone(), playerEnd, elapsed: 0, duration: 7 };
    this.nvg = false; this.w.post.u.mode.value = View.Normal; U.uThermal.value = 0; this.thermal = false;
    this.w.cam.fov = 55; this.w.cam.updateProjectionMatrix();
    this.msg('URAL-4320 · TRANSPORTING TO THE BATTLEFIELD', 'radio', 7);
  }

  private updateTransport(dt: number) {
    const c = this.transport; if (!c) return;
    c.elapsed += dt; const k = clamp(c.elapsed / c.duration, 0, 1), e = k * k * (3 - 2 * k);
    const p = c.start.clone().lerp(c.end, e); p.y = this.w.phys.floor(p.x, p.z, Math.max(p.y, c.start.y) + 2, 1.5);
    const yaw = Math.atan2(-(c.end.x - c.start.x), -(c.end.z - c.start.z));
    c.ural.pos.copy(p); c.ural.yaw = yaw; c.ural.speed = c.start.distanceTo(c.end) / c.duration * (1 - Math.abs(2 * k - 1)); c.ural.settle(1); c.ural.root.updateMatrixWorld(true);
    this.player.pos.copy(p); this.player.pos.y += 0.4; this.player.yaw = yaw; this.player.vel.set(0, 0, 0);
    const forward = V(-Math.sin(yaw), 0, -Math.cos(yaw)), side = V(Math.cos(yaw), 0, -Math.sin(yaw));
    const cam = p.clone().addScaledVector(forward, -11).addScaledVector(side, 4.5); cam.y = p.y + 4.8;
    cam.y = Math.max(cam.y, this.w.land.h(cam.x, cam.z) + 1.1); this.w.cam.position.copy(cam);
    const look = p.clone().addScaledVector(forward, 4); look.y += 1.4; this.w.cam.lookAt(look);
    this.w.cam.fov = 55; this.w.cam.updateProjectionMatrix();
    if (k >= 1) this.finishTransport();
  }

  private finishTransport() {
    const c = this.transport; if (!c) return; this.transport = null;
    const v = c.ural; v.speed = 0; v.thr = 0; v.steer = 0; v.order = null; v.path = []; v.taxi = false;
    if (this.player.veh === v) this.player.exitVehicle(); v.driver = null;
    this.player.place(c.playerEnd.x, c.playerEnd.z, v.yaw); this.player.grounded = true; this.player.vm.root.visible = true;
    this.w.cam.fov = this.fov; this.w.cam.updateProjectionMatrix();
    this.msg('URAL-4320 · BATTLEFIELD REACHED', 'info', 4);
  }

  private cancelTransport() {
    const c = this.transport; if (!c) return; this.transport = null;
    if (this.player.veh === c.ural) { this.player.veh = null; c.ural.driver = null; this.player.vm.root.visible = true; }
    c.ural.speed = 0; c.ural.thr = 0; c.ural.steer = 0; c.ural.order = null; c.ural.path = []; c.ural.taxi = false;
  }

  sandbox(cmd: string) {
    const p = this.player.pos, f = V(-Math.sin(this.player.yaw), 0, -Math.cos(this.player.yaw)), at = p.clone().addScaledVector(f, 22); const flat = V(at.x, 0, at.z);
    if (cmd === 'allies' || cmd === 'enemies') { const team = cmd === 'allies' ? 0 : 1; for (let i = 0; i < 5; i++) { const s = this.spawnSandboxInfantry(team, i === 0 ? 'mg' : 'rifle'); if (s) s.order = team === 0 ? { kind: 'follow', who: this.player, r: 8 } : { kind: 'attack', p: p.clone(), r: 12 }; } }
    else if (['tank', 'bmp', 'uaz', 'truck', 'humvee'].includes(cmd)) {
      // spawn it within reach (the interact radius is 4.5 m), empty, and on your side so F puts you in it
      const near = V(p.x + f.x * 5.2, 0, p.z + f.z * 5.2), v = this.addVehicle(cmd as VehKind, near, this.player.yaw, 0);
      v.driver = null; v.speed = 0; v.thr = 0; v.steer = 0; v.settle(1);
      this.msg(`${cmd.toUpperCase()} delivered · walk up and press F to drive`, 'good', 3);
    }
    else if (cmd === 'friendlytank') { const v = this.addVehicle('tank', V(p.x + f.x * 8, 0, p.z + f.z * 8), this.player.yaw, 0); v.driver = null; v.settle(1); }
    else if (cmd === 'hostiletank' || cmd === 'hostilebmp' || cmd === 'hostilehumvee') { const v = this.addVehicle(cmd.slice(7) as VehKind, flat, this.player.yaw, 1); v.order = { p: p.clone(), r: 14 }; }
    else if (cmd === 'arty') { for (let i = 0; i < 10; i++) this.artyQueue.push({ p: at.clone().add(V(gauss() * 18, 0, gauss() * 18)), t: 2.5 + i * 0.5, f: 1 }); this.msg('Fire mission on your position. Take cover.', 'warn'); }
    else if (cmd === 'hostilefpv') { const d = new Drone(this, 'fpv', at.clone().add(V(0, 30, 0)), this.player.yaw, 1, true); this.drones.push(d); }
    else if (cmd === 'clear') { for (const s of this.soldiers) if (s.alive) s.die(null, null, 0, null); for (const v of this.vehicles) if (v.alive && v.driver !== 'player') v.destroy(null); for (const d of this.drones) d.remove(); }
    else if (cmd === 'god') { this.god = !this.god; this.msg('Invulnerability ' + (this.god ? 'ON' : 'OFF'), 'info'); }
    else if (cmd === 'ammo') { this.infinite = !this.infinite; this.msg('Infinite ordnance ' + (this.infinite ? 'ON' : 'OFF'), 'info'); }
    else if (cmd === 'heal') { this.player.hp = 100; this.player.bleed = 0; }
    else if (cmd === 'tpwest') this.teleport(poi('west').x - 20, poi('west').z);
    else if (cmd === 'tptown') this.teleport(poi('zarechensk').x, poi('zarechensk').z + 100);
  }
  teleport(x?: number, z?: number) {
    const hasPoint = typeof x === 'number' && typeof z === 'number' && Number.isFinite(x) && Number.isFinite(z);
    if (!hasPoint && this.cfg?.mode !== 'sandbox') return;
    if (this.missilePilot) this.endMissilePilot(); if (this.piloting) this.exitDrone();
    if (this.transport) this.cancelTransport(); if (this.player.veh) this.player.exitVehicle();
    if (this.cfg?.mode === 'sandbox') {
      this.refreshSandboxRng(); let destination: THREE.Vector3;
      if (hasPoint) destination = V(x!, 0, z!);
      else { const p = this.trenchPoint(this.sandboxRnd); destination = p ? V(p.x, 0, p.z) : this.player.pos.clone().add(V(rand(-150, 150), 0, rand(-150, 150))); }
      this.beginSandboxTransport(destination); this.msg('Redeployed to ' + this.gridRef(destination), 'info'); return;
    }
    this.player.place(x!, z!, this.player.yaw); this.msg('Redeployed to ' + this.gridRef(V(x!, 0, z!)), 'info');
  }
  /** Load the squad (or the selected man) into the nearest friendly hull, and drive it where you pointed. */
  orderMount(x: number, z: number) {
    const at = V(x, this.w.land.h(x, z), z);
    let v: Vehicle | null = null, bd = 55;
    for (const q of this.vehicles) if (q.alive && q.f === 0) { const d = Math.hypot(q.pos.x - x, q.pos.z - z); if (d < bd) { bd = d; v = q; } }
    if (!v) { this.msg('No friendly vehicle near that point', 'warn', 3); return; }
    const sel = this.selMate && this.selMate.alive ? [this.selMate] : this.soldiers.filter(s => s.alive && s.f === 0 && !s.inVeh && !s.inVeh && s.pos.distanceTo(this.player.pos) < 280);
    const room = v.seats - v.crew.length; let n = 0;
    for (const s of sel) { if (n >= room) break; s.command({ kind: 'mount', p: at.clone(), r: 12, v }); n++; }
    if (v.driver === null) v.driver = 'ai';
    this.msg(n ? `${n} man${n === 1 ? '' : 'men'} moving to the ${VEH[v.type].name}` : `No room left in the ${VEH[v.type].name}`, n ? 'radio' : 'warn', 4);
    this.audio.play('squelch', { bus: 'ui', gain: 0.6 });
  }
  /** Send the friendly hull nearest the point there and let it hold: the vehicle half of a map order. */
  orderVehicle(x: number, z: number) {
    let v: Vehicle | null = null, bd = 140;
    for (const q of this.vehicles) if (q.alive && q.f === 0 && q.driver !== 'player') { const d = Math.hypot(q.pos.x - x, q.pos.z - z); if (d < bd) { bd = d; v = q; } }
    if (!v) { this.msg('No friendly vehicle to send', 'warn', 3); return; }
    if (v.driver === null) v.driver = 'ai';
    v.order = { p: V(x, this.w.land.h(x, z), z), r: 16 }; v.path = this.route(v.pos, v.order.p);
    this.msg(`${VEH[v.type].name} moving to that grid`, 'radio', 3); this.audio.play('squelch', { bus: 'ui', gain: 0.6 });
  }
  /** Unload everybody from the friendly hull near that point. */
  orderDismount(x: number, z: number) {
    let v: Vehicle | null = null, bd = 55;
    for (const q of this.vehicles) if (q.alive && q.f === 0 && q.crew.length) { const d = Math.hypot(q.pos.x - x, q.pos.z - z); if (d < bd) { bd = d; v = q; } }
    if (!v) { this.msg('No loaded friendly vehicle near that point', 'warn', 3); return; }
    const n = v.crew.length; v.unload(); this.msg(`${n} man${n === 1 ? '' : 'men'} dismounting · ${VEH[v.type].name}`, 'radio', 3);
    this.audio.play('squelch', { bus: 'ui', gain: 0.6 });
  }
  orderSquad(kind: 'follow' | 'attack' | 'hold' | 'suppress' | 'flank' | 'smoke') { const p = this.w.cam.position, d = V(0, 0, -1).applyQuaternion(this.w.cam.quaternion); const h = this.w.phys.ray(p.x, p.y, p.z, d.x, d.y, d.z, 350); const at = h ? V(h.x, h.y, h.z) : p.clone().addScaledVector(d, 60); if (kind === 'suppress' || kind === 'flank' || kind === 'smoke') { this.orderTeam(kind, at, this.selMate && this.selMate.alive ? this.selMate : null); return; } for (const s of this.soldiers) if (s.alive && s.f === 0 && s.pos.distanceTo(this.player.pos) < 120) s.order = kind === 'follow' ? { kind: 'follow', who: this.player, r: 8 } : kind === 'hold' ? { kind: 'hold', p: s.pos.clone(), r: 16 } : { kind: 'attack', p: at.clone(), r: 14 }; this.msg(kind === 'attack' ? 'Fireteam: assault marked position' : kind === 'hold' ? 'Fireteam: hold position' : 'Fireteam: on me', 'radio', 3); this.audio.play('squelch', { bus: 'ui', gain: 0.6 }); }

  // ───────────────────────────── frame
  private frame = (now: number) => {
    if (!this.running) return; this.raf = requestAnimationFrame(this.frame);
    if (this.input.takeClipRequest()) this.toggleClip();
    const raw = (now - this.last) / 1000; this.last = now;
    const elapsed = Math.min(1, Math.max(0.0001, raw));
    if (!this.paused && !this.victory) {
      // Keep the small physics steps used on a healthy frame, but do not turn a slow rendered frame
      // into slow motion. The one-second cap bounds catch-up work after a long stall.
      let remaining = elapsed;
      while (remaining > 0.0001 && !this.paused && !this.victory) {
        const dt = Math.min(0.05, remaining); this.update(this.dead ? dt * 0.35 : dt); remaining -= dt;
      }
    } else { this.audio.listen(this.w.cam, 0); }
    this.w.render(this.paused ? 0 : elapsed, this.player.pos);
    this.recorder.captureFrame();
    if (this.shot) this.capture();
    this.w.govern(raw * 1000); // true frame interval, not CPU time
    this.hudT -= elapsed; if (this.hudT <= 0) { this.hudT = 0.085; this.updateHud(); this.onHud?.(); }
  };
  private update(dt: number) {
    this.time += dt; const I = this.input; this.artyCd = Math.max(0, this.artyCd - dt); this.shakeV *= Math.exp(-dt * 7); this.hitT = Math.max(0, this.hitT - dt);
    // The transport is a cinematic state, not a driveable vehicle: no player or AI input leaks in.
    if (this.transport) { this.updateTransport(dt); this.audio.listen(this.w.cam, dt); this.input.flush(); this.tick++; return; }
    if (this.missilePilot) this.missilePilot.control(dt, I.mx, I.my, (I.down('KeyW') ? 1 : 0) - (I.down('KeyS') ? 1 : 0), (I.down('Space') ? 1 : 0) - (I.down('ControlLeft') || I.down('KeyC') ? 1 : 0), this.sens);
    // nuclear release: countdown, the flash bloom, the ceasefire, and the smoke column afterwards
    if (this.nukeT > 0) { this.nukeT -= dt; const sec = Math.ceil(this.nukeT); if (sec <= 10 && sec !== this.nukeBeep) { this.nukeBeep = sec; if (sec > 0) this.audio.play(sec % 2 ? 'synth_tick' : 'synth_tock', { bus: 'ui', gain: sec <= 3 ? 0.85 : 0.62 }); } if (this.nukeT <= 0) this.detonateNuke(); }
    if (this.nukeCd > 0) this.nukeCd = Math.max(0, this.nukeCd - dt);
    this.updateSky(dt);
    if (this.panic > 0) { this.panic = Math.max(0, this.panic - dt); if (this.panic === 0) this.audio.war = this.warBed; }
    for (const m of [...this.strikes]) m.update(dt); this.strikes = this.strikes.filter(m => m.alive);
    for (const b of [...this.bombers]) b.update(dt); this.bombers = this.bombers.filter(b => b.alive);
    this.nukeFlash = Math.max(0, this.nukeFlash - dt * 1.15); this.w.post.u.white.value = clamp(this.nukeFlash * this.nukeFlash * 1.1, 0, 1);
    if (this.nukeCloud) this.nukeColumn(dt);
    if (I.hit('Digit8')) this.launchDrone(); if (I.hit('Digit9') && !this.piloting && !this.missilePilot) { const L = this.availableDrones.length ? this.availableDrones : Object.keys(DRONE) as DroneKind[]; this.setDroneCfg({ airframe: L[(L.indexOf(this.droneCfg.airframe) + 1) % L.length] }); this.msg(`Drone selected: ${DRONE[this.droneCfg.airframe].name} · ${PAYLOADS[this.droneCfg.payload].name}`, 'info', 2.5); }
    if (I.hit('F2') || I.hit('PrintScreen')) this.screenshot(); if (I.hit('KeyF')) this.interact(); if (I.hit('KeyN') && !this.piloting && !this.missilePilot) { this.nvg = !this.nvg; this.w.post.u.mode.value = this.nvg ? View.NVG : View.Normal; }
    // SVD thermal scope: Z turns it on while ADS-scoped with a thermal-fitted SVD, and off at any time.
    // Mutually exclusive with the drone's Z (piloting); player.ts gates prone on not-scoped and not-thermal.
    if (I.hit('KeyZ') && !this.piloting && !this.missilePilot && !this.player.veh && (this.thermal || (this.player.scoped() && this.player.gun.thermal))) {
      this.thermal = !this.thermal; U.uThermal.value = this.thermal ? 1 : 0; this.w.post.u.mode.value = this.thermal ? View.Thermal : (this.nvg ? View.NVG : View.Normal);
      this.msg(this.thermal ? 'SVD thermal scope ON · Z to switch off' : 'SVD thermal scope off', 'info', 2);
    }
    if (I.hit('KeyZ') && this.piloting) {
      const d = this.piloting, hasHead = CAMERAS[d.camBay].thermal;
      if (hasHead) { d.thermal = !d.thermal; U.uThermal.value = d.thermal ? 1 : 0; this.w.post.u.mode.value = d.thermal ? View.Thermal : d.type === 'recon' || d.type === 'bomber' || d.type === 'shahed' ? View.Recon : View.FPV; }
      else this.msg('No thermal head fitted · fit one in the drone hangar (U)', 'warn', 3);
    }
    if (I.hit('KeyV') && this.piloting) { const d = this.piloting; if (d.type === 'fpv' || d.type === 'fiber') { d.acro = !d.acro; this.msg(d.acro ? 'ACRO MODE · W/S throttle · mouse rates' : 'STABILISED MODE', 'info', 3); } }
    if (I.hit('KeyG') && this.piloting) this.markAtReticle(); if (I.hit('KeyX')) { const mm = this.missilePilot; if (mm) mm.blow(mm.pos); else if (this.piloting && (this.piloting.type === 'fpv' || this.piloting.type === 'fiber')) this.detonate(); else if (this.piloting) this.callArty(); }
    if (I.hit('KeyB')) this.orderSquad('attack'); if (I.hit('KeyP')) this.orderSquad('suppress'); if (I.hit('KeyO')) this.orderSquad('flank'); if (I.hit('KeyL')) this.orderSquad('hold'); if (I.hit('KeyK')) this.orderSquad('smoke'); if (I.hit('KeyC') && !this.piloting && this.mission?.def.arty && I.down('ShiftLeft')) this.callArty(); if (I.hit('F6') && this.cfg.mode === 'sandbox') this.onPause?.('sandbox');
    if (I.hit('Escape')) this.pause(); if (I.hit('KeyM') || I.hit('Tab')) this.onPause?.('map'); if (I.hit('KeyU')) this.onPause?.('hangar');
    if (this.piloting) this.pilotInput(dt); this.ghostBody(dt); this.player.update(dt); if (this.dead) this.deathCam(dt); this.updateHint();
    this.regrid(); const near = this.nearBuf; near.length = 0; for (const s of this.soldiers) if (s.alive) near.push(s); near.sort((a, b) => a.pos.distanceToSquared(this.player.pos) - b.pos.distanceToSquared(this.player.pos)); let n = 0; for (const s of near) { const d2 = s.pos.distanceToSquared(this.player.pos); if (!s.alive) continue; const dd = Math.sqrt(d2); if (dd > 950) continue; const every = dd < 300 ? 1 : dd < 500 ? 2 : 5; if ((this.tick + s.id) % every) continue; s.update(dt * every); if (++n > 64) break; }
    for (let i = 0; i < this.vehicles.length; i++) { const v = this.vehicles[i], d2 = v.pos.distanceToSquared(this.player.pos); if (v.driver === 'player' || d2 < 700 * 700) v.update(dt); else if (d2 < 1700 * 1700 && ((this.tick + i) & 3) === 0) v.update(dt * 4); } for (const d of [...this.drones]) if (!d.gone) d.update(dt); this.drones = this.drones.filter(d => !d.gone);
    this.bul.update(dt); this.projs.update(dt);
    for (const r of this.rags) { if (!r.rag.asleep) r.rag.update(dt); if (r.rag.age > 12 && r.rag.asleep) { r.rig.gun.parent && this.w.scene.remove(r.rig.gun); r.rig.mesh.updateMatrixWorld = function (this: THREE.Object3D) { this.matrixWorld.copy(this.matrix); } as never; } }
    for (const a of this.artyQueue) { a.t -= dt; if (a.t <= 0 && !a.done) { a.done = true; this.fireArty(a.p, a.f); } } this.artyQueue = this.artyQueue.filter(a => !a.done);
    for (let i = this.smokes.length - 1; i >= 0; i--) { const s = this.smokes[i]; s.t += dt; s.k = Math.min(7, s.t * 1.1); if (s.t > 28) { this.smokes.splice(i, 1); continue; } if (s.t < 21 && Math.random() < dt * 28) this.w.fx.spawn(Math.random() < 0.5 ? 0 : 1, s.p.x + gauss() * 0.6, s.p.y + rand(0.1, 1.3), s.p.z + gauss() * 0.6, gauss() * 0.25, rand(0.8, 1.6), gauss() * 0.25, rand(5, 8), 0.8, rand(4, 6.5), 0.7, 0.71, 0.7, 0.34, -0.1, 0.3, 0, 0.6); }
    for (let i = this.fires.length - 1; i >= 0; i--) { const f = this.fires[i]; f.t -= dt; if (f.t < 0) { this.fires.splice(i, 1); continue; } if (Math.random() < dt * 8 && f.p.distanceToSquared(this.w.cam.position) < 300 * 300) this.w.fx.fire(f.p, f.s); }
    for (let i = this.shrap.length - 1; i >= 0; i--) {
      const s = this.shrap[i]; s.life -= dt; if (s.life <= 0) { this.shrap.splice(i, 1); continue; }
      s.v.y -= 9.81 * dt; s.v.multiplyScalar(1 - dt * 0.2); s.p.addScaledVector(s.v, dt);
      const f = this.w.phys.floor(s.p.x, s.p.z, s.p.y, 0.3);
      if (s.p.y < f) { s.p.y = f; if (s.v.y < -1) this.w.fx.spawn(4, s.p.x, s.p.y, s.p.z, rand(-3, 3), rand(1, 4), rand(-3, 3), 0.12, 0.03, 0.08, 0.6, 0.5, 0.4, 1, 4, 0.5, 0, 0); s.v.y = -s.v.y * 0.25; s.v.x *= 0.5; s.v.z *= 0.5; s.life -= 0.35; }
      const r = 0.6; let gone = false;
      if (this.player.alive && !this.player.veh && this.player.pos.distanceToSquared(s.p) < r * r) { this.player.hurt(s.dmg, s.p, s.by, 'shrapnel'); gone = true; }
      if (!gone) for (const v of this.vehicles) if (v.alive && v.contains(s.p, 0.35)) { v.hurt(s.dmg, s.p, s.by, false); gone = true; break; }
      if (!gone) for (const so of this.nearSoldiers(s.p.x, s.p.z, r)) { so.hurt(s.dmg, s.p, V(0, 1, 0), s.by, 'body'); gone = true; break; }
      if (gone) this.shrap.splice(i, 1);
    }
    if (this.piloting) { const d = this.piloting; d.camera(this.w.cam); this.w.cam.fov = d.external ? 58 : d.type === 'recon' || d.type === 'bomber' ? 62 / d.zoom : DRONE[d.type].fov; this.w.cam.updateProjectionMatrix(); this.w.post.u.sig.value = d.sig; }
    else if (this.missilePilot) this.missilePilot.camera(this.w.cam);
    this.cullT -= dt; if (this.cullT < 0) { this.cullT = 0.5; this.audio.bed('amb_wind', this.w.sky.weather === 'rain' ? 0.12 : 0.24); this.audio.bed('amb_rain', this.w.sky.weather === 'rain' ? 0.5 : 0); this.audio.bed('amb_field', this.w.sky.weather === 'clear' ? 0.08 : 0); this.audio.bed('amb_battle', this.cfg.mode === 'sandbox' ? 0.1 : 0.14); this.audio.bed('amb_fire', this.night ? 0.04 : 0.06); }
    this.mission?.update(dt); if (!this.mission) this.sandboxUpdate(dt); this.audio.listen(this.w.cam, dt); this.input.flush(); this.tick++;
  }
  tick = 0; private nearBuf: Soldier[] = [];
  private pilotInput(dt: number) {
    if (this.missilePilot) return;
    const d = this.piloting!, I = this.input; const strike = d.type === 'fpv' || d.type === 'fiber'; const s = d.stick; const sens = 0.0021 * this.sens; s.mx = I.mx * sens; s.my = I.my * sens; s.x = (I.down('KeyD') ? 1 : 0) - (I.down('KeyA') ? 1 : 0); s.y = (I.down('Space') ? 1 : 0) - (I.down('ControlLeft') || I.down('KeyC') ? 1 : 0); s.z = (I.down('KeyW') ? 1 : 0) - (I.down('KeyS') ? 1 : 0); if (!strike) { s.x += 0; if (I.down('KeyQ')) d.yaw += dt * 1.1; if (I.down('KeyE')) d.yaw -= dt * 1.1; if (I.wheel) d.zoom = clamp(d.zoom * (I.wheel > 0 ? 0.82 : 1.22), 1, d.type === 'recon' ? 28 : 6); if (I.hit('Mouse2') || (I.rmb && !this.dropHeld)) { this.dropHeld = true; d.drop(); } if (!I.rmb) this.dropHeld = false; } else { if (I.lmb) this.detonate(); } void dt;
  }
  private dropHeld = false;
  private sandboxUpdate(dt: number) { this.battleT += dt; this.freeT -= dt; if (this.freeT < 0) { this.freeT = 40; const aliveE = this.soldiers.filter(s => s.alive && s.f === 1).length, aliveF = this.soldiers.filter(s => s.alive && s.f === 0).length; if (aliveE < this.cfg.enemies * 0.6 || aliveF < this.cfg.allies * 0.6) { const z = pick([poi('west'), poi('east'), poi('most')]); for (let i = 0; i < 4; i++) { const f = aliveE < aliveF ? 1 : 0; const s = this.spawnSandboxInfantry(f, i === 0 ? 'mg' : 'rifle', z); if (s) s.order = { kind: 'attack', p: V(z.x, 0, z.z), r: 24 }; } this.msg('Reinforcements entering the sector', 'radio', 2); } } }

  // ───────────────────────────── HUD data and map
  msg(text: string, kind = 'info', dur = 4) { this.messages.push({ text, kind, t: dur, at: this.time }); if (this.messages.length > 6) this.messages.shift(); this.radioLog.push({ text, kind, at: this.time }); if (this.radioLog.length > 40) this.radioLog.shift(); }
  radio(text: string) { this.msg('HQ // ' + text, 'radio', 5); this.audio.play('squelch', { bus: 'ui', gain: 0.6 }); }
  setObjective() { /* mission HUD reads directly */ }
  private project(p: THREE.Vector3) { const v = p.clone().project(this.w.cam); const fwd = V(0, 0, -1).applyQuaternion(this.w.cam.quaternion); const d = p.clone().sub(this.w.cam.position); if (v.z > 1 || d.dot(fwd) < 0) return null; return { x: (v.x * 0.5 + 0.5) * 100, y: (-v.y * 0.5 + 0.5) * 100, d: d.length() }; }
  hud: any = {};
  private updateHud() {
    const p = this.player, g = p.gun, m = this.mission, ph = m?.phase; const obj = ph ? { ...m.status(), title: ph.title, text: ph.text, hint: ph.hint, at: ph.at ? V(ph.at[0], this.w.land.h(ph.at[0], ph.at[1]) + 2, ph.at[1]) : null, kind: ph.kind } : null;
    const marks = this.marks.slice(-8).map(mk => ({ id: mk.id, ...this.project(mk.p), tag: mk.tag, selected: mk.id === this.selectedMark })).filter(m => m.x !== undefined);
    const contacts: any[] = []; for (const s of this.soldiers) { if (!s.alive || s.pos.distanceToSquared(p.pos) > 450 * 450) continue; if (s.f === 0 || s.marked > 0) { const pr = this.project(s.chest(V())); if (pr) contacts.push({ ...pr, f: s.f, name: s.f === 0 ? 'FRIENDLY' : 'HOSTILE' }); } }
    for (const v of this.vehicles) if (v.marked > 0 && v.alive) { const pr = this.project(v.chest(V())); if (pr) contacts.push({ ...pr, f: v.f, name: v.type.toUpperCase() }); }
    this.messages.forEach(m => m.t -= 0.085); this.messages = this.messages.filter(m => m.t > 0);
    this.hud = {
      cutscene: this.transport ? { name: 'URAL-4320', progress: clamp(this.transport.elapsed / this.transport.duration, 0, 1) } : null,
      hp: Math.ceil(p.hp), bleed: p.bleed > 0, kits: p.kits, stance: p.stance, stamina: p.stamina, supp: p.supp, hurt: p.hurtT, dead: this.dead, mag: p.mag, gun: g.name, cal: g.cal, zoom: g.zoom, auto: g.auto && !p.semi, reload: p.reloadK, slots: p.slots.map(s => ({ name: GUN[s.id].name, mag: s.id === p.slots[p.cur].id ? p.mag : s.mag, spare: s.spare })), cur: p.cur, nades: p.nades, smokes: p.smokes, ew: p.ew, ewOn: p.ewOn, infinite: this.infinite, objective: obj, messages: this.messages, radioLog: this.radioLog.slice(-6), fps: this.w.fps() | 0, scale: this.w.resScale, tris: this.w.gl.info.render.triangles, calls: this.w.gl.info.render.calls, pos: [p.pos.x, p.pos.y, p.pos.z], bearing: ((p.yaw * -180 / Math.PI) % 360 + 360) % 360, stats: this.stats, time: this.time, marks, contacts, objectiveMark: obj?.at ? this.project(obj.at) : null, hit: this.hitT, hitKill: this.hitKill, scoped: p.scoped(), veh: p.veh ? { type: p.veh.type, speed: p.veh.speed * 3.6, reload: Math.max(0, p.veh.reload), gunner: p.gunner, hp: p.veh.hp, third: p.third > 5 } : null,
      drone: this.piloting ? {
      type: this.piloting.type, fixed: this.piloting.type === 'shahed',
      // goggle telemetry: attitude for the horizon, bearing home, and a coulomb-counted mAh figure
      roll: Math.atan2(2 * (this.piloting.q.w * this.piloting.q.z + this.piloting.q.x * this.piloting.q.y), 1 - 2 * (this.piloting.q.y ** 2 + this.piloting.q.z ** 2)),
      pitchDeg: Math.asin(Math.max(-1, Math.min(1, 2 * (this.piloting.q.w * this.piloting.q.x - this.piloting.q.z * this.piloting.q.y)))) * 57.2958,
      home: Math.atan2(this.player.pos.x - this.piloting.pos.x, this.player.pos.z - this.piloting.pos.z) - this.piloting.yaw,
      mah: Math.round(Math.min(1, this.piloting.flightTime / 120) * 1800 * (0.55 + this.piloting.vel.length() / DRONE[this.piloting.type].max * 0.6)),
      cellV: this.piloting.voltage / 4, name: DRONE[this.piloting.type].name, sig: this.piloting.sig, batt: this.piloting.batt, alt: Math.max(0, this.piloting.pos.y - this.w.land.h(this.piloting.pos.x, this.piloting.pos.z)), speed: this.piloting.vel.length(), drops: this.piloting.drops, zoom: this.piloting.zoom, acro: this.piloting.acro, thermal: this.piloting.thermal, jam: this.piloting.jam, lost: this.piloting.sig < 0.12, fiber: this.piloting.type === 'fiber', fall: this.piloting.batt <= 0, voltage: this.piloting.voltage, rssi: this.piloting.rssi, lq: this.piloting.lq, flightTime: this.piloting.flightTime, distOp: this.piloting.distOp, vs: this.piloting.vs, camBay: CAMERAS[this.piloting.camBay].short, cameraName: CAMERAS[this.piloting.camBay].name, hasThermal: CAMERAS[this.piloting.camBay].thermal, massK: this.piloting.massK, payloadMass: PAYLOADS[this.piloting.payload].mass, payload: PAYLOADS[this.piloting.payload].name, payloadShort: PAYLOADS[this.piloting.payload].short, payloadCount: this.infinite ? PAYLOADS[this.piloting.payload].count : this.piloting.payloadCount, payloadKind: PAYLOADS[this.piloting.payload].kind } : null,
      missile: this.missilePilot ? { speed: this.missilePilot.vel.length(), alt: Math.max(0, this.missilePilot.pos.y - this.w.land.h(this.missilePilot.pos.x, this.missilePilot.pos.z)), throttle: this.missilePilot.throttle, range: this.missilePilot.pos.distanceTo(this.missilePilot.target), age: this.missilePilot.age } : null,
      droneCfg: this.droneCfg,
      perf: { fps: Math.round(this.w.fps()), ms: Math.round(this.w.frameMs * 10) / 10 },
      clip: this.recorder.status,
      res: [this.w.post.w, this.w.post.h], arty: this.artyCd, audio: this.audio.status(), deathWhy: this.deathWhy, nvg: this.nvg, thermal: this.thermal, god: this.god, interact: this.interactHint, mode: this.cfg.mode, checkpoint: this.checkpoint, mission: m?.def.name, phase: m ? m.index + 1 : 0, phases: m?.def.phases.length,
      // strategic strike state for the map panel and the countdown banner
      nukeArm: this.nukeArm, nukeT: this.nukeT, nukeCd: this.nukeCd, nukeR: STRIKE[this.strikeMode].r, strikeMode: this.strikeMode,
      inbound: this.strikes.filter(m => m !== this.missilePilot).length, inboundEta: this.strikes.reduce((a, m) => m === this.missilePilot ? a : Math.min(a, m.eta), 99), inboundKind: this.strikes.find(m => m !== this.missilePilot)?.kind ?? null, bombers: this.bombers.length, nukePoint: this.nukePoint ? [this.nukePoint.x, this.nukePoint.z] : null, nukeGrid: this.nukePoint ? this.gridRef(this.nukePoint) : null, flash: this.nukeFlash, ceasefire: this.ceasefire,
    };
    this.w.post.u.hurt.value = clamp((100 - p.hp) / 100 * 0.8 + p.hurtT * 0.35, 0, 1); this.w.post.u.supp.value = p.supp;
    // enemy fire direction indicators
    this.hud.dirs = p.dirs.map(d => ({ a: d.a - p.yaw, k: d.t / 1.4 }));
    const d = this.piloting; if (d && d.type !== 'fpv' && d.type !== 'fiber') { const ip = Drone.impactPoint(this, d); this.hud.impact = this.project(ip); } else this.hud.impact = null;
    if (p.veh && this.boreHit) this.hud.bore = this.project(this.boreHit); else this.hud.bore = null;
    const nk = this.nukePoint;
    this.hud.nukeMark = nk ? this.project(V(nk.x, this.w.land.h(nk.x, nk.z) + 4, nk.z)) : null;
  }
  pause(tab = 'pause') { if (!this.running || this.dead || this.victory) return; this.paused = true; if (document.pointerLockElement) document.exitPointerLock?.(); this.audio.suspend(); this.onPause?.(tab); }
  resume() { if (this.dead || this.victory) return; this.paused = false; this.last = performance.now(); this.audio.resume(); this.lock(); }
  private makeMap() {
    if (this.map) return; const S = 1024, c = this.mapImg = document.createElement('canvas'); c.width = c.height = S; const ctx = c.getContext('2d')!, im = ctx.createImageData(S, S), L = this.w.land; for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) { const x = (i / S - 0.5) * 4096, z = (j / S - 0.5) * 4096, h = L.baseAt(x, z), k = (j * S + i) * 4; let r = 74, g = 76, b = 52; const f = L.ctrlAt(x, z, 2) / 255; r = r * (1 - f) + 42 * f; g = g * (1 - f) + 62 * f; b = b * (1 - f) + 35 * f; if (h < 5.2) { r = 47; g = 67; b = 74; } if (L.ctrlAt(x, z, 0) > 100) { r = g = b = 92; } const sh = clamp(0.82 + (L.baseAt(x + 8, z - 8) - h) * 0.03, 0.55, 1.2); im.data[k] = r * sh; im.data[k + 1] = g * sh; im.data[k + 2] = b * sh; im.data[k + 3] = 255; } ctx.putImageData(im, 0, 0); ctx.strokeStyle = '#b4a88c'; ctx.lineWidth = 1.2; for (const r of ROADS) { ctx.beginPath(); r.pts.forEach((p, i) => i ? ctx.lineTo((p[0] / 4096 + 0.5) * S, (p[1] / 4096 + 0.5) * S) : ctx.moveTo((p[0] / 4096 + 0.5) * S, (p[1] / 4096 + 0.5) * S)); ctx.stroke(); } this.map = document.createElement('canvas');
  }
  /** Coarse terrain grid for aiming artillery / strikes; toggled from the map panel. Drawn on the full map only so the minimap stays readable. */
  private drawTerrainGrid(ctx: CanvasRenderingContext2D, W: number, H: number) {
    ctx.save();
    ctx.strokeStyle = 'rgba(255,240,210,0.28)';
    ctx.lineWidth = 1;
    const cell = 512; // one grid square = 512 m
    for (let x = -2048; x <= 2048; x += cell) {
      const sx = (x / 4096 + 0.5) * W;
      ctx.beginPath(); ctx.moveTo(sx, 0); ctx.lineTo(sx, H); ctx.stroke();
    }
    for (let z = -2048; z <= 2048; z += cell) {
      const sy = (z / 4096 + 0.5) * H;
      ctx.beginPath(); ctx.moveTo(0, sy); ctx.lineTo(W, sy); ctx.stroke();
    }
    // origin crosshair + numeric labels every 1 km so coordinates can be read off the map
    ctx.fillStyle = 'rgba(255,240,210,0.5)';
    ctx.font = '10px monospace';
    for (let x = -2048; x <= 2048; x += 1024) {
      const sx = (x / 4096 + 0.5) * W;
      ctx.fillText(`${x}`, sx + 3, H - 4);
    }
    for (let z = -2048; z <= 2048; z += 1024) {
      const sy = (z / 4096 + 0.5) * H;
      ctx.fillText(`${z}`, 4, sy - 3);
    }
    ctx.restore();
  }
  drawMap(c: HTMLCanvasElement, full: boolean) {
    const ctx = c.getContext('2d')!, W = c.width, H = c.height; ctx.clearRect(0, 0, W, H); const p = this.player.pos; if (full) { ctx.drawImage(this.mapImg, 0, 0, W, H); if (this.terrainGrid) this.drawTerrainGrid(ctx, W, H); } else { const R = 190; ctx.save(); ctx.translate(W / 2, H / 2); ctx.rotate(-0); ctx.drawImage(this.mapImg, (p.x / 4096 + 0.5) * 1024 - R / 4, (p.z / 4096 + 0.5) * 1024 - R / 4, R / 2, R / 2, -W / 2, -H / 2, W, H); ctx.restore(); }
    const xy = (x: number, z: number): [number, number] => full ? [(x / 4096 + 0.5) * W, (z / 4096 + 0.5) * H] : [W / 2 + (x - p.x) * W / 380, H / 2 + (z - p.z) * W / 380];
    if (full) { ctx.font = '12px monospace'; for (const q of POIS) { const [x, y] = xy(q.x, q.z); ctx.fillStyle = '#e0dcc9'; ctx.fillText(q.name.toUpperCase(), x + 5, y - 4); } }
    const tri = (x: number, y: number, col: string, s = 3) => { ctx.fillStyle = col; ctx.beginPath(); ctx.moveTo(x, y - s); ctx.lineTo(x - s, y + s); ctx.lineTo(x + s, y + s); ctx.fill(); }; for (const s of this.soldiers) if (s.alive && (s.f === 0 || s.marked > 0 || full)) { const [x, y] = xy(s.pos.x, s.pos.z); tri(x, y, s.f ? '#e46a5a' : '#8fd3e8', full ? 3 : 4); }
    for (const v of this.vehicles) if (v.alive && (full || v.marked > 0 || v.f === 0)) { const [x, y] = xy(v.pos.x, v.pos.z); ctx.fillStyle = v.f ? '#e46a5a' : '#8fd3e8'; ctx.fillRect(x - 3, y - 3, 6, 6); }
    for (const m of this.marks) { const [x, y] = xy(m.p.x, m.p.z); ctx.strokeStyle = '#f2cf6a'; ctx.lineWidth = 1.5; ctx.strokeRect(x - 5, y - 5, 10, 10); }
    for (const c of this.cmdMarks) { const [x, y] = xy(c.x, c.z); ctx.strokeStyle = c.kind === 'attack' ? '#e0584a' : '#7fd1ff'; ctx.lineWidth = 2; ctx.beginPath(); if (c.kind === 'attack') { ctx.moveTo(x - 7, y - 7); ctx.lineTo(x + 7, y + 7); ctx.moveTo(x + 7, y - 7); ctx.lineTo(x - 7, y + 7); } else ctx.arc(x, y, 8, 0, 7); ctx.stroke(); }
    const sR = STRIKE[this.strikeMode].r;
    for (const m of this.strikes) if (m.alive) { const [x, y] = xy(m.target.x, m.target.z); ctx.strokeStyle = '#c4553f'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(x - 4, y - 4); ctx.lineTo(x + 4, y + 4); ctx.moveTo(x + 4, y - 4); ctx.lineTo(x - 4, y + 4); ctx.stroke(); }
    if (this.nukePoint) { const [x, y] = xy(this.nukePoint.x, this.nukePoint.z); const rr = Math.max(3, full ? sR / 4096 * W : sR * W / 380); ctx.save(); ctx.strokeStyle = this.nukeT > 0 ? '#ff5a2a' : '#ffa23d'; ctx.lineWidth = 2; ctx.setLineDash([6, 5]); ctx.beginPath(); ctx.arc(x, y, rr, 0, 7); ctx.stroke(); ctx.setLineDash([]); ctx.beginPath(); ctx.moveTo(x - 7, y); ctx.lineTo(x + 7, y); ctx.moveTo(x, y - 7); ctx.lineTo(x, y + 7); ctx.stroke(); ctx.restore(); }
    if (this.selMate?.alive) { const [x, y] = xy(this.selMate.pos.x, this.selMate.pos.z); ctx.strokeStyle = '#ffe36a'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(x, y, 10, 0, 7); ctx.stroke(); }
    const ph = this.mission?.phase; if (ph?.at) { const [x, y] = xy(ph.at[0], ph.at[1]); ctx.strokeStyle = '#d9ed93'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(x, y, 9, 0, 7); ctx.stroke(); }
    const [px, py] = xy(p.x, p.z); ctx.save(); ctx.translate(px, py); ctx.rotate(-this.player.yaw); tri(0, 0, '#ffffff', full ? 6 : 7); ctx.restore();
    if (!full) { const grd = ctx.createRadialGradient(W / 2, H / 2, W * 0.35, W / 2, H / 2, W * 0.52); grd.addColorStop(0, 'rgba(0,0,0,0)'); grd.addColorStop(1, 'rgba(0,0,0,.85)'); ctx.fillStyle = grd; ctx.fillRect(0, 0, W, H); }
  }
}
