import * as THREE from 'three';
import type { Game } from './game';
import type { Target } from './combat';
import type { Soldier } from './ai';
import { mats, vehicleModel, wheelGeo, type VehModel } from './models';
import { WATER } from './land';
import { clamp, damp, gauss, rand, V, wrapPi } from './util';

export type VehKind = 'tank' | 'bmp' | 'uaz' | 'truck' | 'humvee';
export const VEH: Record<VehKind, { name: string; max: number; acc: number; turn: number; armor: number; mass: number; seats: number }> = {
  tank: { name: 'T-72B3', max: 13, acc: 3.0, turn: 0.75, armor: 1, mass: 45, seats: 3 }, bmp: { name: 'BMP-2', max: 15, acc: 4, turn: 0.95, armor: 0.55, mass: 14, seats: 7 },
  uaz: { name: 'UAZ-469', max: 25, acc: 5.5, turn: 0.95, armor: 0, mass: 2.4, seats: 4 }, humvee: { name: 'HMMWV M998', max: 27, acc: 5.2, turn: 0.9, armor: 0.1, mass: 3.2, seats: 4 }, truck: { name: 'Ural-4320', max: 19, acc: 3.2, turn: 0.6, armor: 0.05, mass: 9, seats: 12 },
};
const A = V(), C = V(), N = V(), Y = V(0, 1, 0), q = new THREE.Quaternion(), q2 = new THREE.Quaternion(), M = new THREE.Matrix4(), INV = new THREE.Matrix4();

