import * as THREE from 'three';
import type { GunId } from './combat';

type V3 = [number, number, number];
export interface WeaponFit {
  right: { offset: V3; finger: V3; palm: V3; pole: V3; curl: number; trigger: number; restTrigger: number; thumb: number };
  left: { offset: V3; finger: V3; palm: V3; pole: V3; curl: number; thumb: number };
  reload: { mag: V3; away: V3; bolt?: V3; boltStart: number; boltEnd: number; tilt: number; roll: number; yaw: number; shift: V3 };
}

const hand = (offset: V3, finger: V3, palm: V3, pole: V3, curl = 1.05, trigger = 0.55, restTrigger = 0.3, thumb = 1) => ({ offset, finger, palm, pole, curl, trigger, restTrigger, thumb });
const support = (offset: V3, finger: V3, palm: V3, pole: V3, curl = 1.16, thumb = -0.45) => ({ offset, finger, palm, pole, curl, thumb });
const reload = (mag: V3, away: V3, bolt: V3 | undefined, tilt: number, roll: number, yaw: number, shift: V3, boltStart = 0.68, boltEnd = 0.84) => ({ mag, away, bolt, boltStart, boltEnd, tilt, roll, yaw, shift });

/**
 * Grip and reload anchors are weapon-specific, not a single rifle pose reused for every gun.
 * Offsets are in the weapon's local space; the same table drives the first-person IK and the
 * third-person soldier rig so both views agree on where the hands belong.
 */
export const WEAPON_FIT: Record<GunId, WeaponFit> = {
  ak: {
    right: hand([0.042, 0.006, 0.012], [-0.42, -0.26, -0.87], [-1, 0.10, 0.02], [0.8, -0.9, 0.35]),
    left: support([-0.084, -0.028, 0.025], [0.94, -0.05, -0.22], [0.10, 0.99, 0.04], [-0.55, -1, 0.2]),
    reload: reload([-0.03, -0.14, -0.02], [-0.13, -0.20, -0.08], [0.045, 0.04, 0.07], 0.24, -0.24, 0.08, [0, 0.01, 0.04]),
  },
  ak74: {
    right: hand([0.044, 0.006, 0.012], [-0.42, -0.26, -0.87], [-1, 0.10, 0.02], [0.8, -0.9, 0.35], 1.02),
    left: support([-0.086, -0.029, 0.026], [0.94, -0.05, -0.22], [0.10, 0.99, 0.04], [-0.55, -1, 0.2], 1.12),
    reload: reload([-0.032, -0.13, -0.015], [-0.13, -0.19, -0.08], [0.048, 0.042, 0.065], 0.23, -0.23, 0.075, [0, 0.01, 0.04]),
  },
  pkm: {
    right: hand([0.050, 0.004, 0.010], [-0.46, -0.24, -0.85], [-1, 0.08, 0.02], [0.8, -0.9, 0.2], 1.12, 0.5, 0.26),
    left: support([-0.092, -0.036, 0.030], [0.94, -0.05, -0.22], [0.10, 0.99, 0.04], [-0.55, -1, 0.1], 1.2),
    reload: reload([-0.04, -0.16, 0.02], [-0.15, -0.22, -0.06], [0.06, 0.055, 0.04], 0.30, -0.20, 0.10, [0, 0.015, 0.05], 0.72, 0.88),
  },
  svd: {
    right: hand([0.045, 0.006, 0.012], [-0.42, -0.26, -0.87], [-1, 0.10, 0.02], [0.8, -0.9, 0.35], 1.0, 0.5, 0.25),
    left: support([-0.082, -0.030, 0.026], [0.94, -0.05, -0.22], [0.10, 0.99, 0.04], [-0.55, -1, 0.2], 1.12),
    reload: reload([-0.025, -0.13, 0.0], [-0.13, -0.20, -0.08], [0.055, 0.045, 0.06], 0.22, -0.28, 0.07, [0, 0.01, 0.045]),
  },
  mosin: {
    right: hand([0.042, 0.006, 0.012], [-0.42, -0.26, -0.87], [-1, 0.10, 0.02], [0.8, -0.9, 0.35], 1.0, 0.48, 0.24),
    left: support([-0.084, -0.028, 0.025], [0.94, -0.05, -0.22], [0.10, 0.99, 0.04], [-0.55, -1, 0.2], 1.12),
    // The Mosin reload brings a stripper clip to the receiver before working the bolt.
    reload: reload([0.02, 0.06, 0.04], [-0.12, -0.19, -0.06], [0.055, 0.045, 0.08], 0.26, -0.24, 0.09, [0, 0.012, 0.05], 0.62, 0.82),
  },
  pm: {
    right: hand([0.035, 0.004, 0.008], [-0.36, -0.28, -0.89], [-1, 0.08, 0.02], [0.7, -0.8, 0.3], 0.92, 0.48, 0.22, 0.85),
    left: support([-0.03, -0.008, -0.008], [0.3, -0.3, -0.9], [0.9, 0.3, 0.1], [-0.55, -1, 0.2], 1.0),
    reload: reload([-0.02, -0.08, 0.02], [-0.10, -0.16, -0.06], [0.03, 0.035, 0.03], 0.16, -0.15, 0.05, [0, 0.01, 0.03], 0.70, 0.86),
  },
  rpg: {
    right: hand([0.060, 0.006, 0.012], [-0.42, -0.26, -0.87], [-1, 0.10, 0.02], [0.8, -0.9, 0.35], 1.08, 0.5, 0.28),
    left: support([-0.02, 0.005, 0.02], [0.12, -0.24, -1], [1, 0.05, 0.02], [-0.55, -1, 0.2], 1.12),
    reload: reload([-0.02, -0.03, -0.62], [-0.14, -0.18, -0.10], [-0.02, -0.05, -0.5], 0.16, -0.12, 0.05, [0, 0.01, 0.05], 0.68, 0.84),
  },
};

const seg = (a: number, b: number, k: number) => { const x = THREE.MathUtils.clamp((k - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };
const local = (v: V3) => new THREE.Vector3(...v);

/** Shared support-hand path: handguard → magazine/clip → away → magazine → bolt → handguard. */
export function reloadHand(fit: WeaponFit, k: number, base: THREE.Vector3): THREE.Vector3 {
  const r = fit.reload, p = base.clone();
  p.lerp(local(r.mag), seg(0.06, 0.18, k));
  p.lerp(local(r.away), seg(0.24, 0.36, k));
  p.lerp(local(r.mag), seg(0.44, 0.56, k));
  if (r.bolt) {
    p.lerp(local(r.bolt), seg(r.boltStart, r.boltStart + 0.08, k));
    if (k > r.boltStart + 0.08 && k < r.boltEnd) p.z += Math.sin((k - r.boltStart - 0.08) / Math.max(0.001, r.boltEnd - r.boltStart - 0.08) * Math.PI) * 0.05;
  }
  p.lerp(base, seg(0.87, 0.98, k));
  return p;
}
