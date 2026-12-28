import * as THREE from 'three';
import type { Game } from './game';
import type { GunSound } from './audio';
import type { Surf } from './phys';
import { WATER } from './land';
import { K } from './effects';
import { grenadeGeo, mats, rocket, vogGeo } from './models';
import { clamp, gauss, rand, V } from './util';

export type GunId = 'ak' | 'ak74' | 'pkm' | 'svd' | 'mosin' | 'pm' | 'rpg';
/** Inventory order (keys 1-7). */
export const ARSENAL: GunId[] = ['ak', 'ak74', 'pkm', 'svd', 'mosin', 'pm', 'rpg'];
export interface GunDef { id: GunId; name: string; cal: string; rpm: number; v0: number; k: number; dmg: number; mag: number; spare: number; reload: number; auto: boolean; spread: number; kick: number; kickX: number; snd: GunSound; zoom: number; tracer: number; weight: number; scope: boolean; thermal?: boolean }
/** Muzzle velocities and drag fitted to published data for each cartridge. AKM and AK-74M intentionally share the `ak` family so both use the supplied AKM recordings. */
export const GUN: Record<GunId, GunDef> = {
  ak: { id: 'ak', name: 'AKM', cal: '7.62×39', rpm: 600, v0: 715, k: 0.00115, dmg: 43, mag: 30, spare: 7, reload: 2.7, auto: true, spread: 0.9, kick: 1.05, kickX: 0.42, snd: 'ak', zoom: 1.35, tracer: 5, weight: 1, scope: false },
  ak74: { id: 'ak74', name: 'AK-74M', cal: '5.45×39', rpm: 650, v0: 900, k: 0.00095, dmg: 36, mag: 30, spare: 7, reload: 2.5, auto: true, spread: 0.72, kick: 0.78, kickX: 0.34, snd: 'ak', zoom: 1.35, tracer: 5, weight: 0.95, scope: false },
  pkm: { id: 'pkm', name: 'PKM', cal: '7.62×54R', rpm: 660, v0: 825, k: 0.00074, dmg: 58, mag: 100, spare: 3, reload: 6.2, auto: true, spread: 1.3, kick: 0.85, kickX: 0.6, snd: 'mg', zoom: 1.3, tracer: 4, weight: 1.9, scope: false },
  svd: { id: 'svd', name: 'SVD Dragunov', cal: '7.62×54R 7N1', rpm: 170, v0: 830, k: 0.00068, dmg: 92, mag: 10, spare: 5, reload: 3.0, auto: false, spread: 0.3, kick: 2.5, kickX: 0.5, snd: 'svd', zoom: 4.6, tracer: 0, weight: 1.35, scope: true },
  mosin: { id: 'mosin', name: 'Mosin M91/30', cal: '7.62×54R', rpm: 42, v0: 865, k: 0.00067, dmg: 118, mag: 5, spare: 20, reload: 4.4, auto: false, spread: 0.24, kick: 3.4, kickX: 0.62, snd: 'mosin', zoom: 3.5, tracer: 0, weight: 1.3, scope: true },
  pm: { id: 'pm', name: 'PM Makarov', cal: '9×18 PM', rpm: 240, v0: 315, k: 0.0024, dmg: 26, mag: 8, spare: 24, reload: 2.1, auto: false, spread: 1.15, kick: 1.35, kickX: 0.5, snd: 'pm', zoom: 1.25, tracer: 0, weight: 0.55, scope: false },
  rpg: { id: 'rpg', name: 'RPG-7V2', cal: 'PG-7VL HEAT', rpm: 30, v0: 118, k: 0, dmg: 0, mag: 1, spare: 5, reload: 3.6, auto: false, spread: 1.2, kick: 1.6, kickX: 0.6, snd: 'rpg', zoom: 1.5, tracer: 0, weight: 1.6, scope: false },
};