let VID = 1;
export class Vehicle implements Target {
  id = VID++;
  /** Replicated hull: the host owns the transform, this one is only posed. */
  netDriven = false; netId = 0; netFirst = true;
  netPlace(x: number, y: number, z: number, yaw: number, tyaw: number, speed: number) {
    this.pos.set(x, y, z); this.yaw = yaw; this.tyaw = tyaw; this.speed = speed; this.netFirst = false;
    this.root.visible = this.pos.distanceTo(this.g.w.cam.position) < 1700;
    this.settle(1 / 30);
    if (this.turret) { this.turret.rotation.y = this.tyaw; this.gun!.rotation.x = this.gp; this.gun!.position.z = this.model.gunPos.z; }
    this.wq += this.speed / 30; this.wheels.forEach((w, i) => { const r = this.model.wheels[i].r; w.rotation.set(-this.wq / r, this.model.wheels[i].z < -0.5 ? this.steer * 0.45 : 0, 0, 'YXZ'); });
  }
  kind = 'veh' as const; tag = ''; pos: THREE.Vector3; vel = V(); yaw: number; alive = true; hp = 100; speed = 0; root = new THREE.Group(); private turret?: THREE.Group; private gun?: THREE.Group; private wheels: THREE.Mesh[] = []; model: VehModel; tyaw = 0; gp = 0; driver: 'ai' | 'player' | null = null; steer = 0; thr = 0; order: { p: THREE.Vector3; r: number } | null = null; path: THREE.Vector3[] = [];
  target: Target | null = null; private think = rand(1); private seenT = -99; reload = rand(2, 5); private coax = 0; private burst = 0; private bp = 0; private loop: ReturnType<Game['audio']['loop']> | null = null; burn = 0; marked = 0; private stuck = 0; private rev = 0; private revDir = 1; private recoil = 0; private bump = 0; static = false; private tv: { v: THREE.Vector3; w: THREE.Vector3; on: boolean } | null = null; private smokeT = 0; hitR: number; private q = new THREE.Quaternion(); private wq = 0;
  /** Infantry riding inside: hidden, counted as part of the hull, killed with it. */
  crew: Soldier[] = [];
  get seats() { return VEH[this.type].seats; }
  get crewed() { return this.crew.length > 0; }
  /** Take a passenger aboard if there is a seat. An empty hull gains a driver from the squad. */
  board(s: Soldier) {
    if (!this.alive || this.crew.includes(s) || this.crew.length >= this.seats) return false;
    this.crew.push(s); if (this.driver === null) this.driver = 'ai'; s.mount(this);
    // a hull that was parked and is now crewed stays with whoever loaded it
    if (!this.order && !this.path.length) this.taxi = true;
    return true;
  }
  /** Loaded and idle: stick with the operator instead of sitting where it was left. */
  taxi = false;
  unload() { const c = this.crew.slice(); this.crew.length = 0; c.forEach((s, i) => s.dismount(this, i)); if (!this.crew.length) { this.taxi = false; this.order = null; this.path = []; } }
  /** Hull is going up: the squad is thrown clear first, then the blast does what it does. */
  private spill() { const c = this.crew.slice(); this.crew.length = 0; c.forEach((s, i) => s.dismount(this, i)); this.taxi = false; return c; }
  constructor(public g: Game, public type: VehKind, p: THREE.Vector3, yaw: number, public f: 0 | 1, driver: 'ai' | null = 'ai') {
    this.pos = p.clone(); this.yaw = yaw; this.driver = driver; const m = this.model = vehicleModel(type); const mat = (f ? m.mat2 : m.mat) ?? (f ? mats.veh2 : mats.veh); const mesh = (g: THREE.BufferGeometry) => { const e = new THREE.Mesh(g, mat); e.castShadow = e.receiveShadow = true; return e; }; this.root.add(mesh(m.hull)); if (m.turret) { this.turret = new THREE.Group(); this.turret.position.copy(m.turretPos); this.turret.add(mesh(m.turret)); this.gun = new THREE.Group(); this.gun.position.copy(m.gunPos); this.gun.add(mesh(m.gun!)); this.turret.add(this.gun); this.root.add(this.turret); } for (const w of m.wheels) { const e = mesh(m.wheel ?? wheelGeo(w.r, w.w)); e.position.set(w.x, w.y, w.z); this.wheels.push(e); this.root.add(e); }
    this.hitR = Math.hypot(m.size.x, m.size.z) + 0.6; this.settle(1); g.w.scene.add(this.root);
  }
  chest(o: THREE.Vector3) { return o.set(this.pos.x, this.pos.y + this.model.size.y * 1.15, this.pos.z); }
  /** Drops the hull onto the ground under its four wheel groups. */
  /** Drops the hull onto the ground under its wheel groups, and into a crater rather than across it. */
  settle(k: number) {
    const P = this.g.w.phys, s = this.model.size; const fx = -Math.sin(this.yaw), fz = -Math.cos(this.yaw), rx = -fz, rz = fx;
    const h = (a: number, b: number) => P.floor(this.pos.x + fx * a * s.z + rx * b * s.x, this.pos.z + fz * a * s.z + rz * b * s.x, this.pos.y + 0.4, 1.0, 0.1);
    const f = (h(0.75, 0.7) + h(0.75, -0.7)) / 2, b = (h(-0.75, 0.7) + h(-0.75, -0.7)) / 2, l = (h(0.5, -0.8) + h(-0.5, -0.8)) / 2, r = (h(0.5, 0.8) + h(-0.5, 0.8)) / 2;
    const avg = (f + b + l + r) / 4;
    // A crater is a bowl: four corner samples brace the hull on the rim and leave it hanging over the
    // floor. Read the belly too and follow it down. On a slope the belly sits at the corner average, so
    // only a vehicle straddling a dip, hole or trench actually moves.
    const belly = Math.min(h(0, 0), h(0.45, 0), h(-0.42, 0), h(0, 0.45), h(0, -0.45));
    const y = avg + Math.min(0, belly - avg) * 0.85;
    this.pos.y = k >= 1 ? y : damp(this.pos.y, y, 9, k);
    const pitch = Math.atan2(f - b, s.z * 1.5) + this.bump, roll = Math.atan2(l - r, s.x * 1.6);
    q.setFromEuler(new THREE.Euler(clamp(pitch, -0.6, 0.6), this.yaw, -clamp(-roll, -0.5, 0.5) * -1, 'YXZ'));
    if (k >= 1) this.q.copy(q); else this.q.slerp(q, 1 - Math.exp(-8 * k));
    this.root.position.copy(this.pos); this.root.quaternion.copy(this.q);
  }
  /** World-space muzzle and bore direction. */
  bore(p: THREE.Vector3, d: THREE.Vector3) { if (!this.gun) return; this.root.updateMatrixWorld(); d.set(0, 0, -1).transformDirection(this.gun.matrixWorld); p.set(0, 0, -this.model.muzzle).applyMatrix4(this.gun.matrixWorld); }
  aimAt(dir: THREE.Vector3, dt: number) { const d = A.copy(dir).applyQuaternion(q2.copy(this.q).invert()); const ty = Math.atan2(-d.x, -d.z), tp = clamp(Math.asin(clamp(d.y, -1, 1)), -0.1, this.type === 'bmp' ? 0.9 : 0.3); const r = this.type === 'bmp' ? 0.9 : 0.55; const e = wrapPi(ty - this.tyaw); this.tyaw += clamp(e, -r * dt, r * dt); this.gp += clamp(tp - this.gp, -0.4 * dt, 0.4 * dt); return Math.abs(e) + Math.abs(tp - this.gp); }
  fireMain() { if (!this.alive || this.reload > 0 || !this.gun) return false; const g = this.g, p = V(), d = V(); this.bore(p, d); if (this.type === 'tank') { this.reload = 7.2; if (this.driver === 'player' && g.infinite) this.reload = 3.2; g.projs.add('shell', p, d.clone().multiplyScalar(780), this.f, this, 6); g.audio.play('cannon', { pos: p, gain: 1.5, ref: 55, wet: 0.6 }); g.w.fx.muzzle(p, d, 6); g.w.fx.muzzle(p.clone().addScaledVector(d, 0.8), d, 5); this.recoil = 0.55; this.bump += 0.02; g.backblast(p.clone().addScaledVector(d, 2), d.clone().negate()); g.noise(p, 400, this.f, this); const D = p.distanceTo(g.w.cam.position); if (D < 60) g.shake(0.7 * (1 - D / 60)); if (D < 14 && this.driver !== 'player') g.audio.concuss(0.5); }
    else { this.reload = 0.21; d.x += gauss() * 0.002; d.y += gauss() * 0.002; g.bul.fire(p, d.normalize(), 950, 0.0005, 190, this.f, this, true); g.audio.play('svd0', { pos: p, gain: 1.1, rate: 0.72, ref: 34, wet: 0.4 }); g.w.fx.muzzle(p, d, 2.2); this.recoil = 0.1; g.noise(p, 300, this.f, this); } return true; }
  fireCoax(dt: number) { this.coax -= dt; if (this.coax > 0 || !this.gun || !this.alive) return; this.coax = 0.085; const g = this.g, p = V(), d = V(); this.bore(p, d); p.addScaledVector(d, -this.model.muzzle + 1.1).add(V(0, 0.12, 0)); d.x += gauss() * 0.0035; d.y += gauss() * 0.0035; d.z += gauss() * 0.0035; this.bp++; g.bul.fire(p, d.normalize(), 825, 0.00074, 55 * (this.f && g ? 1 : 1), this.f, this, this.bp % 3 === 0); g.audio.gun('mg', p); g.w.fx.muzzle(p, d, 1.1); g.noise(p, 200, this.f, this); }

