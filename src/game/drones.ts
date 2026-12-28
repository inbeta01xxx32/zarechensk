import * as THREE from 'three';
import type { Game } from './game';
import type { Target } from './combat';
import { droneModel, mats, type DroneKind } from './models';
export type { DroneKind } from './models';
import { Vehicle } from './vehicles';
import { WATER } from './land';
import { clamp, damp, gauss, noise, rand, V, wrapPi } from './util';

export type PayloadId = 'none' | 'pg7' | 'rpg7' | 'atgm' | 'vog' | 'bomb82' | 'tm62' | 'thermo' | 'bomb100' | 'bomb40' | 'fab50' | 'frag';
export interface Payload { name: string; short: string; kind: 'missile' | 'drop' | 'mine' | 'airburst' | 'none'; speed: number; blast: number; direct: number; count: number; mass: number; desc: string }
export const PAYLOADS: Record<PayloadId, Payload> = {
  none: { name: 'No payload', short: '—', kind: 'none', speed: 0, blast: 0, direct: 0, count: 0, mass: 0, desc: 'Recon only. No warhead fitted.' },
  pg7: { name: 'PG-7 HEAT warhead', short: 'PG-7', kind: 'missile', speed: 95, blast: 2.2, direct: 760, count: 1, mass: 1.4, desc: 'Shaped-charge warhead. On detonation the drone becomes a missile: 95 m/s terminal dive with terminal guidance. Devastating against armour.' },
  rpg7: { name: 'RPG-7 rocket', short: 'RPG-7', kind: 'missile', speed: 140, blast: 2.6, direct: 820, count: 1, mass: 1.9, desc: 'Full RPG-7 round slung under the frame. 140 m/s missile strike, large shaped-charge effect.' },
  atgm: { name: 'Guided anti-tank missile', short: 'ATGM', kind: 'missile', speed: 180, blast: 3.2, direct: 1100, count: 1, mass: 12, desc: 'A 12 kg guided anti-tank round with a 180 m/s motor and a terminal guidance package. Fits the heavy hexacopter and fixed-wing airframe.' },
  vog: { name: 'VOG-17 grenades ×4', short: 'VOG-17', kind: 'drop', speed: 0, blast: 0.6, direct: 0, count: 4, mass: 0.6, desc: 'Four 30 mm grenades, dropped ballistically. Anti-personnel.' },
  bomb82: { name: '82 mm mortar bombs ×2', short: '82 mm', kind: 'drop', speed: 0, blast: 2.6, direct: 300, count: 2, mass: 2.2, desc: 'Two 82 mm bombs. Direct hits penetrate light armour.' },
  tm62: { name: 'TM-62 mines ×2', short: 'TM-62', kind: 'mine', speed: 0, blast: 2.5, direct: 0, count: 2, mass: 2.8, desc: 'Two anti-tank mines. Dropped, they arm on the ground and detonate under vehicles and infantry.' },
  thermo: { name: 'Thermobaric charge', short: 'THERMO', kind: 'airburst', speed: 0, blast: 3.6, direct: 0, count: 1, mass: 1.6, desc: 'Fuel-air explosive. Airbursts 2 m above the ground: huge fireball, lethal over a wide radius, starts fires.' },
  bomb40: { name: '40 kg demolition bomb', short: '40KG', kind: 'drop', speed: 0, blast: 4.8, direct: 620, count: 1, mass: 40, desc: 'Improvised 40 kg charge slung under the frame. Levels a trench line; the quad wallows on the way in.' },
  bomb100: { name: '100 kg general-purpose bomb', short: '100KG', kind: 'drop', speed: 0, blast: 8.6, direct: 980, count: 1, mass: 100, desc: 'A full-size FAB-100 case on a heavy-lift frame. Kilometre-scale shockwave: armour, buildings, everything. You will not out-climb a rifle after release.' },
  fab50: { name: '50 kg general-purpose bomb', short: '50KG', kind: 'drop', speed: 0, blast: 7.2, direct: 900, count: 1, mass: 50, desc: 'A fixed-wing bomb load: one 50 kg general-purpose bomb, released ballistically from altitude.' },
  frag: { name: 'Fragmentation sleeve', short: 'FRAG', kind: 'airburst', speed: 0, blast: 2.0, direct: 210, count: 1, mass: 0.4, desc: 'An anti-personnel sleeve that shreds everything under the drone. No armour effect, no weight penalty.' },
};
/** Camera bays. A thermal head costs you video range; a night head costs nothing but contrast. */
export type CameraId = 'analog' | 'thermal' | 'night';
export interface Camera { name: string; short: string; thermal: boolean; range: number; desc: string }
export const CAMERAS: Record<CameraId, Camera> = {
  analog: { name: 'Analogue 1/3" CMOS', short: 'CVBS', thermal: false, range: 1, desc: 'Standard 5.8 GHz analogue camera: 700 TVL, real colour, cheap and light. What the airframe ships with.' },
  thermal: { name: 'Thermal head (white-hot)', short: 'THERM', thermal: true, range: 0.62, desc: 'Uncooled LWIR boresight. Sees men through foliage, smoke and dark, but the extra head halves usable video range.' },
  night: { name: 'Starlight low-light', short: 'LLL', thermal: false, range: 0.86, desc: 'Exposure-boosted low-light sensor. Keeps colour at dusk and dawn without the thermal range penalty.' },
};
export const DRONE: Record<DroneKind, { name: string; short: string; max: number; acc: number; batt: number; hp: number; r: number; range: number; drops: number; fov: number; info: string; lift: number }> = {
  fpv: { name: 'FPV Strike 7"', short: 'FPV', max: 31, acc: 21, batt: 240, hp: 30, r: 0.2, range: 2600, drops: 0, fov: 104, info: 'PG-7 warhead, analogue video, 5.8 GHz. Jammable.', lift: 3.5 },
  fiber: { name: 'FPV Fibre-Optic', short: 'FIBRE', max: 24, acc: 15, batt: 300, hp: 34, r: 0.24, range: 9000, drops: 0, fov: 100, info: '10 km spool. Immune to electronic warfare.', lift: 4.5 },
  recon: { name: 'Recon Quad', short: 'RECON', max: 17, acc: 10, batt: 1500, hp: 16, r: 0.24, range: 5000, drops: 2, fov: 62, info: '28× zoom and thermal. Marks targets, corrects artillery, drops 2 grenades.', lift: 5 },
  bomber: { name: 'Heavy Hexacopter', short: 'BOMBER', max: 14, acc: 7, batt: 1100, hp: 60, r: 0.75, range: 5000, drops: 6, fov: 66, info: 'Night bomber with six 82 mm bombs and a thermal gimbal.', lift: 120 },
  shahed: { name: 'Shahed-like Fixed Wing', short: 'FIXED', max: 58, acc: 13, batt: 1800, hp: 45, r: 1.5, range: 12000, drops: 2, fov: 72, info: 'Shahed-136-class fixed-wing approximation with a long-range datalink. Mouse steers; W/S sets cruise throttle. Carries the fitted store.', lift: 65 },
};
const A = V(), Bq = new THREE.Quaternion(), Cq = new THREE.Quaternion(), E = new THREE.Euler(), UP = V(0, 1, 0), M = new THREE.Matrix4(); let DISC: THREE.MeshBasicMaterial;

