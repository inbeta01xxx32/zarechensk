import * as THREE from 'three';
import type { Game } from './game';
import { clamp, rand, V } from './util';

/**
 * A strategic bomber making a single bomb run.
 *
 * It is a real aircraft in the world, not a timer: four engines, contrails, a navigation light, an
 * audible drone that swells as it passes, and a bomb that is released on a computed lead so the weapon
 * — not the aircraft — lands on the coordinate the operator picked on the map. The bomb falls under
 * gravity with drag, whistles, and detonates with `Game.explode` on the ground; the `nuke` flag makes it
 * a nuclear gravity bomb, which then runs the same flash, dish and mushroom as a warhead release.
 *
 * `ghost` copies (clients) fly the same path and draw the same aircraft but never damage anything: the
 * host owns the blast and sends it as an event.
 */
export class Bomber {
  alive = true; pos: THREE.Vector3; vel = V(); age = 0; released = false;
  readonly target: THREE.Vector3; readonly nuke: boolean;
  private root: THREE.Group; private bomb: THREE.Mesh | null = null; private bombPos = V(); private bombVel = V();
  private contrailT = 0; private fallT = 0; private releaseY = 0; private tGround = 0;
  private releasePos = V(); private horizVel = V();
  private loop: { pos: THREE.Vector3; set(g: number, r: number): void; stop(): void } | null = null;
  private readonly speed: number; private readonly alt: number; private readonly lead: number; private readonly dir: THREE.Vector3;
  private phase: 'in' | 'out' = 'in';

