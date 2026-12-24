import * as THREE from 'three';
import type { Game } from './game';
import type { Box, Surf } from './phys';
import { fx } from './fx';
import { clamp, rand, V } from './util';
import type { Target } from './combat';

const Y = V(0, 1, 0);
/** One destructible part: a box mesh plus its static collider and a health pool. */
interface Part { mesh: THREE.Mesh; box: Box; hp: number; max: number; hx: number; hy: number; hz: number; mat: THREE.Material }
/** A piece of debris thrown off a destroyed part. Falls, tumbles, settles and becomes cover. */
interface Chunk { mesh: THREE.Mesh; box: Box | null; p: THREE.Vector3; v: THREE.Vector3; w: THREE.Vector3; s: number; settled: boolean }

const matCache = new Map<string, THREE.Material>();
function structMat(key: string, color: number, rough = 0.9, metal = 0): THREE.Material {
  let m = matCache.get(key); if (m) return m; m = fx(new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, vertexColors: false, side: THREE.DoubleSide }), { key: 'struct.' + key, snow: 0.18, wet: 0.22 }); matCache.set(key, m); return m;
}

export type StructKind = 'barn' | 'house' | 'tower';

/**
 * A destructible building: a set of box parts with health, a static collider per part, and
 * physics-driven debris. Bullets chip it, blasts blow parts out, and the wreckage becomes cover.
 * Each part is an independent box, so a hit only damages what it touches.
 */
