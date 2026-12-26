import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { flatten, flattenParts, flattenMaterials, models, tex } from './assets';
import { fx } from './fx';
import { fbm, noise, V } from './util';

type G = THREE.BufferGeometry;
const col = (g: G, c: number | [number, number, number], k = 1): G => { const q = Array.isArray(c) ? new THREE.Color(...c) : new THREE.Color(c); const n = g.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) a.set([q.r * k, q.g * k, q.b * k], i * 3); g.setAttribute('color', new THREE.BufferAttribute(a, 3)); return g.index ? g.toNonIndexed() : g; };
/** Box with bevelled long edges – reads as machined metal instead of a cube. */
function bev(w: number, h: number, l: number, b = 0.012): G { const s = new THREE.Shape(); const x = w / 2, y = h / 2; b = Math.min(b, x * 0.45, y * 0.45); s.moveTo(-x + b, -y); s.lineTo(x - b, -y); s.lineTo(x, -y + b); s.lineTo(x, y - b); s.lineTo(x - b, y); s.lineTo(-x + b, y); s.lineTo(-x, y - b); s.lineTo(-x, -y + b); const g = new THREE.ExtrudeGeometry(s, { depth: l, bevelEnabled: false }); g.translate(0, 0, -l / 2); return g; }
/** Side profile (z,y) extruded across width. */
function prof(p: [number, number][], w: number, bv = 0): G { const s = new THREE.Shape(p.map(q => new THREE.Vector2(q[0], q[1]))); const g = new THREE.ExtrudeGeometry(s, { depth: w - bv * 2, bevelEnabled: bv > 0, bevelSize: bv, bevelThickness: bv, bevelSegments: 1, curveSegments: 10 }); g.translate(0, 0, -w / 2 + bv); g.rotateY(-Math.PI / 2); return g; }
const cyl = (r0: number, r1: number, l: number, s = 14, ax: 'z' | 'x' | 'y' = 'z'): G => { const g = new THREE.CylinderGeometry(r1, r0, l, s); if (ax === 'z') g.rotateX(-Math.PI / 2); if (ax === 'x') g.rotateZ(Math.PI / 2); return g; };
const mv = (g: G, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): G => { if (rx || ry || rz) g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ'))); g.translate(x, y, z); return g; };
/** Merges geometries with heterogeneous attributes: extra channels are dropped and missing ones are filled so mixed sources combine cleanly. */
const merge = (a: G[]) => { const KEYS = ['position', 'normal', 'uv', 'color'], parts: G[] = []; for (const g of a) { for (const k of Object.keys(g.attributes)) if (!KEYS.includes(k)) g.deleteAttribute(k); if (!g.attributes.position) continue; const have = Object.keys(g.attributes); if (!have.includes('normal')) g.computeVertexNormals(); for (const k of KEYS) if (!have.includes(k)) g.setAttribute(k, new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * (k === 'uv' ? 2 : 3)), k === 'uv' ? 2 : 3)); parts.push(g); } const out = parts.map(g => (g.index ? g.toNonIndexed() : g)); return mergeGeometries(out) ?? parts[0]!; };

/** World-scale box projected UVs so vehicle paint keeps a constant texel density. */
function boxUV(g: G, k: number) { const p = g.attributes.position, n = g.attributes.normal, u = new Float32Array(p.count * 2); for (let i = 0; i < p.count; i++) { const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i)); if (ax > ay && ax > az) { u[i * 2] = p.getZ(i) * k; u[i * 2 + 1] = p.getY(i) * k; } else if (ay > az) { u[i * 2] = p.getX(i) * k; u[i * 2 + 1] = p.getZ(i) * k; } else { u[i * 2] = p.getX(i) * k; u[i * 2 + 1] = p.getY(i) * k; } } g.setAttribute('uv', new THREE.BufferAttribute(u, 2)); return g; }

// ───────────────────────────── camouflage textures
export function camo(kind: 0 | 1): THREE.CanvasTexture {
  const S = 512, c = document.createElement('canvas'); c.width = c.height = S; const g = c.getContext('2d')!, im = g.createImageData(S, S); const P = kind === 0 ? [[104, 110, 74], [66, 78, 46], [128, 116, 84], [40, 42, 32]] : [[136, 118, 86], [96, 82, 58], [112, 112, 84], [62, 52, 40]]; const q = kind === 0 ? 4 : 1; const w = (a: number) => ((a % S) + S) % S;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const X = Math.floor(w(x) / q) * q, Y = Math.floor(w(y) / q) * q; const bl = (f: (x: number, y: number) => number) => { const u = X / S, v = Y / S; return f(X, Y) * (1 - u) * (1 - v) + f(X - S, Y) * u * (1 - v) + f(X, Y - S) * (1 - u) * v + f(X - S, Y - S) * u * v; }; const n = bl((a, b) => fbm(a / 62 + 40, b / 44 + 40, 3)) + (kind === 0 ? (noise(X * 0.31, Y * 0.31) - 0.5) * 0.16 : 0), m = bl((a, b) => fbm(a / 40 + 90, b / 30 + 60, 3)); const k = m > 0.585 ? 3 : n < 0.44 ? 1 : n > 0.56 ? 2 : 0; const f = 0.86 + ((x + y) % 3 ? 0.08 : 0) + Math.random() * 0.12, i = (y * S + x) * 4; im.data[i] = P[k][0] * f; im.data[i + 1] = P[k][1] * f; im.data[i + 2] = P[k][2] * f; im.data[i + 3] = 255; }
  g.putImageData(im, 0, 0); const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}

let gunMat: THREE.MeshStandardMaterial, vehMat: THREE.MeshStandardMaterial, vehMat2: THREE.MeshStandardMaterial, wreckMat: THREE.MeshStandardMaterial, vehMatDS: THREE.MeshStandardMaterial, vehMat2DS: THREE.MeshStandardMaterial, wreckMatDS: THREE.MeshStandardMaterial, akmMat: THREE.MeshStandardMaterial, droneMat: THREE.MeshStandardMaterial; const cache: Record<string, G> = {};
export interface GunModel { geo: G; mat: THREE.Material | THREE.Material[]; muzzle: THREE.Vector3; grip: THREE.Vector3; fore: THREE.Vector3; sight: THREE.Vector3; mag?: { geo: G; pos: THREE.Vector3; mat?: THREE.Material }; bolt?: THREE.Vector3; eject: THREE.Vector3; butt: number; hip: THREE.Vector3; adsZ: number }
export const GUNS: Record<string, GunModel> = {}; export const GUNS_LO: Record<string, G> = {}; export const GUN_MATS_LO: Record<string, THREE.Material | THREE.Material[]> = {};
/** Carry position / ADS eye distance for the first-person rig; filled per weapon below. */
export const PLACE = { ak: [0.062, -0.196, -0.40, 0.42], pkm: [0.066, -0.206, -0.42, 0.40], svd: [0.064, -0.200, -0.43, 0.44], rpg: [0.076, -0.120, -0.40, 0.40], pm: [0.066, -0.166, -0.40, 0.40], mosin: [0.062, -0.200, -0.43, 0.44] } as Record<string, number[]>;
const place = (k: string, g: Omit<GunModel, 'hip' | 'adsZ'>): GunModel => { const p = PLACE[k] ?? PLACE.ak; return { ...g, hip: new THREE.Vector3(p[0], p[1], p[2]), adsZ: p[3] }; };

