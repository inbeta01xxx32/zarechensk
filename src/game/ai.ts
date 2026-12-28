import * as THREE from 'three';
import type { Game } from './game';
import { GUN, type GunId, type Target } from './combat';
import { Rig, Ragdoll, type PoseIn } from './rig';
import { WATER } from './land';
import type { Vehicle } from './vehicles';
import { clamp, damp, gauss, pick, rand, V, wrapPi } from './util';

export type Role = 'rifle' | 'mg' | 'dmr' | 'at' | 'op';
export type Order =
  | { kind: 'hold'; p: THREE.Vector3; r: number }
  | { kind: 'attack'; p: THREE.Vector3; r: number }
  | { kind: 'follow'; who: Target; r: number }
  | { kind: 'mount'; p: THREE.Vector3; r: number; v: Vehicle }
  /** keep the beaten zone under fire: stay put, shoot at whatever is inside it */
  | { kind: 'suppress'; p: THREE.Vector3; r: number }
  /** go round the side: press to `via` first, then assault `p` from there */
  | { kind: 'flank'; p: THREE.Vector3; r: number; via?: THREE.Vector3 };
const GUNOF: Record<Role, GunId> = { rifle: 'ak', mg: 'pkm', dmr: 'svd', at: 'rpg', op: 'ak' } as Record<Role, GunId>;
const A = V(), Bv = V(), C = V(), D = V();
let NID = 1;

/** One infantryman: perception, cover, bounding movement, suppression, marksmanship. */
export class Soldier implements Target {
  id = NID++; pos: THREE.Vector3; vel = V(); yaw: number; kind = 'man' as const; alive = true; hp = 100; rig: Rig; gun: GunId; mag: number; order: Order; target: Target | null = null; seen = 0; lastKnown = V(); lastT = -99; aware = 0; marked = 0; supp = 0;
  /** A fire-estimate: where this soldier *thinks* the shooter is, after hearing/being shot at. He blind-fires
   *  here, with scatter, rather than ever knowing your exact position from a shot alone. */
  guess = V(); guessT = -99; guessE = 0;
  /** Seconds remaining before a fresh visual contact becomes a confirmed, squad-shareable sighting. */
  private spotT = 0; private spotTime = 1;
  private think = rand(0.3); crouch = 0; prone = 0; private aim = 0; private pitch = 0; private wantCrouch = 0; private wantProne = 0; private burst = 0; private nextShot = 0; private pause = rand(1); private reload = 0; private dest: THREE.Vector3 | null = null; private destT = 0; private stuck = 0; private side = Math.random() < 0.5 ? 1 : -1; private blocked = 0; private coverT = 0; private inCover = false; private stepD = 0; private flinch = 0; private frame = Math.floor(rand(8)); private heading = 0; private grenT = rand(12, 30); private rpgT = rand(2, 6); private acq = 0; droneT = rand(6, 14); ewOn = false; private pk = 0; dist = 0; skill: number; gone = false; vy = 0; armL = false; armR = false; legHurt = false;
  constructor(public g: Game, p: THREE.Vector3, public f: 0 | 1, public role: Role = 'rifle', order?: Order) { this.pos = p.clone(); this.pos.y = g.w.phys.floor(p.x, p.z, p.y + 0.5, 1.2); this.yaw = rand(-3, 3); this.gun = GUNOF[role]; this.mag = GUN[this.gun].mag; this.order = order ?? { kind: 'hold', p: this.pos.clone(), r: 14 }; this.rig = new Rig(f); this.rig.setGun(this.gun); g.w.scene.add(this.rig.mesh, this.rig.gun); this.skill = rand(0.75, 1.2) * (role === 'dmr' ? 0.5 : 1); this.heading = this.yaw; this.dist = 0; this.frame = 0; this.poseDt = 0; this.animate(0.016); this.dist = 1e4; }
  chest(o: THREE.Vector3) { return o.set(this.pos.x, this.pos.y + (this.prone > 0.5 ? 0.28 : 1.25 - this.crouch * 0.42), this.pos.z); }
  eye(o: THREE.Vector3) { return o.set(this.pos.x, this.pos.y + (this.prone > 0.5 ? 0.42 : 1.6 - this.crouch * 0.42), this.pos.z); }

