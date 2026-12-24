import * as THREE from 'three';
import { CELL, CG, HALF, Land } from './land';
import { clamp } from './util';

export type Surf = 'dirt' | 'concrete' | 'wood' | 'metal' | 'brick' | 'flesh' | 'water' | 'glass';
export interface Box { x: number; y: number; z: number; hx: number; hy: number; hz: number; c: number; s: number; surf: Surf; dead?: boolean; owner?: unknown; stamp: number }
export interface Tree { x: number; y: number; z: number; r: number; h: number; type: number; rot: number; cut: boolean; id: number; tint: number }
export interface Hit { t: number; x: number; y: number; z: number; nx: number; ny: number; nz: number; surf: Surf; box: Box | null; tree: Tree | null; thick: number }

/** Static collision: yaw-only oriented boxes and tree trunks in a uniform grid, plus the analytic heightfield. */
export class Phys {
  boxes: (Box[] | undefined)[] = new Array(CG * CG); trees: (Tree[] | undefined)[] = new Array(CG * CG); all: Box[] = [];
  private stamp = 1; hit: Hit = { t: 0, x: 0, y: 0, z: 0, nx: 0, ny: 1, nz: 0, surf: 'dirt', box: null, tree: null, thick: 1 };
  constructor(public land: Land) {}

  addBox(x: number, y: number, z: number, hx: number, hy: number, hz: number, rot: number, surf: Surf, owner?: unknown): Box {
    const b: Box = { x, y, z, hx, hy, hz, c: Math.cos(rot), s: Math.sin(rot), surf, owner, stamp: 0 }; this.all.push(b);
    const ex = Math.abs(b.c) * hx + Math.abs(b.s) * hz, ez = Math.abs(b.s) * hx + Math.abs(b.c) * hz, L = this.land;
    for (let j = L.cell(z - ez); j <= L.cell(z + ez); j++) for (let i = L.cell(x - ex); i <= L.cell(x + ex); i++) (this.boxes[j * CG + i] ??= []).push(b);
    return b;
  }
  removeBox(b: Box) { b.dead = true; }
  addTree(t: Tree) { (this.trees[this.land.cell(t.z) * CG + this.land.cell(t.x)] ??= []).push(t); }

  forBoxes(x: number, z: number, r: number, f: (b: Box) => void) {
    const L = this.land, st = ++this.stamp;
    for (let j = L.cell(z - r); j <= L.cell(z + r); j++) for (let i = L.cell(x - r); i <= L.cell(x + r); i++) { const c = this.boxes[j * CG + i]; if (c) for (let k = 0; k < c.length; k++) { const b = c[k]; if (b.stamp !== st && !b.dead) { b.stamp = st; f(b); } } }
  }
  forTrees(x: number, z: number, r: number, f: (t: Tree) => void) {
    const L = this.land;
    for (let j = L.cell(z - r); j <= L.cell(z + r); j++) for (let i = L.cell(x - r); i <= L.cell(x + r); i++) { const c = this.trees[j * CG + i]; if (c) for (let k = 0; k < c.length; k++) if (!c[k].cut) f(c[k]); }
  }

