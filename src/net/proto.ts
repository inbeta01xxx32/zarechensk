/**
 * Wire protocol for peer-to-peer Zarechensk.
 *
 * The host owns the simulation; it broadcasts compact snapshots and the clients interpolate between
 * them. Everything below is plain JSON-friendly data with no imports, so it can be exercised by the
 * headless test harness without a renderer, a DOM or a network.
 */

export const PROTO = 1;
/** Snapshot rate, inputs per second, and the interpolation window in seconds. */
export const SNAP_HZ = 20, INPUT_HZ = 25;
export const INTERP_MIN = 0.055, INTERP_MAX = 0.25;
/** Flat record strides. Keep these in sync with `packSnapshot` / `read*` below. */
export const S_SOLDIER = 10, S_VEHICLE = 10, S_PLAYER = 10;

export interface PlayerInfo { id: string; name: string; host: boolean; ping: number; pinged: number; color: number }

export type Ev =
  /** an explosion somewhere in the world: the clients build the same crater, light and sound */
  | { k: 'boom'; x: number; y: number; z: number; s: number; w?: string }
  /** a gunshot: tracer and report, no damage — the damage travels as `hit` */
  | { k: 'shot'; x: number; y: number; z: number; dx: number; dy: number; dz: number; g: string }
  /** an ordnance release the clients should fly as a ghost: kind, launch point, target, speed, size */
  | { k: 'msl'; kind: string; x: number; y: number; z: number; tx: number; ty: number; tz: number; sp: number; sz: number }
  /** a nuclear release, so every client gets the same countdown, ring and ceasefire */
  | { k: 'nuke'; x: number; z: number; t: number }
  /** the flash, the mushroom and the white-out, drawn locally by every client */
  | { k: 'nukefx'; x: number; z: number }
  /** a bomber running in: the clients fly the same aircraft and hear the same engines */
  | { k: 'bomber'; x: number; y: number; z: number; tx: number; ty: number; tz: number; sp: number; nk: number }
  /** damage applied to a replicated soldier/vehicle: the shooter is a client, the host agrees */
  | { k: 'hit'; id: number; dmg: number; x: number; y: number; z: number; dx: number; dy: number; dz: number }
  /** an order a client wants the host to run: special weapon at a coordinate */
  | { k: 'strike'; mode: string; x: number; z: number }
  | { k: 'say'; who: string; text: string };

export type Flat = (number | string)[];
export interface Snap {
  st: number; s: Flat; v: Flat; p: Flat; ev: Ev[];
}

export type Msg =
  | { t: 'hello'; v: number; id: string; name: string; tok: string }
  | { t: 'welcome'; v: number; you: string; seed: number; players: PlayerInfo[]; running: boolean; cfg: unknown }
  | { t: 'snap'; st: number; s: Flat; v: Flat; p: Flat; ev: Ev[] }
  | { t: 'in'; x: number; y: number; z: number; yaw: number; pitch: number; stance: number; hp: number; alive: number; gun: string; ev: Ev[] }
  | { t: 'players'; list: PlayerInfo[] }
  | { t: 'ping'; s: number }
  | { t: 'pong'; s: number }
  | { t: 'reject'; why: string }
  | { t: 'start'; cfg: unknown }
  | { t: 'bye'; id: string; why?: string };

/** Two decimal places is 1 cm of ground and far below what anybody can see at 60 fps. */
export const q2 = (v: number) => Math.round(v * 50) / 50;
/** 0.01 rad of yaw is 0.6 degrees. */
export const q3 = (v: number) => Math.round(v * 100) / 100;
/** Pose values are 0..1, two decimals is enough. */
export const qp = (v: number) => Math.round(v * 100) / 100;

export function encodeMsg(m: Msg): string { return JSON.stringify(m); }

/** Never throws on garbage: a malformed frame is dropped, not allowed to kill the peer loop. */
export function decodeMsg(raw: string): Msg | null {
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > 1 << 22) return null;
  try {
    const m = JSON.parse(raw) as Msg;
    if (!m || typeof m !== 'object' || typeof (m as { t?: unknown }).t !== 'string') return null;
    return m;
  } catch { return null; }
}

/** Walk a flat record array in strides without allocating. */
export function recCount(flat: Flat | undefined, stride: number) { return flat ? Math.floor(flat.length / stride) : 0; }

export interface SoldierRec { id: number; f: number; alive: number; x: number; y: number; z: number; yaw: number; crouch: number; prone: number; role: string }
export function readSoldier(flat: Flat, i: number): SoldierRec {
  const o = i * S_SOLDIER;
  return { id: +flat[o], f: +flat[o + 1], alive: +flat[o + 2], x: +flat[o + 3], y: +flat[o + 4], z: +flat[o + 5], yaw: +flat[o + 6], crouch: +flat[o + 7], prone: +flat[o + 8], role: String(flat[o + 9] ?? 'rifle') };
}
export interface VehicleRec { id: number; type: string; alive: number; x: number; y: number; z: number; yaw: number; tyaw: number; speed: number; f: number }
export function readVehicle(flat: Flat, i: number): VehicleRec {
  const o = i * S_VEHICLE;
  return { id: +flat[o], type: String(flat[o + 1] ?? 'uaz'), alive: +flat[o + 2], x: +flat[o + 3], y: +flat[o + 4], z: +flat[o + 5], yaw: +flat[o + 6], tyaw: +flat[o + 7], speed: +flat[o + 8], f: +flat[o + 9] };
}
export interface PlayerRec { id: string; x: number; y: number; z: number; yaw: number; pitch: number; stance: number; hp: number; alive: number; name: string }
export function readPlayer(flat: Flat, i: number): PlayerRec {
  const o = i * S_PLAYER;
  return { id: String(flat[o]), x: +flat[o + 1], y: +flat[o + 2], z: +flat[o + 3], yaw: +flat[o + 4], pitch: +flat[o + 5], stance: +flat[o + 6], hp: +flat[o + 7], alive: +flat[o + 8], name: String(flat[o + 9] ?? '') };
}

/** Shortest signed arc between two angles, so a yaw of 359° to 1° turns one degree and not 358. */
export function yawDelta(a: number, b: number) { let d = (b - a) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; return d; }
export const lerpN = (a: number, b: number, k: number) => a + (b - a) * k;

let idSeq = 1;
/** Client ids are random so two peers cannot collide; the host just keeps them unique. */
export function newPeerId() { return `${Date.now().toString(36)}${(idSeq++).toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`; }
/** Four letters the host reads out: the room name for same-browser pairing. */
export function newRoom() {
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let s = ''; for (let i = 0; i < 4; i++) s += A[Math.floor(Math.random() * A.length)];
  return s;
}