const OD = 0x4b4f36;

// ───────────────────────────── gun surfaces
/**
 * Generated gun surfaces.
 *
 * Five of the seven weapons used to sample either a flat placeholder atlas or a synthetic "parts
 * mosaic" baked into the GLB, so they rendered as a grey slab or as brown noise while only the AKM —
 * the one model that carries a real scanned atlas — looked like a rifle. These three tiles are built
 * here instead: fine parkerised grain, brushing and wear in the albedo, its gradient as a normal, and
 * a roughness variation. They are seamless (periodic by construction), so any UV layout — the AK-74M's
 * atlas UVs included — samples them without seams, and the tint is carried by the material colour, so
 * one set of tiles serves every part of every weapon.
 */
let gunTile: { albedo: THREE.Texture; normal: THREE.Texture; rough: THREE.Texture } | null = null;
function gunTiles() {
  if (gunTile) return gunTile;
  const S = 256, TAU = Math.PI * 2;
  // deterministic hash noise: same surface on every load, no Math.random in the art
  const hash = (x: number, y: number) => { let n = (x * 374761393 + y * 668265263) | 0; n = Math.imul(n ^ (n >>> 13), 1274126177); return ((n ^ (n >>> 16)) >>> 0) / 4294967296; };
  // low-frequency mottling: integer frequencies keep the tile seamless under repeat
  const mottle = (x: number, y: number) => Math.sin(TAU * x * 2 / S) * 0.4 + Math.sin(TAU * (y * 3 / S + x / S)) * 0.35 + Math.sin(TAU * (x * 5 / S - y * 2 / S)) * 0.25;
  const brush = (x: number, y: number) => Math.sin(TAU * y * 96 / S) * 0.5 + Math.sin(TAU * (y * 41 / S + x * 7 / S)) * 0.5;

  const albedo = new THREE.CanvasTexture((() => {
    const c = document.createElement('canvas'); c.width = c.height = S; const g = c.getContext('2d')!;
    const im = g.createImageData(S, S);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const i = (y * S + x) * 4, n = hash(x, y) - 0.5;
      const v = 196 + mottle(x, y) * 11 + n * 20 + brush(x, y) * 3;
      const c0 = Math.max(96, Math.min(255, v)); im.data[i] = c0; im.data[i + 1] = c0; im.data[i + 2] = c0 * 0.995; im.data[i + 3] = 255;
    }
    g.putImageData(im, 0, 0);
    // scratches and polishing marks: short strokes, some bright, some dark
    let seed = 12345; const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
    for (let k = 0; k < 90; k++) {
      const x = rnd() * S, y = rnd() * S, len = 6 + rnd() * 34, a = (rnd() - 0.5) * 0.5;
      g.strokeStyle = rnd() < 0.55 ? `rgba(255,255,255,${0.03 + rnd() * 0.06})` : `rgba(36,38,36,${0.03 + rnd() * 0.06})`;
      g.lineWidth = 0.5 + rnd() * 0.9; g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len); g.stroke();
    }
    return c;
  })());

  const normal = new THREE.CanvasTexture((() => {
    const c = document.createElement('canvas'); c.width = c.height = S; const g = c.getContext('2d')!;
    const im = g.createImageData(S, S);
    const H = (x: number, y: number) => mottle(x, y) * 0.7 + (hash(x, y) - 0.5) * 0.5 + brush(x, y) * 0.12;
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const i = (y * S + x) * 4, nx = (H(x + 1, y) - H(x - 1, y)) * 7, ny = (H(x, y + 1) - H(x, y - 1)) * 7, l = Math.hypot(nx, ny, 1);
      im.data[i] = (nx / l * 0.5 + 0.5) * 255; im.data[i + 1] = (ny / l * 0.5 + 0.5) * 255; im.data[i + 2] = (1 / l * 0.5 + 0.5) * 255; im.data[i + 3] = 255;
    }
    g.putImageData(im, 0, 0); return c;
  })());

  const rough = new THREE.CanvasTexture((() => {
    const c = document.createElement('canvas'); c.width = c.height = S; const g = c.getContext('2d')!;
    const im = g.createImageData(S, S);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const i = (y * S + x) * 4, r = 152 + mottle(x, y) * 26 + (hash(x, y) - 0.5) * 46 + brush(x, y) * 8;
      im.data[i] = 255; im.data[i + 1] = Math.max(104, Math.min(226, r)); im.data[i + 2] = 255; im.data[i + 3] = 255;
    }
    g.putImageData(im, 0, 0); return c;
  })());

  for (const t of [albedo, normal, rough]) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(2, 2); t.anisotropy = 4; }
  albedo.colorSpace = THREE.SRGBColorSpace;
  return (gunTile = { albedo, normal, rough });
}
/** A parkerised / blued steel surface at a given tint. Vertex colours are used where the mesh carries
 *  them (the AK-74M, PKM and low-poly SVD bake their crevice shading into COLOR_0). */