  /** Riding in a vehicle: hidden inside the hull, moved with it, not a target of its own. */
  inVeh: Vehicle | null = null;
  show() { if (!this.alive) { this.alive = true; this.hp = Math.max(1, this.hp); } this.rig.mesh.visible = true; this.rig.gun.visible = true; }
  mount(v: Vehicle) {
    this.inVeh = v; this.dest = null; this.target = null; this.vel.set(0, 0, 0); this.vy = 0; this.wantProne = 0; this.wantCrouch = 1;
    this.rig.mesh.visible = false; this.rig.gun.visible = false; this.pos.copy(v.pos);
    this.order = { kind: 'hold', p: v.pos.clone(), r: 6 };
  }
  /** Step out beside the hull, on alternating sides, weapon back in hand. */
  dismount(v: Vehicle, i = 0) {
    if (this.inVeh !== v) return; this.inVeh = null;
    const side = i % 2 ? 1 : -1, off = v.model.size.x + 1.15, c = Math.cos(v.yaw), s = Math.sin(v.yaw);
    this.pos.set(v.pos.x + c * off * side, v.pos.y + 0.2, v.pos.z - s * off * side);
    this.pos.y = this.g.w.phys.floor(this.pos.x, this.pos.z, this.pos.y + 1.2, 2.5);
    this.rig.mesh.visible = true; this.rig.gun.visible = true; this.vel.set(0, 0, 0);
    this.order = { kind: 'hold', p: this.pos.clone(), r: 14 }; this.dest = null; this.think = 0;
  }
  update(dt: number) {
    const g = this.g; this.frame++; this.marked = Math.max(0, this.marked - dt);
    // riding: the hull carries him, and he has no eyes or weapon of his own until he is out
    if (this.inVeh) { this.pos.copy(this.inVeh.pos); this.supp = Math.max(0, this.supp - dt * 0.33); this.dist = this.pos.distanceTo(g.w.cam.position); return; }
    this.dist = this.pos.distanceTo(g.w.cam.position); this.supp = Math.max(0, this.supp - dt * 0.33); this.aware = Math.max(0, this.aware - dt * 0.05); this.flinch = Math.max(0, this.flinch - dt * 3); this.reload = Math.max(0, this.reload - dt);
    this.think -= dt; if (this.think <= 0) { this.think = rand(0.24, 0.42) + (this.dist > 400 ? 0.4 : 0); this.sense(dt); this.decide(); }
    if (this.legHurt) { this.wantProne = 1; this.wantCrouch = 0; }
    this.move(dt); this.fight(dt); this.animate(dt);
  }
  private sense(dt: number) {
    const g = this.g, night = g.night ? 0.42 : 1, range = Math.min(g.sight, this.role === 'dmr' ? 420 : 300) * night; const e = this.eye(A); let best: Target | null = null, bs = 1e9, tested = 0; const fx = -Math.sin(this.yaw), fz = -Math.cos(this.yaw); const cand: [number, Target][] = [];
    for (const t of g.targets(this.f)) { if (!t.alive) continue; const dx = t.pos.x - e.x, dz = t.pos.z - e.z, d = Math.hypot(dx, dz, (t.pos.y - e.y) * 0.5); let R = range;
    if (t.kind === 'veh') { // armour is big and loud, but a rifleman does not track a Humvee 500 m out across open ground
      const hunter = this.role === 'at' || this.role === 'dmr';
      R = Math.min(R * 1.7, hunter ? 470 : 215);
      if ((t as { driver?: string | null }).driver === 'player') R = Math.min(R, hunter ? 330 : 165);
    } else if (t.kind === 'air') {
      // A quad low overhead is heard before it is seen; a recon or heavy hexacopter holding two hundred
      // metres up is neither seen nor heard, so detection falls off with height and stops at 45 m AGL.
      const agl = t.pos.y - g.w.land.h(t.pos.x, t.pos.z);
      if (agl > 45) continue;
      R = Math.min(R, (this.gun === 'pkm' ? 80 : 48) * clamp(1 - (agl - 12) / 46, 0.2, 1));
    }
    if (t === g.player) R *= g.player.visibility(); if (d > R) continue; const dot = (dx * fx + dz * fz) / (Math.hypot(dx, dz) || 1); if (dot < 0.25 && d > 16 && this.aware < 0.5 && t !== this.target) continue; let s = d * (t === this.target ? 0.75 : 1);
    // a pinning or flanking soldier cares about the ground he was given, not about the whole field
    if (this.focus) s *= 1 + Math.min(1.2, Math.hypot(t.pos.x - this.focus.x, t.pos.z - this.focus.z) / 40);
      if (t.kind === 'air') { const v = (t as { vel?: THREE.Vector3 }).vel; const closing = (v ? v.length() : 0) < 12 || d < 30; s *= this.gun === 'rpg' ? 99 : closing ? 1.6 : 8; }
      if (t.kind === 'veh') s *= this.role === 'at' ? 0.25 : 4.4;
      cand.push([s, t]); }
    cand.sort((a, b) => a[0] - b[0]); for (const [s, t] of cand) { if (tested++ > 3) break; t.chest(Bv); if (g.clear(e, Bv, t)) { best = t; bs = s; break; } if (t.kind === 'man' || t.kind === 'me') { Bv.y += 0.42; if (g.clear(e, Bv, t)) { best = t; bs = s; break; } } } void bs;
    if (best) { if (best !== this.target) this.acq = rand(0.35, 0.95) * this.skill * (this.aware > 0.5 ? 0.55 : 1.25) * (g.night ? 1.5 : 1) * (best.kind === 'veh' ? 2.6 : best.kind === 'air' ? 2.2 : 1); this.target = best; this.seen = 1; this.lastKnown.copy(best.pos); this.lastT = g.time; this.guess.copy(best.pos); this.guessT = g.time; if (this.aware < 1) { // a sighting must hold for a moment before it becomes a confirmed, squad-shareable contact
        this.spotT += dt; const need = 1 / this.spotTime;
        if (this.spotT >= need || this.aware > 0.8) { this.aware = 1; this.spotT = 0; g.alert(this, best); } else this.aware = Math.max(this.aware, 0.6); } else { this.aware = 1; this.spotT = 0; g.alert(this, best); } } else { this.seen = 0; this.spotT = 0; if (this.target && (g.time - this.lastT > 9 || !this.target.alive)) this.target = null; }
    // a guess fades: without fresh evidence the remembered "probably there" loses confidence and is abandoned
    if (this.guessT > -9 && g.time - this.guessT > 8) { this.guessT = -9; }
  }
  private decide() {
    const g = this.g, o = this.order;
    // a warhead is on the way and this man is inside the ring: drop everything and run outward
    const nk = g.blastThreat(this.pos);
    if (nk) {
      this.target = null; this.supp = 0; this.wantProne = 0; this.wantCrouch = 0;
      if (!this.dest || this.dest.distanceTo(this.pos) < 6) { const a = Math.atan2(this.pos.x - nk.x, this.pos.z - nk.z) + rand(-0.5, 0.5); this.go(C.set(this.pos.x + Math.sin(a) * 80, 0, this.pos.z + Math.cos(a) * 80), 3); }
      return;
    }
    const drone = g.incoming(this.pos, this.f); if (drone) { this.wantProne = this.inTrench() ? 0 : 1; this.wantCrouch = 1; if (!this.dest || Math.random() < 0.1) { const a = rand(6.28); this.go(C.copy(this.pos).add(V(Math.cos(a) * 7, 0, Math.sin(a) * 7)), 2); } return; }
    if (this.role === 'op') { this.wantCrouch = 1; this.wantProne = 0; const d = this.target ? this.target.pos.distanceTo(this.pos) : 999; if (this.target && this.seen && d < 60) { this.role = 'rifle'; } else { this.dest = null; this.droneT -= 0.35; if (this.droneT < 0 && g.enemyDroneOk()) { this.droneT = rand(10, 20); g.launchAi(this); } return; } }
    const center = o.kind === 'follow' ? o.who.pos : o.p; const dc = Math.hypot(center.x - this.pos.x, center.z - this.pos.z); const engaged = !!this.target && g.time - this.lastT < 5; const td = this.target ? this.target.pos.distanceTo(this.pos) : 999;
    this.wantProne = 0; this.wantCrouch = this.supp > 0.4 || (engaged && !this.dest) ? 1 : 0; if (this.supp > 0.85 && !this.inTrench() && !this.inCover) this.wantProne = 1; if (this.role === 'mg' && engaged && !this.dest && !this.inTrench() && td > 40) this.wantProne = 1;
    if (this.dest) return; this.coverT -= 0.33;
    if (o.kind === 'mount') {
      const v = o.v;
      if (this.inVeh || !v.alive || v.crew.length >= v.seats) return;
      if (Math.hypot(v.pos.x - this.pos.x, v.pos.z - this.pos.z) < v.model.size.z + 2.6) { v.board(this); return; }
      if (!this.dest) this.go(v.pos, 3);
      return;
    }
    if (o.kind === 'follow') { if (dc > o.r) { const a = this.id * 2.4; this.go(C.set(center.x + Math.cos(a) * o.r * 0.6, 0, center.z + Math.sin(a) * o.r * 0.6), dc > 24 ? 3 : 1.4); } return; }
    if (o.kind === 'suppress') {
      // hold the ground you are on, face the beaten zone, and keep rounds going into it whether or not
      // somebody is visible — that is the whole point of suppression
      this.focus = o.p;
      const want = Math.atan2(-(o.p.x - this.pos.x), -(o.p.z - this.pos.z));
      this.heading = this.yaw + clamp(wrapPi(want - this.yaw), -1.6, 1.6);
      if (dc > o.r * 1.4) { this.go(this.findCover(o.p, o.r) ?? C.set(o.p.x + rand(-1, 1) * o.r * 0.7, 0, o.p.z + rand(-1, 1) * o.r * 0.7), 2); return; }
      if (!this.target && this.pause < 0 && this.reload <= 0) {
        this.pause = rand(0.8, 1.6); this.burst = Math.round(rand(6, 14)); this.nextShot = 0;
        const def = GUN[this.gun]; const m = C.copy(this.rig.muzzle).applyMatrix4(this.rig.mesh.matrix);
        if (m.distanceToSquared(this.pos) > 9) this.eye(m);
        const aim = D.set(o.p.x + gauss() * 2.2, o.p.y + 1.1 + gauss(), o.p.z + gauss() * 2.2).sub(m).normalize();
        aim.x += gauss() * 0.02; aim.y += gauss() * 0.02; aim.z += gauss() * 0.02; aim.normalize();
        this.mag--; if (this.mag <= 0) { this.mag = def.mag; this.reload = def.reload * 1.2; }
        // half-strength rounds into the area, tracer every third: volume of fire, not accuracy
        this.supT += 1; this.g.bul.fire(m, aim, def.v0, def.k, def.dmg * 0.5, this.f, this, this.supT % 3 === 0);
        if (this.dist < 500) this.g.w.fx.muzzle(m, aim, 1); this.g.audio.gun(def.snd, m, false, g.w.phys.ceiling(m.x, m.z, m.y + 0.2) < m.y + 3); this.g.noise(m, 120, this.f, this);
      }
      return;
    }
    if (o.kind === 'flank') {
      // press to the flanking waypoint, then assault the objective from the side it gave us
      if (o.via && this.pos.distanceTo(o.via) > 7) { this.focus = o.via; if (!this.dest) this.go(o.via, 3); return; }
      o.via = undefined; this.focus = o.p;
      const d2 = Math.hypot(o.p.x - this.pos.x, o.p.z - this.pos.z);
      if (d2 < o.r * 0.8) { if (!engaged && Math.random() < 0.06) this.go(C.set(o.p.x + rand(-1, 1) * o.r * 0.6, 0, o.p.z + rand(-1, 1) * o.r * 0.6), 1.5); return; }
      if (this.supp > 0.7 && Math.random() < 0.8) return; if (engaged && this.coverT > 0) return;
      this.coverT = engaged ? rand(2.5, 6.5) : 0; const hop = engaged ? rand(10, 20) : rand(20, 34), k = Math.min(1, hop / Math.max(1, d2));
      C.set(this.pos.x + (o.p.x - this.pos.x) * k + rand(-6, 6), 0, this.pos.z + (o.p.z - this.pos.z) * k + rand(-6, 6));
      this.go(this.findCover(C, 9) ?? C, engaged || d2 < 90 ? 3 : 2); return;
    }
    if (o.kind === 'hold') {
      if (!this.seen && engaged && !this.dest && this.lastKnown.distanceTo(this.pos) > 16 && this.coverT < 0) {
        // the contact vanished: move up on where it was rather than staring at empty ground
        this.coverT = rand(3.5, 7); const q = this.findCover(this.lastKnown, 24); if (q) { this.go(q, 2); return; }
      }
      if (dc > o.r) this.go(this.findCover(center, o.r * 0.8) ?? C.set(center.x + rand(-1, 1) * o.r * 0.6, 0, center.z + rand(-1, 1) * o.r * 0.6), engaged ? 3 : 2); else if (engaged && this.coverT < 0) { this.coverT = rand(6, 14); const c = this.findCover(center, o.r); if (c && c.distanceTo(this.pos) > 1.5) this.go(c, 3); } else if (!engaged && Math.random() < 0.02) this.go(C.set(center.x + rand(-1, 1) * o.r * 0.7, 0, center.z + rand(-1, 1) * o.r * 0.7), 1); return; }
    // attack: bound from cover to cover toward the objective while others fire
    if (dc < o.r * 0.7) { if (!engaged && Math.random() < 0.05) this.go(C.set(center.x + rand(-1, 1) * o.r * 0.6, 0, center.z + rand(-1, 1) * o.r * 0.6), 1.5); return; }
    if (this.supp > 0.7 && Math.random() < 0.8) return; if (engaged && this.coverT > 0) return; this.coverT = engaged ? rand(2.5, 6.5) : 0; const hop = engaged ? rand(12, 22) : rand(22, 38), k = Math.min(1, hop / Math.max(1, dc)); C.set(this.pos.x + (center.x - this.pos.x) * k + rand(-7, 7), 0, this.pos.z + (center.z - this.pos.z) * k + rand(-7, 7)); const c = engaged || dc < 120 ? this.findCover(C, 9) : null; this.go(c ?? C, engaged || dc < 90 ? 3 : 2);
  }
  /** A squadmate shouted a contact over the radio: look that way, remember the guess, do not start from zero.
   *  It grants direction and a rough area — not a visual lock — so a shout does not hand over an exact position. */
  hearContact(p: THREE.Vector3, t: number) {
    if (!this.alive || this.seen > 0.5) return;
    this.lastKnown.copy(p); this.guess.copy(p); this.guessT = t; this.lastT = Math.max(this.lastT, t); this.aware = Math.max(this.aware, 0.6);
    const want = Math.atan2(-(p.x - this.pos.x), -(p.z - this.pos.z));
    if (Math.abs(wrapPi(want - this.yaw)) > 0.5) this.heading = this.yaw + clamp(wrapPi(want - this.yaw), -1.2, 1.2);
    if (!this.target && Math.random() < 0.5) this.think = Math.min(this.think, rand(0.05, 0.25));
  }
  /** A body dropped next to you: shock, suppression, and a strong urge to get behind something. */
  moraleHit() {
    if (!this.alive) return; this.supp = Math.min(1, this.supp + 0.4); this.flinch = 1; this.coverT = 0;
    if (Math.random() < 0.55) { const a = rand(6.28); this.go(C.set(this.pos.x + Math.cos(a) * 9, 0, this.pos.z + Math.sin(a) * 9), 3); }
  }
  private inTrench() { return this.g.w.land.inTrench(this.pos.x, this.pos.z); }
  private findCover(c: THREE.Vector3, r: number): THREE.Vector3 | null {
    const g = this.g; const threat = this.target ? this.lastKnown : g.threatDir(this.f, this.pos); let best: THREE.Vector3 | null = null, bs = 1e9; let n = 0; for (const p of g.coverNear(c, r)) { if (n++ > 26) break; if (g.coverTaken(p, this)) continue; let s = p.distanceTo(this.pos) + rand(4); if (g.w.land.inTrench(p.x, p.z)) s -= 12; else { D.set(p.x, p.y + 0.6, p.z); Bv.set(threat.x, threat.y + 1.3, threat.z); if (g.w.phys.los(D, Bv)) s += 18; } if (s < bs) { bs = s; best = p; } } return best ? best.clone().add(V(rand(-0.4, 0.4), 0, rand(-0.4, 0.4))) : null;
  }
  go(p: THREE.Vector3, speed: number) { this.dest = p.clone(); this.spd = speed; this.destT = 0; this.stuck = 0; this.inCover = false; }
  private spd = 2;
  /** The area this soldier is pinning (suppress) or working round (flank). */
  focus: THREE.Vector3 | null = null;
  private supT = 0;
  private move(dt: number) {
    const g = this.g, P = g.w.phys; let vx = 0, vz = 0; if (this.dest) {
      const dx = this.dest.x - this.pos.x, dz = this.dest.z - this.pos.z, d = Math.hypot(dx, dz); this.destT += dt; const S = [0, 1.5, 2.6, 4.7][Math.round(this.spd)] ?? 2.6; if (d < 0.6 || this.destT > 4 + d * 1.6 + 14) { this.dest = null; this.inCover = true; } else {
        let h = Math.atan2(-dx, -dz); this.blocked -= dt; if ((this.frame + this.id) % 6 === 0) { const probe = (a: number) => { const l = Math.min(2.4, d); return !P.ray(this.pos.x, this.pos.y + 0.7, this.pos.z, -Math.sin(a), 0, -Math.cos(a), l, false); }; if (!probe(h)) { let ok = false; for (const k of [0.5, 1, 1.5, 2.1]) { for (const s of [this.side, -this.side]) if (probe(h + s * k)) { this.side = s; this.bias = s * (k + 0.15); this.blocked = 0.55; ok = true; break; } if (ok) break; } if (!ok) { this.bias = 2.8; this.blocked = 0.6; } } }
        if (this.blocked > 0) h += this.bias; this.heading = this.heading + wrapPi(h - this.heading) * Math.min(1, dt * 9); let sp = S * (1 - this.supp * 0.25) * (this.prone > 0.5 ? 0.25 : this.crouch > 0.5 ? 0.6 : 1) * (this.armL || this.armR ? 0.7 : 1); if (this.pos.y < WATER - 0.4) sp *= 0.5; vx = -Math.sin(this.heading) * sp; vz = -Math.cos(this.heading) * sp;
      } }
    this.vel.x = damp(this.vel.x, vx, 9, dt); this.vel.z = damp(this.vel.z, vz, 9, dt); const v = Math.hypot(this.vel.x, this.vel.z); if (v > 0.05 || this.vy !== 0) {
      const ox = this.pos.x, oz = this.pos.z; this.pos.x += this.vel.x * dt; this.pos.z += this.vel.z * dt; P.slide(this.pos, 0.3, 1.6, 0.5); g.separate(this); const mv = Math.hypot(this.pos.x - ox, this.pos.z - oz); if (this.dest && mv < v * dt * 0.3) { this.stuck += dt; if (this.stuck > 1.6) { this.stuck = 0; this.side *= -1; this.bias = this.side * rand(1, 2.5); this.blocked = 0.9; if (Math.random() < 0.3) this.dest = null; } }
      const f = P.floor(this.pos.x, this.pos.z, this.pos.y, 0.55); if (this.pos.y > f + 0.25) { this.vy -= 9.81 * dt; this.pos.y = Math.max(f, this.pos.y + this.vy * dt); if (this.pos.y === f) this.vy = 0; } else { this.vy = 0; this.pos.y = damp(this.pos.y, f, 16, dt); } this.stepD += mv; if (this.stepD > (v > 3 ? 1.35 : 0.8)) { this.stepD = 0; if (this.dist < 32) g.audio.step(g.stepSurf(this.pos), this.pos, v > 3 ? 0.5 : 0.22); } }
    this.crouch = damp(this.crouch, this.wantCrouch, 6, dt); this.prone = damp(this.prone, this.wantProne, 5, dt);
  }
  private bias = 0;
  private fight(dt: number) {
    const g = this.g, t = this.target; let wantAim = 0; let yaw = this.dest ? this.heading : this.yaw; const run = Math.hypot(this.vel.x, this.vel.z) > 3.4; this.acq -= dt; this.nextShot -= dt; this.pause -= dt; this.grenT -= dt; this.rpgT -= dt;
    if (t && !(this.role === 'op')) {
      const visible = this.seen > 0 && t.alive; const e = this.eye(A);
      // blind fire: when the target is not actually visible, aim at the *guess* of where the shooter probably
      // is (from a sound or a momentary glimpse) — never at the exact remembered spot. The guess is scattered and
      // only acted on while it is still fresh, so the soldier fires into an estimated area rather than pinpointing
      // a position he has no eyes on.
      const tp = visible ? t.chest(Bv) : Bv.copy(this.guessT > -9 ? this.guess : this.lastKnown).setY(this.lastKnown.y + 1); const blind = !visible; const d = tp.distanceTo(e); const def = GUN[this.gun]; const tf = d / (def.v0 * 0.85); if (visible) { tp.x += t.vel.x * tf; tp.y += t.vel.y * tf + 4.9 * tf * tf; tp.z += t.vel.z * tf; } if (this.gun === 'rpg') tp.y += d * d * 0.00006;
      yaw = Math.atan2(-(tp.x - e.x), -(tp.z - e.z)); const pi = Math.atan2(tp.y - e.y, Math.hypot(tp.x - e.x, tp.z - e.z)); if (!run) { wantAim = 1; this.pitch = damp(this.pitch, pi, 9, dt); } else yaw = this.heading; const off = Math.abs(wrapPi(yaw - this.yaw));
      const ducked = this.supp > 0.6 && this.inCover; if (ducked && this.pk < g.time) { if (Math.random() < dt * 0.9) this.pk = g.time + rand(1, 2.4); this.wantCrouch = 1; if (this.inTrench()) wantAim = 0; }
      const hold = g.ceasefire; // countdown and aftermath: nobody is shooting, everybody is either running or staring
      if (!hold && !this.armR && wantAim && off < 0.2 && this.acq < 0 && this.reload <= 0 && this.aim > 0.8 && !(ducked && this.pk < g.time) && g.time - this.lastT < 3.2 && (!blind || this.guessT > -9)) {
        if (this.gun === 'rpg') { if (this.rpgT < 0 && d > 14 && visible && (t.kind === 'veh' || (d < 170 && Math.random() < 0.3))) { this.rpgT = rand(8, 15); this.shootRocket(tp, d); this.reload = 5; } }
        else if (this.burst <= 0 && this.pause < 0) { const mg = this.gun === 'pkm'; this.burst = t.kind === 'air' ? Math.round(rand(1, 3)) : this.gun === 'svd' ? 1 : d < 30 ? Math.round(rand(4, 9)) : mg ? Math.round(rand(6, 16)) : Math.round(rand(2, 5)); this.pause = (this.gun === 'svd' ? rand(1.8, 3.4) : mg ? rand(0.6, 1.6) : rand(0.5, 1.6) + d * 0.004) * (visible ? 1 : 1.8); }
        else if (this.burst > 0 && this.nextShot < 0) { this.burst--; this.nextShot = 60 / def.rpm * rand(0.96, 1.08); this.shoot(tp, d, visible); }
        if (this.grenT < 0 && d > 11 && d < 34 && !visible && (t.kind === 'man' || t.kind === 'me')) { this.grenT = rand(22, 50); g.throwAt(this, this.lastKnown); }
      }
    }
    this.aim = damp(this.aim, wantAim, 8, dt); this.yaw += clamp(wrapPi(yaw - this.yaw), -7 * dt, 7 * dt); if (!t) this.pitch = damp(this.pitch, 0, 4, dt);
  }
  private shoot(tp: THREE.Vector3, d: number, vis: boolean) {
    const g = this.g, def = GUN[this.gun]; const m = C.copy(this.rig.muzzle).applyMatrix4(this.rig.mesh.matrix); if (m.distanceToSquared(this.pos) > 9) this.eye(m); const t = this.target!; const mvp = Math.hypot(t.vel.x, t.vel.z); const blind = !vis; let s = (g.aiErr * (this.f === 0 ? 1.0 : 1)) * (this.armL ? 2.2 : 1) * this.skill * (0.0052 + 0.0022 * Math.min(4, this.burst) * (this.gun === 'svd' ? 0 : 1)) * (1 + this.supp * 1.9) * (1 + mvp * 0.17) * (vis ? 1 : blind ? 6.5 : 2.4) * (this.prone > 0.5 ? 0.75 : 1) * (g.night ? 1.4 : 1); if (t.kind === 'air') s *= 4.6 + d * 0.02; if (t.kind === 'me') s *= g.player.hitGrace(d);
    const dir = D.copy(tp).sub(m).normalize(); dir.x += gauss() * s; dir.y += gauss() * s * 0.8; dir.z += gauss() * s; dir.normalize(); this.mag--; if (this.mag <= 0) { this.mag = def.mag; this.reload = def.reload * 1.15; this.burst = 0; } const tr = def.tracer > 0 && this.mag % def.tracer === 0; g.bul.fire(m, dir, def.v0 * rand(0.985, 1.015), def.k, def.dmg * (t.kind === 'me' ? g.dmgK : 1), this.f, this, tr); if (this.dist < 500) g.w.fx.muzzle(m, dir, this.gun === 'pkm' ? 1.25 : 1); g.audio.gun(def.snd, m, false, g.w.phys.ceiling(m.x, m.z, m.y + 0.2) < m.y + 3); g.noise(m, 170, this.f, this); this.flinch = Math.max(this.flinch, 0.06);
  }
  private shootRocket(tp: THREE.Vector3, d: number) { const g = this.g; const m = C.copy(this.rig.muzzle).applyMatrix4(this.rig.mesh.matrix); const dir = D.copy(tp).sub(m).normalize(); const s = 0.011 * this.skill * g.aiErr; dir.x += gauss() * s; dir.y += gauss() * s * 0.6 + d * 0.00003; dir.z += gauss() * s; dir.normalize(); g.projs.add('rocket', m, dir.multiplyScalar(118), this.f, this, 5); g.audio.play('launch', { pos: m, gain: 1.1, ref: 18, wet: 0.4 }); g.w.fx.muzzle(m, dir.clone().normalize(), 1.6); g.backblast(m, dir); }

