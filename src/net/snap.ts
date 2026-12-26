import { S_PLAYER, S_SOLDIER, S_VEHICLE, q2, q3, qp, type Flat } from './proto';

/**
 * Snapshot packing, kept away from the renderer so the harness can exercise the exact code the game
 * runs. Every stream is a flat record array: fixed stride, fixed field order, numbers quantised, and
 * strings only where a string is genuinely needed (a role or a hull type).
 */

export interface SoldierLike {
  id: number; f: number; alive: boolean; pos: { x: number; y: number; z: number }; yaw: number;
  crouch: number; prone: number; role: string; netAvatar?: boolean;
}
export interface VehicleLike {
  id: number; netId?: number; type: string; alive: boolean; pos: { x: number; y: number; z: number };
  yaw: number; tyaw: number; speed: number; f: number;
}
export interface PlayerLike {
  id: string; pos: { x: number; y: number; z: number }; yaw: number; pitch: number;
  stance: number; hp: number; alive: boolean; name: string;
}

export function packSoldiers(list: SoldierLike[], out: Flat = []): Flat {
  for (const s of list) {
    if (s.netAvatar) continue;      // remote bodies travel in the player stream
    out.push(
      s.id, s.f, s.alive ? 1 : 0,
      q2(s.pos.x), q2(s.pos.y), q2(s.pos.z), q3(s.yaw), qp(s.crouch), qp(s.prone), s.role,
    );
  }
  return out;
}

export function packVehicles(list: VehicleLike[], out: Flat = []): Flat {
  for (const v of list) {
    out.push(
      v.netId || v.id, v.type, v.alive ? 1 : 0,
      q2(v.pos.x), q2(v.pos.y), q2(v.pos.z), q3(v.yaw), q3(v.tyaw), q2(v.speed), v.f,
    );
  }
  return out;
}

export function packPlayer(p: PlayerLike, out: Flat = []): Flat {
  out.push(p.id, q2(p.pos.x), q2(p.pos.y), q2(p.pos.z), q3(p.yaw), q3(p.pitch), p.stance, Math.round(p.hp), p.alive ? 1 : 0, p.name);
  return out;
}

/** Worst case payload, used by the UI and the harness to sanity-check bandwidth. */
export function snapshotBytes(soldiers: number, vehicles: number, players: number) {
  return soldiers * S_SOLDIER * 6 + vehicles * S_VEHICLE * 6 + players * S_PLAYER * 6;
}