function gunSteel(tint: number, o: { metalness?: number; roughness?: number; vertexColors?: boolean; key?: string } = {}) {
  const t = gunTiles();
  const m = new THREE.MeshStandardMaterial({
    map: t.albedo, normalMap: t.normal, roughnessMap: t.rough, normalScale: new THREE.Vector2(0.35, 0.35),
    color: tint, metalness: o.metalness ?? 0.7, roughness: o.roughness ?? 1, vertexColors: !!o.vertexColors,
  });
  return fx(m, { key: o.key ?? (o.vertexColors ? 'gunsteel-vc' : 'gunsteel'), snow: 0, wet: 0.4 });
}
// Per-part tints: a receiver, a polished carrier, a magazine and an optic are not the same steel.
const PART: Record<string, { c: number; m: number; r: number }> = {
  svd: { c: 0x5f6857, m: 0.7, r: 1 }, pm: { c: 0x545a5f, m: 0.72, r: 1 }, rpg: { c: 0x6b7253, m: 0.5, r: 1 },
};
const PARTS: Record<string, Record<string, { c: number; m: number; r: number }>> = {
  svd: { body: { c: 0x5d6655, m: 0.7, r: 1 }, bolt: { c: 0xbfc5c6, m: 0.92, r: 0.72 }, mag: { c: 0x4a4f4a, m: 0.6, r: 1 }, scope: { c: 0x2c3033, m: 0.5, r: 0.95 } },
  pm: { body: { c: 0x52585d, m: 0.74, r: 1 }, bolt: { c: 0xc6cacb, m: 0.94, r: 0.7 }, mag: { c: 0x6b5a48, m: 0.35, r: 1 } },
  rpg: { body: { c: 0x6a7152, m: 0.5, r: 1 }, mag: { c: 0x78825b, m: 0.45, r: 1 } },
};
/** Material for one named part of a weapon, with the weapon as a whole as the fallback. */
function partSteel(weapon: string, name: string) {
  const p = PARTS[weapon]?.[name] ?? PART[weapon] ?? { c: 0x3f443c, m: 0.7, r: 0.5 };
  return gunSteel(p.c, { metalness: p.m, roughness: p.r });
}
const realMaterial = (m: THREE.MeshStandardMaterial, key: string) => {
  // the AK-74M / PKM / low-poly SVD carry crevice shading in COLOR_0 and usable UVs, so they get the
  // parkerised steel with that shading multiplied in
  if (key === 'atlas') return gunSteel(0x9aa08c, { vertexColors: true, metalness: 0.68, roughness: 1 });
  const out = fx(m.clone(), { key, snow: 0, wet: 0.35 }); out.color.set(0xffffff);
  return out;
};
const orient = (g: G, y: number, x = 0) => { g.rotateY(Math.PI / 2); g.translate(x, -y, 0); g.computeBoundingBox(); return g; };
const part = (root: THREE.Object3D, name: string) => { const p = root.getObjectByName(name); if (!p) throw new Error('Missing model part: ' + name); return flatten(p); };
export function initModels() {
  gunMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0.62, envMapIntensity: 1.15 }); { const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d')!; const im = g.createImageData(128, 128); for (let i = 0; i < 128 * 128; i++) { const v = 120 + ((i * 7919) % 97 > 60 ? 70 : 0) + Math.random() * 60; im.data[i * 4] = im.data[i * 4 + 1] = im.data[i * 4 + 2] = v; im.data[i * 4 + 3] = 255; } g.putImageData(im, 0, 0); const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(6, 6); gunMat.roughnessMap = t; gunMat.metalnessMap = t; } gunMat = fx(gunMat, { key: 'gun', snow: 0, wet: 0.5 });
  const v = (tint: number, heat: number) => fx(new THREE.MeshStandardMaterial({ map: tex.metal_d, vertexColors: true, color: tint, roughness: 0.7, metalness: 0.15 }), { key: 'veh', heat, snow: 0.35 }); vehMat = v(0xf2efd6, 0.55); vehMat2 = v(0xffe9c4, 0.55); wreckMat = fx(new THREE.MeshStandardMaterial({ map: tex.roof_d, color: 0x3a2c26, roughness: 0.95 }), { key: 'wreck', snow: 0.6 });
  // The imported HMMWV shell is a thin, unevenly wound surface: render it two-sided so no panel vanishes.
  const vd = (tint: number) => { const m = v(tint, 0.55); m.side = THREE.DoubleSide; return m; };
  vehMatDS = vd(0xf2efd6); vehMat2DS = vd(0xffe9c4);
  wreckMatDS = fx(new THREE.MeshStandardMaterial({ map: tex.roof_d, color: 0x3a2c26, roughness: 0.95 }), { key: 'wreck', snow: 0.6 }); wreckMatDS.side = THREE.DoubleSide; droneMat = fx(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.1 }), { key: 'gun', heat: 0.7, snow: 0 });
  // ── AKM (photoscanned CC0 model): barrel to −Z, metres, bore on the axis
  { const { geo, mat } = flatten(models.akm); akmMat = fx(mat.clone(), { key: 'akm', snow: 0, wet: 0.4 }); akmMat.color.set(0xffffff); const lo = flatten(models.akm_lo).geo; const T = new THREE.Vector3(0.88 / 0.972, 0.88 / 0.972, 0.88 / 0.972);
    const p = geo.attributes.position; let zf = 0; { let a = 0, b = 0, na = 0, nb = 0; for (let i = 0; i < p.count; i++) { if (p.getZ(i) > 0.4) { a += Math.abs(p.getY(i)); na++; } if (p.getZ(i) < -0.4) { b += Math.abs(p.getY(i)); nb++; } } void a; void b; zf = na > nb ? 1 : -1; } // the muzzle end carries more small detail
    for (const g of [geo, lo]) { g.scale(T.x, T.y, T.z); if (zf > 0) g.rotateY(Math.PI); g.translate(0, 0, 0); }
    // The scan is a full 0.88 m AKM with its origin at the middle of the receiver, so the pistol grip
    // sits behind it and the handguard in front. Landmarks measured off the mesh, not guessed.
    GUNS.ak = place('ak', { geo, mat: akmMat, muzzle: new THREE.Vector3(0, 0.0, -0.45), grip: new THREE.Vector3(0, -0.072, 0.15), fore: new THREE.Vector3(0, -0.012, -0.17), sight: new THREE.Vector3(0, 0.048, -0.02), eject: new THREE.Vector3(0.018, 0.012, 0.02), butt: 0.44 }); GUNS_LO.ak = lo; }
  // ── AK-74M: separate real model and shared weapon atlas
  { const { geo, mat } = flatten(models.ak74m); orient(geo, 0.137, 0.01); const m = realMaterial(mat, 'atlas'); GUNS.ak74 = place('ak', { geo, mat: m, muzzle: V(0, 0, -0.658), grip: V(0, -0.075, 0.10), fore: V(0, -0.015, -0.23), sight: V(0, 0.052, -0.08), eject: V(0.025, 0.025, -0.02), butt: 0.28 }); GUNS_LO.ak74 = geo; GUN_MATS_LO.ak74 = m; }
  // ── SVD with real PSO-1; a separate low-poly model is used for infantry
  { const { geo, names } = flattenParts(models.svd_scoped); const m = names.map(n => partSteel('svd', n)); const low = flatten(models.svd_real); orient(low.geo, 0.08, 0.003); const lm = realMaterial(low.mat, 'atlas'); GUNS.svd = place('svd', { geo, mat: m, muzzle: V(0, 0, -0.875), grip: V(0.0145, -0.109, 0.108), fore: V(-0.015, -0.021, -0.322), sight: V(-0.0169, 0.0657, -0.1925), eject: V(0.025, 0.025, 0.1), butt: 0.35 }); GUNS_LO.svd = low.geo; GUN_MATS_LO.svd = lm; }
  // ── PKM 7.62 mm: real receiver, belt box and bipod, shared weapon atlas
  { const { geo, mat } = flatten(models.pkm); orient(geo, 0.10, -0.008); const m = realMaterial(mat, 'atlas'); GUNS.pkm = place('pkm', { geo, mat: m, muzzle: V(0, 0, -0.857), grip: V(0, -0.075, 0.04), fore: V(0, -0.045, -0.32), sight: V(0, 0.075, -0.10), eject: V(-0.05, 0.025, 0.02), butt: 0.33 }); GUNS_LO.pkm = geo; GUN_MATS_LO.pkm = m; }
  // ── Makarov PM and Mosin-Nagant M91/30: real, separately credited models
  { const { geo, names } = flattenParts(models.pm_real); const m = names.map(n => partSteel('pm', n)); GUNS.pm = place('pm', { geo, mat: m, muzzle: V(0, 0, -0.0723), grip: V(0.012, -0.066, 0.074), fore: V(-0.018, -0.089, 0.085), sight: V(0, 0.015, -0.066), eject: V(0.02, 0.02, -0.025), butt: 0.088 }); GUNS_LO.pm = geo; GUN_MATS_LO.pm = m; }
  { const { geo, mat } = flattenMaterials(models.mosin_real); orient(geo, 0.072); const materials = mat.map(m => { const mm = (m as THREE.MeshStandardMaterial).clone(); return fx(mm, { key: 'mosin', snow: 0, wet: 0.35 }); }); GUNS.mosin = place('mosin', { geo, mat: materials, muzzle: V(0, 0, -0.616), grip: V(0, -0.045, 0.18), fore: V(0, -0.012, -0.24), sight: V(0, 0.025, -0.05), eject: V(0.02, 0.02, 0.11), butt: 0.62 }); GUNS_LO.mosin = geo; GUN_MATS_LO.mosin = materials; }
  // ── RPG-7 with a separately animated, real PG-7V round
  { const body = part(models.rpg, 'body'), mag = part(models.rpg, 'mag'); const m = partSteel('rpg', 'body'), mm = partSteel('rpg', 'mag'); const loaded = flatten(models.rpg); GUNS.rpg = place('rpg', { geo: body.geo, mat: m, muzzle: V(0, 0, -0.51), grip: V(0.007, -0.124, 0.053), fore: V(-0.007, -0.094, 0.189), sight: V(-0.014, 0.097, -0.133), mag: { geo: mag.geo, mat: mm, pos: V() }, eject: V(), butt: 0.78 }); GUNS_LO.rpg = loaded.geo; GUN_MATS_LO.rpg = m; }
  { const r = flatten(models.pg7v); rocketGeometry = r.geo; rocketMaterial = realMaterial(r.mat, 'rocket'); }
}
let rocketGeometry: G, rocketMaterial: THREE.MeshStandardMaterial;
export const rocket = (_: number): G => rocketGeometry;
export const mats = { get gun() { return gunMat; }, get veh() { return vehMat; }, get veh2() { return vehMat2; }, get wreck() { return wreckMat; }, get vehDS() { return vehMatDS; }, get veh2DS() { return vehMat2DS; }, get wreckDS() { return wreckMatDS; }, get drone() { return droneMat; }, get rocket() { return rocketMaterial ?? gunMat; } };