/** Multirotor with rigid-body-style attitude, link budget, jamming and terminal guidance for AI pilots. */
export class Drone implements Target {
  kind = 'air' as const; pos: THREE.Vector3; vel = V(); q = new THREE.Quaternion(); alive = true; hp: number; root = new THREE.Group(); private rot: THREE.Mesh[] = []; private propeller: THREE.Mesh | null = null; private propDisc: THREE.Mesh | null = null; private propDiscMat: THREE.MeshBasicMaterial | null = null; private propAngle = 0; batt: number; sig = 1; private lost = 0; loop: ReturnType<Game['audio']['loop']>; drops: number; yaw: number; pitch = 0; age = 0; piloted = false; external = false; thr = 0.35; acro = false; zoom = 1; thermal = false; private fall = false; spin = V(); target: Target | null = null; private wp: THREE.Vector3 | null = null; private phase: 'climb' | 'cruise' | 'dive' = 'climb'; private seed = rand(100); private line: THREE.Line | null = null; private ln = 0; marked = 0; private scan = 0; jam = 0; gone = false; dropCd = 0;
  payload: PayloadId = 'pg7'; payloadCount = 1; camBay: CameraId = 'analog'; voltage = 16.8; rssi = 99; lq = 100; flightTime = 0; distOp = 0; vs = 0;
  constructor(public g: Game, public type: DroneKind, p: THREE.Vector3, yaw: number, public f: 0 | 1, public ai = false) {
    // A hostile strike airframe is an attack aircraft, not a passive quad. Do not let a missed
    // spawn argument silently turn an enemy FPV/fibre drone into a recon-style hover.
    this.ai = ai || (f === 1 && (type === 'fpv' || type === 'fiber'));
    const D = DRONE[type]; this.pos = p.clone(); this.yaw = yaw; this.hp = D.hp; this.batt = D.batt; this.drops = D.drops; const pl = PAYLOADS[this.payload]; this.payloadCount = pl.count;
    const m = droneModel(type), b = new THREE.Mesh(m.body, mats.drone); b.castShadow = true; this.root.add(b);
    if (type === 'shahed' && m.propeller) {
      const p = m.propeller, blade = new THREE.Mesh(p.geo, mats.drone); blade.position.set(...p.pos); blade.castShadow = true; this.root.add(blade); this.propeller = blade;
      const discMat = new THREE.MeshBasicMaterial({ color: 0x202624, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide });
      const disc = new THREE.Mesh(new THREE.CircleGeometry(p.radius, 32), discMat); disc.position.set(...p.pos); disc.visible = false; this.root.add(disc); this.propDisc = disc; this.propDiscMat = discMat;
    }
    if (type !== 'shahed') { DISC ??= new THREE.MeshBasicMaterial({ color: 0x14161a, transparent: true, opacity: 0.2, depthWrite: false, side: THREE.DoubleSide }); for (const r of m.rotors) { const d = new THREE.Mesh(new THREE.CircleGeometry(m.R, 20), DISC); d.rotation.x = -Math.PI / 2; d.position.set(...r); this.root.add(d); this.rot.push(d); } }
    this.q.setFromAxisAngle(UP, yaw); g.w.scene.add(this.root); this.loop = g.audio.loop(type === 'shahed' ? 'engine' : type === 'recon' ? 'drone_quad' : 'drone_fpv', p, type === 'shahed' ? 0.75 : type === 'bomber' ? 1.3 : type === 'recon' ? 0.55 : 1.0, type === 'shahed' ? 18 : type === 'bomber' ? 13 : 8); g.audio.play('drone_on', { pos: p, gain: 0.35 });
    if (type === 'shahed') { this.thr = 0.8; this.vel.set(0, 0, -D.max * 0.65).applyAxisAngle(UP, yaw); }
    if (type === 'fiber') { const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(600 * 3), 3)); geo.setDrawRange(0, 0); this.line = new THREE.Line(geo, new THREE.LineBasicMaterial({ color: 0xdfe6ea, transparent: true, opacity: 0.28 })); this.line.frustumCulled = false; g.w.scene.add(this.line); }
  }
  chest(o: THREE.Vector3) { return o.copy(this.pos); }
  /** Player stick inputs for this frame. */
  stick = { x: 0, y: 0, z: 0, mx: 0, my: 0 };

  /** Heavier stores cost acceleration and top speed: mass factor 1 at empty, ~0.33 at 100 kg. */
  get massK() { return 1 / (1 + PAYLOADS[this.payload].mass * 0.021); }
  update(dt: number) {
    const g = this.g, D = DRONE[this.type]; this.age += dt; this.flightTime += dt; this.dropCd -= dt; this.distOp = this.pos.distanceTo(g.player.pos); this.vs = this.vel.y; const tload = clamp(0.55 + this.vel.length() / D.max * 0.35 + this.acc * 0.02, 0.5, 1.3); this.voltage = Math.max(13.0, 16.8 - this.flightTime * 0.0035 - tload * 0.55); this.rssi = Math.round(clamp(this.sig * 100 - this.jam * 30, 0, 100)); this.lq = Math.round(clamp(this.sig * 100 - this.jam * 45, 0, 100)); this.marked = Math.max(0, this.marked - dt); if (this.gone) return; if (!(g.infinite && this.f === 0 && !this.ai)) this.batt -= dt; const L = g.w.land; const agl = this.pos.y - Math.max(L.h(this.pos.x, this.pos.z), WATER);
    // link
    if (!this.ai) { const op = g.player.pos, d = op.distanceTo(this.pos); const RNG = D.range * CAMERAS[this.camBay].range; if (this.type === 'fiber') { this.sig = d > D.range ? 0 : 1; this.jam = 0; } else { A.set(op.x, op.y + 3.2, op.z); const los = g.w.phys.ray(A.x, A.y, A.z, (this.pos.x - A.x) / d, (this.pos.y - A.y) / d, (this.pos.z - A.z) / d, Math.max(0.1, d - 1), true, false); this.jam = g.jamAt(this.pos, this.f); const s = clamp(1 - Math.pow(d / RNG, 2) - (los && d > 30 ? 0.24 + d / RNG * 0.55 : 0) - this.jam, 0, 1); this.sig = damp(this.sig, s, 5, dt); } if (this.sig < 0.07 && this.type !== 'fiber') { this.lost += dt; if (this.lost > 1.3) { if (this.type === 'fpv') { this.fall = true; g.msg('VIDEO LOST: DRONE DOWN', 'warn'); } } } else this.lost = 0; }
    else { const j = g.jamAt(this.pos, this.f); if (j > 0.55 && this.type !== 'fiber') { this.lost += dt; if (this.lost > 0.6) this.fall = true; } else this.lost = 0; }
    if (this.batt <= 0) this.fall = true; const wind = A.set(noise(g.time * 0.4 + this.seed, 1) - 0.5, (noise(g.time * 0.6, this.seed) - 0.5) * 0.5, noise(5, g.time * 0.4 + this.seed) - 0.5).multiplyScalar(this.type === 'bomber' ? 1.4 : 3.2 + U(g));
    if (this.fall) { this.vel.y -= 9.81 * dt; this.vel.multiplyScalar(1 - 0.25 * dt); this.spin.lerp(A.set(5, 3, 7), dt); Bq.setFromEuler(E.set(this.spin.x * dt, this.spin.y * dt, this.spin.z * dt)); this.q.multiply(Bq); }
    else if (this.ai) this.pilot(dt, agl, wind); else if (this.acro && (this.type === 'fpv' || this.type === 'fiber')) this.acroFly(dt, wind); else this.assist(dt, wind, agl);
    const v = this.vel.length(), step = v * dt; if (step > 1e-4) { const d = A.copy(this.vel).divideScalar(v); const h = g.w.phys.ray(this.pos.x, this.pos.y, this.pos.z, d.x, d.y, d.z, step + D.r); const e = this.age > 0.4 ? g.hitBody(this.pos.x, this.pos.y, this.pos.z, d.x, d.y, d.z, h ? h.t : step + D.r, this, this.f, D.r) : null;
      if (e || (h && h.t < step + D.r)) { const strike = this.type === 'fpv' || this.type === 'fiber'; if (strike && (v > 3.5 || this.fall)) { const p = this.pos.clone().addScaledVector(d, (e ? e.t : h!.t) * 0.9);
        // A strike drone that touches a man detonates on him, not sixty metres past him: boom(p, true)
        // skips the missile hand-off that otherwise makes the airframe fly on and burst behind him.
        if (e) { const dmg = strike ? (PAYLOADS[this.payload].direct || 620) : Math.min(140, v * 5); if (dmg > 0) e.hit(dmg, p, d.clone(), null); this.boom(p, true); return; }
        this.boom(p, true); return; }
        if (v > 9 || this.fall) { this.crash(); return; } if (h) { const n = V(h.nx, h.ny, h.nz); this.vel.addScaledVector(n, -1.35 * this.vel.dot(n)); this.pos.addScaledVector(n, 0.03); } else this.vel.multiplyScalar(-0.3); } }
    this.pos.addScaledVector(this.vel, dt); const fl = L.h(this.pos.x, this.pos.z) + 0.12; if (this.pos.y < Math.max(fl, WATER)) { if (this.type === 'shahed' && this.piloted && !this.fall) { this.pos.y = Math.max(fl, WATER) + 0.8; this.vel.y = Math.max(8, this.vel.y); } else if (this.fall || v > 9) { if ((this.type === 'fpv' || this.type === 'fiber') && v > 3.5) this.boom(this.pos, true); else this.crash(); return; } this.pos.y = Math.max(fl, WATER); this.vel.y = Math.max(0, this.vel.y); this.vel.x *= 0.9; this.vel.z *= 0.9; } if (this.pos.y > 420) this.vel.y = Math.min(0, this.vel.y);
    this.root.position.copy(this.pos); this.root.quaternion.copy(this.q);
    if (this.propeller) {
      const power = this.fall ? 0.18 : 0.35 + this.thr * 0.65;
      this.propAngle = (this.propAngle + dt * (18 + 110 * power)) % (Math.PI * 2);
      this.propeller.rotation.z = this.propAngle;
      if (this.propDisc && this.propDiscMat) {
        this.propDisc.visible = !this.fall && this.thr > 0.42;
        this.propDiscMat.opacity = this.fall ? 0 : clamp((this.thr - 0.35) * 0.18, 0.025, 0.14);
      }
    }
    this.root.visible = this.external || (!this.piloted || this.type === 'bomber' ? !this.piloted : false); const load = clamp(0.55 + v / D.max * 0.35 + this.acc * 0.02, 0.5, 1.3) * (1 + PAYLOADS[this.payload].mass * 0.06); this.loop.pos.copy(this.pos); this.loop.set(this.piloted ? 0.5 : 1, (this.type === 'bomber' ? 0.55 : this.type === 'recon' ? 0.95 : 0.85) * (0.75 + load * 0.5)); if (this.line && this.age > this.ln * 0.12 && this.ln < 600) { const a = this.line.geometry.attributes.position as THREE.BufferAttribute; a.setXYZ(this.ln, this.pos.x, this.pos.y - 0.1, this.pos.z); a.needsUpdate = true; this.ln++; this.line.geometry.setDrawRange(0, this.ln); }
  }
  private acc = 0;
  /** Stabilised mode: velocity follows the camera direction with real inertia and bank. */
  private assist(dt: number, wind: THREE.Vector3, agl: number) {
    const D = DRONE[this.type], s = this.stick, strike = this.type === 'fpv' || this.type === 'fiber', MK = this.massK, VMAX = D.max * MK; const k = 1 / Math.max(1, this.zoom);
    if (this.type === 'shahed') {
      // A fixed wing cannot hover: it keeps flying forward, banks into turns and trades throttle
      // for cruise speed. Mouse controls direction; A/D also provide a keyboard turn.
      this.yaw -= s.mx * k + s.x * dt * 0.65; this.pitch = clamp(this.pitch - s.my * k, -0.85, 0.85); this.thr = clamp(this.thr + s.z * dt * 0.45, 0.35, 1);
      const forward = V(0, 0, -1).applyEuler(E.set(this.pitch, this.yaw, 0, 'YXZ')), want = forward.multiplyScalar(D.max * MK * (0.62 + 0.38 * this.thr)); want.y += s.y * (this.external ? 18 : 7); want.add(wind.clone().multiplyScalar(0.18));
      const a = want.sub(this.vel), al = a.length(); a.multiplyScalar(Math.min(D.acc * MK, al * 3.2) / (al || 1)); this.vel.addScaledVector(a, dt); this.acc = a.length();
      E.set(this.pitch, this.yaw, clamp(-s.x * 0.45, -0.55, 0.55), 'YXZ'); this.q.slerp(Cq.setFromEuler(E), 1 - Math.exp(-7 * dt)); void agl; return;
    }
    this.yaw -= s.mx * k; this.pitch = clamp(this.pitch - s.my * k, strike ? -1.35 : -1.571, strike ? 0.9 : 0.6); const want = V(); if (strike) { want.set(0, 0, -s.z).applyEuler(E.set(this.pitch, this.yaw, 0, 'YXZ')).multiplyScalar(VMAX); want.add(V(s.x * VMAX * 0.55, 0, 0).applyAxisAngle(UP, this.yaw)); } else want.set(s.x, 0, s.z).applyAxisAngle(UP, this.yaw).multiplyScalar(VMAX); want.y += s.y * (strike ? 11 : 6); want.add(wind.clone().multiplyScalar(strike ? 0.4 : 0.09)); void agl;
    const a = want.sub(this.vel); const al = a.length(); a.multiplyScalar(Math.min(D.acc * MK, al * 3.2) / (al || 1)); this.vel.addScaledVector(a, dt); this.acc = a.length(); const loc = a.clone().applyAxisAngle(UP, -this.yaw); E.set(clamp(loc.z * 0.05 + (strike ? this.vel.length() * -0.012 : 0), -0.75, 0.75), this.yaw, clamp(-loc.x * 0.05, -0.75, 0.75), 'YXZ'); this.q.slerp(Cq.setFromEuler(E), 1 - Math.exp(-9 * dt));
  }
  /** Acro: rate control, thrust along the body axis, quadratic drag. */
  private acroFly(dt: number, wind: THREE.Vector3) { const D = DRONE[this.type], s = this.stick, MK = this.massK; this.thr = clamp(this.thr - s.z * dt * 0.9 + (s.y > 0 ? dt : s.y < 0 ? -dt : 0) * 0.6, 0, 1); E.set(-s.my * 1.35, -s.x * 2.6 * dt, -s.mx * 1.35, 'YXZ'); this.q.multiply(Bq.setFromEuler(E)).normalize(); const up = V(0, 1, 0).applyQuaternion(this.q); this.vel.addScaledVector(up, this.thr * D.acc * 1.9 * MK * dt); this.vel.y -= 9.81 * dt; const v = this.vel.length(); this.vel.multiplyScalar(1 / (1 + 0.016 * v * dt * 2)); this.vel.addScaledVector(wind, dt * 0.5); this.acc = this.thr * 20; const f = V(0, 0, -1).applyQuaternion(this.q); this.yaw = Math.atan2(-f.x, -f.z); this.pitch = Math.asin(clamp(f.y, -1, 1)); }
  camera(cam: THREE.PerspectiveCamera) { const D = DRONE[this.type]; if (this.external) { const f = V(0, 0, -1).applyQuaternion(this.q); cam.position.copy(this.pos).addScaledVector(f, -11).y += 4; cam.quaternion.copy(this.q).multiply(Bq.setFromAxisAngle(V(1, 0, 0), -0.18)); return; } const strike = this.type === 'fpv' || this.type === 'fiber'; if (strike) { cam.position.set(0, 0.05, -0.16).applyQuaternion(this.q).add(this.pos); if (this.acro) cam.quaternion.copy(this.q).multiply(Bq.setFromAxisAngle(V(1, 0, 0), 0.52)); else { const e = new THREE.Euler().setFromQuaternion(this.q, 'YXZ'); cam.quaternion.setFromEuler(E.set(this.pitch + e.x * 0.25, this.yaw, e.z * 0.8, 'YXZ')); } const j = 0.0016 * (0.4 + this.vel.length() / D.max); cam.quaternion.multiply(Bq.setFromEuler(E.set(gauss() * j, gauss() * j, gauss() * j))); } else { cam.position.copy(this.pos).y -= 0.1; const t = this.g.time; const w = 0.0012 / Math.sqrt(this.zoom); cam.quaternion.setFromEuler(E.set(this.pitch + Math.sin(t * 1.7) * w, this.yaw + Math.sin(t * 1.3) * w, 0, 'YXZ')); } }

  private pilot(dt: number, agl: number, wind: THREE.Vector3) {
    const g = this.g, D = DRONE[this.type], strike = this.type === 'fpv' || this.type === 'fiber';
    this.scan -= dt; if (this.scan < 0) {
      this.scan = 0.5;
      const targetOutOfRange = strike && (this.target?.pos.distanceTo(this.pos) ?? Infinity) > D.range;
      if (!this.target?.alive || targetOutOfRange) {
        this.target = null; if (strike) this.phase = 'climb'; let bs = 1e9;
        for (const t of g.targets(this.f)) {
          if (!t.alive || t.kind === 'air') continue;
          const distance = t.pos.distanceTo(this.pos), d = distance * (t.kind === 'veh' ? 0.5 : 1) * (t === g.player ? 0.75 : 1) + rand(40);
          // Strike drones use their airframe's full engagement range; recon keeps its old scan.
          if (d < bs && (strike ? distance < D.range : d < 900)) { bs = d; this.target = t; }
        }
      }
    }
    const t = this.target; const want = V(); if (!t) { want.set(Math.sin(g.time * 0.4) * 6, agl < 28 ? 3 : 0, Math.cos(g.time * 0.4) * 6); if (this.age > 60) this.fall = true; }
    else {
      const tp = t.chest(V()), d = tp.distanceTo(this.pos), hd = Math.max(0.001, Math.hypot(tp.x - this.pos.x, tp.z - this.pos.z));
      if (this.phase === 'climb' && agl > 17) this.phase = 'cruise';
      // Strike drones pursue an acquired target through cover; impact handling resolves the collision.
      // Recon retains its clear-line requirement before committing to a dive.
      if (this.phase === 'cruise' && hd < 62 && (strike || g.clear(this.pos, tp, t))) { this.phase = 'dive'; if (t === g.player) g.warnDrone(); }
      if (this.phase === 'dive' && (hd > 95 || this.pos.y < tp.y - 3)) this.phase = 'climb';
      if (this.phase === 'climb') want.set((tp.x - this.pos.x) / hd * 7, 9, (tp.z - this.pos.z) / hd * 7); else if (this.phase === 'cruise') { want.set((tp.x - this.pos.x) / hd * 19, clamp(24 - agl, -4, 6), (tp.z - this.pos.z) / hd * 19); if (this.wp) want.add(this.wp); } else { const tt = d / 21; tp.addScaledVector(t.vel, tt * 0.8); const w = 0.8 + d * 0.035; tp.x += (noise(g.time * 1.3, this.seed) - 0.5) * w * 2; tp.z += (noise(this.seed, g.time * 1.3) - 0.5) * w * 2; want.copy(tp).sub(this.pos).normalize().multiplyScalar(D.max * 0.74); } if (this.phase === 'dive' && d < 1.5) { this.boom(this.pos, strike); return; } }
    want.addScaledVector(wind, 0.7); const a = want.sub(this.vel), al = a.length(); a.multiplyScalar(Math.min(D.acc * 0.85, al * 2.6) / (al || 1)); this.vel.addScaledVector(a, dt); this.acc = a.length(); const h = Math.atan2(-this.vel.x, -this.vel.z); this.yaw += wrapPi(h - this.yaw) * Math.min(1, dt * 5); const loc = a.applyAxisAngle(UP, -this.yaw); E.set(clamp(loc.z * 0.05 - this.vel.length() * 0.014, -0.9, 0.7), this.yaw, clamp(-loc.x * 0.05, -0.8, 0.8), 'YXZ'); this.q.slerp(Cq.setFromEuler(E), 1 - Math.exp(-8 * dt));
  }
  drop() {
    const pl = PAYLOADS[this.payload]; if (pl.kind === 'none' || this.payloadCount <= 0 || this.dropCd > 0) return false; this.dropCd = 0.7; if (!this.g.infinite) this.payloadCount--; const p = this.pos.clone(); p.y -= 0.45; const who = this.ai ? this : this.g.player;
    if (pl.kind === 'missile') { const dir = this.vel.lengthSq() > 4 ? this.vel.clone().normalize() : V(0, 0, -1).applyQuaternion(this.q); const aim = p.clone().addScaledVector(dir, 80); this.g.projs.add('missile', p, dir.multiplyScalar(pl.speed), this.f, who, 6, aim, pl.speed, { blast: pl.blast, dmg: pl.direct }); }
    else if (pl.kind === 'mine') this.g.projs.add('mine', p, this.vel.clone(), this.f, who, 40);
    else if (pl.kind === 'airburst') this.g.projs.add('thermo' as never, p, this.vel.clone(), this.f, who, 40, undefined, 0, { grenade: this.payload === 'frag' });
    // The store decides the warhead, not the airframe: a 100 kg bomb used to fall as a copy of an
    // 82 mm mortar bomb because every bomber drop became the same 'heavybomb' projectile.
    else { const heavy = pl.mass >= 10; this.g.projs.add(heavy ? 'heavybomb' : 'vog', p, this.vel.clone(), this.f, who, 30, undefined, 0, { blast: pl.blast, dmg: pl.direct, scale: heavy ? clamp(1.6 + Math.cbrt(pl.mass) * 0.5, 1.8, 3.6) : undefined }); }
    this.g.audio.play('click', { bus: 'ui', gain: 0.5, rate: 0.8 }); return true;
  }
  hurt(d: number, by: Target | null) { if (this.gone) return; this.hp -= d; this.g.w.fx.impact('metal', this.pos, UP, 0.6); if (this.hp <= 0) { if (by === this.g.player) this.g.hitmark(true); if (this.f === 1) this.g.droneKilled(by); if ((this.type === 'fpv' || this.type === 'fiber') && Math.random() < 0.4) this.boom(this.pos); else { this.fall = true; this.alive = false; if (this.piloted) this.g.msg('DRONE HIT: LOSING CONTROL', 'warn'); this.vel.add(V(rand(-3, 3), rand(0, 3), rand(-3, 3))); } } else if (by === this.g.player) this.g.hitmark(false); }
  /** Warhead goes off here. `impact` = it already struck something solid, so it must not fly on as a missile. */
  boom(p: THREE.Vector3, impact = false) {
    if (this.gone) return; const q = p.clone(), pl = PAYLOADS[this.payload], who = this.ai ? this : this.g.player;
    if (pl.kind === 'missile' && this.payloadCount > 0 && !impact) { // the airframe becomes the missile
      const dir = this.vel.lengthSq() > 4 ? this.vel.clone().normalize() : V(0, 0, -1).applyQuaternion(this.q); const aim = q.clone().addScaledVector(dir, 60); this.remove(); this.g.projs.add('missile', q, dir.multiplyScalar(pl.speed), this.f, who, 6, aim, pl.speed, { blast: pl.blast, dmg: pl.direct }); this.g.audio.play('launch', { pos: q, gain: 0.8, rate: 1.2 }); return;
    }
    this.remove(); this.g.explode(q, pl.blast || 2.3, this.f, who, false, this.payload === 'vog' || this.payload === 'frag');
  }
  crash() { if (this.gone) return; this.g.audio.play('ric1', { pos: this.pos, gain: 0.6, rate: 0.6 }); this.g.w.fx.impact('metal', this.pos, UP, 1); this.remove(); }
  remove() { if (this.gone) return; this.gone = true; this.alive = false; this.loop.stop(); this.g.w.scene.remove(this.root); if (this.propDisc) { this.propDisc.geometry.dispose(); this.propDiscMat?.dispose(); } if (this.line) { const l = this.line; setTimeout(() => this.g.w.scene.remove(l), 9000); } this.g.droneGone(this); }
  static impactPoint(g: Game, d: Drone): THREE.Vector3 { const p = d.pos.clone(), v = d.vel.clone(); for (let i = 0; i < 160; i++) { v.y -= 9.81 * 0.05; v.multiplyScalar(1 - 0.003); p.addScaledVector(v, 0.05); if (p.y < g.w.phys.floor(p.x, p.z, p.y + 0.5, 0.5, 0)) break; } return p; }
}
const U = (g: Game) => (g.w.sky.weather === 'clear' ? 0 : 2.4); void M; void Vehicle;