  /** Nearest hit along a normalised direction; returns shared Hit or null. */
  ray(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, max: number, terrain = true, foliage = true): Hit | null {
    const L = this.land, H = this.hit; let best = max; let got = false; const st = ++this.stamp;
    if (terrain) {
      let t = 0, py = oy - L.h(ox, oz); if (py < 0) py = 0.01; let prev = 0;
      while (t < best) {
        const step = clamp(py * 0.55, 0.35, 14); t = Math.min(best, t + step); const y = oy + dy * t, g = y > 95 ? y - 95 : y - L.h(ox + dx * t, oz + dz * t);
        if (g < 0) { let a = prev, b = t; for (let k = 0; k < 7; k++) { const m = (a + b) / 2; if (oy + dy * m - L.h(ox + dx * m, oz + dz * m) < 0) b = m; else a = m; } best = b; got = true; H.t = b; H.surf = 'dirt'; H.box = null; H.tree = null; H.thick = 9; const n = this._n; L.normal(ox + dx * b, oz + dz * b, n); H.nx = n.x; H.ny = n.y; H.nz = n.z; break; }
        if (t >= best) break; prev = t; py = g; if (dy > 0 && y > 95) break;
      }
    }
    // grid traversal
    let cx = Math.floor((ox + HALF) / CELL), cz = Math.floor((oz + HALF) / CELL); const sx = dx > 0 ? 1 : -1, sz = dz > 0 ? 1 : -1;
    const tdx = Math.abs(dx) > 1e-9 ? CELL / Math.abs(dx) : 1e9, tdz = Math.abs(dz) > 1e-9 ? CELL / Math.abs(dz) : 1e9;
    let tx = Math.abs(dx) > 1e-9 ? ((cx + (dx > 0 ? 1 : 0)) * CELL - HALF - ox) / dx : 1e9, tz = Math.abs(dz) > 1e-9 ? ((cz + (dz > 0 ? 1 : 0)) * CELL - HALF - oz) / dz : 1e9, te = 0;
    for (let g = 0; g < 400 && te < best; g++) {
      if (cx >= 0 && cz >= 0 && cx < CG && cz < CG) {
        const c = this.boxes[cz * CG + cx];
        if (c) for (let k = 0; k < c.length; k++) {
          const b = c[k]; if (b.stamp === st || b.dead) continue; b.stamp = st;
          const rx = ox - b.x, rz = oz - b.z, lx = rx * b.c - rz * b.s, lz = rx * b.s + rz * b.c, ly = oy - b.y, ddx = dx * b.c - dz * b.s, ddz = dx * b.s + dz * b.c;
          let t0 = -1e9, t1 = 1e9, ax = 0, sg = 0;
          { const inv = 1 / (ddx || 1e-12); let a = (-b.hx - lx) * inv, e = (b.hx - lx) * inv; if (a > e) { const q = a; a = e; e = q; } if (a > t0) { t0 = a; ax = 0; sg = ddx > 0 ? -1 : 1; } if (e < t1) t1 = e; }
          { const inv = 1 / (dy || 1e-12); let a = (-b.hy - ly) * inv, e = (b.hy - ly) * inv; if (a > e) { const q = a; a = e; e = q; } if (a > t0) { t0 = a; ax = 1; sg = dy > 0 ? -1 : 1; } if (e < t1) t1 = e; }
          { const inv = 1 / (ddz || 1e-12); let a = (-b.hz - lz) * inv, e = (b.hz - lz) * inv; if (a > e) { const q = a; a = e; e = q; } if (a > t0) { t0 = a; ax = 2; sg = ddz > 0 ? -1 : 1; } if (e < t1) t1 = e; }
          if (t0 < t1 && t0 > 0 && t0 < best) { best = t0; got = true; H.t = t0; H.surf = b.surf; H.box = b; H.tree = null; H.thick = t1 - t0; if (ax === 0) { H.nx = sg * b.c; H.ny = 0; H.nz = -sg * b.s; } else if (ax === 1) { H.nx = 0; H.ny = sg; H.nz = 0; } else { H.nx = sg * b.s; H.ny = 0; H.nz = sg * b.c; } }
        }
        const T = foliage ? this.trees[cz * CG + cx] : undefined; const hh = dx * dx + dz * dz;
        if (T && hh > 1e-6) for (let k = 0; k < T.length; k++) {
          const q = T[k]; if (q.cut) continue; const rx = q.x - ox, rz = q.z - oz; const tc = (rx * dx + rz * dz) / hh; if (tc < 0 || tc > best) continue; const ex = rx - dx * tc, ez = rz - dz * tc, d2 = ex * ex + ez * ez; if (d2 > q.r * q.r) continue; const t = tc - Math.sqrt((q.r * q.r - d2) / hh); const y = oy + dy * t; if (t > 0 && t < best && y > q.y - 1 && y < q.y + q.h * 0.75) { best = t; got = true; H.t = t; H.surf = 'wood'; H.box = null; H.tree = q; H.thick = q.r * 2; H.nx = -ex / q.r; H.nz = -ez / q.r; H.ny = 0; const l = Math.hypot(H.nx, H.nz) || 1; H.nx = -dx * 0.6 + H.nx / l * 0.4; H.nz = -dz * 0.6 + H.nz / l * 0.4; }
        }
      }
      if (tx < tz) { te = tx; tx += tdx; cx += sx; } else { te = tz; tz += tdz; cz += sz; }
    }
    if (!got) return null; H.x = ox + dx * best; H.y = oy + dy * best; H.z = oz + dz * best; return H;
  }
  private _n = new THREE.Vector3();
  /** Line of sight between two points. */
  los(a: THREE.Vector3, b: THREE.Vector3) { const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z, d = Math.sqrt(dx * dx + dy * dy + dz * dz); if (d < 0.3) return true; return !this.ray(a.x, a.y, a.z, dx / d, dy / d, dz / d, d - 0.25); }