  update(dt: number) {
    if (this.netDriven) return;
    const g = this.g, near = this.pos.distanceTo(g.w.cam.position); this.marked = Math.max(0, this.marked - dt); this.root.visible = near < 1700; if (!this.alive) { this.wreck(dt, near); return; } this.reload -= dt; this.recoil = damp(this.recoil, 0, 5, dt); this.bump = damp(this.bump, 0, 3, dt);
    if (this.driver === 'ai') this.ai(dt); else if (this.driver === null) { this.thr = 0; this.steer = 0; }
    const D = VEH[this.type], T = this.model.tracked; const boggy = g.w.land.ctrlAt(this.pos.x, this.pos.z, 0) > 90 ? 1 : T ? 0.72 : 0.55; const want = this.thr * D.max * (this.thr < 0 ? 0.4 : 1) * boggy; const slope = Math.asin(clamp(V(0, 0, -1).applyQuaternion(this.q).y, -1, 1)); const br = Math.sign(want) !== Math.sign(this.speed) ? 2.4 : 1; this.speed += clamp(want - this.speed, -D.acc * br * dt, D.acc * dt) - slope * 3.5 * dt * (Math.abs(this.thr) > 0.05 ? 1 : 0); if (Math.abs(this.thr) < 0.05 && Math.abs(this.speed) < 0.25) this.speed = 0;
    const tr = T ? D.turn * (1 - Math.abs(this.speed) / D.max * 0.45) : D.turn * clamp(this.speed / 6, -1, 1) * (1 - Math.abs(this.speed) / D.max * 0.5); this.yaw += this.steer * tr * dt * (T && this.speed < -0.5 ? -1 : 1); const fx = -Math.sin(this.yaw), fz = -Math.cos(this.yaw); this.vel.set(fx * this.speed, 0, fz * this.speed);
    if (Math.abs(this.speed) > 0.02 || Math.abs(this.steer) > 0.02) { const ox = this.pos.x, oz = this.pos.z; this.pos.addScaledVector(this.vel, dt); this.collide(fx, fz); const mv = Math.hypot(this.pos.x - ox, this.pos.z - oz); if (Math.abs(this.speed) > 1 && mv < Math.abs(this.speed) * dt * 0.4) { if (Math.abs(this.speed) > 6) { g.audio.play('imp0', { pos: this.pos, gain: 1, rate: 0.4 }); if (this.driver === 'player') g.shake(0.4); if (D.armor < 0.1) this.hp -= Math.abs(this.speed) * 0.6; } this.speed *= 0.4; this.stuck += dt * 3; } if (this.g.w.land.baseAt(this.pos.x, this.pos.z) < WATER - 1.1 && this.pos.y < WATER - 0.7) this.speed *= 1 - dt * 1.5; }
    if (near < 700 || g.time % 1 < dt * 2) this.settle(dt); else { this.root.position.copy(this.pos); }
    if (this.turret) { this.turret.rotation.y = this.tyaw; this.gun!.rotation.x = this.gp; this.gun!.position.z = this.model.gunPos.z + this.recoil; } this.wq += this.speed * dt; this.wheels.forEach((w, i) => { const r = this.model.wheels[i].r; w.rotation.set(-this.wq / r, this.model.wheels[i].z < -0.5 ? this.steer * 0.45 : 0, 0, 'YXZ'); });
    if (near < 260 && (Math.abs(this.speed) > 0.3 || this.driver)) { this.loop ??= g.audio.loop(T || this.type === 'truck' ? 'tank' : 'engine', this.pos, T ? 1.1 : 0.7, T ? 13 : 7); this.loop.pos.copy(this.pos); this.loop.set(0.55 + Math.min(0.6, Math.abs(this.speed) * 0.07), (T ? 0.72 : 0.8) + Math.abs(this.speed) / D.max * 0.55 + Math.abs(this.thr) * 0.08); this.smokeT -= dt; if (this.smokeT < 0) { this.smokeT = 0.09; const b = V(this.model.size.x * 0.6, 0.9, this.model.size.z * 0.92).applyQuaternion(this.q).add(this.pos); if (T || this.type === 'truck') g.w.fx.spawn(0, b.x, b.y, b.z, rand(-0.2, 0.2), rand(0.5, 1.2), rand(-0.2, 0.2), rand(0.9, 2), 0.25, 1.7, 0.16, 0.16, 0.16, 0.12 + Math.abs(this.thr) * 0.16, -0.1, 0.6, 0, 1); if (Math.abs(this.speed) > 2 && g.w.sky.weather === 'clear') for (const s of [-1, 1]) { const w = V(s * this.model.size.x * 0.85, 0.15, this.model.size.z * 0.9).applyQuaternion(this.q).add(this.pos); g.w.fx.spawn(1, w.x, w.y, w.z, rand(-0.5, 0.5), rand(0.3, 1.1), rand(-0.5, 0.5), rand(0.8, 2.1), 0.4, 2, 0.4, 0.35, 0.27, 0.16, 0, 1, 0, 0.7); } } } else if (this.loop) { this.loop.stop(); this.loop = null; }
    if (Math.abs(this.speed) > 3) for (const s of g.soldiers) if (s.alive && s.pos.distanceToSquared(this.pos) < 9 && this.inside(s.pos, 0.2)) s.hurt(200, s.chest(V()), this.vel.clone().normalize(), this);
    if (this.hp < 38) { this.burn += dt; if (Math.random() < 0.35) g.w.fx.spawn(0, this.pos.x, this.pos.y + 1.7, this.pos.z, 0, 2, 0, 2.6, 0.4, 2.2, 0.1, 0.1, 0.1, 0.4, -0.1, 0.4, 0, 1); }
  }
  /** Oriented box test against the hull in world space (half extents come from the model). */
  contains(p: THREE.Vector3, pad = 0) { const dx = p.x - this.pos.x, dz = p.z - this.pos.z, c = Math.cos(this.yaw), s = Math.sin(this.yaw), sz = this.model.size; return Math.abs(dx * c - dz * s) < sz.x + pad && Math.abs(dx * s + dz * c) < sz.z + pad && p.y > this.pos.y - 0.4 && p.y < this.pos.y + Math.max(1.7, sz.y * 2.05) + pad; }
  inside(p: THREE.Vector3, pad: number) { return this.contains(p, pad); }
  /** Circle push-out used by infantry and the player. */
  push(p: THREE.Vector3, r: number) { if (p.y > this.pos.y + this.model.size.y * 2 || p.y < this.pos.y - 2.5) return false; const dx = p.x - this.pos.x, dz = p.z - this.pos.z; if (dx * dx + dz * dz > this.hitR * this.hitR) return false; const c = Math.cos(this.yaw), s = Math.sin(this.yaw); let lx = dx * c - dz * s, lz = dx * s + dz * c; const hx = this.model.size.x + r, hz = this.model.size.z + r; if (Math.abs(lx) >= hx || Math.abs(lz) >= hz) return false; if (hx - Math.abs(lx) < hz - Math.abs(lz)) lx = (lx < 0 ? -1 : 1) * hx; else lz = (lz < 0 ? -1 : 1) * hz; p.x = this.pos.x + lx * c + lz * s; p.z = this.pos.z - lx * s + lz * c; return true; }
  private collide(fx: number, fz: number) { const g = this.g, P = g.w.phys, s = this.model.size, r = s.x * 0.95, heavy = VEH[this.type].mass > 8; for (const o of [s.z - r, 0, -s.z + r]) { const p = A.set(this.pos.x + fx * o, this.pos.y + 0.25, this.pos.z + fz * o); const bx = p.x, bz = p.z; P.forTrees(p.x, p.z, r + 1, t => { if (Math.hypot(t.x - p.x, t.z - p.z) < r + t.r + 0.1 && (heavy || t.r < 0.12) && Math.abs(this.speed) > 1.2) { g.w.flora.fell(t, p.x, p.z); this.speed *= heavy ? 0.86 : 0.6; g.audio.play('ric2', { pos: p.clone(), gain: 0.5, rate: 0.35 }); } }); P.forBoxes(p.x, p.z, r, b => { if (heavy && b.surf === 'wood' && Math.min(b.hx, b.hz) < 0.06 && !b.dead) { const rx = p.x - b.x, rz = p.z - b.z; if (Math.abs(rx * b.c - rz * b.s) < b.hx + r && Math.abs(rx * b.s + rz * b.c) < b.hz + r) P.removeBox(b); } }); P.slide(p, r, s.y * 1.7, 0.55); this.pos.x += p.x - bx; this.pos.z += p.z - bz; } for (const v of g.vehicles) if (v !== this) { const d = Math.hypot(v.pos.x - this.pos.x, v.pos.z - this.pos.z), R = (v.model.size.z + s.z) * 0.72; if (d < R && d > 0.01) { this.pos.x += (this.pos.x - v.pos.x) / d * (R - d); this.pos.z += (this.pos.z - v.pos.z) / d * (R - d); this.speed *= 0.6; } } }

