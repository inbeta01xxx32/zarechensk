import * as THREE from 'three';
import type { Game } from './game';
import { clamp, rand, V } from './util';

export type MissileKind = 'icbm' | 'cruise';
const UP = V(0, 1, 0), A = V(), B = V();
const MAT = new Map<string, THREE.MeshStandardMaterial>();

/**
 * One visible munition falling on a coordinate the operator picked on the map. Two flight profiles:
 *
 * - `icbm`   a re-entry vehicle: dropped from high altitude almost straight down, glowing, arriving in
 *            a few seconds. Nothing to aim — it falls where it was aimed.
 * - `cruise` a low-flying cruise missile: launched from off-map, crosses the ground at ~230 m/s,
 *            terrain-hugging, then dives onto the point. It can be shot down on the way in.
 *
 * Both are real objects in the world: they are drawn, trailed, heard, collide with what is in the way,
 * and detonate through `Game.explode` on the ground.
 */
export class Missile {
  pos: THREE.Vector3; vel = V(); alive = true; age = 0; eta = 99;
  /** Manual missiles keep their last heading when the operator returns to the soldier. */
  manual = false; yaw = 0; pitch = 0; throttle = 1;
  readonly kind: MissileKind; readonly target: THREE.Vector3;
  private root: THREE.Group; private glow: THREE.Mesh; private trailT = 0; private warnT = 0;
  private readonly detonate: number; private readonly speedRate: number;