export function grenadeGeo(): G { return (cache.gren ??= merge([col(new THREE.SphereGeometry(0.029, 12, 9).scale(1, 1.25, 1), 0x3c4428), col(cyl(0.008, 0.008, 0.045, 8, 'y'), 0x8a8a80).translate(0, 0.05, 0), col(mv(bev(0.008, 0.07, 0.012, 0.002), 0.017, 0.028, 0), 0x77776c)])); }
export function vogGeo(): G { return (cache.vog ??= merge([col(cyl(0.022, 0.022, 0.09, 12, 'y'), 0x47502f), col(cyl(0.02, 0.008, 0.03, 12, 'y'), 0xb8a14a).rotateX(Math.PI).translate(0, -0.06, 0), col(mv(bev(0.07, 0.035, 0.004, 0.001), 0, 0.07, 0), 0xcc5522), col(mv(bev(0.004, 0.035, 0.07, 0.001), 0, 0.07, 0), 0xcc5522)])); }


// ───────────────────────────── vehicles (−Z forward, origin on the ground)
export interface VehModel { hull: G; wheel?: G; turret?: G; gun?: G; wheels: { x: number; y: number; z: number; r: number; w: number }[]; turretPos: THREE.Vector3; gunPos: THREE.Vector3; muzzle: number; /** half extents (x = width/2, z = length/2) used by collision and hit tests */ size: THREE.Vector3; tracked: boolean; mat?: THREE.Material; mat2?: THREE.Material; wreck?: THREE.Material }
const D1 = 0x8d9270, DK = 0x1c1d1b, RB = 0x101010, GL = 0x0a1012, TR = 0x24221f;
const roadWheel = (r: number, w: number) => merge([col(cyl(r, r, w, 18, 'x'), RB), col(cyl(r * 0.74, r * 0.74, w + 0.02, 14, 'x'), D1, 0.8), col(cyl(r * 0.2, r * 0.2, w + 0.06, 8, 'x'), DK)]);
export function vehicleModel(kind: 'tank' | 'bmp' | 'uaz' | 'truck' | 'humvee'): VehModel {
  const c = cache as unknown as Record<string, VehModel>; if (c['v' + kind]) return c['v' + kind]; let m: VehModel;
  if (kind === 'tank') {
    const h: G[] = [col(prof([[-3.35, 0.95], [-2.1, 1.38], [3.1, 1.38], [3.35, 1.0], [3.05, 0.45], [-2.7, 0.45]], 2.2, 0.03), D1), col(bev(3.5, 0.16, 5.8, 0.03), D1).translate(0, 1.27, 0.25), col(mv(bev(2.9, 0.1, 1.3, 0.02), 0, 1.22, -2.72, -0.35), D1, 0.95)];
    for (const s of [-1, 1]) { const tr: [number, number][] = [[-2.9, 0.95], [-3.05, 0.62], [-2.35, 0.03], [2.35, 0.03], [3.1, 0.55], [2.95, 0.98]]; h.push(col(prof(tr, 0.56, 0.01), TR).translate(s * 1.42, 0, 0)); for (let i = 0; i < 6; i++) h.push(roadWheel(0.38, 0.5).translate(s * 1.46, 0.43, -2.02 + i * 0.83)); h.push(roadWheel(0.3, 0.52).translate(s * 1.46, 0.66, -2.72), roadWheel(0.31, 0.52).translate(s * 1.46, 0.66, 2.72)); for (let i = 0; i < 7; i++) h.push(col(mv(bev(0.05, 0.5, 0.74, 0.01), s * 1.77, 0.98, -2.25 + i * 0.77, 0, 0, s * 0.05), 0x7c8262, i % 2 ? 0.9 : 1.02)); for (let i = 0; i < 4; i++) h.push(col(mv(bev(0.5, 0.26, 1.0, 0.03), s * 1.42, 1.46, -0.9 + i * 1.1), D1, 0.9)); for (let i = 0; i < 34; i++) { const z = -2.35 + i * 0.142; h.push(col(bev(0.6, 0.035, 0.05, 0.008), 0x33302b).translate(s * 1.42, 0.015, z)); } }
    for (let i = 0; i < 6; i++) for (let k = 0; k < 2; k++) h.push(col(mv(bev(0.38, 0.09, 0.36, 0.015), -1.0 + i * 0.4, 1.2 + k * 0.14 - 0.03, -2.86 + k * 0.42, -0.35), 0x6f7558, 0.95 + (i % 2) * 0.1)); for (const s of [-1, 1]) h.push(col(cyl(0.3, 0.3, 1.1, 14, 'x'), D1, 0.8).translate(s * 0.62, 1.42, 3.42), col(cyl(0.09, 0.09, 0.08, 10), 0x999988).translate(s * 0.9, 1.34, -2.95)); h.push(col(mv(cyl(0.17, 0.17, 2.6, 10, 'x'), 0, 1.0, 3.55), 0x5b4630), col(bev(1.6, 0.05, 1.2, 0.01), DK).translate(0, 1.4, 2.35)); for (let i = 0; i < 8; i++) h.push(col(bev(1.5, 0.05, 0.05, 0.01), D1, 0.7).translate(0, 1.43, 1.85 + i * 0.14));
    const dome = new THREE.SphereGeometry(1.32, 22, 10, 0, 6.283, 0, 1.45); dome.scale(1, 0.55, 1.08); const t: G[] = [col(dome, D1)]; for (let i = 0; i < 11; i++) { const a = -1.75 + i * 0.35; if (Math.abs(a) < 0.18) continue; for (let k = 0; k < 2; k++) t.push(col(mv(bev(0.4, 0.22, 0.13, 0.015), Math.sin(a) * (1.3 - k * 0.22), 0.2 + k * 0.24, -Math.cos(a) * (1.36 - k * 0.22), -0.45 - k * 0.25, -a), 0x6f7558, 0.9 + (i % 2) * 0.14)); } t.push(col(cyl(0.36, 0.38, 0.18, 16, 'y'), D1).translate(0.45, 0.74, 0.15), col(cyl(0.32, 0.34, 0.1, 16, 'y'), D1, 0.9).translate(-0.45, 0.72, 0.1), col(mv(bev(0.09, 0.09, 1.1, 0.01), 0.45, 1.08, -0.1), DK), col(cyl(0.018, 0.018, 0.75, 8), DK).translate(0.45, 1.09, -0.95), col(bev(0.16, 0.2, 0.3, 0.01), OD).translate(0.28, 1.0, 0), col(bev(0.34, 0.3, 0.3, 0.03), DK).translate(-0.72, 0.62, -0.72), col(mv(bev(2.1, 0.42, 0.55, 0.03), 0, 0.42, 1.45), D1, 0.85), col(cyl(0.12, 0.12, 1.7, 10, 'x'), 0x5b5f44).translate(0, 0.42, 1.85)); for (let i = 0; i < 6; i++) for (const s of [-1, 1]) t.push(col(mv(cyl(0.045, 0.045, 0.2, 8), s * (1.18 + (i % 2) * 0.06), 0.32 + Math.floor(i / 2) * 0.09, -0.15 + (i % 2) * 0.14, 0.5, -s * 0.7), 0x55593f)); t.push(col(cyl(0.008, 0.006, 2.2, 5, 'y'), DK).translate(-0.8, 1.6, 0.9));
    const cage: G[] = []; for (let i = -4; i <= 4; i++) cage.push(col(bev(0.03, 0.03, 3.1, 0.005), 0x3a2e26).translate(i * 0.35, 1.95, 0.05), col(bev(2.9, 0.03, 0.03, 0.005), 0x3a2e26).translate(0, 1.95, i * 0.37)); for (const [x, z] of [[-1.25, -1.0], [1.25, -1.0], [-1.25, 1.3], [1.25, 1.3]]) cage.push(col(mv(bev(0.05, 1.5, 0.05, 0.006), x, 1.2, z), 0x3a2e26)); t.push(...cage);
    const gun = merge([col(cyl(0.105, 0.085, 1.5, 14), D1).translate(0, 0, -0.75), col(cyl(0.075, 0.07, 3.6, 14), D1).translate(0, 0, -3.1), col(cyl(0.115, 0.115, 0.55, 14), D1, 0.9).translate(0, 0, -2.9), col(cyl(0.085, 0.082, 0.18, 14), DK).translate(0, 0, -4.95), col(bev(0.55, 0.42, 0.4, 0.05), D1, 0.85).translate(0, 0, 0.02)]);
    m = { hull: boxUV(merge(h), 0.4), turret: boxUV(merge(t), 0.4), gun: boxUV(gun, 0.4), wheels: [], turretPos: new THREE.Vector3(0, 1.4, -0.35), gunPos: new THREE.Vector3(0, 0.36, -1.15), muzzle: 5.05, size: new THREE.Vector3(1.8, 1.1, 3.4), tracked: true };
  } else if (kind === 'bmp') {
    const h: G[] = [col(prof([[-3.3, 1.0], [-1.5, 1.62], [3.0, 1.62], [3.2, 1.45], [3.1, 0.5], [-2.7, 0.5]], 2.0, 0.03), D1), col(bev(3.0, 0.1, 6.1, 0.02), D1).translate(0, 1.16, 0.1)]; for (const s of [-1, 1]) { h.push(col(prof([[-2.9, 0.92], [-3.0, 0.62], [-2.3, 0.03], [2.4, 0.03], [3.05, 0.5], [2.9, 0.92]], 0.4, 0.01), TR).translate(s * 1.25, 0, 0)); for (let i = 0; i < 6; i++) h.push(roadWheel(0.33, 0.36).translate(s * 1.28, 0.37, -1.95 + i * 0.8)); h.push(roadWheel(0.26, 0.38).translate(s * 1.28, 0.62, -2.62), roadWheel(0.26, 0.38).translate(s * 1.28, 0.62, 2.62), col(mv(bev(0.04, 0.4, 5.9, 0.01), s * 1.48, 0.96, 0.05), D1, 0.9)); for (let i = 0; i < 3; i++) h.push(col(bev(0.03, 0.12, 0.3, 0.005), DK).translate(s * 1.02, 1.35, 0.4 + i * 0.8)); for (let i = 0; i < 30; i++) h.push(col(bev(0.44, 0.03, 0.05, 0.006), 0x33302b).translate(s * 1.25, 0.013, -2.25 + i * 0.158)); } h.push(col(bev(0.85, 0.95, 0.06, 0.02), D1, 0.8).translate(0.48, 1.0, 3.18), col(bev(0.85, 0.95, 0.06, 0.02), D1, 0.8).translate(-0.48, 1.0, 3.18), col(mv(bev(1.7, 0.05, 1.0, 0.01), 0, 1.4, -2.2, -0.32), D1, 0.8));
    const t = merge([col(cyl(0.95, 0.72, 0.5, 20, 'y'), D1).translate(0, 0.25, 0), col(cyl(0.28, 0.3, 0.14, 14, 'y'), D1, 0.9).translate(0.35, 0.56, 0.1), col(bev(0.3, 0.25, 0.25, 0.03), DK).translate(-0.4, 0.62, -0.3), col(mv(cyl(0.07, 0.07, 1.1, 10), 0, 0.78, 0.2), 0x5b5f44)]); const gun = merge([col(cyl(0.045, 0.035, 2.3, 10), DK).translate(0, 0, -1.15), col(cyl(0.05, 0.05, 0.25, 10), DK).translate(0, 0, -2.35), col(bev(0.3, 0.26, 0.4, 0.03), D1, 0.8).translate(0, 0, 0)]);
    m = { hull: boxUV(merge(h), 0.4), turret: boxUV(t, 0.4), gun: boxUV(gun, 0.4), wheels: [], turretPos: new THREE.Vector3(0, 1.62, 0), gunPos: new THREE.Vector3(0, 0.26, -0.7), muzzle: 2.5, size: new THREE.Vector3(1.5, 0.95, 3.2), tracked: true };
  } else if (kind === 'uaz') {
    const O = 0x6d7350; const h: G[] = [col(prof([[-1.95, 0.52], [-1.95, 1.02], [-0.85, 1.14], [-0.85, 1.06], [1.85, 1.06], [1.9, 0.5]], 1.55, 0.03), O), col(bev(1.62, 0.09, 3.9, 0.02), DK).translate(0, 0.47, 0), col(mv(bev(1.5, 0.62, 0.05, 0.01), 0, 1.4, -0.72, 0.22), GL), col(mv(bev(1.58, 0.05, 0.06, 0.01), 0, 1.72, -0.62), O), col(bev(1.5, 0.05, 2.2, 0.02), 0x525838).translate(0, 1.92, 0.7), col(mv(bev(0.12, 0.34, 1.2, 0.02), 0, 0.98, -1.35), O, 0.95), col(bev(1.66, 0.14, 0.12, 0.02), DK).translate(0, 0.52, -2.02), col(bev(1.0, 0.32, 0.04, 0.01), DK).translate(0, 0.8, -1.97)]; for (const s of [-1, 1]) { h.push(col(cyl(0.1, 0.1, 0.06, 12), 0xcfcab0).translate(s * 0.62, 0.86, -1.98), col(mv(bev(0.05, 0.9, 0.05, 0.008), s * 0.74, 1.5, -0.3, 0.1), O), col(mv(bev(0.05, 0.9, 0.05, 0.008), s * 0.74, 1.5, 0.55), O), col(mv(bev(0.05, 0.9, 0.05, 0.008), s * 0.74, 1.5, 1.72), O), col(bev(0.3, 0.09, 0.95, 0.03), O, 0.9).translate(s * 0.72, 0.92, -1.25), col(bev(0.3, 0.09, 0.95, 0.03), O, 0.9).translate(s * 0.72, 0.92, 1.2), col(bev(0.42, 0.12, 0.45, 0.03), 0x33362a).translate(s * 0.38, 0.92, 0.1), col(mv(bev(0.42, 0.5, 0.1, 0.03), s * 0.38, 1.2, 0.34, -0.15), 0x33362a)); } h.push(col(mv(new THREE.TorusGeometry(0.17, 0.014, 6, 18), -0.38, 1.2, -0.38, 0.5), DK), col(cyl(0.33, 0.33, 0.17, 16), RB).translate(0.25, 0.95, 2.02), col(bev(1.3, 0.1, 0.5, 0.03), 0x33362a).translate(0, 0.92, 1.1));
    m = { hull: boxUV(merge(h), 0.5), wheels: [[-1, -1.22], [1, -1.22], [-1, 1.18], [1, 1.18]].map(([s, z]) => ({ x: s * 0.72, y: 0.38, z, r: 0.38, w: 0.2 })), turretPos: new THREE.Vector3(), gunPos: new THREE.Vector3(), muzzle: 0, size: new THREE.Vector3(0.86, 0.95, 2.0), tracked: false };
  } else if (kind === 'humvee') {
    // HMMWV M998 built from the same primitives as the other vehicles. (The imported Project Chrono scan
    // that used to be here is a 4 mm triangle soup riddled with 3 m slivers — it rendered as a black,
    // inside-out web. See CREDITS.md for the original asset.)
    const OD = 0x6d7350, OD2 = 0x78805a, DARK = 0x1c1d1b, GLASS = 0x0a1012, LAMP = 0xcfcaa8, AMBER = 0x8a4a18;
    const h: G[] = [];
    // body tub with cut-out wheel arches, sloped nose and belt line
    h.push(col(prof([[-2.30, 0.56], [-2.06, 0.56], [-2.06, 0.93], [-1.26, 0.93], [-1.26, 0.56], [1.26, 0.56], [1.26, 0.93], [2.06, 0.93], [2.06, 0.56], [2.30, 0.56], [2.32, 1.00], [0.86, 1.06], [-1.10, 1.06], [-2.30, 1.00]], 2.12, 0.03), OD));
    // hood with a raised centre panel
    h.push(col(prof([[-2.29, 1.02], [-2.26, 1.15], [-1.16, 1.21], [-1.10, 1.06]], 2.02, 0.02), OD2), col(bev(1.20, 0.03, 1.06, 0.01), OD).translate(0, 1.205, -1.70));
    // cabin shell: windshield rake, roof, rear wall
    h.push(col(prof([[-1.10, 1.04], [-0.66, 1.86], [0.70, 1.88], [0.80, 1.04]], 2.02, 0.02), OD));
    // rear window on the cab's back wall
    h.push(col(bev(1.06, 0.44, 0.03), GLASS).translate(0, 1.50, 0.79));
    // glass: windshield slab on the rake, side windows slightly proud of the skin
    h.push(col(mv(bev(1.74, 0.90, 0.035), 0, 1.46, -0.90, 0.50), GLASS));
    for (const s2 of [-1, 1]) {
      h.push(col(bev(0.03, 0.40, 1.12), GLASS).translate(s2 * 1.025, 1.56, 0.07), col(bev(0.02, 0.006, 0.10), DARK).translate(s2 * 1.03, 1.74, 0.40));
      h.push(col(bev(0.02, 0.50, 0.02), DARK).translate(s2 * 1.04, 0.80, -0.10), col(bev(0.02, 0.50, 0.02), DARK).translate(s2 * 1.04, 0.80, 0.66));
      h.push(col(bev(0.10, 0.03, 0.03), DARK).translate(s2 * 1.05, 1.01, 0.24));
      // fender flares over both arches
      for (const z of [-1.68, 1.68]) h.push(col(mv(bev(0.06, 0.09, 1.02, 0.02), s2 * 1.06, 0.94, z), DARK));
      // mirrors on stalks
      h.push(col(bev(0.04, 0.04, 0.30), DARK).translate(s2 * 1.10, 1.30, -1.02), col(bev(0.03, 0.20, 0.13), DARK, 0.4).translate(s2 * 1.19, 1.42, -1.06));
      // tail lights
      h.push(col(bev(0.10, 0.18, 0.05), 0x5a1410).translate(s2 * 0.86, 0.88, 2.33));
    }
    // cargo bed: floor, side walls, bulkhead and tailgate
    h.push(col(bev(2.12, 0.06, 1.40, 0.02), OD2).translate(0, 1.06, 1.60));
    for (const s2 of [-1, 1]) h.push(col(bev(0.07, 0.44, 1.44, 0.02), OD).translate(s2 * 1.02, 1.28, 1.60));
    h.push(col(bev(2.12, 0.44, 0.07, 0.02), OD).translate(0, 1.28, 2.28), col(bev(2.12, 0.44, 0.07, 0.02), OD).translate(0, 1.28, 0.86));
    // roof cap, hatch ring and antenna base
    h.push(col(bev(2.06, 0.05, 1.44, 0.02), OD2).translate(0, 1.90, 0.02), col(cyl(0.40, 0.40, 0.06, 16, 'y'), OD).translate(-0.05, 1.93, -0.10));
    h.push(col(cyl(0.012, 0.012, 1.10, 5, 'y'), DARK).translate(-0.86, 2.30, 1.86), col(cyl(0.06, 0.05, 0.10, 8, 'y'), DARK).translate(-0.86, 1.78, 1.86));
    // nose: bumper, grille, headlights, brush guard
    h.push(col(bev(2.16, 0.20, 0.16, 0.03), DARK).translate(0, 0.62, -2.38), col(bev(1.46, 0.30, 0.06), DARK).translate(0, 0.90, -2.34));
    for (const s2 of [-1, 1]) h.push(col(cyl(0.115, 0.115, 0.05, 14), LAMP).translate(s2 * 0.76, 0.94, -2.35), col(bev(0.16, 0.09, 0.05), AMBER).translate(s2 * 0.45, 0.72, -2.36));
    for (const s2 of [-1, 1]) h.push(col(bev(0.06, 0.52, 0.06), DARK).translate(s2 * 0.52, 0.94, -2.42));
    h.push(col(bev(1.10, 0.07, 0.06), DARK).translate(0, 1.14, -2.42), col(bev(1.10, 0.06, 0.06), DARK).translate(0, 0.76, -2.42));
    // rear-mounted spare wheel
    h.push(col(cyl(0.40, 0.40, 0.19, 20), DARK).translate(0, 1.42, 2.42), col(cyl(0.17, 0.17, 0.21, 12), OD).translate(0, 1.42, 2.43));
    m = {
      hull: boxUV(merge(h), 0.5), wheels: [[-1, -1.68], [1, -1.68], [-1, 1.68], [1, 1.68]].map(([sx, z]) => ({ x: sx * 0.90, y: 0.47, z, r: 0.47, w: 0.32 })),
      turretPos: new THREE.Vector3(), gunPos: new THREE.Vector3(), muzzle: 0, tracked: false,
      // half extents; the old values (2.5, 2.05, 4.8) were full sizes used as half extents -> 5 x 9.6 m hitbox
      size: new THREE.Vector3(1.10, 0.98, 2.36),
    };
  } else {
    const O = 0x6d7350; const h: G[] = [col(prof([[-3.5, 0.75], [-3.5, 1.55], [-2.35, 1.72], [-2.1, 2.5], [-0.75, 2.55], [-0.7, 0.75]], 2.2, 0.04), O), col(mv(bev(2.0, 0.62, 0.05, 0.01), 0, 2.1, -2.27, 0.32), GL), col(bev(2.4, 0.12, 4.4, 0.02), 0x3b3a2e).translate(0, 1.12, 1.6), col(bev(0.9, 0.2, 6.9, 0.02), DK).translate(0, 0.78, 0.2), col(bev(2.3, 0.2, 0.2, 0.03), DK).translate(0, 0.72, -3.6), col(bev(1.5, 0.6, 0.06, 0.01), DK).translate(0, 1.2, -3.53)]; for (const s of [-1, 1]) h.push(col(bev(0.05, 0.62, 4.4, 0.01), O, 0.9).translate(s * 1.18, 1.5, 1.6), col(mv(bev(0.02, 0.5, 0.7, 0.01), s * 1.115, 2.15, -1.5), GL), col(cyl(0.12, 0.12, 0.06, 12), 0xcfcab0).translate(s * 0.88, 1.2, -3.55), col(cyl(0.3, 0.3, 1.0, 12), O, 0.8).translate(s * 0.9, 0.85, -0.1)); const tarp = new THREE.CylinderGeometry(1.2, 1.2, 4.3, 14, 1, false, -Math.PI / 2, Math.PI); tarp.rotateX(-Math.PI / 2); tarp.scale(1, 0.85, 1); h.push(col(tarp, 0x4c5138).translate(0, 1.85, 1.6));
    m = { hull: boxUV(merge(h), 0.4), wheels: [[-1, -2.5], [1, -2.5], [-1, 1.2], [1, 1.2], [-1, 2.55], [1, 2.55]].map(([s, z]) => ({ x: s * 1.0, y: 0.58, z, r: 0.58, w: 0.32 })), turretPos: new THREE.Vector3(), gunPos: new THREE.Vector3(), muzzle: 0, size: new THREE.Vector3(1.2, 1.35, 3.7), tracked: false };
  }
  return (c['v' + kind] = m);
}
export function wheelGeo(r: number, w: number): G { return (cache[`w${r}_${w}`] ??= (() => { const a = [col(cyl(r, r, w, 22, 'x'), RB), col(cyl(r * 0.56, r * 0.56, w + 0.03, 14, 'x'), 0x6d7350), col(cyl(r * 0.2, r * 0.2, w + 0.08, 8, 'x'), DK)]; for (let i = 0; i < 16; i++) { const t = i / 16 * 6.283; a.push(col(mv(bev(w * 1.02, 0.03, 0.07, 0.004), 0, Math.cos(t) * r, Math.sin(t) * r, t), 0x0b0b0b)); } return boxUV(merge(a), 0.5); })()); }