export interface Target { pos: THREE.Vector3; vel: THREE.Vector3; f: 0 | 1; alive: boolean; kind: 'man' | 'veh' | 'air' | 'me'; chest(out: THREE.Vector3): THREE.Vector3 }
interface Bullet { on: boolean; x: number; y: number; z: number; vx: number; vy: number; vz: number; px: number; py: number; pz: number; v0: number; k: number; dmg: number; f: 0 | 1; who: Target | null; tr: number; age: number; heard: boolean; pen: number }

/** All small-arms fire is simulated as physical projectiles with quadratic drag and gravity. */
export class Ballistics {
  b: Bullet[] = []; private free: Bullet[] = []; constructor(private g: Game) {}
  fire(p: THREE.Vector3, d: THREE.Vector3, v: number, k: number, dmg: number, f: 0 | 1, who: Target | null, tracer: boolean) { const b = this.free.pop() ?? ({} as Bullet); Object.assign(b, { on: true, x: p.x, y: p.y, z: p.z, px: p.x, py: p.y, pz: p.z, vx: d.x * v, vy: d.y * v, vz: d.z * v, v0: v, k, dmg, f, who, tr: tracer ? 1 : 0, age: 0, heard: false, pen: 1 }); this.b.push(b); }
  update(dt: number) {
    const G = this.g, P = G.w.phys, ear = G.audio.ear;
    for (let i = this.b.length - 1; i >= 0; i--) {
      const b = this.b[i]; let left = dt; b.age += dt; b.px = b.x; b.py = b.y; b.pz = b.z;
      for (let hop = 0; hop < 3 && left > 1e-5 && b.on; hop++) {
        const v = Math.hypot(b.vx, b.vy, b.vz), L = v * left, dx = b.vx / v, dy = b.vy / v, dz = b.vz / v; let T = L; const h = P.ray(b.x, b.y, b.z, dx, dy, dz, L); let surf: Surf | null = null, n = V(0, 1, 0), thick = 1; if (h) { T = h.t; surf = h.surf; n.set(h.nx, h.ny, h.nz); thick = h.thick; }
        const e = G.hitBody(b.x, b.y, b.z, dx, dy, dz, T, b.who, b.f);
        if (!b.heard && b.who !== G.player) { const t = clamp((ear.x - b.x) * dx + (ear.y - b.y) * dy + (ear.z - b.z) * dz, 0, T); const ex = b.x + dx * t - ear.x, ey = b.y + dy * t - ear.y, ez = b.z + dz * t - ear.z, d = Math.hypot(ex, ey, ez); if (d < 7 && t > 0 && t < T) { b.heard = true; if (b.age > 0.02) { if (v > 330) G.audio.crack(V(ear.x + ex, ear.y + ey, ear.z + ez), d); if (b.f === 1) G.player.suppress(0.32 * (1 - d / 7)); } } }
        if (e) { const p = V(b.x + dx * e.t, b.y + dy * e.t, b.z + dz * e.t); const pow = (v / b.v0) ** 1.4; e.hit(b.dmg * pow * b.pen, p, V(dx, dy, dz), b); b.on = false; break; }
        const nx = b.x + dx * T, ny = b.y + dy * T, nz = b.z + dz * T; if (ny < WATER && b.y > WATER && Math.abs(nx - 212) < 520) { const q = (b.y - WATER) / (b.y - ny); G.w.fx.impact('water', { x: b.x + (nx - b.x) * q, y: WATER, z: b.z + (nz - b.z) * q }, n); b.on = false; break; }
        if (surf) {
          const p = V(nx, ny, nz), near = p.distanceToSquared(G.w.cam.position) < 220 * 220; const cos = -(dx * n.x + dy * n.y + dz * n.z); if (near) { G.w.fx.impact(surf, p, n, Math.min(1.4, b.dmg / 45)); if (surf !== 'dirt' && !h!.tree) G.w.fx.hole(p, n, surf === 'metal' ? 0.05 : 0.1); G.audio.impact(surf, p); } G.noise(p, 10, b.f, b.who);
          if (cos < 0.24 && surf !== 'wood' && Math.random() < 0.55 && v > 200) { const dn = 2 * (b.vx * n.x + b.vy * n.y + b.vz * n.z); b.vx = (b.vx - dn * n.x) * 0.5 + gauss() * v * 0.05; b.vy = (b.vy - dn * n.y) * 0.5 + rand(0, v * 0.06); b.vz = (b.vz - dn * n.z) * 0.5 + gauss() * v * 0.05; b.x = nx + n.x * 0.05; b.y = ny + n.y * 0.05; b.z = nz + n.z * 0.05; b.pen *= 0.4; b.tr *= 0.8; left -= T / v; continue; }
          const res = surf === 'wood' ? 0.42 : surf === 'glass' ? 2 : surf === 'metal' ? 0.012 : surf === 'dirt' ? 0 : 0.10; const cap = res * (b.dmg / 45) * (v / b.v0); if (thick < cap) { const s = 1 - thick / cap * 0.75; b.vx *= s; b.vy *= s; b.vz *= s; b.pen *= s; const t2 = T + thick + 0.03; b.x += dx * t2; b.y += dy * t2; b.z += dz * t2; if (near) G.w.fx.impact(surf, b, V(dx, dy, dz), 0.8); left -= t2 / v; continue; }
          b.on = false; b.x = nx; b.y = ny; b.z = nz; break;
        }
        b.x = nx; b.y = ny; b.z = nz; const dr = 1 / (1 + b.k * v * left); b.vx *= dr; b.vy = b.vy * dr - 9.81 * left; b.vz *= dr; left = 0;
      }
      if (b.on && (b.age > 3.2 || b.y > 400 || Math.abs(b.x) > 2050 || Math.abs(b.z) > 2050)) b.on = false; if (!b.on) { this.b[i] = this.b[this.b.length - 1]; this.b.pop(); this.free.push(b); }
    }
    const T = this.b.filter(b => b.tr > 0 && b.age > 0.012); G.w.fx.setTracers(T.length, (i, a, c, o) => { const b = T[i]; const v = Math.hypot(b.vx, b.vy, b.vz), l = Math.min(9, v * 0.012, b.age * v) / v; a[o] = b.x - b.vx * l; a[o + 1] = b.y - b.vy * l; a[o + 2] = b.z - b.vz * l; a[o + 3] = 0.03; c[o] = b.x; c[o + 1] = b.y; c[o + 2] = b.z; c[o + 3] = b.f === 0 ? 1 : 0; });
  }
  clear() { this.b.length = 0; this.g.w.fx.setTracers(0, () => {}); }
}