  constructor(public g: Game, kind: MissileKind, target: THREE.Vector3, from: THREE.Vector3, speed: number, size: number, public ghost = false) {
    this.kind = kind; this.target = target.clone(); this.detonate = size;
    this.pos = from.clone();
    this.vel.copy(this.target).sub(this.pos).normalize().multiplyScalar(speed);
    const len = kind === 'icbm' ? 2.4 : 4.2, r = kind === 'icbm' ? 0.26 : 0.34;
    this.root = new THREE.Group();
    let mt = MAT.get(kind);
    if (!mt) { mt = new THREE.MeshStandardMaterial({ color: kind === 'icbm' ? 0x2b2f33 : 0x4a4f45, roughness: 0.55, metalness: 0.45 }); MAT.set(kind, mt); }
    const body = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.82, r, len, 10), mt); body.castShadow = true; this.root.add(body);
    const nose = new THREE.Mesh(new THREE.ConeGeometry(r, len * 0.42, 10), mt); nose.position.y = len * 0.62; this.root.add(nose);
    if (kind === 'cruise') {
      const wing = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.07, 0.5), mt); wing.position.set(0, -len * 0.06, 0); this.root.add(wing);
      const fin = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.9, 0.5), mt); fin.position.set(0, -len * 0.42, 0); this.root.add(fin);
    }
    // exhaust / re-entry glow, additive so it reads from any distance
    this.glow = new THREE.Mesh(new THREE.SphereGeometry(kind === 'icbm' ? 0.85 : 0.6, 8, 6),
      new THREE.MeshBasicMaterial({ color: kind === 'icbm' ? 0xffd6a0 : 0xffb066, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.glow.position.y = kind === 'icbm' ? len * 0.5 : -len * 0.55; this.root.add(this.glow);
    g.w.scene.add(this.root);
    this.speedRate = speed;
  }

  enableManual() {
    this.manual = true; const d = this.vel.clone().normalize();
    this.yaw = Math.atan2(-d.x, -d.z); this.pitch = Math.asin(clamp(d.y, -1, 1)); this.throttle = 1;
  }
  /** Mouse steers the nose, W/S changes motor throttle and Space/Ctrl trims climb/dive. */
  control(dt: number, mx: number, my: number, throttle: number, vertical: number, sens: number) {
    if (!this.manual) return;
    this.yaw -= mx * 0.0021 * sens; this.pitch = clamp(this.pitch - my * 0.0021 * sens + vertical * dt * 0.42, -1.25, 1.25);
    this.throttle = clamp(this.throttle + throttle * dt * 0.35, 0.45, 1.65);
  }
  camera(cam: THREE.PerspectiveCamera) {
    const f = V(0, 0, -1).applyEuler(new THREE.Euler(this.pitch, this.yaw, 0, 'YXZ'));
    cam.position.copy(this.pos).addScaledVector(f, -7).add(V(0, 2.2, 0)); cam.lookAt(this.pos.clone().addScaledVector(f, 32));
    cam.fov = 70; cam.updateProjectionMatrix();
  }

  update(dt: number) {
    const g = this.g; this.age += dt;
    const toT = A.copy(this.target).sub(this.pos); const dist = toT.length();
    if (this.manual) {
      const f = V(0, 0, -1).applyEuler(new THREE.Euler(this.pitch, this.yaw, 0, 'YXZ'));
      const want = f.multiplyScalar(this.speedRate * this.throttle); this.vel.lerp(want, clamp(dt * 2.2, 0, 1)); this.exhaust(dt, this.pos.y - g.w.land.h(this.pos.x, this.pos.z));
    } else if (this.kind === 'icbm') {
      // ballistic: velocity carries it in, gravity and terminal steering finish the job on the coordinate
      this.vel.y -= 9.81 * dt * 0.9;
      const want = B.copy(this.target).sub(this.pos).normalize().multiplyScalar(this.speedRate);
      this.vel.lerp(want, clamp(dt * 1.5, 0, 1));
    } else {
      const want = toT.clone().normalize().multiplyScalar(this.speedRate);
      const cruiseAlt = this.target.y + (dist > 420 ? 110 : 26) * clamp(dist / 420, 0.15, 1);
      want.y = clamp((cruiseAlt - this.pos.y) * 0.55, -34, 26) + (dist < 240 ? -36 : 0);
      this.vel.lerp(want, clamp(dt * 2.4, 0, 1));
      this.exhaust(dt, this.pos.y - g.w.land.h(this.pos.x, this.pos.z));
    }
    const step = this.vel.length() * dt;
    if (step > 0.2) {
      // anything in the way stops it: buildings, hulls, the ground
      const d = B.copy(this.vel).normalize();
      const e = g.hitBody(this.pos.x, this.pos.y, this.pos.z, d.x, d.y, d.z, step + 1.2, null, 0, 0.5);
      if (e && e.t < step + 1) { e.hit(420, A.copy(this.pos).addScaledVector(d, e.t), d, null); this.blow(A.copy(this.pos).addScaledVector(d, e.t)); return; }
      const h = g.w.phys.ray(this.pos.x, this.pos.y, this.pos.z, d.x, d.y, d.z, step + 0.8);
      if (h) { this.blow(V(h.x, h.y, h.z)); return; }
    }
    this.pos.addScaledVector(this.vel, dt);
    this.eta = dist / Math.max(1, this.vel.length());
    this.root.position.copy(this.pos);
    this.root.quaternion.setFromUnitVectors(UP, B.copy(this.vel).normalize());
    this.glow.scale.setScalar(0.85 + Math.sin(this.age * 40) * 0.12);
    if (this.kind === 'icbm') {
      // re-entry plasma: fire at the nose, soot behind
      this.trailT -= dt; if (this.trailT <= 0) {
        this.trailT = 0.02;
        g.w.fx.spawn(6, this.pos.x, this.pos.y + 1.4, this.pos.z, rand(-1, 1), rand(1, 4), rand(-1, 1), rand(0.4, 0.9), 1.6, 0.4, 7, 3.2, 0.8, 0.7, 0.4, 1.2, 1);
        g.w.fx.spawn(1, this.pos.x, this.pos.y + 2.4, this.pos.z, rand(-2, 2), rand(2, 6), rand(-2, 2), rand(1.4, 2.6), 1.4, 5.5, 0.34, 0.32, 0.3, 0.28, 0.2, 0.6);
      }
    }
    // the whistle, timed so it dies on impact
    this.warnT -= dt;
    if (this.warnT <= 0 && this.eta < 5.2) { this.warnT = 999; g.audio.play('synth_whistle', { pos: this.pos, gain: this.kind === 'icbm' ? 0.7 : 0.45, rate: this.kind === 'icbm' ? 1.02 : 0.95 }); }
    if (dist < 3.2 || this.pos.y < g.w.land.h(this.pos.x, this.pos.z) - 2) this.blow(this.pos.clone());
  }

  /** Cruise motor: soot behind the tail, thinning as it climbs away from the ground. */
  private exhaust(dt: number, agl: number) {
    const g = this.g; this.trailT -= dt; if (this.trailT > 0) return; this.trailT = 0.02;
    if (this.pos.distanceToSquared(g.w.cam.position) > 2600 * 2600) return;
    const b = agl > 30 ? 0.3 : 0.55;
    g.w.fx.spawn(0, this.pos.x, this.pos.y - 1.9, this.pos.z, rand(-0.4, 0.4), rand(0.2, 1.2), rand(-0.4, 0.4), rand(1.6, 3), 0.7, rand(4, 7), 0.42, 0.4, 0.38, b, 0.15, 0.9, 0, 0.5);
    g.w.fx.spawn(6, this.pos.x, this.pos.y - 1.7, this.pos.z, rand(-0.6, 0.6), rand(-0.4, 0.6), rand(-0.6, 0.6), rand(0.1, 0.2), 0.8, 0.2, 8, 3.6, 0.9, 0.75, 0, 1, 1);
  }

  /** Impact. The ground gets a real crater on top of the blast. */
  blow(p: THREE.Vector3) {
    if (!this.alive) return; this.alive = false;
    const g = this.g; g.missileEnded(this); this.g.w.scene.remove(this.root);
    // a ghost copy only flies: the host owns every crater and every casualty
    if (this.ghost) { this.dispose(); return; }
    const size = this.detonate, big = this.kind === 'icbm';
    g.w.land.addCrater(p.x, p.z, big ? 18 : 11, big ? 6.4 : 3.8); g.w.terrain.stamp(p.x, p.z, big ? 40 : 26); g.w.flora.dirty = true;
    g.explode(p.clone().setY(Math.max(p.y, g.w.land.h(p.x, p.z))), size, 0, this.g.player);
    for (let i = 0; i < (big ? 8 : 5); i++) { const a = rand(6.28), k = rand(4, big ? 26 : 16); g.addFire(V(p.x + Math.cos(a) * k, 0, p.z + Math.sin(a) * k), rand(25, 80), rand(1.2, 3)); }
    // The missile is removed from the active array on its next update. Dispose its per-instance
    // geometry now, otherwise the root and GPU buffers are stranded after that filter.
    this.dispose();
  }

  dispose() { this.alive = false; this.g.missileEnded(this); this.g.w.scene.remove(this.root); this.root.traverse(o => { const m = o as THREE.Mesh; m.geometry?.dispose(); }); }
}
