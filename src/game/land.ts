import { clamp, fbm, lerp, noise, rng, smooth } from './util';

export const WORLD = 4096, HALF = 2048, HN = 2049, HS = 2, CN = 2048, CELL = 16, CG = 256;
export const WATER = 5.2;

export interface Poi { id: string; name: string; x: number; z: number; r: number; kind: string }
/** The fictional Zarechensk district. */
export const POIS: Poi[] = [
  { id: 'sosnovka', name: 'Sosnovka', x: -900, z: 480, r: 190, kind: 'village' },
  { id: 'berezovka', name: 'Berezovka', x: -1250, z: -880, r: 150, kind: 'village' },
  { id: 'zarechensk', name: 'Zarechensk', x: 620, z: -260, r: 260, kind: 'town' },
  { id: 'kombinat', name: 'Kombinat No. 7', x: 1330, z: 560, r: 210, kind: 'factory' },
  { id: 'aerodrom', name: 'Airfield Yuzhny', x: 1180, z: -1330, r: 260, kind: 'airfield' },
  { id: 'most', name: 'Volkhovka Bridge', x: 212, z: -92, r: 90, kind: 'bridge' },
  { id: 'vysota', name: 'Height 112.4', x: 640, z: 1010, r: 110, kind: 'radar' },
  { id: 'luch', name: 'Krasny Luch Farm', x: 1360, z: 1500, r: 150, kind: 'farm' },
  { id: 'pogost', name: 'Pogost', x: -1500, z: 1330, r: 120, kind: 'church' },
  { id: 'west', name: 'West Trench Line', x: -420, z: 0, r: 160, kind: 'trench' },
  { id: 'east', name: 'East Trench Line', x: -150, z: 0, r: 160, kind: 'trench' },
  { id: 'les', name: 'Forest Depot', x: -260, z: -1420, r: 120, kind: 'depot' },
];
export const poi = (id: string) => POIS.find(p => p.id === id)!;

export interface Road { pts: [number, number][]; w: number; asphalt: boolean }
export const ROADS: Road[] = [
  { w: 7, asphalt: true, pts: [[-2048, 260], [-1500, 330], [-1100, 440], [-900, 480], [-700, 430], [-420, 210], [-150, 40], [60, -60], [212, -92], [380, -130], [620, -260], [900, -240], [1200, 0], [1500, 120], [2048, 150]] },
  { w: 6, asphalt: true, pts: [[620, -260], [700, -560], [900, -900], [1080, -1160], [1180, -1230]] },
  { w: 5.5, asphalt: true, pts: [[1200, 0], [1270, 250], [1330, 430], [1330, 700], [1300, 1000], [1360, 1380], [1360, 1620]] },
  { w: 4.2, asphalt: false, pts: [[-900, 480], [-1050, 800], [-1350, 1100], [-1500, 1330], [-1620, 1700], [-1700, 2048]] },
  { w: 4.2, asphalt: false, pts: [[-1100, 440], [-1230, 100], [-1180, -400], [-1250, -880], [-1400, -1300], [-1450, -2048]] },
  { w: 4, asphalt: false, pts: [[-1250, -880], [-900, -1100], [-560, -1330], [-260, -1420], [80, -1380], [500, -1150], [900, -900]] },
  { w: 4, asphalt: false, pts: [[380, -130], [500, 120], [560, 600], [600, 940], [800, 1240], [1050, 1420], [1360, 1500]] },
  { w: 3.6, asphalt: false, pts: [[-700, 430], [-560, 760], [-430, 1150], [-60, 1300], [300, 1290], [520, 1130], [600, 940]] },
];
export const riverX = (z: number) => 212 + Math.sin(z * 0.0021 + 0.19) * 170 + Math.sin(z * 0.0056 + 0.52) * 55;

type Seg = [number, number, number, number]; // trench segments
/** Everything `generate()` produces, in a form that survives `postMessage` (typed arrays are transferred). */
export interface LandData {
  base: Float32Array; ctrl: Uint8Array;
  trenches: Seg[]; trenchLines: [number, number][][]; craters: number[];
}