// ───────────────────────────── drones (−Z forward)
export type DroneKind = 'fpv' | 'fiber' | 'recon' | 'bomber';
export function droneModel(kind: DroneKind): { body: G; rotors: [number, number, number][]; R: number } {
  const c = cache as unknown as Record<string, { body: G; rotors: [number, number, number][]; R: number }>; if (c['d' + kind]) return c['d' + kind]; const CF = 0x141517; let r: { body: G; rotors: [number, number, number][]; R: number };
  if (kind === 'fpv' || kind === 'fiber') { const a: G[] = [col(bev(0.075, 0.006, 0.24, 0.001), CF), col(bev(0.07, 0.005, 0.2, 0.001), CF).translate(0, 0.045, 0), col(bev(0.05, 0.035, 0.12, 0.004), 0x23262b).translate(0, 0.022, 0.02), col(bev(0.055, 0.045, 0.15, 0.006), 0x1b3f8a).translate(0, 0.075, 0.02), col(bev(0.06, 0.006, 0.02, 0.001), 0xb03020).translate(0, 0.1, 0.02), col(mv(bev(0.032, 0.032, 0.03, 0.004), 0, 0.03, -0.125, 0.45), 0x101010), col(mv(cyl(0.009, 0.009, 0.02, 10), 0, 0.037, -0.145, 0.45), 0x2a3a55), col(mv(cyl(0.002, 0.002, 0.14, 5, 'y'), 0, 0.1, 0.13, 0.5), 0x111111)]; const ro: [number, number, number][] = []; for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { a.push(col(mv(bev(0.02, 0.007, 0.21, 0.001), x * 0.07, 0, z * 0.07, 0, x * z * 0.785), CF), col(cyl(0.015, 0.015, 0.02, 12, 'y'), 0x7a2020).translate(x * 0.14, 0.013, z * 0.14)); ro.push([x * 0.14, 0.028, z * 0.14]); }
    a.push(rocketMini().translate(0, -0.05, -0.05), col(bev(0.01, 0.06, 0.02, 0.001), 0xd8d8d0).translate(0.03, -0.03, 0.02), col(bev(0.01, 0.06, 0.02, 0.001), 0xd8d8d0).translate(-0.03, -0.03, -0.06)); if (kind === 'fiber') a.push(col(cyl(0.065, 0.065, 0.17, 18, 'y'), 0xd9d6c8).translate(0, -0.06, 0.16), col(cyl(0.07, 0.07, 0.012, 18, 'y'), 0x333333).translate(0, 0.03, 0.16)); r = { body: merge(a), rotors: ro, R: 0.09 }; }
  else if (kind === 'recon') { const g = 0x55585c; const a: G[] = [col(bev(0.09, 0.075, 0.23, 0.02), g), col(bev(0.08, 0.02, 0.15, 0.008), 0x3c3f43).translate(0, 0.045, 0.02), col(mv(new THREE.SphereGeometry(0.03, 12, 9), 0, -0.03, -0.12), 0x1a1c1f), col(cyl(0.013, 0.013, 0.02, 10), 0x203048).translate(0, -0.03, -0.148)]; const ro: [number, number, number][] = []; for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { a.push(col(mv(bev(0.022, 0.014, 0.15, 0.004), x * 0.09, 0.01, z * 0.105, 0, x * z * 0.72), g), col(cyl(0.014, 0.014, 0.035, 12, 'y'), 0x2a2c2f).translate(x * 0.14, 0.02, z * 0.155), col(bev(0.01, 0.06, 0.02, 0.002), g).translate(x * 0.14, -0.03, z * 0.155)); ro.push([x * 0.14, 0.042, z * 0.155]); } r = { body: merge(a), rotors: ro, R: 0.115 }; }
  else { const a: G[] = [col(cyl(0.26, 0.26, 0.14, 6, 'y'), CF), col(cyl(0.2, 0.17, 0.08, 6, 'y'), 0x202326).translate(0, 0.1, 0), col(bev(0.2, 0.09, 0.3, 0.01), 0x1b3f8a).translate(0, 0.18, 0), col(mv(new THREE.SphereGeometry(0.05, 12, 9), 0, -0.12, -0.2), 0x1a1c1f)]; const ro: [number, number, number][] = []; for (let i = 0; i < 6; i++) { const t = i / 6 * 6.283 + 0.52; const x = Math.sin(t), z = Math.cos(t); a.push(col(mv(cyl(0.016, 0.016, 0.62, 8), x * 0.45, 0, z * 0.45, 0, t), CF), col(cyl(0.03, 0.03, 0.05, 12, 'y'), 0x333638).translate(x * 0.76, 0.03, z * 0.76)); ro.push([x * 0.76, 0.065, z * 0.76]); } for (const s of [-1, 1]) a.push(col(mv(cyl(0.01, 0.01, 0.7, 6), s * 0.24, -0.34, 0), CF), col(mv(cyl(0.01, 0.01, 0.3, 6, 'y'), s * 0.22, -0.2, 0.15), CF), col(mv(cyl(0.01, 0.01, 0.3, 6, 'y'), s * 0.22, -0.2, -0.15), CF)); r = { body: merge(a), rotors: ro, R: 0.27 }; }
  return (c['d' + kind] = r);
}
export function rocketMini(): G { const g = rocket(0).clone(); g.scale(0.92, 0.92, 0.92); return g; }