  /** Highest walkable surface at (x,z) not above y+step. */
  floor(x: number, z: number, y: number, step: number, r = 0.18) {
    let g = this.land.h(x, z);
    this.forBoxes(x, z, r, b => { const top = b.y + b.hy; if (top > y + step || top <= g) return; const rx = x - b.x, rz = z - b.z; if (Math.abs(rx * b.c - rz * b.s) < b.hx + r && Math.abs(rx * b.s + rz * b.c) < b.hz + r) g = top; });
    return g;
  }
  ceiling(x: number, z: number, y: number) { let m = 1e9; this.forBoxes(x, z, 0.1, b => { const bot = b.y - b.hy; if (bot < y || bot > m) return; const rx = x - b.x, rz = z - b.z; if (Math.abs(rx * b.c - rz * b.s) < b.hx && Math.abs(rx * b.s + rz * b.c) < b.hz) m = bot; }); return m; }
  /** Push an upright cylinder out of walls and trunks. Returns true if anything touched. */
  slide(p: THREE.Vector3, r: number, height: number, step: number, ignore?: unknown) {
    let hit = false;
    for (let it = 0; it < 2; it++) {
      this.forBoxes(p.x, p.z, r + 0.05, b => {
        if (ignore !== undefined && b.owner === ignore) return; if (b.y + b.hy <= p.y + step || b.y - b.hy >= p.y + height) return;
        const rx = p.x - b.x, rz = p.z - b.z; let lx = rx * b.c - rz * b.s, lz = rx * b.s + rz * b.c; const qx = clamp(lx, -b.hx, b.hx), qz = clamp(lz, -b.hz, b.hz); const ex = lx - qx, ez = lz - qz, d2 = ex * ex + ez * ez;
        if (d2 >= r * r) return; hit = true;
        if (d2 > 1e-8) { const d = Math.sqrt(d2), k = r / d; lx = qx + ex * k; lz = qz + ez * k; } else { const px = b.hx + r - Math.abs(lx), pz = b.hz + r - Math.abs(lz); if (px < pz) lx += (lx < 0 ? -1 : 1) * px; else lz += (lz < 0 ? -1 : 1) * pz; }
        p.x = b.x + lx * b.c + lz * b.s; p.z = b.z - lx * b.s + lz * b.c;
      });
      this.forTrees(p.x, p.z, r + 0.6, t => { const R = r + t.r, dx = p.x - t.x, dz = p.z - t.z, d = Math.hypot(dx, dz); if (d < R && d > 1e-5) { p.x = t.x + dx / d * R; p.z = t.z + dz / d * R; hit = true; } });
    }
    const m = HALF - 6; p.x = clamp(p.x, -m, m); p.z = clamp(p.z, -m, m); return hit;
  }
  /** Resolve a small sphere (ragdoll particle, grenade) against boxes. Writes normal into out; returns depth. */
  sphere(p: { x: number; y: number; z: number }, r: number, out: THREE.Vector3): number {
    let depth = 0;
    this.forBoxes(p.x, p.z, r, b => {
      const rx = p.x - b.x, rz = p.z - b.z, lx = rx * b.c - rz * b.s, lz = rx * b.s + rz * b.c, ly = p.y - b.y; const ix = b.hx + r - Math.abs(lx), iy = b.hy + r - Math.abs(ly), iz = b.hz + r - Math.abs(lz);
      if (ix <= 0 || iy <= 0 || iz <= 0) return; const m = Math.min(ix, iy, iz); let nx = 0, ny = 0, nz = 0; if (m === iy) ny = ly < 0 ? -1 : 1; else if (m === ix) nx = lx < 0 ? -1 : 1; else nz = lz < 0 ? -1 : 1;
      const wx = nx * b.c + nz * b.s, wz = -nx * b.s + nz * b.c; p.x += wx * m; p.y += ny * m; p.z += wz * m; out.set(wx, ny, wz); depth = Math.max(depth, m);
    });
    return depth;
  }
}