  private pin: PoseIn = { speed: 0, fwd: 1, crouch: 0, prone: 0, aim: 0, pitch: 0, gun: 'ak', reload: 0, lean: 0, flinch: 0 };
  private poseDt = 0;
  private animate(dt: number) {
    this.poseDt += dt; if (this.dist > 900) { this.rig.mesh.visible = this.rig.gun.visible = false; return; } const every = this.dist < 110 ? 1 : this.dist < 260 ? 2 : this.dist < 550 ? 4 : 9; this.rig.place(this.pos.x, this.pos.y, this.pos.z, this.yaw); const far = this.dist > 900; this.rig.mesh.visible = !far; this.rig.gun.visible = !far; if (this.frame % every) { if (!far) this.rig.gun.matrix.multiplyMatrices(this.rig.mesh.matrix, M.makeRotationFromQuaternion(this.rig.gunQ).setPosition(this.rig.gunPos)); return; }
    const p = this.pin, sy = Math.sin(this.yaw), cy = Math.cos(this.yaw), fw = -(this.vel.x * sy + this.vel.z * cy); p.speed = Math.hypot(this.vel.x, this.vel.z); p.fwd = fw; p.crouch = this.crouch; p.prone = this.prone; p.aim = this.aim; p.pitch = this.pitch; p.gun = this.gun; p.reload = this.reload > 0 ? 1 - this.reload / (GUN[this.gun].reload * 1.15) : 0; p.flinch = this.flinch; p.tablet = this.role === 'op'; p.noGun = this.armR; p.lean = this.armR ? 0.9 : this.armL ? -0.5 : 0; this.rig.setLod(this.dist > 48); this.rig.pose(this.poseDt, p); this.poseDt = 0; this.rig.mesh.castShadow = this.rig.gun.castShadow = this.dist < 90;
  }
  /** Give orders now: drops any queued walk so the new order takes effect on the next think. */
  command(o: Order) { this.order = o; this.dest = null; this.think = 0; }
  hurt(dmg: number, p: THREE.Vector3 | null, dir: THREE.Vector3 | null, by: Target | null, part: 'head' | 'body' | 'leg' | 'arm' = 'body') {
    // a replicated body is the host's to kill: report the round and let the host agree
    if (!this.alive) return;
    if (part === 'body' && p) { // lateral offset from the torso centre decides which arm took the round
      const lat = (p.x - this.pos.x) * Math.cos(this.yaw) - (p.z - this.pos.z) * Math.sin(this.yaw); if (Math.abs(lat) > 0.2 && p.y < this.pos.y + 1.3) { part = 'arm'; if (lat > 0) this.armR = true; else this.armL = true; } }
    if (part === 'leg') this.legHurt = true;
    this.hp -= dmg * (part === 'head' ? 4 : part === 'leg' ? 0.55 : 0.85); this.supp = 1; this.aware = 1; this.flinch = 1; if (by && !this.target) { this.lastKnown.copy(by.pos); this.lastT = this.g.time; } if (this.hp <= 0) this.die(p, dir, dmg, by, part); else if (Math.random() < 0.5) this.g.audio.play('pain' + pick([1, 2]), { pos: this.pos, gain: 0.5, ref: 5, rate: rand(0.85, 1.1) });
  }
  die(p: THREE.Vector3 | null, dir: THREE.Vector3 | null, j: number, by: Target | null, part = 'body') {
    if (!this.alive) return; this.alive = false; const v = V(this.vel.x, this.vy, this.vel.z);
    // headshots either drop limp at once or lock stiff for a moment, then go limp; other hits stay reactive
    const opts = part === 'head' ? (Math.random() < 0.5 ? { tone: 0 } : { hold: rand(0.35, 0.65), tone: 0 }) : part === 'leg' ? { tone: 0.75 } : part === 'arm' ? { tone: 0.35 } : { tone: 0.5 };
    const rag = new Ragdoll(this.rig, this.g.w.phys, v, opts); this.g.w.fx.bloodPool(this.pos, 1.1); rag.onHit = (q, s) => { if (q.distanceToSquared(this.g.w.cam.position) < 900) this.g.audio.play(pick(['fall0', 'fall1']), { pos: q.clone(), gain: clamp(s * 0.22, 0.1, 0.8), ref: 5 }); }; if (p && dir) rag.impulse(p, dir, clamp(j, 25, 130) * 0.55, 0.45); rag.origin.copy(this.pos); this.g.addCorpse({ rig: this.rig, rag, f: this.f, gun: this.gun, looted: false }); if (part !== 'head' && Math.random() < 0.55) this.g.audio.play('pain3', { pos: this.pos, gain: 0.55, ref: 6, rate: rand(0.8, 1.05) }); this.g.killed(this, by);
  }
  remove() { this.alive = false; this.gone = true; this.g.w.scene.remove(this.rig.mesh, this.rig.gun); this.rig.skel.dispose(); }
}
const M = new THREE.Matrix4();