export class Land {
  base = new Float32Array(HN * HN);
  /** r asphalt, g mud/dirt, b forest floor, a ploughed */
  ctrl = new Uint8Array(CN * CN * 4);
  trenches: Seg[] = []; trenchLines: [number, number][][] = [];
  private tCells: (number[] | undefined)[] = new Array(CG * CG);
  craters: number[] = []; // x,z,r,d
  private cCells: (number[] | undefined)[] = new Array(CG * CG);

  /** Everything generation produced, ready to hand to another thread. */
  data(): LandData { return { base: this.base, ctrl: this.ctrl, trenches: this.trenches, trenchLines: this.trenchLines, craters: this.craters }; }

  /**
   * Take a terrain generated elsewhere (see `land.worker.ts`) and rebuild the two lookup tables that
   * `generate()` fills in passing: the trench cells and the crater cells. Both are pure functions of the
   * segment and crater lists, so nothing is lost by handing over only the geometry.
   */
  adopt(d: LandData) {
    this.base = d.base as typeof this.base; this.ctrl = d.ctrl as typeof this.ctrl;   // transferred buffers, not copied
    this.trenches = d.trenches; this.trenchLines = d.trenchLines; this.craters = d.craters;
    this.tCells = new Array(CG * CG) as (number[] | undefined)[];
    this.cCells = new Array(CG * CG) as (number[] | undefined)[];
    for (let id = 0; id < this.trenches.length; id++) {
      const t = this.trenches[id], m = 4;
      for (let cz = this.cell(Math.min(t[1], t[3]) - m); cz <= this.cell(Math.max(t[1], t[3]) + m); cz++)
        for (let cx = this.cell(Math.min(t[0], t[2]) - m); cx <= this.cell(Math.max(t[0], t[2]) + m); cx++)
          (this.tCells[cz * CG + cx] ??= []).push(id);
    }
    for (let id = 0; id < this.craters.length; id += 4) {
      const x = this.craters[id], z = this.craters[id + 1], R = this.craters[id + 2] * 1.7;
      for (let cz = this.cell(z - R); cz <= this.cell(z + R); cz++)
        for (let cx = this.cell(x - R); cx <= this.cell(x + R); cx++)
          (this.cCells[cz * CG + cx] ??= []).push(id);
    }
  }

  generate() {
    const N4 = 1025, h4 = new Float32Array(N4 * N4);
    for (let j = 0; j < N4; j++) for (let i = 0; i < N4; i++) {
      const x = i * 4 - HALF, z = j * 4 - HALF;
      let h = 9 + (fbm(x * 0.0011 + 5.2, z * 0.0011 + 8.8, 5) - 0.42) * 58 + (fbm(x * 0.007, z * 0.007, 3) - 0.5) * 5;
      h = Math.max(h, 8 + (h - 8) * 0.25);
      const hv = Math.hypot(x - 640, z - 1010); h += 26 * Math.exp(-(hv * hv) / (2 * 190 * 190));
      const f = 1 - smooth(260, 620, Math.abs(x + 285)); if (Math.abs(z) < 1100) h = lerp(h, 13 + (fbm(x * 0.004, z * 0.004, 3) - 0.5) * 9, f * (1 - smooth(800, 1100, Math.abs(z))));
      for (const p of POIS) if (p.kind !== 'trench' && p.kind !== 'bridge' && p.kind !== 'radar') { const d = Math.hypot(x - p.x, z - p.z); if (d < p.r * 1.7) h = lerp(h, 13 + (fbm(p.x * 0.01, p.z * 0.01, 2) - 0.5) * 8 + (fbm(x * 0.006, z * 0.006, 2) - 0.5) * (p.kind === 'airfield' ? 0.4 : 3), 1 - smooth(p.r * 0.9, p.r * 1.7, d)); }
      h4[j * N4 + i] = h;
    }
    // Catmull-Rom style upsample to 2 m
    const at = (i: number, j: number) => h4[clamp(j, 0, N4 - 1) * N4 + clamp(i, 0, N4 - 1)];
    for (let j = 0; j < HN; j++) for (let i = 0; i < HN; i++) {
      const a = i >> 1, b = j >> 1, ox = i & 1, oz = j & 1; let v;
      if (!ox && !oz) v = at(a, b);
      else if (ox && !oz) v = (-at(a - 1, b) + 9 * at(a, b) + 9 * at(a + 1, b) - at(a + 2, b)) / 16;
      else if (!ox) v = (-at(a, b - 1) + 9 * at(a, b) + 9 * at(a, b + 1) - at(a, b + 2)) / 16;
      else v = (at(a, b) + at(a + 1, b) + at(a, b + 1) + at(a + 1, b + 1)) / 4;
      const x = i * HS - HALF, z = j * HS - HALF; const d = Math.abs(x - riverX(z)); const w = 13 + 5 * noise(z * 0.01, 3);
      if (d < 130) { v = lerp(Math.min(v, WATER + 3.2 + d * 0.05), v, smooth(w + 12, 130, d)); v = lerp(WATER - 1.7, v, smooth(w * 0.55, w + 9, d)); }
      this.base[j * HN + i] = v;
    }
    this.paintGround(); this.carveRoads(); this.digTrenches(); this.shellGround();
  }