  private ai(dt: number) {
    const g = this.g;
    // a warhead is falling on this grid square: point the nose at the horizon and drive
    const nk = g.blastThreat(this.pos);
    if (nk && !this.path.length) { const dx = this.pos.x - nk.x, dz = this.pos.z - nk.z, d = Math.hypot(dx, dz) || 1; this.order = null; this.taxi = false; this.path = [V(this.pos.x + dx / d * 260, 0, this.pos.z + dz / d * 260)]; }
    if (this.taxi && !this.path.length) { const pp = g.player.pos; this.order = { p: pp.clone(), r: 26 }; }
    this.think -= dt; if (this.think < 0) { this.think = rand(0.5, 0.9); let b: Target | null = null, bs = 1e9; if (this.gun) { const e = this.chest(V()); e.y += 0.9; for (const t of g.targets(this.f)) { if (!t.alive || t.kind === 'air') continue; const d = t.pos.distanceTo(this.pos); if (d > Math.min(g.sight * 1.3, 480) * (t === g.player ? g.player.visibility() : 1)) continue; const s = d * (t.kind === 'veh' ? 0.35 : 1) * (t === this.target ? 0.7 : 1); if (s > bs) continue; if (g.clear(e, t.chest(V()), t)) { b = t; bs = s; } } } if (b) { this.target = b; this.seenT = g.time; } else if (g.time - this.seenT > 8) this.target = null; }
    let engage = false; if (this.target && this.gun) { const t = this.target; const p = V(), d = V(); this.bore(p, d); const tp = t.chest(V()); const D = tp.distanceTo(p); const tf = D / 780; tp.addScaledVector(t.vel, tf); tp.y += 4.9 * tf * tf - (this.type === 'tank' && t.kind !== 'veh' ? 0.9 : 0); const dir = tp.sub(p).normalize(); const err = this.aimAt(dir, dt); const vis = g.time - this.seenT < 1.6; engage = vis && D < 330 && !g.ceasefire;
      if (vis && err < 0.02) { if (this.type === 'tank') { if (this.reload <= 0 && D > 12 && (t.kind === 'veh' || Math.random() < 0.02)) this.fireMain(); } else if (this.burst > 0 || Math.random() < dt * 0.7) { if (this.burst <= 0) this.burst = Math.round(rand(3, 7)); if (this.reload <= 0) { this.fireMain(); this.burst--; if (this.burst === 0) this.reload = rand(1.4, 3); } } } if (vis && err < 0.06 && t.kind !== 'veh' && this.type === 'tank') { this.coaxT -= dt; if (this.coaxT < -1.6) this.coaxT = rand(0.5, 1.4); if (this.coaxT > 0) this.fireCoax(dt); } } else if (this.gun) this.aimAt(V(-Math.sin(this.yaw), 0, -Math.cos(this.yaw)), dt);
    if (this.static) { this.thr = 0; this.steer = 0; return; } const goal = this.path[0] ?? this.order?.p; if (!goal) { this.thr = 0; this.steer = 0; return; } const dx = goal.x - this.pos.x, dz = goal.z - this.pos.z, D = Math.hypot(dx, dz); if (this.path.length && D < 9) { this.path.shift(); return; } if (!this.path.length && D < (this.order?.r ?? 10)) { this.thr = 0; this.steer = 0; return; }
    if (this.rev > 0) { this.rev -= dt; this.thr = -0.8; this.steer = this.revDir * 0.8; return; } this.stuck = Math.max(0, this.stuck - dt * 0.25); if (this.stuck > 1.4) { this.stuck = 0; this.rev = 2.2; this.revDir = Math.random() < 0.5 ? 1 : -1; return; }
    const e = wrapPi(Math.atan2(-dx, -dz) - this.yaw); this.steer = clamp(e * 1.8, -1, 1); this.thr = engage && this.gun ? 0 : Math.abs(e) > 1 && this.model.tracked ? 0.15 : clamp(1 - Math.abs(e) * 0.6, 0.3, this.type === 'tank' ? 0.62 : 0.8); if (engage && this.gun) this.steer = 0;
  }
  private coaxT = 0;

