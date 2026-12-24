import * as THREE from 'three';
import type { Game } from './game';
import type { Target } from './combat';
import { aircraftModel, type AircraftKind } from './models';
import { clamp, damp, V, wrapPi } from './util';

export const AIRCRAFT = {
  jet: { name: 'Su-27 Flanker', short: 'SU-27', max: 270, cruise: 115, radius: 7, hp: 180, alt: 110, camera: 27 },
  heli: { name: 'Ka-52 Alligator', short: 'KA-52', max: 65, cruise: 0, radius: 5, hp: 150, alt: 38, camera: 21 },
  transport: { name: 'Mi-8 Hip', short: 'MI-8', max: 48, cruise: 0, radius: 6, hp: 220, alt: 42, camera: 28 },
} as const;
const Y = V(0, 1, 0), F = V(), A = V(), B = V(), Q = new THREE.Quaternion(), E = new THREE.Euler();

/** Playable fixed-wing and rotary aircraft sharing the same world, ballistics and damage model. */
export class Aircraft implements Target {
  kind = 'air' as const; pos: THREE.Vector3; vel = V(); yaw: number; pitch = 0; roll = 0; speed = 0; throttle = 0; hp: number; alive = true; root = new THREE.Group(); q = new THREE.Quaternion(); driver: 'player' | 'ai' | null; third = true; marked = 0; operator = V(); private rotors: { o: THREE.Object3D; axis: 'y' | 'x'; sign: number }[] = []; private gear?: THREE.Object3D; private loop: ReturnType<Game['audio']['loop']> | null = null; private cd = 0; private rocketCd = 0; private target: Target | null = null; private scan = 0; private wreck = 0;
  constructor(public g: Game, public type: AircraftKind, p: THREE.Vector3, yaw: number, public f: 0 | 1, pilot = false) {
    this.pos = p.clone(); this.yaw = yaw; this.hp = AIRCRAFT[type].hp; this.driver = pilot ? 'player' : 'ai'; this.root.add(aircraftModel(type)); this.root.position.copy(this.pos); g.w.scene.add(this.root); this.operator.copy(g.player.pos);
    for (const [name, axis, sign] of [['Main_Rotor', 'y', 1], ['Main_Rotor_Upper', 'y', -1], ['Tail_Rotor', 'x', 1]] as const) { const o = this.root.getObjectByName(name); if (o) this.rotors.push({ o, axis, sign }); } this.gear = this.root.getObjectByName('gear') ?? undefined; if (this.gear) this.gear.visible = false;
    if (type === 'jet') { this.speed = AIRCRAFT.jet.cruise; this.throttle = 0.55; } else this.throttle = 0.35;
  }
  chest(o: THREE.Vector3) { return o.copy(this.pos); }
  update(dt: number) {
    const g = this.g, D = AIRCRAFT[this.type]; this.cd -= dt; this.rocketCd -= dt; this.marked = Math.max(0, this.marked - dt); if (!this.alive) { this.wreck += dt; if (this.wreck < 10) { this.vel.y -= 9.81 * dt; this.vel.multiplyScalar(1 - dt * 0.18); this.pos.addScaledVector(this.vel, dt); this.pitch += dt * 0.45; this.roll += dt * 0.65; if (this.pos.y < g.w.land.h(this.pos.x, this.pos.z) + 1) { this.pos.y = g.w.land.h(this.pos.x, this.pos.z) + 1; this.vel.set(0, 0, 0); } if (Math.random() < dt * 14) g.w.fx.fire(this.pos, 1.5); } else if (this.wreck > 18) this.root.visible = false; this.place(); return; }
    if (this.driver === 'player') this.control(dt); else if (this.driver === 'ai') this.ai(dt); else { this.vel.multiplyScalar(Math.exp(-dt * 2)); if (this.type === 'jet') this.vel.set(-Math.sin(this.yaw) * 70, 0, -Math.cos(this.yaw) * 70); }
    this.pos.addScaledVector(this.vel, dt); const ground = g.w.land.h(this.pos.x, this.pos.z), min = this.type === 'jet' ? 3.2 : 1.2;
    if (this.pos.y < ground + min) { this.pos.y = ground + min; if (this.vel.y < -8 || (this.type === 'jet' && this.speed < 40 && this.driver === 'player')) { this.destroy(null); return; } this.vel.y = Math.max(0, this.vel.y); }
    if (Math.abs(this.pos.x) > 1980 || Math.abs(this.pos.z) > 1980) { this.yaw += Math.PI * dt * 0.3; this.vel.x *= 0.97; this.vel.z *= 0.97; this.pos.x = clamp(this.pos.x, -1980, 1980); this.pos.z = clamp(this.pos.z, -1980, 1980); }
    if (this.pos.y > 750) { this.pos.y = 750; this.vel.y = Math.min(0, this.vel.y); }
    for (const r of this.rotors) r.o.rotation[r.axis] += dt * (this.type === 'transport' ? 25 : 36) * r.sign;
    if (this.gear) this.gear.visible = this.type === 'jet' && this.pos.y - ground < 18 && this.speed < 90;
    const near = this.pos.distanceTo(g.w.cam.position); if (near < 500) { if (!this.loop) this.loop = g.audio.loop(this.type === 'jet' ? 'engine' : 'drone_quad', this.pos, this.type === 'jet' ? 0.8 : 0.65, this.type === 'jet' ? 22 : 14); this.loop.pos.copy(this.pos); this.loop.set(this.driver === 'player' ? 0.8 : 0.55, this.type === 'jet' ? 0.65 + this.speed / D.max * 0.65 : 0.72 + this.throttle * 0.35); } else if (this.loop) { this.loop.stop(); this.loop = null; }
    this.place(); if (this.driver === 'player') this.camera(dt);
  }
  private control(dt: number) {
    const g = this.g, I = g.input, D = AIRCRAFT[this.type]; if (I.hit('KeyV')) this.third = !this.third; const steer = (I.down('KeyA') ? 1 : 0) - (I.down('KeyD') ? 1 : 0);
    if (this.type === 'jet') {
      this.throttle = clamp(this.throttle + ((I.down('KeyW') ? 1 : 0) - (I.down('KeyS') ? 1 : 0)) * dt * 0.32, 0.12, 1); this.speed = damp(this.speed, 48 + this.throttle * (D.max - 48) * (I.down('ShiftLeft') ? 1.13 : 1), 0.7, dt); this.yaw += steer * dt * 0.42 - I.mx * 0.0014 * g.sens; this.pitch = clamp(this.pitch - I.my * 0.0012 * g.sens + ((I.down('Space') ? 1 : 0) - (I.down('ControlLeft') || I.down('KeyC') ? 1 : 0)) * dt * 0.35, -0.65, 0.65); this.roll = damp(this.roll, -steer * 0.65 - clamp(I.mx * 0.008, -0.5, 0.5), 4, dt); F.set(-Math.sin(this.yaw) * Math.cos(this.pitch), Math.sin(this.pitch), -Math.cos(this.yaw) * Math.cos(this.pitch)); this.vel.copy(F).multiplyScalar(this.speed);
    } else {
      const forward = (I.down('KeyW') ? 1 : 0) - (I.down('KeyS') ? 1 : 0), up = (I.down('Space') ? 1 : 0) - (I.down('ControlLeft') || I.down('KeyC') ? 1 : 0), turn = (I.down('KeyQ') ? 1 : 0) - (I.down('KeyE') ? 1 : 0); this.yaw += turn * dt * 0.75 - I.mx * 0.0018 * g.sens; this.pitch = damp(this.pitch, -I.my * 0.0025 * g.sens + forward * 0.09, 4, dt); this.roll = damp(this.roll, -steer * 0.15, 4, dt); this.throttle = clamp(0.35 + Math.abs(forward) * 0.4 + up * 0.2, 0.2, 1); F.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw)); A.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw)); B.copy(F).multiplyScalar(forward * (forward < 0 ? 13 : D.max)).addScaledVector(A, -steer * 14); B.y = up * 18; this.vel.lerp(B, 1 - Math.exp(-dt * 2.2)); this.speed = this.vel.length();
    }
    if (I.lmb && this.type !== 'transport') this.fire(false); if (I.rmb && this.type !== 'transport') this.fire(true);
  }
  private ai(dt: number) {
    const g = this.g, D = AIRCRAFT[this.type]; this.scan -= dt; if (this.scan < 0) { this.scan = 0.6; let best = 1000 * 1000; this.target = null; for (const t of g.targets(this.f)) { if (!t.alive || t.kind === 'air') continue; const d = t.pos.distanceToSquared(this.pos); if (d < best) { best = d; this.target = t; } } }
    if (this.type === 'jet') { const target = this.target; if (target) { const dx = target.pos.x - this.pos.x, dz = target.pos.z - this.pos.z; const want = Math.atan2(-dx, -dz); const e = wrapPi(want - this.yaw); this.yaw += clamp(e, -dt * 0.25, dt * 0.25); if (Math.abs(e) < 0.22 && Math.hypot(dx, dz) < 650) this.fire(false); } else this.yaw += dt * 0.10; const h = g.w.land.h(this.pos.x, this.pos.z) + 105; this.pitch = clamp((h - this.pos.y) * 0.008, -0.18, 0.18); this.roll = damp(this.roll, this.target ? 0.22 : 0.18, 2, dt); this.speed = damp(this.speed, 105, 0.5, dt); F.set(-Math.sin(this.yaw) * Math.cos(this.pitch), Math.sin(this.pitch), -Math.cos(this.yaw) * Math.cos(this.pitch)); this.vel.copy(F).multiplyScalar(this.speed); }
    else { const target = this.target; if (target && this.f === 1) { const dx = target.pos.x - this.pos.x, dz = target.pos.z - this.pos.z, d = Math.hypot(dx, dz); const want = Math.atan2(-dx, -dz); this.yaw += clamp(wrapPi(want - this.yaw), -dt * 0.38, dt * 0.38); if (d > 130) { F.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw)); this.vel.lerp(F.multiplyScalar(16), 1 - Math.exp(-dt)); } else { this.vel.x *= Math.exp(-dt); this.vel.z *= Math.exp(-dt); if (Math.abs(wrapPi(want - this.yaw)) < 0.2 && d < 420) this.fire(false); } } else { this.vel.x *= Math.exp(-dt); this.vel.z *= Math.exp(-dt); } const h = g.w.land.h(this.pos.x, this.pos.z) + D.alt; this.vel.y = damp(this.vel.y, clamp((h - this.pos.y) * 0.6, -8, 8), 2, dt); this.speed = this.vel.length(); }
  }
  private fire(rocket: boolean) {
    if (!this.alive || this.type === 'transport') return; if (rocket ? this.rocketCd > 0 : this.cd > 0) return; if (rocket) this.rocketCd = 1.2; else this.cd = 0.11; const p = V(0, 0.4, -3.5).applyQuaternion(this.q).add(this.pos), d = V(0, 0, -1).applyQuaternion(this.q); if (rocket) { this.g.projs.add('rocket', p, d.multiplyScalar(180), this.f, this, 6); this.g.audio.play('launch', { pos: p, gain: 0.8, ref: 22 }); } else { this.g.bul.fire(p, d, 950, 0.00045, 85, this.f, this, true); this.g.audio.gun('mg', p); this.g.w.fx.muzzle(p, d, 1.5); }
  }
  private place() { Q.setFromEuler(E.set(this.pitch, this.yaw, this.roll, 'YXZ')); this.q.copy(Q); this.root.position.copy(this.pos); this.root.quaternion.copy(this.q); this.root.visible = this.alive || this.wreck < 18; }
  private camera(dt: number) { const c = this.g.w.cam, D = AIRCRAFT[this.type]; this.root.visible = this.third; if (this.third) { const off = V(0, this.type === 'jet' ? 7 : 6, D.camera).applyAxisAngle(Y, this.yaw); const target = this.pos.clone().add(off); c.position.lerp(target, 1 - Math.exp(-dt * 6)); const look = this.pos.clone().add(V(0, 2, -10).applyAxisAngle(Y, this.yaw)); c.lookAt(look); } else { c.position.copy(this.pos).add(V(0, this.type === 'jet' ? 1.3 : 2.8, this.type === 'jet' ? -4 : -3).applyQuaternion(this.q)); c.quaternion.copy(this.q); } c.fov = damp(c.fov, this.type === 'jet' ? 75 : 72, 6, dt); c.updateProjectionMatrix(); }
  ray(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, max: number, pad = 0) { if (!this.alive) return -1; const rx = this.pos.x - ox, ry = this.pos.y - oy, rz = this.pos.z - oz, t = rx * dx + ry * dy + rz * dz, r = AIRCRAFT[this.type].radius + pad; if (t < -r || t > max + r) return -1; const d = rx * rx + ry * ry + rz * rz - t * t; return d < r * r ? Math.max(0, t - Math.sqrt(Math.max(0, r * r - d))) : -1; }
  hurt(d: number, by: Target | null) { if (!this.alive) return; this.hp -= d; if (by === this.g.player) this.g.hitmark(this.hp <= 0); if (this.hp <= 0) this.destroy(by); }
  destroy(by: Target | null) { if (!this.alive) return; this.alive = false; this.hp = 0; this.loop?.stop(); this.loop = null; if (this.driver === 'player') { this.g.exitAircraft(true); this.g.player.hurt(75, null, by, 'aircraft crash'); } this.driver = null; this.g.explode(this.pos, this.type === 'jet' ? 8 : 6, this.f, by); this.g.msg(`${AIRCRAFT[this.type].short} ${this.f ? 'DESTROYED' : 'LOST'}`, this.f ? 'good' : 'warn', 4); if (this.f === 1) { this.g.stats.vehKills++; this.g.stats.score += 400; } }
  remove() { this.loop?.stop(); this.g.w.scene.remove(this.root); }
}