  private paintGround() {
    const c = this.ctrl;
    for (let j = 0; j < CN; j++) for (let i = 0; i < CN; i++) {
      const x = i * 2 - HALF + 1, z = j * 2 - HALF + 1, k = (j * CN + i) * 4;
      let f = fbm(x * 0.0023 + 31, z * 0.0023 + 12, 3); f = smooth(0.53, 0.575, f + (noise(x * 0.03, z * 0.03) - 0.5) * 0.05);
      if (Math.abs(x + 285) < 330 && Math.abs(z) < 950) f *= smooth(230, 330, Math.abs(x + 285)) * 0.9;
      for (const p of POIS) if (p.kind !== 'trench' && p.kind !== 'depot') { const d = Math.hypot(x - p.x, z - p.z); if (d < p.r * 1.25) f *= smooth(p.r * 0.95, p.r * 1.25, d); }
      if (Math.abs(x - riverX(z)) < 45) f *= smooth(26, 45, Math.abs(x - riverX(z)));
      c[k + 2] = f * 255;
      // agricultural plots: large quads with a consistent state
      const ang = 0.18, px = (x * Math.cos(ang) + z * Math.sin(ang)) / 330, pz = (z * Math.cos(ang) - x * Math.sin(ang)) / 210; const id = noise(Math.floor(px) * 7.3 + 100, Math.floor(pz) * 5.1 + 50);
      const ex = Math.min(px - Math.floor(px), Math.ceil(px) - px) * 330, ez = Math.min(pz - Math.floor(pz), Math.ceil(pz) - pz) * 210;
      c[k + 3] = id > 0.62 && f < 0.05 ? smooth(5, 9, Math.min(ex, ez)) * 235 : 0;
      const wet = Math.abs(x - riverX(z)); let mud = wet < 34 ? 1 - smooth(18, 34, wet) : 0; mud = Math.max(mud, smooth(0.66, 0.8, fbm(x * 0.02, z * 0.02, 3)) * 0.75);
      if (Math.abs(x + 285) < 260 && Math.abs(z) < 900) mud = Math.max(mud, smooth(0.35, 0.62, fbm(x * 0.025 + 7, z * 0.025, 4)) * (1 - smooth(170, 260, Math.abs(x + 285))));
      for (const p of POIS) if (p.kind === 'factory' || p.kind === 'town' || p.kind === 'farm') { const d = Math.hypot(x - p.x, z - p.z); if (d < p.r) mud = Math.max(mud, smooth(0.42, 0.6, noise(x * 0.06, z * 0.06)) * 0.8 * (1 - d / p.r)); }
      c[k + 1] = mud * 255;
    }
  }