  /** Ray vs hull and turret boxes, returning hit distance. */
  ray(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, max: number, pad = 0): number { const rx = this.pos.x - ox, ry = this.pos.y + 1 - oy, rz = this.pos.z - oz; const tc = rx * dx + ry * dy + rz * dz; if (tc < -this.hitR || tc > max + this.hitR) return -1; const d2 = rx * rx + ry * ry + rz * rz - tc * tc; if (d2 > this.hitR * this.hitR) return -1; INV.compose(this.root.position, this.q, C.set(1, 1, 1)).invert(); const o = A.set(ox, oy, oz).applyMatrix4(INV), d = N.set(dx, dy, dz).transformDirection(INV), s = this.model.size; let best = -1; const box = (cx: number, cy: number, cz: number, hx: number, hy: number, hz: number) => { let t0 = 0, t1 = max; for (const [p, v, h, c] of [[o.x, d.x, hx + pad, cx], [o.y, d.y, hy + pad, cy], [o.z, d.z, hz + pad, cz]]) { if (Math.abs(v) < 1e-9) { if (Math.abs(p - c) > h) return; continue; } let a = (c - h - p) / v, b = (c + h - p) / v; if (a > b) { const e = a; a = b; b = e; } t0 = Math.max(t0, a); t1 = Math.min(t1, b); } if (t0 <= t1 && (best < 0 || t0 < best)) best = t0; }; const hh = this.type === 'tank' ? 0.7 : this.type === 'bmp' ? 0.8 : s.y; box(0, hh + 0.05, 0, s.x, hh, s.z); if (this.turret?.visible) box(this.model.turretPos.x, this.model.turretPos.y + 0.35, this.model.turretPos.z, 1.2, 0.42, 1.25); return best; }
  hurt(d: number, p: THREE.Vector3, by: Target | null, heat: boolean) {
    if (this.netDriven && this.g.isClient && p) this.g.net?.pushEvent({ k: 'hit', id: this.id, dmg: d, x: p.x, y: p.y, z: p.z, dx: 0, dy: 1, dz: 0 });
    const g = this.g; if (!this.alive) return; const a = VEH[this.type].armor; if (!heat) { if (a >= 0.5) return; this.hp -= d * 0.13; } else { const k = this.type === 'tank' ? rand(0.085, 0.15) : this.type === 'bmp' ? rand(0.16, 0.26) : 1; this.hp -= d * k; g.w.fx.impact('metal', p, V(0, 1, 0), 2, 3); } if (by === g.player) g.hitmark(this.hp <= 0); if (this.hp <= 0) this.destroy(by); else if (this.driver === 'ai' && heat && by && !this.target) { this.target = by; this.seenT = g.time; } }
  destroy(by: Target | null) { if (!this.alive) return; const g = this.g; this.alive = false; this.hp = 0; this.loop?.stop(); this.loop = null; this.burn = rand(50, 90); const c = this.chest(V()); g.explode(c, this.type === 'tank' ? 9 : this.type === 'truck' ? 6 : 4, this.f, by, true); this.root.traverse(o => { const m = o as THREE.Mesh; if (m.isMesh) m.material = this.model.wreck ?? mats.wreck; }); if (this.driver === 'player') { g.player.exitVehicle(); g.player.hurt(200, null, by, 'blast'); } if (this.crew.length) { const crew = this.spill(); for (const s of crew) s.hurt(rand(90, 220), s.chest(V()), V(0, 1, 0), by); } this.driver = null; this.speed = 0; if (this.turret && this.type === 'tank' && Math.random() < 0.8) { this.root.updateMatrixWorld(); g.w.scene.attach(this.turret); this.tv = { v: V(rand(-3.5, 3.5), rand(11, 19), rand(-3.5, 3.5)), w: V(rand(-3, 3), rand(-1, 1), rand(-3, 3)), on: true }; } g.vehKilled(this, by); }
  private wreck(dt: number, near: number) { const g = this.g; if (this.tv?.on && this.turret) { const t = this.turret, v = this.tv; v.v.y -= 9.81 * dt; t.position.addScaledVector(v.v, dt); q.setFromEuler(new THREE.Euler(v.w.x * dt, v.w.y * dt, v.w.z * dt)); t.quaternion.premultiply(q); const f = g.w.phys.floor(t.position.x, t.position.z, t.position.y, 0.5) + 0.5; if (t.position.y < f && v.v.y < 0) { t.position.y = f; g.audio.play('imp0', { pos: t.position, gain: 1.4, rate: 0.4, ref: 12 }); g.w.fx.impact('dirt', t.position, Y, 2, 4); if (v.v.y > -4) v.on = false; v.v.multiplyScalar(0.25); v.v.y = Math.abs(v.v.y) * 0.4; v.w.multiplyScalar(0.3); } } if (this.burn > 0) { this.burn -= dt; if (near < 900 && Math.random() < dt * (near < 250 ? 26 : 9)) g.w.fx.fire(A.set(this.pos.x, this.pos.y + 1.2, this.pos.z), this.type === 'tank' ? 1.5 : 1.15); if (near < 80 && !this.loop && this.burn > 2) { this.loop = g.audio.loop('amb_rain', this.pos, 0.45, 5); this.loop.set(1, 0.55); } } else { this.loop?.stop(); this.loop = null; } void M; }
  remove() { this.loop?.stop(); this.g.w.scene.remove(this.root); if (this.turret) this.g.w.scene.remove(this.turret); }
}
