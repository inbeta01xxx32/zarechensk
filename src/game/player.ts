import * as THREE from 'three';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { Game } from './game';
import { models } from './assets';
import type { GunId, Target } from './combat';
import { effectiveGun, FINISHES, setupFor } from './loadout';
import { GUNS, mats } from './models';
import { fx } from './fx';
import { WATER } from './land';
import type { Vehicle } from './vehicles';
import { clamp, damp, gauss, lerp, noise, rand, smooth, V } from './util';

const X = V(1, 0, 0), Y = V(0, 1, 0), q1 = new THREE.Quaternion(), q2 = new THREE.Quaternion(), q3 = new THREE.Quaternion(), m1 = new THREE.Matrix4(), t1 = V(), t2 = V(), t3 = V(), t4 = V(), t5 = V();
interface Arm { up: THREE.Bone; fo: THREE.Bone; ha: THREE.Bone; sh: THREE.Vector3; p0: THREE.Vector3; pm: THREE.Matrix3; ru: THREE.Quaternion; rf: THREE.Quaternion; rh: THREE.Quaternion; pq: THREE.Quaternion; la: number; lb: number; side: number; fing: { b: THREE.Bone; q: THREE.Quaternion; ax: THREE.Vector3; k: number }[] }

/** First-person arms: a real skinned mesh solved with IK onto whichever weapon is held. */
class ViewModel {
  root = new THREE.Group(); gun = new THREE.Mesh(); rocket = new THREE.Mesh(); private fittings = new THREE.Group(); private finishMats: THREE.Material[] = []; private arms: Arm[] = []; private body: THREE.Object3D; kick = 0; kickV = 0; rise = 0; riseV = 0; roll = 0; sway = V(); bob = 0; private bobA = 0; pos = V(0.085, -0.155, -0.32); draw = 0; tilt = 0; muz = V(); id: GunId = 'ak'; private look = V();
  constructor(cam: THREE.Camera, private g: Game) {
    this.body = SkeletonUtils.clone(models.fparms); this.body.traverse(o => { const m = o as THREE.SkinnedMesh; if (m.isSkinnedMesh) { const mm = fx((m.material as THREE.MeshStandardMaterial).clone(), { key: 'fp', snow: 0, wet: 0.4 }); mm.roughness = 0.9; mm.metalness = 0; mm.metalnessMap = null; mm.roughnessMap = null; mm.color.set(0xd6d6d0); m.material = mm; m.frustumCulled = false; m.receiveShadow = true; } }); this.body.position.set(0, -1.665, 0.085); this.root.add(this.body, this.gun, this.rocket); this.gun.add(this.fittings); this.gun.receiveShadow = true; this.gun.frustumCulled = false; this.rocket.material = mats.gun; cam.add(this.root); this.root.updateMatrixWorld(true);
    const inv = this.root.matrixWorld.clone().invert(); const B = (n: string) => { let r!: THREE.Bone; this.body.traverse(o => { if (o.name.replace(/[:_]/g, '') === 'mixamorig' + n) r = o as THREE.Bone; }); return r; }; const wq = (o: THREE.Object3D) => { const M = inv.clone().multiply(o.matrixWorld); const p = V(), q = new THREE.Quaternion(), s = V(); M.decompose(p, q, s); return { p, q }; };
    for (const [n, side] of [['Left', -1], ['Right', 1]] as const) { const up = B(n + 'Arm'), fo = B(n + 'ForeArm'), ha = B(n + 'Hand'); const u = wq(up), f = wq(fo), h = wq(ha), p = wq(up.parent!); const fing: Arm['fing'] = [];
      const at = (bone: THREE.Bone) => new THREE.Vector3().setFromMatrixPosition(inv.clone().multiply(bone.matrixWorld));
      const PALM = V(0, -1, 0); // rest pose: palms face down
      for (const F of ['Thumb', 'Index', 'Middle', 'Ring', 'Pinky']) {
        const chain = [1, 2, 3].map(i => B(`${n}Hand${F}${i}`)).filter(Boolean);
        for (let i = 0; i < chain.length; i++) {
          const b = chain[i], w = wq(b);
          const dir = (i + 1 < chain.length ? at(chain[i + 1]).sub(at(b)) : at(b).sub(at(chain[i - 1]))).normalize();
          const ax = dir.cross(PALM).normalize().applyQuaternion(w.q.clone().invert()).normalize();
          fing.push({ b, q: b.quaternion.clone(), ax, k: F === 'Thumb' ? 0.55 : i === 0 ? 0.85 : i === 1 ? 1.0 : 0.62 });
        }
      } // the bone lives in the rig's own (centimetre) space, so shoulder slides need the parent's inverse 3x3
      const pm = new THREE.Matrix3().setFromMatrix4(inv.clone().multiply(up.parent!.matrixWorld)).invert();
      this.arms.push({ up, fo, ha, sh: u.p, p0: up.position.clone(), pm, ru: u.q, rf: f.q, rh: h.q, pq: p.q, la: u.p.distanceTo(f.p), lb: f.p.distanceTo(h.p), side, fing }); }
    this.set('ak');
  }
  set(id: GunId) { this.id = id; const g = GUNS[id]; this.gun.geometry = g.geo; this.gun.material = g.mat; this.rocket.visible = id === 'rpg'; if (g.mag) { this.rocket.geometry = g.mag.geo; this.rocket.material = g.mag.mat ?? g.mat; } this.customize(); this.draw = 1; }
  private customize() {
    const base = GUNS[this.id], setup = setupFor(this.id, this.g.loadout), finish = FINISHES.find(f => f.id === setup.finish)!; const tint = new THREE.Color(finish.color); for (const m of this.finishMats) m.dispose(); this.finishMats = []; const clone = (m: THREE.Material) => { const c = m.clone() as THREE.MeshStandardMaterial; if (c.isMeshStandardMaterial && setup.finish !== 'standard') c.color.lerp(tint, 0.55); this.finishMats.push(c); return c; }; this.gun.material = Array.isArray(base.mat) ? base.mat.map(clone) : clone(base.mat);
    for (const child of [...this.fittings.children]) { const m = child as THREE.Mesh; m.geometry?.dispose(); if (m.material && !Array.isArray(m.material)) m.material.dispose(); this.fittings.remove(child); } const add = (geo: THREE.BufferGeometry, x: number, y: number, z: number, color = 0x252a2a) => { const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color, roughness: 0.48, metalness: 0.65 })); m.position.set(x, y, z); m.castShadow = false; this.fittings.add(m); return m; };
    if (setup.suppressor) { const g = new THREE.CylinderGeometry(0.017, 0.017, 0.15, 14); g.rotateX(Math.PI / 2); add(g, base.muzzle.x, base.muzzle.y, base.muzzle.z - 0.075); }
    if (setup.optic !== 'iron' && this.id !== 'svd') { const x = base.sight.x, y = base.sight.y + 0.012, z = base.sight.z; add(new THREE.BoxGeometry(0.035, 0.012, 0.075), x, y - 0.008, z); if (setup.optic === '2x') { const g = new THREE.CylinderGeometry(0.02, 0.02, 0.085, 16); g.rotateX(Math.PI / 2); add(g, x, y + 0.018, z); } else { add(new THREE.BoxGeometry(0.033, 0.032, 0.025), x, y + 0.008, z); const dot = add(new THREE.SphereGeometry(0.0025, 6, 5), x, y + 0.009, z + 0.014, 0xff483d); (dot.material as THREE.MeshStandardMaterial).emissive.set(0xff281c); } }
    if (setup.extended && this.id !== 'pkm') { const z = this.id === 'pm' ? base.grip.z : base.grip.z - 0.10; add(new THREE.BoxGeometry(this.id === 'pm' ? 0.025 : 0.035, 0.075, this.id === 'pm' ? 0.035 : 0.06), base.grip.x, base.grip.y - 0.075, z); }
  }
  /** F: finger direction, P: palm normal, W: wrist position, all in camera space. `thumb` scales the
   *  thumb's curl and flips it when negative, because the thumb bone's rest axis points the other way. */
  private solve(a: Arm, W: THREE.Vector3, F: THREE.Vector3, P: THREE.Vector3, pole: THREE.Vector3, curl: number, trig = 0, thumb = 1) {
    const d = t1.copy(W).sub(a.sh); let D = d.length(); const mx = (a.la + a.lb) * 0.985; const base = t4.copy(a.sh); const reach = D > mx ? (D - mx) / D : 0;
    // Closed weapon carries put the grip and handguard beyond these stub arms, so the shoulder has to
    // slide forward. The old code only used the shifted shoulder for the elbow maths and left the bone
    // in place, which dropped the hand 0.3 m behind the gun. Move the actual shoulder bone with it.
    if (reach > 0) { base.addScaledVector(d, reach); D = mx; a.up.position.copy(a.p0).add(t5.copy(d).multiplyScalar(reach).applyMatrix3(a.pm)); } else a.up.position.copy(a.p0);
    d.normalize();
    const ca = clamp((a.la ** 2 + D * D - a.lb ** 2) / (2 * a.la * D), -1, 1), sa = Math.sqrt(1 - ca * ca);
    const pl = t2.copy(pole).addScaledVector(d, -pole.dot(d)).normalize();
    const el = t3.copy(base).addScaledVector(d, a.la * ca).addScaledVector(pl, a.la * sa);
    const rest = t5.set(a.side, 0, 0); // rest pointing direction in root space (T-pose: arms along +/-X, fingers along the arm, palm down)
    const dirEl = new THREE.Vector3().subVectors(el, base).normalize();
    const dirW = new THREE.Vector3().subVectors(W, el).normalize();
    const uq = q1.setFromUnitVectors(rest, dirEl).multiply(a.ru).clone();
    a.up.quaternion.copy(a.pq).invert().multiply(uq);
    const fq = q1.setFromUnitVectors(rest, dirW).multiply(a.rf).clone();
    a.fo.quaternion.copy(uq).invert().multiply(fq);
    const f0 = rest, p0 = new THREE.Vector3(0, -1, 0), c0 = new THREE.Vector3().crossVectors(f0, p0); m1.makeBasis(f0, p0, c0); q2.setFromRotationMatrix(m1).invert();
    const f = F.normalize(), p = P.addScaledVector(f, -P.dot(f)).normalize(), c = new THREE.Vector3().crossVectors(f, p); m1.makeBasis(f, p, c);
    const hq = q3.setFromRotationMatrix(m1).multiply(q2).multiply(a.rh).clone();
    // spread wrist roll into the forearm so the sleeve does not candy-wrap
    const ax = new THREE.Vector3().subVectors(W, el).normalize();
    const rel = hq.clone().multiply(a.rh.clone().invert()).multiply(fq.clone().multiply(a.rf.clone().invert()).invert());
    const tw = 2 * Math.atan2(rel.x * ax.x + rel.y * ax.y + rel.z * ax.z, rel.w); const tww = Math.atan2(Math.sin(tw), Math.cos(tw));
    fq.premultiply(q1.setFromAxisAngle(ax, tww * 0.5)); a.fo.quaternion.copy(uq).invert().multiply(fq); a.ha.quaternion.copy(fq).invert().multiply(hq);
    a.fing.forEach((g, i) => { const isIdx = i >= 3 && i < 6; g.b.quaternion.copy(g.q).multiply(q1.setFromAxisAngle(g.ax, g.k * (isIdx && trig ? curl * trig : curl) * (i < 3 ? thumb : 1))); });
  }
  update(dt: number, p: Player, mx: number, my: number) {
    const G = GUNS[this.id], def = effectiveGun(this.id, p.g.loadout); const a = p.ads, sp = Math.hypot(p.vel.x, p.vel.z), run = p.sprinting ? smooth(3.4, 5, sp) : 0; const steps = Math.max(1, Math.ceil(dt / 0.0167)), h = dt / steps;
    for (let i = 0; i < steps; i++) { this.kickV += (-this.kick * 260 - this.kickV * 22) * h; this.kick += this.kickV * h; this.riseV += (-this.rise * 190 - this.riseV * 19) * h; this.rise += this.riseV * h; } this.roll = damp(this.roll, 0, 9, dt); this.look.x = damp(this.look.x, clamp(-mx * 2.2, -0.09, 0.09), 9, dt); this.look.y = damp(this.look.y, clamp(my * 2.2, -0.07, 0.07), 9, dt); this.draw = damp(this.draw, 0, 5, dt); this.bobA = damp(this.bobA, p.grounded ? clamp(sp / 4, 0, 1.3) : 0, 8, dt); this.bob += dt * (3.2 + sp * 1.55); this.tilt = damp(this.tilt, p.blocked, 9, dt);
    const t = p.g.time, br = 1 - p.breath * 0.85; const sw = (1 - a * 0.72) * (1 + p.fatigue * 1.6) * br; const bx = Math.sin(this.bob) * 0.011 * this.bobA * (1 - a * 0.82) * (1 + run * 1.6), by = -Math.abs(Math.cos(this.bob)) * 0.011 * this.bobA * (1 - a * 0.82) * (1 + run); const sx = (noise(t * 0.55, 1) - 0.5) * 0.013 * sw, sy = (noise(2, t * 0.6) - 0.5) * 0.013 * sw;
    const gm = GUNS[this.id]; const hip = t1.copy(gm.hip); const ex = gm.adsZ; const ads = t2.set(-G.sight.x, -G.sight.y, -ex); const e = a * a * (3 - 2 * a); const P = hip.lerp(ads, e).clone(); // fresh vector: solve() reuses t1/t2, so P must not alias them
    const rl = p.reloadT > 0 ? p.reloadK : 0; const rs = rl > 0 ? smooth(0, 0.12, rl) * (1 - smooth(0.86, 1, rl)) : 0; P.x += bx + sx + run * 0.03 - this.look.x * 0.3; P.y += by + sy - run * 0.055 - this.draw * 0.28 - this.tilt * 0.07 + this.look.y * 0.2 - rs * 0.03; P.z += this.kick + this.tilt * 0.12 + rs * 0.06; if (p.proneK > 0.5) P.y += 0.01;
    this.gun.position.copy(P);
    // Hip carry keeps the bore parallel to the view. Any real cant reads as "aiming at the ground", so
    // only a hair is left in; the natural perspective convergence does the rest. It blends out on ADS.
    const hk = 1 - e;
    this.gun.rotation.set(this.rise + run * -0.42 - this.draw * 0.8 + this.tilt * 0.75 + rs * 0.42 + this.look.y * 0.5 + sy * 0.7 * (1 - a * 0.7) - 0.02 * hk, run * 0.95 + this.look.x * 0.9 + sx * 0.7 * (1 - a * 0.7) + rs * 0.12 + 0.028 * hk, this.roll + run * 0.25 - rs * 0.42 + bx * 1.4 - p.lean * 0.06 - 0.02 * hk, 'YXZ'); this.gun.updateMatrix(); this.rocket.position.copy(this.gun.position); this.rocket.quaternion.copy(this.gun.quaternion); this.rocket.visible = this.id === 'rpg' && (p.mag > 0 || rl > 0.62);
    const gq = q2.copy(this.gun.quaternion).clone(); const tl = (v: THREE.Vector3) => v.applyQuaternion(gq).add(P); const dir = (x: number, y: number, z: number) => V(x, y, z).applyQuaternion(gq); this.muz.copy(G.muzzle); if (setupFor(this.id, p.g.loadout).suppressor) this.muz.z -= 0.15; this.muz.applyQuaternion(gq).add(P);
    // right hand on the pistol grip, index on the trigger
    // Firing hand: most weapons want the wrist 4.2 cm outboard of the grip anchor; the RPG's pistol grip
    // sits further out on its own, so it gets its own offset.
    const RX = this.id === 'rpg' ? 0.060 : 0.042;
    const gr = G.grip; const rw = tl(V(gr.x + RX, gr.y + 0.006, gr.z + 0.012));
    // palm on the left flank of the grip, fingers wrapping forward and around it
    this.solve(this.arms[1], rw, dir(-0.42, -0.26, -0.87), dir(-1, 0.10, 0.02), V(0.8, -0.9, 0.35), 1.05, p.firing > 0 ? 0.55 : 0.3);
    // left hand: handguard, or working the magazine during a reload
    const fo = G.fore, pst = this.id === 'pm', tube = this.id === 'rpg';
    // support hand comes up under the handguard: palm up, fingers reaching across to the far side
    let F = dir(0.94, -0.05, -0.22), Pn = dir(0.10, 0.99, 0.04); if (tube) { F = dir(0.12, -0.24, -1); Pn = dir(1, 0.05, 0.02); } else if (pst) { F = dir(0.3, -0.3, -0.9); Pn = dir(0.9, 0.3, 0.1); }
    // The palm has to sit on the forend, not the wrist. The hand reaches 0.15 m from the wrist bone, so a
    // wrist parked on the handguard threw the whole hand through its far side. Aim the palm first, then
    // back the wrist off by half a hand along the fingers and by the palm's thickness along its normal.
    const contact = tube ? V(fo.x - 0.02, fo.y + 0.005, fo.z + 0.02) : pst ? V(fo.x - 0.03, fo.y - 0.008, fo.z - 0.008) : V(fo.x - 0.024, fo.y - 0.014, fo.z + 0.012);
    const lw = tl(contact); if (!tube && !pst) lw.addScaledVector(F, -0.062).addScaledVector(Pn, -0.017);
    let cl = 1.16; if (rl > 0) { const mg = tl(this.id === 'rpg' ? V(-0.02, -0.03, -0.62) : pst ? V(-0.02, -0.1, 0.02) : V(-0.03, -0.17, -0.02)), away = V(-0.22, -0.52, -0.16), bolt = tl(this.id === 'rpg' ? V(-0.02, -0.05, -0.5) : pst ? V(0.03, 0.035, 0.03) : V(0.045, 0.04, 0.07)); const k = rl; const seg = (a0: number, b0: number) => smooth(a0, b0, k); const w = lw.clone(); lw.lerp(mg, seg(0.06, 0.18)); lw.lerp(away, seg(0.24, 0.36)); lw.lerp(mg, seg(0.44, 0.56)); if (this.id !== 'rpg') { lw.lerp(bolt, seg(0.68, 0.76)); if (k > 0.76 && k < 0.84) lw.z += Math.sin((k - 0.76) / 0.08 * Math.PI) * 0.05; } lw.lerp(w, seg(0.87, 0.98)); cl = 0.62; }
    this.solve(this.arms[0], lw, F, Pn, V(-0.55, -1, 0.2), cl, 0, -0.45); void def; void X; void Y;
  }
  fire(k: number, ads: number) { this.kickV += 1.15 * k * (1 - ads * 0.35); this.riseV += 0.95 * k * (1 - ads * 0.72); this.roll += gauss() * 0.014 * k; }
}