  private carveRoads() {
    for (const r of ROADS) {
      // smoothed spline of the road with its own gentle profile
      const P: [number, number, number][] = [];
      for (let s = 0; s < r.pts.length - 1; s++) {
        const p0 = r.pts[Math.max(0, s - 1)], p1 = r.pts[s], p2 = r.pts[s + 1], p3 = r.pts[Math.min(r.pts.length - 1, s + 2)]; const n = Math.ceil(Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) / 10);
        for (let k = 0; k < n; k++) { const t = k / n, f = (a: number, b: number, c: number, d: number) => 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t); const x = f(p0[0], p1[0], p2[0], p3[0]), z = f(p0[1], p1[1], p2[1], p3[1]); P.push([x, z, this.baseAt(x, z)]); }
      }
      const e = r.pts[r.pts.length - 1]; P.push([e[0], e[1], this.baseAt(e[0], e[1])]);
      r.pts = P.map(p => [p[0], p[1]]);
      for (let k = 0; k < 6; k++) for (let i = 1; i < P.length - 1; i++) P[i][2] = (P[i - 1][2] + P[i][2] * 2 + P[i + 1][2]) / 4;
      for (const p of P) { const d = Math.abs(p[0] - riverX(p[1])); if (d < 96) { const k = 1 - smooth(44, 96, d); p[2] = lerp(p[2], WATER + 3.5, k); } }
      const R = r.w / 2, reach = R + 9;
      for (let s = 0; s < P.length - 1; s++) {
        const [ax, az, ah] = P[s], [bx, bz, bh] = P[s + 1]; const L2 = (bx - ax) ** 2 + (bz - az) ** 2; const spanBridge = Math.abs(ax - riverX(az)) < 64 && Math.abs(bx - riverX(bz)) < 64;
        const i0 = clamp(Math.floor((Math.min(ax, bx) - reach + HALF) / 2), 0, HN - 1), i1 = clamp(Math.ceil((Math.max(ax, bx) + reach + HALF) / 2), 0, HN - 1), j0 = clamp(Math.floor((Math.min(az, bz) - reach + HALF) / 2), 0, HN - 1), j1 = clamp(Math.ceil((Math.max(az, bz) + reach + HALF) / 2), 0, HN - 1);
        for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
          const x = i * 2 - HALF, z = j * 2 - HALF; const t = clamp(((x - ax) * (bx - ax) + (z - az) * (bz - az)) / L2, 0, 1); const d = Math.hypot(x - ax - (bx - ax) * t, z - az - (bz - az) * t);
          if (d < reach && !spanBridge) { const k = j * HN + i; const dr = Math.abs(x - riverX(z)); if (dr > 52) { const e = smooth(52, 78, dr); this.base[k] = lerp(this.base[k], lerp(ah, bh, t) + (r.asphalt ? 0.12 : -0.05), smooth(R + 0.5, reach, d) * e); } }
          if (i < CN && j < CN) {
            const cx = x + 1, cz = z + 1; const t2 = clamp(((cx - ax) * (bx - ax) + (cz - az) * (bz - az)) / L2, 0, 1); const d2 = Math.hypot(cx - ax - (bx - ax) * t2, cz - az - (bz - az) * t2); if (Math.abs(cx - riverX(cz)) < 56) continue; const q = (j * CN + i) * 4; const a = 1 - smooth(R - 0.6, R + 0.9, d2), b = 1 - smooth(R + 0.4, R + 3.6, d2);
            if (b > 0) { if (r.asphalt) this.ctrl[q] = Math.max(this.ctrl[q], a * 255); this.ctrl[q + 1] = Math.max(this.ctrl[q + 1], b * (r.asphalt ? 170 : 255)); this.ctrl[q + 2] *= 1 - b; this.ctrl[q + 3] *= 1 - b; }
          }
        }
      }
    }
    const ap = poi('aerodrom'); this.apron(ap.x, ap.z, 420, 21); this.apron(ap.x + 40, ap.z + 95, 150, 26); this.apron(poi('kombinat').x, poi('kombinat').z, 95, 62);
  }
  private apron(x: number, z: number, hx: number, hz: number) {
    const y = this.baseAt(x, z);
    for (let j = Math.floor((z - hz - 16 + HALF) / 2); j < (z + hz + 16 + HALF) / 2; j++) for (let i = Math.floor((x - hx - 16 + HALF) / 2); i < (x + hx + 16 + HALF) / 2; i++) {
      if (i < 0 || j < 0 || i >= CN || j >= CN) continue; const d = Math.max(Math.abs(i * 2 - HALF - x) - hx, Math.abs(j * 2 - HALF - z) - hz); const k = j * HN + i, q = (j * CN + i) * 4;
      this.base[k] = lerp(y, this.base[k], smooth(0, 16, d)); if (d < 1) { this.ctrl[q] = 255; this.ctrl[q + 1] = 60; } if (d < 10) { this.ctrl[q + 2] = 0; this.ctrl[q + 3] = 0; }
    }
  }

  private digTrenches() {
    const r = rng(99);
    const zig = (x: number, z0: number, z1: number, amp: number) => { const p: [number, number][] = []; let s = 1; for (let z = z0; z < z1; z += 11 + r() * 5) { p.push([x + s * amp * (0.6 + r() * 0.8) + Math.sin(z * 0.012) * 16, z]); s = -s; } return p; };
    const add = (p: [number, number][]) => {
      this.trenchLines.push(p);
      for (let i = 0; i < p.length - 1; i++) {
        const s: Seg = [p[i][0], p[i][1], p[i + 1][0], p[i + 1][1]]; const id = this.trenches.push(s) - 1; const m = 4;
        for (let cz = this.cell(Math.min(s[1], s[3]) - m); cz <= this.cell(Math.max(s[1], s[3]) + m); cz++) for (let cx = this.cell(Math.min(s[0], s[2]) - m); cx <= this.cell(Math.max(s[0], s[2]) + m); cx++) (this.tCells[cz * CG + cx] ??= []).push(id);
      }
    };
    const gap = (x: number, z0: number, z1: number) => { let z = z0; while (z < z1) { const e = Math.min(z1, z + 230 + r() * 120); add(zig(x, z, e, 3.4)); z = e + 16; } };
    gap(-420, -820, 60); gap(-420, 260, 820); gap(-150, -820, -10); gap(-150, 100, 820);
    // communication trenches running to the rear
    for (const z of [-600, -300, -40, 330, 600]) { const p: [number, number][] = []; for (let k = 0; k < 8; k++) p.push([-424 - k * 11 + Math.sin((z) * 0.012) * 16, z + (k % 2 ? 4 : -4)]); add(p); const q: [number, number][] = []; for (let k = 0; k < 8; k++) q.push([-146 + k * 11 + Math.sin((z) * 0.012) * 16, z - 60 + (k % 2 ? 4 : -4)]); add(q); }
    const v = poi('vysota'); const ring: [number, number][] = []; for (let a = 0.5; a < 5.6; a += 0.38) ring.push([v.x + Math.cos(a) * (58 + (a * 10 % 2 > 1 ? 4 : 0)), v.z + Math.sin(a) * 58]); add(ring);
    const m = poi('most'); add(zig(m.x + 62, m.z - 95, m.z - 24, 3)); add(zig(m.x + 62, m.z + 14, m.z + 80, 3));
    const s = poi('sosnovka'); add(zig(s.x + 200, s.z - 110, s.z - 55, 3)); add(zig(s.x + 205, s.z - 20, s.z + 90, 3));
    const l = poi('les'); add(zig(l.x - 60, l.z + 25, l.z + 110, 3)); add(zig(l.x + 60, l.z - 100, l.z - 30, 3));
  }
  private shellGround() {
    const r = rng(4242);
    for (let i = 0; i < 620; i++) { const x = -285 + (r() + r() - 1) * 230, z = (r() * 2 - 1) * 860; if (this.trenchDist(x, z) < 3.4 || this.ctrlAt(x, z, 0) > 40) continue; const R = 1.3 + r() * r() * 4.6; this.addCrater(x, z, R, R * 0.3); }
    for (const id of ['sosnovka', 'zarechensk', 'kombinat', 'vysota', 'most', 'aerodrom']) { const p = poi(id); for (let i = 0; i < 26; i++) { const a = r() * 6.28, d = p.r * (0.55 + r() * 0.8); const x = p.x + Math.cos(a) * d, z = p.z + Math.sin(a) * d; if (Math.abs(x - riverX(z)) < 30 || this.ctrlAt(x, z, 0) > 30) continue; const R = 1.3 + r() * 2.6; this.addCrater(x, z, R, R * 0.28); } }
  }

  cell(v: number) { return clamp(Math.floor((v + HALF) / CELL), 0, CG - 1); }
  addCrater(x: number, z: number, r: number, d: number) {
    const id = this.craters.push(x, z, r, d) - 4; const R = r * 1.7;
    for (let cz = this.cell(z - R); cz <= this.cell(z + R); cz++) for (let cx = this.cell(x - R); cx <= this.cell(x + R); cx++) (this.cCells[cz * CG + cx] ??= []).push(id);
    for (let j = Math.floor((z - R + HALF) / 2); j <= (z + R + HALF) / 2; j++) for (let i = Math.floor((x - R + HALF) / 2); i <= (x + R + HALF) / 2; i++) {
      if (i < 0 || j < 0 || i >= CN || j >= CN) continue; const q = (j * CN + i) * 4; const f = 1 - smooth(r * 0.9, R, Math.hypot(i * 2 - HALF + 1 - x, j * 2 - HALF + 1 - z)); this.ctrl[q + 1] = Math.max(this.ctrl[q + 1], f * 235);
    }
  }
  ctrlAt(x: number, z: number, ch: number) { const i = clamp(Math.floor((x + HALF) / 2), 0, CN - 1), j = clamp(Math.floor((z + HALF) / 2), 0, CN - 1); return this.ctrl[(j * CN + i) * 4 + ch]; }

  baseAt(x: number, z: number) {
    const fx = clamp((x + HALF) / HS, 0, HN - 1.001), fz = clamp((z + HALF) / HS, 0, HN - 1.001), i = fx | 0, j = fz | 0, u = fx - i, v = fz - j, b = this.base, k = j * HN + i;
    return (b[k] * (1 - u) + b[k + 1] * u) * (1 - v) + (b[k + HN] * (1 - u) + b[k + HN + 1] * u) * v;
  }
  trenchDist(x: number, z: number) {
    const L = this.tCells[this.cell(z) * CG + this.cell(x)]; if (!L) return 99; let m = 99;
    for (let i = 0; i < L.length; i++) { const s = this.trenches[L[i]]; const dx = s[2] - s[0], dz = s[3] - s[1]; const t = clamp(((x - s[0]) * dx + (z - s[1]) * dz) / (dx * dx + dz * dz), 0, 1); const d = Math.hypot(x - s[0] - dx * t, z - s[1] - dz * t); if (d < m) m = d; }
    return m;
  }
  /** 0..1 bare earth amount of last height query */
  dirt = 0;
  h(x: number, z: number) {
    let y = this.baseAt(x, z); this.dirt = 0; const c = this.cell(z) * CG + this.cell(x);
    const C = this.cCells[c];
    if (C) { let dn = 0, up = 0; for (let i = 0; i < C.length; i++) { const k = C[i], r = this.craters[k + 2], dx = x - this.craters[k], dz = z - this.craters[k + 1], d = Math.sqrt(dx * dx + dz * dz) / r; if (d < 1.7) { const D = this.craters[k + 3]; if (d < 1) dn = Math.max(dn, D * (1 - d * d)); up = Math.max(up, D * 0.32 * Math.exp(-((d - 1.05) ** 2) * 14)); this.dirt = Math.max(this.dirt, 1 - smooth(1, 1.7, d)); } } y += up - dn; }
    if (this.tCells[c]) { const d = this.trenchDist(x, z); if (d < 3.6) { y += -1.85 * (1 - smooth(0.72, 1.3, d)) + 0.42 * Math.exp(-((d - 1.95) ** 2) * 2.6); this.dirt = Math.max(this.dirt, 1 - smooth(2.2, 3.6, d)); } }
    return y;
  }
  normal(x: number, z: number, out: { set(x: number, y: number, z: number): any }, e = 0.6) {
    const a = this.h(x - e, z) - this.h(x + e, z), b = this.h(x, z - e) - this.h(x, z + e), l = 1 / Math.hypot(a, 2 * e, b); out.set(a * l, 2 * e * l, b * l);
  }
  inTrench(x: number, z: number) { return this.trenchDist(x, z) < 1.1; }
}