  constructor(public g: Game, target: THREE.Vector3, from: THREE.Vector3, speed = 185, alt = 430, nuke = true, public ghost = false) {
    this.target = target.clone(); this.speed = speed; this.alt = alt; this.nuke = nuke;
    this.pos = from.clone(); this.pos.y = target.y + alt;
    this.dir = V(target.x - from.x, 0, target.z - from.z).normalize();
    // the weapon is released early enough that it lands where the operator asked
    const tFall = Math.sqrt(2 * alt / 9.81);
    this.lead = speed * tFall;
    this.root = new THREE.Group();
    const metal = new THREE.MeshStandardMaterial({ color: 0x4a4f45, roughness: 0.62, metalness: 0.4 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x24282a, roughness: 0.7, metalness: 0.3 });
    const fuse = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.5, 22, 12), metal); fuse.rotation.x = Math.PI / 2; this.root.add(fuse);
    const nose = new THREE.Mesh(new THREE.SphereGeometry(1.5, 12, 8), metal); nose.position.z = 11; nose.scale.z = 1.9; this.root.add(nose);
    const tail = new THREE.Mesh(new THREE.ConeGeometry(1.4, 6, 12), metal); tail.rotation.x = -Math.PI / 2; tail.position.z = -13; this.root.add(tail);
    const wing = new THREE.Mesh(new THREE.BoxGeometry(46, 0.55, 7.5), metal); wing.position.z = 1.5; this.root.add(wing);
    const sweep = new THREE.Mesh(new THREE.BoxGeometry(9, 0.5, 5), metal); sweep.position.set(0, 1.4, -11); this.root.add(sweep);
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.5, 6.5, 5), metal); fin.position.set(0, 3.2, -11.5); this.root.add(fin);
    for (const x of [-9, -5.5, 5.5, 9]) {
      const nac = new THREE.Mesh(new THREE.CylinderGeometry(1.05, 1.05, 6, 10), dark); nac.rotation.x = Math.PI / 2; nac.position.set(x, -0.85, 0.5); this.root.add(nac);
      const disc = new THREE.Mesh(new THREE.CircleGeometry(1.6, 10), new THREE.MeshBasicMaterial({ color: 0x9aa0a4, transparent: true, opacity: 0.22, depthWrite: false }));
      disc.position.set(x, -0.85, 3.6); this.root.add(disc);
    }
    this.root.position.copy(this.pos);
    this.root.traverse(o => { const m = o as THREE.Mesh; if (m.isMesh) m.castShadow = true; });
    g.w.scene.add(this.root);
    if (!ghost) {
      this.loop = g.audio.loop('engine', this.pos, 0.42, 60);
      g.radio('Bomber on final. Weapon release in fifteen seconds.');
    }
  }

  update(dt: number) {
    const g = this.g; this.age += dt;
    const toT = V(this.target.x - this.pos.x, 0, this.target.z - this.pos.z);
    const dist = toT.length();
    if (this.phase === 'in' && !this.released && dist <= this.lead + 4) this.release();
    // straight run through the target, then away; altitude bleeds off slowly as it goes
    this.pos.addScaledVector(this.dir, this.speed * dt);
    this.pos.y += (this.target.y + this.alt - this.pos.y) * clamp(dt * 0.6, 0, 1);
    this.root.position.copy(this.pos);
    this.root.rotation.set(Math.sin(this.age * 0.7) * 0.02, Math.atan2(this.dir.x, this.dir.z), Math.sin(this.age * 0.5) * 0.03);
    this.contrail(dt);
    if (this.loop) { this.loop.pos.copy(this.pos); const d = this.pos.distanceTo(g.w.cam.position); this.loop.set(clamp(0.55 - d / 4000, 0.08, 0.55), 0.85); }
    if (this.bomb) this.stepBomb(dt);
    // gone once it has run out of map: no lingering object, no looping audio
    const past = (this.pos.x - this.target.x) * this.dir.x + (this.pos.z - this.target.z) * this.dir.z;
    if (past > 3200) this.dispose();
  }

  private release() {
    this.released = true; this.phase = 'out';
    if (this.ghost) { this.bomb = new THREE.Mesh(new THREE.CapsuleGeometry(0.55, 2.6, 4, 8), new THREE.MeshStandardMaterial({ color: 0x4b4f42 })); this.g.w.scene.add(this.bomb); }
    else { this.bomb = new THREE.Mesh(new THREE.CapsuleGeometry(0.62, 3.1, 5, 9), new THREE.MeshStandardMaterial({ color: 0x53584a, metalness: 0.4, roughness: 0.6 })); this.g.w.scene.add(this.bomb); }
    this.bombPos.copy(this.pos);
    // solve the release so the weapon itself lands on the coordinate, then fall analytically: the
    // trajectory is closed-form, so the impact is exactly the aim point at any frame rate
    this.releasePos.copy(this.pos);
    this.releaseY = this.pos.y;
    this.tGround = Math.sqrt(Math.max(0.5, 2 * (this.pos.y - this.target.y) / 9.81));
    this.horizVel.set((this.target.x - this.pos.x) / this.tGround, 0, (this.target.z - this.pos.z) / this.tGround);
    this.fallT = 0;
    this.bombVel.copy(this.horizVel);
    this.bomb.position.copy(this.bombPos);
    this.g.w.fx.spawn(1, this.pos.x, this.pos.y, this.pos.z, 0, -1, 0, 1.6, 0.5, 3, 0.5, 0.5, 0.5, 0.3, 0, 0.5);
    if (!this.ghost) {
      this.g.audio.play('launch', { pos: this.pos, gain: 0.5, rate: 0.7 });
      this.g.audio.play('synth_whistle', { pos: this.pos, gain: 0.5, rate: 0.55 });
    }
  }

  /** Closed-form fall: y = h − ½gt², with the horizontal velocity that was solved at release. */
  private stepBomb(dt: number) {
    if (!this.bomb) return;
    this.fallT += dt;
    const y = this.releaseY - 0.5 * 9.81 * this.fallT * this.fallT;
    this.bombPos.set(this.releasePos.x + this.horizVel.x * this.fallT, y, this.releasePos.z + this.horizVel.z * this.fallT);
    this.bomb.position.copy(this.bombPos);
    const vy = -9.81 * this.fallT;
    this.bomb.rotation.set(Math.atan2(this.horizVel.z, -vy) * 0.35, 0, -Math.atan2(this.horizVel.x, -vy) * 0.35);
    const ground = this.g.w.land.h(this.bombPos.x, this.bombPos.z);
    if (this.fallT >= this.tGround || y <= ground + 0.4) {
      this.impact(V(this.releasePos.x + this.horizVel.x * this.tGround, ground, this.releasePos.z + this.horizVel.z * this.tGround));
      return;
    }
    if (y < ground + 60) this.contrail(dt, true);
  }

  private impact(p: THREE.Vector3) {
    const g = this.g;
    if (this.bomb) { g.w.scene.remove(this.bomb); this.bomb.geometry.dispose(); this.bomb = null; }
    if (this.ghost) { this.alive = false; this.dispose(); return; }
    if (this.nuke) {
      g.nukeFxAt(p);
      g.net?.pushEvent({ k: 'nukefx', x: p.x, z: p.z });
      g.nukeBlast(p);
      g.radio('Weapon impact confirmed. Ground zero is the aim point. Bombing run complete, aircraft is egressing.');
    } else {
      g.w.land.addCrater(p.x, p.z, 16, 6); g.w.terrain.stamp(p.x, p.z, 34); g.w.flora.dirty = true;
      g.explode(p, 26, 0, null);
      g.radio('Bomb impact confirmed. Aircraft is egressing.');
    }
    this.alive = false;
  }

  private contrail(dt: number, low = false) {
    this.contrailT -= dt; if (this.contrailT > 0) return; this.contrailT = low ? 0.02 : 0.05;
    const g = this.g, y = low ? this.bombPos.y : this.pos.y, x = low ? this.bombPos.x : this.pos.x, z = low ? this.bombPos.z : this.pos.z;
    if (this.pos.distanceToSquared(g.w.cam.position) > 3200 * 3200) return;
    for (const s of low ? [0] : [-9, -5.5, 5.5, 9]) {
      g.w.fx.spawn(0, x + s, y - 0.8, z - 2, rand(-0.3, 0.3), rand(0.2, 0.8), rand(-0.3, 0.3), rand(2.4, 4.5), 0.5, rand(7, 13), 0.86, 0.87, 0.88, low ? 0.12 : 0.2, 0.06, 0.25);
    }
  }

  dispose() {
    this.alive = false;
    this.loop?.stop(); this.loop = null;
    if (this.bomb) { this.g.w.scene.remove(this.bomb); this.bomb = null; }
    this.g.w.scene.remove(this.root);
    this.root.traverse(o => { const m = o as THREE.Mesh; if (m.isMesh) { m.geometry.dispose(); } });
  }
}