export interface Slot { id: GunId; mag: number; spare: number }
export class Player implements Target {
  kind = 'me' as const; f = 0 as const; alive = true; pos = V(); vel = V(); yaw = 0; pitch = 0; hp = 100; bleed = 0; stance: 0 | 1 | 2 = 0; crouchK = 0; proneK = 0; ads = 0; lean = 0; grounded = true; vy = 0; sprinting = false; winded = false; stamina = 1; fatigue = 0; breath = 0; supp = 0; slots: Slot[] = []; cur = 0; nades = 4; smokes = 2; kits = 3; mag = 30; reloadT = 0; reloadK = 0; private reloadDur = 1; firing = 0; private cd = 0; semi = false; private trig = false; blocked = 0; vm!: ViewModel; veh: Vehicle | null = null; healT = 0; private swap = 0; private swapTo = -1; private stepD = 0; private recP = 0; private recY = 0; private recRet = 0; hurtT = 0; dirs: { a: number; t: number }[] = []; shots = 0; hits = 0; kills = 0; private lastHit = -99; private exposed = 0; private noiseT = 0; ew = 0; ewOn = false; private bang = 0; private nadeT = 0; third = 9; gunner = false; stationary = 0; heart = 0;
  constructor(public g: Game) {}
  init() { this.vm = new ViewModel(this.g.w.cam, this.g); this.reset(); }
  reset() { this.hp = 100; this.bleed = 0; this.alive = true; this.stance = 0; this.vel.set(0, 0, 0); this.vy = 0; this.supp = 0; this.slots = []; this.cur = 0; this.applyLoadout(true); this.nades = 4; this.smokes = 2; this.kits = 3; this.reloadT = 0; this.healT = 0; this.stamina = 1; this.winded = false; this.ads = 0; this.veh = null; this.shots = this.hits = this.kills = 0; this.dirs = []; this.ew = 1; this.ewOn = false; this.vm.root.visible = true; this.swapTo = -1; }
  applyLoadout(reset = false) { const old = this.slots[this.cur]?.id, previous = new Map(this.slots.map(s => [s.id, s])); this.slots = this.g.loadout.slots.map(id => { const d = effectiveGun(id, this.g.loadout), p = reset ? undefined : previous.get(id); return { id, mag: p ? Math.min(p.mag, d.mag) : d.mag, spare: p?.spare ?? d.spare }; }); this.cur = reset ? 0 : Math.max(0, this.slots.findIndex(s => s.id === old)); this.mag = this.slots[this.cur].mag; this.reloadT = this.reloadK = 0; this.swapTo = -1; this.vm.set(this.slots[this.cur].id); }
  get gun() { return effectiveGun(this.slots[this.cur].id, this.g.loadout); }
  place(x: number, z: number, yaw: number, y?: number) { this.pos.set(x, y ?? 500, z); this.pos.y = y ?? this.g.w.phys.floor(x, z, 500, 0); this.yaw = yaw; this.pitch = 0; this.vy = 0; }
  chest(o: THREE.Vector3) { return o.set(this.pos.x, this.pos.y + this.eyeH() - 0.32, this.pos.z); }
  eyeH() { return lerp(lerp(1.66, 1.12, this.crouchK), 0.36, this.proneK); }
  /** How easily the enemy's eye finds you: stance, movement, and how much light there is to see you by. */
  visibility() {
    const g = this.g; let v = 1;
    if (this.crouchK > 0.5) v *= 0.8; if (this.proneK > 0.5) v *= g.w.land.ctrlAt(this.pos.x, this.pos.z, 1) < 90 ? 0.38 : 0.55; if (this.stationary > 2) v *= 0.85;
    if (this.veh) return 1.5;
    // Muzzle flash and tracer need no ambient light at all: a gun going off in the dark is a beacon.
    if (this.firing > 0) return Math.max(v, 1.7); else if (this.noiseT > 1.9) return Math.max(v, 1.25);
    // No lamp, no NV: in the dark (or in fog) you are a shape at best.
    return v * lerp(0.25, 1, g.sightK);
  }
  /** Fresh contacts miss more, so the first burst is a warning rather than a verdict. */
  hitGrace(d: number) { return 1 + 2.4 * Math.exp(-this.exposed * 0.55) + (d > 90 ? 0.4 : 0); }
  suppress(k: number) { this.supp = Math.min(1, this.supp + k); }