export class Struct implements Target {
  kind = 'veh' as const; pos = V(); vel = V(); f = 0 as 0 | 1; yaw: number; alive = true; marked = 0; root = new THREE.Group();
  private parts: Part[] = []; private chunks: Chunk[] = []; private g: Game;
  private boxGeo = new THREE.BoxGeometry(1, 1, 1);
  private _size = V(8, 4, 6);
  constructor(g: Game, public type: StructKind, x: number, z: number, yaw: number) {
    this.g = g; this.yaw = yaw;
    const L = g.w.land, y = L.h(x, z); this.pos.set(x, y, z);
    this.root.position.set(x, y, z); this.root.rotation.y = yaw; this.root.updateMatrixWorld(true);
    g.w.scene.add(this.root);
    this.build(type);
  }
  chest(o: THREE.Vector3) { o.set(this.pos.x, this.pos.y + this._size.y * 0.5, this.pos.z); return o; }
  get size() { return this._size; }
  private part(matKey: string, color: number, rough: number, metal: number, lx: number, ly: number, lz: number, sx: number, sy: number, sz: number, hp: number, surf: Surf) {
    const m = structMat(matKey, color, rough, metal);
    const mesh = new THREE.Mesh(this.boxGeo, m); mesh.scale.set(sx, sy, sz); mesh.position.set(lx, ly, lz); mesh.castShadow = mesh.receiveShadow = true; this.root.add(mesh);
    const c = this.root.localToWorld(V(lx, ly, lz));
    const box = this.g.w.phys.addBox(c.x, c.y, c.z, sx / 2, sy / 2, sz / 2, this.yaw, surf, this);
    this.parts.push({ mesh, box, hp, max: hp, hx: sx / 2, hy: sy / 2, hz: sz / 2, mat: m });
  }
  private build(type: StructKind) {
    if (type === 'tower') {
      const H = 14; this._size.set(3, 14, 3);
      this.part('concrete', 0x8f8c84, 0.95, 0, 0, H / 2, 0, 2.6, H, 2.6, 180, 'concrete');
      for (let i = 0; i < 4; i++) { const a = i / 4 * 6.283; this.part('concrete', 0x7d7a72, 0.95, 0, Math.cos(a) * 1.5, H, Math.sin(a) * 1.5, 0.5, 0.5, 0.5, 60, 'concrete'); }
      this.part('concrete', 0x8f8c84, 0.95, 0, 0, H + 0.4, 0, 4, 0.8, 4, 90, 'concrete');
      this.part('metal', 0x3a3d40, 0.6, 0.5, 0, H + 1.2, 0, 2.4, 1.2, 2.4, 50, 'metal');
      this.part('metal', 0x2a2c2e, 0.5, 0.7, 0, H + 2.4, 0, 1.8, 0.7, 1.8, 35, 'metal');
      return;
    }
    const isHouse = type === 'house';
    const W = isHouse ? 7.5 : 8.5, D = isHouse ? 6 : 7, H = isHouse ? 3.2 : 2.9, T = 0.26;
    this._size.set(W, H + 0.5, D);
    this.part('concrete', 0x7c7a73, 0.95, 0, 0, 0.15, 0, W + 0.3, 0.6, D + 0.3, 260, 'concrete');
    const wall: [string, number, number, number] = isHouse ? ['planks', 0xb9a37c, 0.95, 0] : ['planks', 0xa98f68, 0.95, 0];
    const roof: [string, number, number, number] = isHouse ? ['roof', 0x5a3a2e, 0.8, 0.1] : ['roof', 0x4d3b30, 0.8, 0.1];
    const mkWall = (lx: number, lz: number, sx: number, sz: number, hp = 130) => this.part(wall[0], wall[1], wall[2], wall[3], lx, H / 2, lz, sx, H, sz, hp, 'wood');
    mkWall(0, -D / 2, W, T); mkWall(-W / 2, 0, T, D); mkWall(W / 2, 0, T, D);
    const dw = 1.4;
    mkWall(-(W / 2 - dw / 2 - T / 2), D / 2, W - dw - T, T);
    mkWall(W / 2 - dw / 2 - T / 2, D / 2, dw, T);
    this.part('planks', 0x9c8260, 0.95, 0, 0, H * 0.55, D / 2 + T / 2, dw - 0.04, H * 0.95, 0.04, 55, 'wood');
    // Gable roof: two sloped planes meeting at a ridge, sitting flush on the wall tops.
    const rh = 1.7, overhang = 0.35;
    const eaveX = W / 2 + overhang;
    const slopeLen = Math.hypot(eaveX, rh);
    const slopeAng = Math.atan2(rh, eaveX);
    const depth = D + 2 * overhang;
    const thick = 0.14;
    const roofMat = structMat(roof[0], roof[1], roof[2], roof[3]);
    for (const s of [-1, 1]) {
      const cx = s * eaveX / 2, cy = H + rh / 2;
      const rotZ = s > 0 ? -slopeAng : slopeAng - Math.PI;
      const mesh = new THREE.Mesh(this.boxGeo, roofMat);
      mesh.scale.set(slopeLen, thick, depth);
      mesh.position.set(cx, cy, 0);
      mesh.rotation.z = rotZ;
      mesh.castShadow = mesh.receiveShadow = true;
      this.root.add(mesh);
      const c = this.root.localToWorld(V(cx, cy, 0));
      const box = this.g.w.phys.addBox(c.x, c.y, c.z, eaveX / 2, rh / 2, depth / 2, this.yaw, 'wood', this);
      this.parts.push({ mesh, box, hp: 80, max: 80, hx: eaveX / 2, hy: rh / 2, hz: depth / 2, mat: roofMat });
    }
    // ridge cap running along the peak
    this.part('roof', roof[1], roof[2], roof[3], 0, H + rh, 0, 0.34, 0.2, depth, 40, 'wood');
    if (isHouse) this.part('glass', 0x2a2f33, 0.1, 0.2, -W / 2 + 1.6, H * 0.62, -D / 2 - T / 2, 0.9, 0.9, 0.03, 18, 'glass');
  }
  /** Ray against the whole structure (sphere), used by the bullet hit test. */
  ray(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, max: number, pad = 0): number {
    const r = Math.max(this._size.x, this._size.z) * 0.62 + 0.6 + pad;
    const rx = this.pos.x - ox, ry = (this.pos.y + this._size.y * 0.5) - oy, rz = this.pos.z - oz;
    const t = rx * dx + ry * dy + rz * dz;
    if (t < -r || t > max + r) return -1;
    const d = rx * rx + ry * ry + rz * rz - t * t;
    if (d > r * r) return -1;
    return Math.max(0, t - Math.sqrt(Math.max(0, r * r - d)));
  }
  /** Damage the part at point p (bullet) or nearest within a blast radius. */
  hurt(d: number, p: THREE.Vector3, _by: Target | null, blast: THREE.Vector3 | null = null) {
    if (!this.alive || d <= 0) return;
    const hit = this.partNear(p, blast ? 4.5 : 2.8);
    if (!hit) return;
    hit.hp -= d;
    this.g.w.fx.impact('wood', p, V(0, 1, 0), 1.4, 2);
    if (Math.random() < 0.5) this.g.w.fx.spawn(4, p.x, p.y, p.z, rand(-3, 3), rand(1, 4), rand(-3, 3), rand(0.2, 0.5), 0.05, 0.12, 0.5, 0.42, 0.32, 0.8, 2, 1.2, 0, 0.3);
    if (hit.hp <= 0) this.break(hit, blast);
  }
  private partNear(p: THREE.Vector3, r: number): Part | null {
    let best: Part | null = null, bd = r * r + 1e-6;
    for (const q of this.parts) {
      const dx = p.x - q.box.x, dz = p.z - q.box.z;
      if (Math.abs(dx) > q.box.hx + r || Math.abs(dz) > q.box.hz + r) continue;
      const dy = p.y - q.box.y;
      if (Math.abs(dy) > q.box.hy + r + 2) continue;
      const d = dx * dx + dy * dy * 0.6 + dz * dz;
      if (d < bd) { bd = d; best = q; }
    }
    return best;
  }
  private break(q: Part, blast: THREE.Vector3 | null) {
    const g = this.g, idx = this.parts.indexOf(q); if (idx < 0) return;
    this.parts.splice(idx, 1);
    g.w.phys.removeBox(q.box);
    q.mesh.visible = false;
    const n = clamp(Math.round((q.hx * 2 * q.hy * 2 * q.hz * 2) * 0.5), 2, 14);
    for (let i = 0; i < n; i++) this.spawnChunk(q, blast);
    if (this.parts.length === 0) this.alive = false;
  }
  private spawnChunk(q: Part, blast: THREE.Vector3 | null) {
    const g = this.g;
    const sx = q.hx * 2 * rand(0.25, 0.6), sy = q.hy * 2 * rand(0.25, 0.6), sz = q.hz * 2 * rand(0.25, 0.6);
    const lx = rand(-q.hx, q.hx), ly = rand(-q.hy, q.hy), lz = rand(-q.hz, q.hz);
    const p = this.root.localToWorld(V(q.mesh.position.x + lx, q.mesh.position.y + ly, q.mesh.position.z + lz));
    const mesh = new THREE.Mesh(this.boxGeo, q.mat); mesh.scale.set(sx, sy, sz); mesh.position.copy(p); mesh.castShadow = mesh.receiveShadow = true; this.root.add(mesh);
    let v: THREE.Vector3;
    if (blast) { const d = p.clone().sub(blast); const L = d.length() || 1; v = d.normalize().multiplyScalar(rand(6, 22) * (1 - clamp(L / 12, 0, 0.7))).add(V(rand(-2, 2), rand(4, 14), rand(-2, 2))); }
    else v = V(rand(-4, 4), rand(3, 9), rand(-4, 4));
    const w = V(rand(-9, 9), rand(-9, 9), rand(-9, 9));
    const box = (Math.min(sx, sy, sz) > 0.42) ? g.w.phys.addBox(p.x, p.y, p.z, sx / 2, sy / 2, sz / 2, this.yaw, 'concrete', this) : null;
    this.chunks.push({ mesh, box, p, v, w, s: Math.max(sx, sy, sz), settled: false });
  }
  update(dt: number) {
    const P = this.g.w.phys;
    for (const c of this.chunks) {
      if (c.settled) continue;
      c.v.y -= 9.81 * dt; c.v.multiplyScalar(1 - dt * 0.18);
      c.p.addScaledVector(c.v, dt);
      const n = P.sphere(c.p, c.s * 0.5, Y); if (n > 0) { c.v.multiplyScalar(0.5); c.w.multiplyScalar(0.5); }
      const f = P.floor(c.p.x, c.p.z, c.p.y, 0.35);
      if (c.p.y < f) { c.p.y = f; if (c.v.y < -1.5) { c.v.y = -c.v.y * 0.22; c.v.x *= 0.6; c.v.z *= 0.6; c.w.multiplyScalar(0.6); } else { c.v.multiplyScalar(0.82); c.w.multiplyScalar(0.86); } }
      c.mesh.position.copy(c.p);
      c.mesh.rotateX(c.w.x * dt); c.mesh.rotateY(c.w.y * dt); c.mesh.rotateZ(c.w.z * dt);
      if (c.v.lengthSq() < 0.05 && Math.abs(c.w.x) + Math.abs(c.w.y) + Math.abs(c.w.z) < 0.4) c.settled = true;
    }
  }
  cull(eye: THREE.Vector3) { this.root.visible = this.pos.distanceToSquared(eye) < 1900 * 1900; }
  remove() {
    for (const q of this.parts) this.g.w.phys.removeBox(q.box);
    for (const c of this.chunks) { if (c.box) this.g.w.phys.removeBox(c.box); this.root.remove(c.mesh); }
    this.g.w.scene.remove(this.root);
  }
}