export type ProjKind = 'frag' | 'rocket' | 'vog' | 'shell' | 'arty' | 'heavybomb' | 'smoke' | 'missile' | 'mine' | 'thermo';
export interface Proj { k: ProjKind; m: THREE.Mesh | null; p: THREE.Vector3; v: THREE.Vector3; t: number; f: 0 | 1; who: Target | null; age: number; spin: THREE.Vector3; rest: boolean; whistle?: boolean; aim?: THREE.Vector3; armed?: boolean; cruise?: number; blast?: number; dmg?: number; grenade?: boolean }
/** Default warhead size per projectile kind; a payload may override it (a 100 kg bomb is not an 82 mm). */
export const BLAST: Record<ProjKind, number> = { frag: 0.55, rocket: 1.6, vog: 0.6, shell: 4.5, arty: 7.5, heavybomb: 3.4, smoke: 0, missile: 2.2, mine: 2.5, thermo: 3.6 };
const V1 = V(), Y = V(0, 1, 0), NZ = V(0, 0, -1), q = new THREE.Quaternion();
/** Grenades, rockets, tank shells, drone-dropped munitions and artillery. */
export class Projectiles {
  a: Proj[] = []; constructor(private g: Game) {}
  add(k: ProjKind, p: THREE.Vector3, v: THREE.Vector3, f: 0 | 1, who: Target | null, t = 99, aim?: THREE.Vector3, cruise = 0, opt?: { blast?: number; dmg?: number; scale?: number; grenade?: boolean }) {
    let m: THREE.Mesh | null = null; if (k === 'frag' || k === 'smoke') m = new THREE.Mesh(grenadeGeo(), mats.gun); else if (k === 'rocket' || k === 'missile') m = new THREE.Mesh(ROCK ??= rocket(0), mats.rocket); else if (k === 'vog' || k === 'heavybomb' || k === 'mine' || k === 'thermo') { m = new THREE.Mesh(vogGeo(), mats.gun); if (k === 'heavybomb') m.scale.setScalar(2.6); if (k === 'mine') m.scale.setScalar(1.9); if (k === 'thermo') m.scale.setScalar(1.4); if (opt?.scale) m.scale.setScalar(opt.scale); } if (m) { m.position.copy(p); m.castShadow = true; this.g.w.scene.add(m); }
    const o: Proj = { k, m, p: p.clone(), v: v.clone(), t, f, who, age: 0, spin: V(rand(-9, 9), rand(-9, 9), rand(-9, 9)), rest: false, aim, cruise, blast: opt?.blast, dmg: opt?.dmg, grenade: opt?.grenade }; this.a.push(o); return o;
  }
  update(dt: number) {
    const G = this.g, P = G.w.phys;
    for (let i = this.a.length - 1; i >= 0; i--) {
      const o = this.a[i]; o.t -= dt; o.age += dt; let boom = false, direct: ReturnType<Game['hitBody']> = null; const g = o.k === 'rocket' || o.k === 'missile' ? 1.6 : 9.81;
      if ((o.k === 'rocket' || o.k === 'missile') && o.age > 0.08 && o.age < 0.7) o.v.addScaledVector(V1.copy(o.v).normalize(), 300 * dt);
      // missile: sustains cruise speed and homes onto its aim point like a guided round
      if (o.k === 'missile' && o.aim && !o.rest) { const want = V1.copy(o.aim).sub(o.p).normalize().multiplyScalar(o.cruise ?? 110); const steer = o.v.clone().lerp(want, Math.min(1, dt * 5.5)); o.v.copy(steer); }
      if (o.k === 'thermo' && !o.rest) { const fl = P.land.h(o.p.x, o.p.z) + 2.2; if (o.p.y < fl || o.t <= 0) { o.p.y = Math.max(o.p.y, fl); boom = true; } }
      if (o.k === 'mine' && o.rest) { o.armed = (o.armed ?? false) || o.age > 0.6; if (o.armed) { for (const t of G.targets(o.f)) { if (t.alive && t.pos.distanceTo(o.p) < 1.6) { boom = true; break; } } } if (o.t <= 0) boom = true; }
      if (!o.rest) {
        o.v.y -= g * dt; if (o.k === 'vog' || o.k === 'heavybomb') o.v.multiplyScalar(1 - 0.06 * dt); const v = o.v.length(), L = v * dt; const d = V1.copy(o.v).divideScalar(v || 1);
        if (o.k === 'frag' || o.k === 'smoke') { o.p.addScaledVector(o.v, dt); const n = V(); const f = P.land.h(o.p.x, o.p.z) + 0.04; if (P.sphere(o.p, 0.05, n) > 0) { const vn = o.v.dot(n); if (vn < 0) { o.v.addScaledVector(n, -1.4 * vn).multiplyScalar(0.62); if (vn < -1.5) G.audio.play('click', { pos: o.p, gain: 0.5, rate: 0.7 }); } } if (o.p.y < f) { o.p.y = f; P.land.normal(o.p.x, o.p.z, n); const vn = o.v.dot(n); if (vn < 0) o.v.addScaledVector(n, -1.3 * vn).multiplyScalar(0.55); if (vn < -2) G.audio.play('imp1', { pos: o.p, gain: 0.5 }); if (o.v.lengthSq() < 0.15) o.rest = true; } if (o.t <= 0) boom = true; }
        else if (o.k === 'mine') { o.p.addScaledVector(o.v, dt); const fl = P.land.h(o.p.x, o.p.z) + 0.05; if (o.p.y < fl) { o.p.y = fl; o.v.multiplyScalar(0.2); if (o.v.lengthSq() < 0.3) o.rest = true; } }
        else { const h = P.ray(o.p.x, o.p.y, o.p.z, d.x, d.y, d.z, L); const T = h ? h.t : L; const e = o.age > 0.05 ? G.hitBody(o.p.x, o.p.y, o.p.z, d.x, d.y, d.z, T, o.who, o.f, 0.12) : null; if (e) { direct = e; o.p.addScaledVector(d, e.t); boom = true; } else if (h) { o.p.addScaledVector(d, Math.max(0, h.t - 0.1)); boom = true; } else o.p.addScaledVector(d, L); if (o.p.y < WATER && P.land.baseAt(o.p.x, o.p.z) < WATER) boom = true; if (o.t <= 0) boom = true; }
      } else if (o.t <= 0) boom = true;
      if ((o.k === 'arty' || o.k === 'heavybomb') && !o.whistle && o.p.y - G.player.pos.y < 420 && o.p.distanceTo(G.player.pos) < 520) { o.whistle = true; G.audio.play('whiz0', { pos: o.p, gain: 0.5, rate: 0.45, raw: true }); }
      if (o.m) { o.m.position.copy(o.p); if (o.k === 'rocket' || o.k === 'missile') { o.m.quaternion.setFromUnitVectors(NZ, V1.copy(o.v).normalize()); const s = V1.copy(o.v).normalize(); for (let j = 0; j < 2; j++) G.w.fx.spawn(K.Smoke, o.p.x - s.x * (0.4 + j), o.p.y - s.y * (0.4 + j), o.p.z - s.z * (0.4 + j), rand(-0.4, 0.4), rand(-0.1, 0.5), rand(-0.4, 0.4), rand(0.8, 1.8), 0.16, 1.1, 0.62, 0.62, 0.62, 0.34, -0.1, 0.6, 0, 0.7); if (o.age < 0.75) G.w.fx.spawn(K.Fire, o.p.x - s.x * 0.45, o.p.y - s.y * 0.45, o.p.z - s.z * 0.45, 0, 0, 0, 0.05, 0.28, 0.12, 9, 5, 1.8, 1, 0, 0, 1); } else if (o.k === 'vog' || o.k === 'heavybomb') { o.m.quaternion.setFromUnitVectors(Y, V1.copy(o.v).normalize().negate()); } else if (!o.rest) { q.setFromAxisAngle(V1.copy(o.spin).normalize(), 9 * dt); o.m.quaternion.premultiply(q); } }
      if (boom) { this.kill(i); if (o.k === 'smoke') { G.smoke(o.p); continue; } const heat = o.k === 'rocket' || o.k === 'shell' || o.k === 'missile'; // Dropped bombs carry their own direct-hit penetration value too. Without this, a FAB-50/100 hitting a hull only gets radial blast damage.
        if (direct && (heat || o.dmg)) direct.hit(o.dmg ?? (o.k === 'shell' ? 900 : o.k === 'missile' ? 760 : 620), o.p, V1.copy(o.v).normalize(), null); G.explode(o.p, o.blast ?? BLAST[o.k], o.f, o.who, false, o.grenade === true || o.k === 'frag' || o.k === 'vog'); }
    }
  }
  private kill(i: number) { const o = this.a[i]; if (o.m) this.g.w.scene.remove(o.m); this.a.splice(i, 1); }
  clear() { while (this.a.length) this.kill(0); }
}
let ROCK: THREE.BufferGeometry | undefined;