  hurt(d: number, from: THREE.Vector3 | null, by: Target | null, why: string) {
    const g = this.g; if (!this.alive || g.god) return; this.hp -= d; g.stats.taken += Math.max(0, d); this.hurtT = 1; this.supp = Math.min(1, this.supp + 0.35); if (d > 14 && why !== 'fall') this.bleed = Math.min(3, this.bleed + d * 0.022); if (from) this.dirs.push({ a: Math.atan2(-(from.x - this.pos.x), -(from.z - this.pos.z)), t: 1.4 }); g.shake(0.25 + d * 0.006); g.audio.play('imp0', { gain: 0.8, rate: 0.8 }); if (d > 8) g.audio.play('pain' + (1 + Math.floor(rand(2))), { gain: 0.5 }); if (g.piloting) g.msg('YOU ARE UNDER FIRE. PRESS F TO DROP THE GOGGLES', 'warn'); if (this.hp <= 0) { this.hp = 0; this.alive = false; g.playerDied(by, why); }
  }
  update(dt: number) {
    // once the body is a corpse the sim must stop touching it: bleeding on after death used to call
    // playerDied again every frame, spawning a fresh ragdoll each time.
    if (!this.alive) return;
    const g = this.g, I = g.input, P = g.w.phys;  this.supp = Math.max(0, this.supp - dt * 0.3); this.hurtT = Math.max(0, this.hurtT - dt * 0.8); for (const d of this.dirs) d.t -= dt; this.dirs = this.dirs.filter(d => d.t > 0); this.cd -= dt; this.firing = Math.max(0, this.firing - dt); this.noiseT -= dt; this.nadeT -= dt; if (this.supp > 0.05 || g.time - this.lastHit < 4) this.exposed += dt; else this.exposed = Math.max(0, this.exposed - dt * 0.4);
    if (this.bleed > 0) { this.hp -= this.bleed * dt * 0.8; this.bleed = Math.max(0, this.bleed - dt * 0.02); if (this.hp <= 0 && !g.god) { this.hp = 0; this.alive = false; g.playerDied(null, 'bled out'); return; } if (g.god) this.hp = 100; } else if (this.hp < 100 && g.time - this.lastHit > 8) this.hp = Math.min(this.hp < 45 ? 45 : 100, this.hp + dt * 1.6); if (this.hurtT > 0.9) this.lastHit = g.time;
    if (this.ewOn) { if (!g.infinite) this.ew -= dt / 25; if (this.ew <= 0) { this.ewOn = false; this.ew = 0; g.msg('EW battery depleted', 'warn'); } } else this.ew = Math.min(1, this.ew + dt / 60);
    const pilot = !!g.piloting; if (this.healT > 0) { this.healT -= dt; if (this.healT <= 0) { this.bleed = 0; this.hp = Math.min(100, this.hp + 45); if (!g.infinite) this.kits--; g.msg('Bandaged'); } }
    if (this.veh) { this.drive(dt); return; }
    const c = !pilot, mx = c ? I.mx : 0, my = c ? I.my : 0; const svd = this.gun.scope, zoomed = this.ads > 0.85 && svd; const sens = 0.0021 * g.sens * lerp(1, zoomed ? 0.24 : 0.62, this.ads); this.yaw -= mx * sens; this.pitch = clamp(this.pitch - my * sens, -1.52, 1.52);
    // recoil: the muzzle climbs and only part of it is recovered for you
    if (this.recP > 0) { const k = Math.min(this.recP, dt * (0.35 + this.recP * 16)); this.pitch = Math.min(1.5, this.pitch + k); this.recP -= k; this.recRet += k * 0.55; } else if (this.recRet > 0 && this.firing <= 0) { const k = Math.min(this.recRet, dt * (0.02 + this.recRet * 6)); this.pitch -= k; this.recRet -= k; } const ry = this.recY * Math.min(1, dt * 14); this.yaw += ry; this.recY -= ry;
    if (c) { if (I.hit('KeyC') || I.hit('ControlLeft')) this.stance = this.stance === 1 ? 0 : 1; if (I.hit('KeyZ')) this.stance = this.stance === 2 ? 0 : 2; }
    const roof = P.ceiling(this.pos.x, this.pos.z, this.pos.y + 0.9); if (this.stance === 0 && roof < this.pos.y + 1.72) this.crouchK = damp(this.crouchK, 1, 9, dt); else this.crouchK = damp(this.crouchK, this.stance === 1 || pilot ? 1 : 0, 9, dt); this.proneK = damp(this.proneK, this.stance === 2 ? 1 : 0, 5.5, dt);
    const fw = c ? (I.down('KeyW') ? 1 : 0) - (I.down('KeyS') ? 1 : 0) : 0, sd = c ? (I.down('KeyD') ? 1 : 0) - (I.down('KeyA') ? 1 : 0) : 0; const wantRun = c && I.down('ShiftLeft') && fw > 0 && this.stance === 0 && this.ads < 0.3 && this.reloadT <= 0 && this.healT <= 0; // Refuse a new sprint until stamina has recovered: at the bare 0.03 threshold holding shift
    // flickers sprint/walk every few frames as the tank refills past the cut-off.
    if (this.winded && this.stamina > 0.35) this.winded = false;
    this.sprinting = wantRun && !this.winded && this.stamina > 0.03; const slope = P.land.inTrench(this.pos.x, this.pos.z) ? 0.9 : 1; let S = this.proneK > 0.5 ? 0.75 : this.crouchK > 0.5 ? 1.9 : this.sprinting ? 6.1 : 3.5; S *= lerp(1, 0.58, this.ads) * slope * (this.healT > 0 ? 0.5 : 1) / (0.86 + this.gun.weight * 0.14) * (this.hp < 30 ? 0.8 : 1); if (this.pos.y < WATER - 0.35) S *= 0.5; if (fw < 0) S *= 0.72; if (g.infinite) this.stamina = 1; else { this.stamina = clamp(this.stamina + (this.sprinting ? -dt / 17 : dt / 9), 0, 1); if (this.sprinting && this.stamina <= 0.03) { this.winded = true; this.sprinting = false; } }; this.fatigue = damp(this.fatigue, 1 - this.stamina, 2, dt);
    const l = Math.hypot(fw, sd) || 1, sy = Math.sin(this.yaw), cy = Math.cos(this.yaw); const wx = (-sy * fw + cy * sd) / l * S, wz = (-cy * fw - sy * sd) / l * S; const k = this.grounded ? 11 : 1.2; this.vel.x = damp(this.vel.x, fw || sd ? wx : 0, k, dt); this.vel.z = damp(this.vel.z, fw || sd ? wz : 0, k, dt); if (c && I.hit('Space') && this.grounded) { if (this.stance > 0) this.stance = 0; else if (this.stamina > 0.12) { this.vy = 4.1; this.grounded = false; this.stamina -= 0.08; } }
    const ox = this.pos.x, oz = this.pos.z; const n = Math.max(1, Math.ceil(Math.hypot(this.vel.x, this.vel.z) * dt / 0.2)); const hgt = lerp(lerp(1.78, 1.25, this.crouchK), 0.55, this.proneK); for (let i = 0; i < n; i++) { this.pos.x += this.vel.x * dt / n; this.pos.z += this.vel.z * dt / n; P.slide(this.pos, 0.3, hgt, 0.48); for (const v of g.vehicles) v.push(this.pos, 0.35); } const mv = Math.hypot(this.pos.x - ox, this.pos.z - oz); this.stationary = mv < 0.004 ? this.stationary + dt : 0;
    const f = P.floor(this.pos.x, this.pos.z, this.pos.y, 0.5, 0.22); if (this.vy > 0 || this.pos.y > f + 0.3) { this.vy -= 9.81 * dt; if (this.vy > 0 && P.ceiling(this.pos.x, this.pos.z, this.pos.y + 1.2) < this.pos.y + 1.85) this.vy = 0; this.pos.y += this.vy * dt; this.grounded = false; if (this.pos.y <= f) { if (this.vy < -7.5) this.hurt((-this.vy - 7) * 11, null, null, 'fall'); if (this.vy < -3) { g.audio.step(g.stepSurf(this.pos), undefined, 0.6); this.vm.riseV -= 1.2; } this.pos.y = f; this.vy = 0; this.grounded = true; } } else { this.pos.y = damp(this.pos.y, f, 18, dt); this.vy = 0; this.grounded = true; }
    this.stepD += mv; if (this.grounded && this.stepD > (this.sprinting ? 1.5 : this.crouchK > 0.5 ? 0.85 : 0.98)) { this.stepD = 0; g.audio.step(g.stepSurf(this.pos), undefined, this.proneK > 0.5 ? 0.14 : this.crouchK > 0.5 ? 0.16 : this.sprinting ? 0.5 : 0.3); if (this.sprinting) g.noise(this.pos, 22, 0, this); }
    this.lean = damp(this.lean, c ? (I.down('KeyE') ? 1 : 0) - (I.down('KeyQ') ? 1 : 0) : 0, 9, dt); if (c) this.weapons(dt); const adsW = c && I.rmb && this.reloadT <= 0 && !this.sprinting && this.swapTo < 0 && this.healT <= 0 && this.blocked < 0.4 ? 1 : 0; this.ads = damp(this.ads, adsW, (svd ? 8 : 12) / this.gun.weight ** 0.5, dt); this.breath = damp(this.breath, adsW && I.down('ShiftLeft') && this.stamina > 0.06 ? 1 : 0, 6, dt); if (this.breath > 0.5 && !g.infinite) this.stamina -= dt / 7;
    this.camera(dt, mx * sens, my * sens);
  }
  private camera(dt: number, dx: number, dy: number) {
    const g = this.g, cam = g.w.cam; if (g.piloting) return; const eh = this.eyeH(); const lx = this.lean * 0.38; const cy = Math.cos(this.yaw), sy = Math.sin(this.yaw); let ox = lx * cy, oz = -lx * sy; if (this.lean) { const h = g.w.phys.ray(this.pos.x, this.pos.y + eh, this.pos.z, Math.sign(lx) * cy, 0, -Math.sign(lx) * sy, Math.abs(lx) + 0.25, false); if (h) { const k = Math.max(0, h.t - 0.25) / Math.abs(lx || 1); ox *= k; oz *= k; } }
    const sp = Math.hypot(this.vel.x, this.vel.z), b = this.vm.bob, ba = clamp(sp / 5, 0, 1) * (this.grounded ? 1 : 0) * (1 - this.ads * 0.7) * g.bobK; cam.position.set(this.pos.x + ox + Math.sin(b) * 0.018 * ba * cy, this.pos.y + eh - Math.abs(this.lean) * 0.05 + Math.abs(Math.cos(b)) * -0.032 * ba, this.pos.z + oz - Math.sin(b) * 0.018 * ba * sy); const s = g.shakeV; const st = this.supp * 0.006 + this.fatigue * 0.0025 * (1 - this.breath * 0.8); const zs = this.ads > 0.85 && this.gun.id === 'svd' ? 0.0042 * (1 - this.breath * 0.88) * (this.proneK > 0.5 ? 0.35 : this.crouchK > 0.5 ? 0.6 : 1) * (this.gun.zoom >= 8 ? 0.55 : 1) : 0; const t = g.time; cam.rotation.set(this.pitch + (noise(t * 13, 3) - 0.5) * s * 0.16 + (noise(t * 1.1, 8) - 0.5) * (st + zs) * 2, this.yaw + (noise(4, t * 13) - 0.5) * s * 0.16 + (noise(9, t * 0.9) - 0.5) * (st + zs) * 2, -this.lean * 0.13 + (noise(t * 11, 6) - 0.5) * s * 0.12 + Math.sin(b) * 0.004 * ba, 'YXZ');
    // weapon retraction near walls
    const d = t1.set(0, 0, -1).applyQuaternion(cam.quaternion); const L = this.gun.id === 'pkm' || this.gun.id === 'svd' || this.gun.id === 'mosin' ? 1.0 : 0.78; const h = g.w.phys.ray(cam.position.x, cam.position.y, cam.position.z, d.x, d.y, d.z, L); this.blocked = h && this.proneK < 0.5 ? clamp((L - h.t) / 0.45, 0, 1) : 0; const sc = this.ads > 0.85 && this.gun.scope; const fov = g.fov; const z = lerp(1, this.gun.zoom, smooth(0.3, 1, this.ads)); const tf = sc ? 2 * Math.atan(Math.tan(fov * Math.PI / 360) / this.gun.zoom) * 180 / Math.PI : 2 * Math.atan(Math.tan(fov * Math.PI / 360) / (this.gun.scope ? 1.2 : z)) * 180 / Math.PI; const want = tf + (this.sprinting ? 4 : 0); cam.fov = sc ? want : damp(cam.fov, want, 14, dt); cam.updateProjectionMatrix(); this.vm.root.visible = !sc && this.alive; this.vm.update(dt, this, dx, dy);
  }
  scoped() { return this.alive && !this.veh && this.ads > 0.85 && this.gun.scope; }
  select(i: number) { if (i === this.cur || i < 0 || i >= this.slots.length || this.swapTo >= 0) return; this.slots[this.cur].mag = this.mag; this.reloadT = 0; this.reloadK = 0; this.swapTo = i; this.swap = 0.28; }
  startReload() { const s = this.slots[this.cur], d = this.gun; if (this.reloadT > 0 || this.mag >= d.mag + (d.auto && (d.id === 'ak' || d.id === 'ak74') ? 1 : 0) || (s.spare <= 0 && !this.g.infinite) || this.healT > 0) { if (s.spare <= 0 && this.mag === 0) this.g.msg('No ammunition. Search bodies or a supply crate', 'warn'); return; } this.reloadDur = d.reload * (this.mag > 0 ? 0.86 : 1); this.reloadT = this.reloadDur; this.bang = 0; }
  private weapons(dt: number) {
    const g = this.g, I = g.input, d = this.gun, s = this.slots[this.cur]; const N = this.slots.length; for (let i = 0; i < N; i++) if (I.hit('Digit' + (i + 1))) this.select(i); if (I.hit('KeyY')) this.select((this.cur + 1) % N); if (I.wheel && !this.scoped()) this.select((this.cur + (I.wheel > 0 ? 1 : N - 1)) % N);
    if (this.swapTo >= 0) { this.swap -= dt; this.vm.draw = Math.min(1, this.vm.draw + dt * 5); if (this.swap <= 0) { this.cur = this.swapTo; this.swapTo = -1; this.mag = this.slots[this.cur].mag; this.vm.set(this.slots[this.cur].id); g.audio.play('mag_in', { gain: 0.35, rate: 0.8 }); this.cd = 0.4; } return; }
    if (I.hit('KeyR')) this.startReload(); if (I.hit('KeyV') && d.auto) { this.semi = !this.semi; g.audio.play('click', { gain: 0.5 }); g.msg(this.semi ? 'Semi-automatic' : 'Automatic'); } if (I.hit('KeyH') && this.healT <= 0 && (this.kits > 0 || g.infinite) && (this.hp < 99 || this.bleed > 0)) { this.healT = 3; this.reloadT = 0; this.reloadK = 0; g.msg('Applying bandage…'); } if (I.hit('KeyJ') && (this.ew > 0.15 || this.ewOn)) { this.ewOn = !this.ewOn; g.audio.play('squelch', { bus: 'ui', gain: 0.5 }); g.msg(this.ewOn ? 'Trench EW jammer ON (60 m)' : 'EW jammer off'); }
    if ((I.hit('KeyG') || I.hit('KeyT')) && this.nadeT <= 0) { const sm = I.keysHit.has('KeyT'); if ((sm ? this.smokes : this.nades) > 0 || g.infinite) { this.nadeT = 1; if (!g.infinite) { if (sm) this.smokes--; else this.nades--; } const c = g.w.cam; const dir = V(0, 0.16, -1).applyQuaternion(c.quaternion).normalize(); g.projs.add(sm ? 'smoke' : 'frag', c.position.clone().addScaledVector(dir, 0.5), dir.multiplyScalar(this.proneK > 0.5 ? 11 : 17).add(t2.set(this.vel.x, 0, this.vel.z)), 0, this, sm ? 2 : 3.6); g.audio.play('click', { gain: 0.7, rate: 1.4 }); this.vm.draw = 0.6; } }
    if (this.reloadT > 0) { this.reloadT -= dt; this.reloadK = 1 - this.reloadT / this.reloadDur; const k = this.reloadK; if (this.bang === 0 && k > 0.16) { g.audio.play('mag_out', { gain: 0.65 }); this.bang = 1; } if (this.bang === 1 && k > 0.54) { g.audio.play('mag_in', { gain: 0.8 }); this.bang = 2; } if (this.bang === 2 && k > 0.78) { g.audio.play('bolt', { gain: 0.75 }); this.bang = 3; } if (this.reloadT <= 0) { this.reloadT = 0; this.reloadK = 0; const chamber = this.mag > 0 && d.id !== 'rpg' && d.id !== 'pkm' ? 1 : 0; if (!g.infinite) s.spare--; this.mag = d.mag + chamber; } return; }
    const down = I.lmb && !this.sprinting && this.healT <= 0 && this.blocked < 0.75; const press = down && !this.trig; this.trig = I.lmb; if (!(down && (d.auto && !this.semi ? true : press)) || this.cd > 0) return; if (this.mag <= 0) { if (press) { g.audio.play('click', { gain: 0.7 }); this.startReload(); } return; }
    this.cd = 60 / d.rpm; this.firing = 0.09; this.mag--; if (g.infinite && g.bottomless) this.mag = Math.max(this.mag, d.mag - 1); this.shots++; this.noiseT = 2.5; const cam = g.w.cam; cam.updateMatrixWorld(); const m = this.vm.muz.clone().applyMatrix4(cam.matrixWorld); const dir = V(0, 0, -1); if (this.ads < 0.7) dir.applyQuaternion(this.vm.gun.quaternion).lerp(V(0, 0, -1), 0.55).normalize(); dir.applyQuaternion(cam.quaternion); const moa = d.spread * 0.00029 * 1.6 + (1 - this.ads) * 0.013 * (1 - this.crouchK * 0.3) * (1 - this.proneK * 0.4) + Math.hypot(this.vel.x, this.vel.z) * 0.0022 + this.supp * 0.004; dir.x += gauss() * moa; dir.y += gauss() * moa; dir.z += gauss() * moa; dir.normalize();
    if (d.id === 'rpg') { g.projs.add('rocket', m, dir.clone().multiplyScalar(d.v0), 0, this, 5); g.audio.play('launch', { gain: 1.1, wet: 0.5 }); g.w.fx.muzzle(m, dir, 1.6, true); g.backblast(cam.position.clone().addScaledVector(dir, -1), dir); g.shake(0.5); }
    else { const o = this.ads > 0.5 ? cam.position.clone().addScaledVector(dir, 0.35) : m; const z = this.ads > 0.5 ? 0.0011 * (d.scope ? 1.35 : d.id === 'pkm' ? 0.8 : d.id === 'mosin' ? 0.9 : 1) : 0; dir.y += z; dir.normalize(); g.bul.fire(o, dir, d.v0 * rand(0.992, 1.008), d.k, d.dmg, 0, this, d.tracer > 0 && this.mag % d.tracer === 0); if (setupFor(d.id, g.loadout).suppressor) g.audio.play('pistol', { gain: 0.40, rate: 0.72, wet: 0.18 }); else g.audio.gun(d.snd, m, true); g.w.fx.muzzle(m, dir, d.id === 'pkm' ? 1.15 : 0.9, true); const e = GUNS[d.id].eject.clone().applyQuaternion(this.vm.gun.quaternion).add(this.vm.gun.position).applyMatrix4(cam.matrixWorld); g.w.fx.shell(e, V(rand(2, 3.4) * (d.id === 'pkm' ? -1 : 1), rand(1.2, 2.2), rand(-0.6, 0.4)).applyQuaternion(cam.quaternion).add(this.vel)); }
    const st = (1 - this.crouchK * 0.22) * (1 - this.proneK * 0.5) * (this.lean ? 0.95 : 1); this.recP += d.kick * 0.0105 * st * rand(0.8, 1.2) * (1 - this.ads * 0.15); this.recY += gauss() * d.kickX * 0.011 * st + 0.0008; this.vm.fire(d.kick * 0.8 + 0.3, this.ads); g.shakeV = Math.min(0.5, g.shakeV + 0.03 * d.kick); g.noise(m, setupFor(d.id, g.loadout).suppressor ? 75 : 260, 0, this);
  }
  enterVehicle(v: Vehicle) { if (!v.alive || (v.driver === 'ai' && !(v.f === 0 && v.crew.length > 0))) return; this.veh = v; v.driver = 'player'; this.vm.root.visible = false; this.ads = 0; this.gunner = false; this.yaw = v.yaw; this.pitch = -0.12; this.g.audio.play('bolt', { gain: 0.6, rate: 0.6 }); }
  exitVehicle() { const v = this.veh; if (!v) return; this.veh = null; if (v.driver === 'player') v.driver = v.crew.length ? 'ai' : null; v.thr = 0; v.steer = 0; const s = v.model.size.x + 0.8; this.pos.set(v.pos.x - Math.cos(v.yaw) * s, v.pos.y + 0.5, v.pos.z + Math.sin(v.yaw) * s); this.g.w.phys.slide(this.pos, 0.35, 1.7, 0.5); this.pos.y = this.g.w.phys.floor(this.pos.x, this.pos.z, this.pos.y + 1, 0.8); this.vm.root.visible = true; this.vel.set(0, 0, 0); this.yaw = v.yaw; }
  private drive(dt: number) {
    const g = this.g, I = g.input, v = this.veh!, cam = g.w.cam; if (g.piloting) { v.thr = 0; return; } v.thr = (I.down('KeyW') ? 1 : 0) - (I.down('KeyS') ? 1 : 0); v.steer = (I.down('KeyA') ? 1 : 0) - (I.down('KeyD') ? 1 : 0); if (I.down('Space') && !v.model.tracked) v.speed *= 1 - 2.5 * dt; const armed = !!v.model.gun; if (I.hit('KeyV')) this.third = this.third > 5 ? 0 : 9; const gun = armed && I.rmb; const sn = 0.0021 * g.sens * (gun ? 0.22 : 1); this.yaw -= I.mx * sn; this.pitch = clamp(this.pitch - I.my * sn, -1.1, 0.6); this.pos.copy(v.pos).y += 0.4; const dir = V(0, 0, -1).applyEuler(new THREE.Euler(this.pitch, this.yaw, 0, 'YXZ')); this.gunner = gun;
    if (armed) { const eye = cam.position; const h = g.w.phys.ray(eye.x, eye.y, eye.z, dir.x, dir.y, dir.z, 900, true, false); const p = V(), d = V(); v.bore(p, d); const tp = h ? V(h.x, h.y, h.z) : eye.clone().addScaledVector(dir, 900); const D = tp.distanceTo(p); if (v.type === 'tank') tp.y += 4.9 * (D / 780) ** 2; v.aimAt(tp.sub(p).normalize(), dt); if (I.lmb) v.fireMain(); if (I.down('Space')) v.fireCoax(dt); g.boreHit = (() => { const r = g.w.phys.ray(p.x, p.y, p.z, d.x, d.y, d.z, 1200, true, false); return r ? V(r.x, r.y, r.z) : p.clone().addScaledVector(d, 1200); })(); } else g.boreHit = null;
    let fov = g.fov; if (gun) { const p = V(), d = V(); v.bore(p, d); cam.position.copy(p).addScaledVector(d, -v.model.muzzle + 0.9).add(V(0, 0.55, 0)); cam.rotation.set(this.pitch, this.yaw, 0, 'YXZ'); fov = 12; } else if (this.third > 5) { const R = v.type === 'tank' ? 10.5 : v.type === 'uaz' ? 6.5 : 9.5; const c = V(v.pos.x, v.pos.y + (v.type === 'uaz' ? 1.9 : 3.0), v.pos.z); const b = dir.clone().negate(); const h = g.w.phys.ray(c.x, c.y, c.z, b.x, b.y, b.z, R); const r = h ? Math.max(1.5, h.t - 0.4) : R; cam.position.copy(c).addScaledVector(b, r); const gy = g.w.land.h(cam.position.x, cam.position.z) + 0.4; if (cam.position.y < gy) cam.position.y = gy; cam.rotation.set(this.pitch, this.yaw, 0, 'YXZ'); } else { const o = v.type === 'uaz' ? V(-0.38, 1.52, 0.05) : v.type === 'humvee' ? V(-0.42, 1.6, -0.5) : V(-0.4, v.type === 'truck' ? 2.1 : 2.75, v.type === 'truck' ? -1.3 : -0.2); cam.position.copy(o.applyQuaternion(v.root.quaternion)).add(v.root.position); cam.rotation.set(this.pitch, this.yaw, 0, 'YXZ'); }
    const s = g.shakeV + Math.min(0.12, Math.abs(v.speed) * 0.007); cam.rotation.x += (noise(g.time * 12, 3) - 0.5) * s * 0.1; cam.rotation.z += (noise(g.time * 9, 6) - 0.5) * s * 0.1; cam.fov = damp(cam.fov, fov, 12, dt); cam.updateProjectionMatrix();
  }
}
