import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { fx, U, type Shader } from './fx';
import { tex } from './assets';
import { CN, HALF, Land, POIS, ROADS, riverX, WATER, WORLD } from './land';
import type { Phys, Tree } from './phys';
import { clamp, fbm, noise, rng } from './util';

const TYPES = ['fir', 'pine', 'birch', 'snag'] as const;
const NEAR_MAX = 900, CELLN = 8, CELLM = WORLD / CELLN;

const TRENCH_REACH = 4.5;

/**
 * Visual-only trench data for the grass shader. Red is distance to the nearest segment, green is
 * entrance clearance. Polylines have entrances at their ends; their intermediate bends are not doors.
 */
function makeTrenchTexture(land: Land) {
  const data = new Uint8Array(CN * CN * 2);
  for (let k = 0; k < CN * CN; k++) data[k * 2] = 255;
  const bounds = (x0: number, z0: number, x1: number, z1: number, r: number) => ({
    i0: Math.max(0, Math.floor((Math.min(x0, x1) - r + HALF) / 2)),
    i1: Math.min(CN - 1, Math.ceil((Math.max(x0, x1) + r + HALF) / 2)),
    j0: Math.max(0, Math.floor((Math.min(z0, z1) - r + HALF) / 2)),
    j1: Math.min(CN - 1, Math.ceil((Math.max(z0, z1) + r + HALF) / 2)),
  });
  for (const s of land.trenches) {
    const [x0, z0, x1, z1] = s, b = bounds(x0, z0, x1, z1, TRENCH_REACH);
    const dx = x1 - x0, dz = z1 - z0, l2 = dx * dx + dz * dz;
    for (let j = b.j0; j <= b.j1; j++) for (let i = b.i0; i <= b.i1; i++) {
      const x = i * 2 - HALF + 1, z = j * 2 - HALF + 1;
      const t = l2 ? clamp(((x - x0) * dx + (z - z0) * dz) / l2, 0, 1) : 0;
      const d = Math.hypot(x - x0 - dx * t, z - z0 - dz * t), k = (j * CN + i) * 2;
      const v = Math.min(255, Math.round(d / TRENCH_REACH * 255));
      if (v < data[k]) data[k] = v;
    }
  }
  const entrance = (cx: number, cz: number) => {
    const b = bounds(cx, cz, cx, cz, 9);
    for (let j = b.j0; j <= b.j1; j++) for (let i = b.i0; i <= b.i1; i++) {
      const x = i * 2 - HALF + 1, z = j * 2 - HALF + 1;
      if ((x - cx) ** 2 + (z - cz) ** 2 <= 81) data[(j * CN + i) * 2 + 1] = 255;
    }
  };
  for (const line of land.trenchLines) if (line.length) {
    entrance(line[0][0], line[0][1]);
    entrance(line[line.length - 1][0], line[line.length - 1][1]);
  }
  const texture = new THREE.DataTexture(data, CN, CN, THREE.RGFormat, THREE.UnsignedByteType);
  texture.magFilter = texture.minFilter = THREE.LinearFilter;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;
  return texture;
}
interface Near { wood: THREE.InstancedMesh; leaf: THREE.InstancedMesh | null; view: number; all: number; m: Float32Array; c: Float32Array | null }

/** Card with its base at the origin, extending along +y then oriented; normals puffed from the crown centre. */
function card(w: number, h: number, cell: number, m: THREE.Matrix4, c: THREE.Vector3, bend = 0) {
  const g = new THREE.PlaneGeometry(w, h, 1, bend ? 2 : 1); g.translate(0, h / 2, 0); const p = g.attributes.position; for (let i = 0; i < p.count; i++) { const t = p.getY(i) / h; p.setZ(i, -bend * t * t * h); }
  g.applyMatrix4(m); const u = g.attributes.uv; const cx = cell & 1, cy = cell >> 1; for (let i = 0; i < u.count; i++) u.setXY(i, (cx + 0.01 + u.getX(i) * 0.98) / 2, 1 - (cy + 1 - (0.01 + u.getY(i) * 0.98)) / 2);
  const n = g.attributes.normal, v = new THREE.Vector3(); for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).sub(c); v.y *= 0.55; v.y += 0.12; v.normalize(); n.setXYZ(i, v.x, v.y, v.z); }
  return g;
}
function limb(a: THREE.Vector3, b: THREE.Vector3, r0: number, r1: number, seg = 7) {
  const d = b.clone().sub(a), L = d.length(); const g = new THREE.CylinderGeometry(r1, r0, L, seg, Math.max(1, Math.round(L / 3)), true); g.translate(0, L / 2, 0); g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize())); g.translate(a.x, a.y, a.z); const u = g.attributes.uv; for (let i = 0; i < u.count; i++) u.setXY(i, u.getX(i) * 1, u.getY(i) * L * 0.4); return g;
}
/** Unit height is metres; instances scale 0.6–1.35. */
function makeTree(type: number): { wood: THREE.BufferGeometry; leaf: THREE.BufferGeometry | null } {
  const r = rng(100 + type), W: THREE.BufferGeometry[] = [], F: THREE.BufferGeometry[] = []; const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z); const M = new THREE.Matrix4(), E = new THREE.Euler(), Q = new THREE.Quaternion(), S = v(1, 1, 1);
  const put = (x: number, y: number, z: number, yaw: number, pitch: number, roll: number, w: number, h: number, cell: number, c: THREE.Vector3, bend = 0) => { E.set(pitch, yaw, roll, 'YXZ'); M.compose(v(x, y, z), Q.setFromEuler(E), S); F.push(card(w, h, cell, M, c, bend)); };
  if (type === 0) {
    W.push(limb(v(0, -0.6, 0), v(0, 15, 0), 0.24, 0.02));
    for (let i = 0; i < 11; i++) { const t = i / 11, y = 1.5 + t * 12.4, L = 3.3 * (1 - t) ** 0.8 + 0.5, n = i < 8 ? 6 : 5; for (let k = 0; k < n; k++) { const a = (k / n) * 6.283 + i * 0.7 + r() * 0.35; put(Math.sin(a) * 0.08, y + r() * 0.5, Math.cos(a) * 0.08, a, 1.5 + (1 - t) * 0.28 - t * 0.5 + r() * 0.12, (r() - 0.5) * 0.5, L * 0.82, L * (0.9 + r() * 0.25), 0, v(0, y - 1.5, 0), 0.16); } }
    put(0, 13.2, 0, 0, 0, 0, 1.2, 2.4, 0, v(0, 12, 0)); put(0, 13.2, 0, 1.57, 0, 0, 1.2, 2.4, 0, v(0, 12, 0));
  } else if (type === 1) {
    const top = v(0.5, 15.5, -0.2); W.push(limb(v(0, -0.6, 0), v(0.15, 8, 0.1), 0.27, 0.18), limb(v(0.15, 8, 0.1), top, 0.18, 0.04));
    for (let i = 0; i < 74; i++) { const t = r() ** 0.8, y = 7.6 + t * 8, R = 2.7 * Math.sin(Math.min(1, 0.25 + (1 - t) * 1.1) * 1.57) * (0.45 + r() * 0.65), a = i * 2.4 + r(); const x = Math.sin(a) * R, z = Math.cos(a) * R; if (i % 6 === 0) W.push(limb(v(0.2, y - 1.0, 0), v(x, y + 0.3, z), 0.06, 0.015, 4)); put(x * 0.72, y - 0.6, z * 0.72, a + (r() - 0.5), 0.75 + r() * 0.6, (r() - 0.5) * 1.6, 1.5 + r() * 0.7, 1.6 + r() * 0.7, 1, v(0.2, 11, 0)); }
  } else if (type === 2) {
    W.push(limb(v(0, -0.6, 0), v(0.2, 6, 0.1), 0.17, 0.12), limb(v(0.2, 6, 0.1), v(0.05, 14.5, -0.3), 0.12, 0.02));
    for (let i = 0; i < 88; i++) { const t = r(), y = 4.2 + t * 10, R = 2.2 * Math.sin((0.15 + (1 - t) * 0.85) * 2.1) * (0.4 + r() * 0.75), a = i * 2.4 + r(); const x = Math.sin(a) * R, z = Math.cos(a) * R; if (i % 5 === 0) W.push(limb(v(0.12, y - 1.1, 0), v(x, y + 0.8, z), 0.045, 0.01, 4)); put(x * 0.75, y - 0.3, z * 0.75, a + (r() - 0.5), 0.4 + r() * 1.5, (r() - 0.5) * 1.4, 1.3 + r() * 0.6, 1.4 + r() * 0.7, 2, v(0.1, 9, 0)); }
  } else {
    W.push(limb(v(0, -0.6, 0), v(0.2, 5, 0.1), 0.25, 0.18), limb(v(0.2, 5, 0.1), v(0.7, 8.2, -0.3), 0.18, 0.05, 6)); for (let i = 0; i < 7; i++) { const y = 2.6 + i * 0.75, a = i * 2.2; W.push(limb(v(0.15, y, 0), v(Math.sin(a) * (1.8 - i * 0.12), y + 0.9 + r(), Math.cos(a) * (1.8 - i * 0.1)), 0.07, 0.015, 4)); }
  }
  return { wood: mergeGeometries(W)!, leaf: F.length ? mergeGeometries(F)! : null };
}
function birchBark() {
  const c = document.createElement('canvas'); c.width = 256; c.height = 512; const g = c.getContext('2d')!; const r = rng(5); g.fillStyle = '#cfcabd'; g.fillRect(0, 0, 256, 512);
  for (let i = 0; i < 900; i++) { g.fillStyle = `rgba(${r() < 0.5 ? '150,140,125' : '232,228,218'},${r() * 0.3})`; g.fillRect(r() * 256, r() * 512, 10 + r() * 60, 1 + r() * 3); }
  for (let i = 0; i < 70; i++) { g.fillStyle = `rgba(32,28,25,${0.45 + r() * 0.5})`; const w = 6 + r() * 44, x = r() * 256, y = r() * 512; g.beginPath(); g.ellipse(x, y, w / 2, 1 + r() * 2.6, 0, 0, 7); g.fill(); if (r() < 0.16) { g.beginPath(); g.ellipse(x, y, w * 0.5, 9 + r() * 14, 0, 0, 7); g.fill(); } }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}

export class Flora {
  group = new THREE.Group(); trees: Tree[] = []; near: Near[] = []; private last = new THREE.Vector3(1e9, 0, 0); private lf = new THREE.Vector3(); dirty = true; imp = new THREE.Group(); private cells: { m: THREE.Mesh; x: number; z: number; a: THREE.InstancedBufferAttribute }[] = []; private where: number[] = []; grass!: THREE.Mesh; private grassMat!: THREE.MeshLambertMaterial; treeFar = 4000; shadowR = 80;
  private geos = TYPES.map((_, i) => makeTree(i)); private grassU = { uRad: { value: 60 }, uHgt: { value: null as unknown }, uCtl: { value: null as unknown }, uTrench: { value: null as unknown } };
  falling: { t: Tree; g: THREE.Group; ax: THREE.Vector3; a: number; v: number }[] = [];
  private mats: { wood: THREE.Material[]; leaf: THREE.Material[] };
  constructor(private land: Land, private phys: Phys, private gl: THREE.WebGLRenderer) {
    const sway = (k: number) => (s: Shader) => {
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime, uWind;').replace('#include <begin_vertex>', `#include <begin_vertex>
        { vec3 ip = vec3( 0. );
        #ifdef USE_INSTANCING
          ip = instanceMatrix[3].xyz;
        #endif
        float hh = max( position.y - 1., 0. ); float ph = uTime * 1.1 + ip.x * .13 + ip.z * .11; transformed.xz += uWind * vec2( sin( ph ), cos( ph * .83 ) ) * hh * hh * .0011; ${k ? 'transformed += uWind * .045 * vec3( sin( uTime * 4.3 + position.x * 3. + ip.x ), sin( uTime * 5.1 + position.z * 3. ), cos( uTime * 4.7 + position.y * 2. ) );' : ''} }`);
    };
    const wood = (map: THREE.Texture, color: number, key: string) => fx(new THREE.MeshLambertMaterial({ map, color }), { key: 'wood' + key, patch: sway(0), snow: 0.5 });
    const leaf = (color: number, key: string, winter = 1) => fx(new THREE.MeshLambertMaterial({ map: tex.foliage, color, alphaTest: 0.42, side: THREE.DoubleSide, alphaToCoverage: true }), {
      key: 'leaf' + key, snow: 0.55, wet: 0.4, patch: s => { sway(1)(s); s.fragmentShader = s.fragmentShader.replace('#include <alphatest_fragment>', `diffuseColor.a = ( diffuseColor.a - alphaTest ) / max( fwidth( diffuseColor.a ), .0001 ) + .5; if ( diffuseColor.a < .35${winter ? '' : ' || uSnow > .5'} ) discard;`).replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal = normalize( vNormal );').replace('#include <opaque_fragment>', `outgoingLight += diffuseColor.rgb * .16 * reflectedLight.directDiffuse; #include <opaque_fragment>`.replace('; #', ';\n#')); },
    });
    const bb = birchBark();
    this.mats = { wood: [wood(tex.bark_d, 0x8a7a6c, 'a'), wood(tex.bark_d, 0xc49a78, 'b'), wood(bb, 0xffffff, 'c'), wood(tex.bark_d, 0x3a3431, 'd')], leaf: [leaf(0x9fb08e, 'a'), leaf(0xc8c8a4, 'b'), leaf(0xd8cda0, 'c', 0), leaf(0xffffff, 'd')] };
    this.place(); this.bake(); this.buildGrass();
    for (let t = 0; t < 4; t++) {
      const g = this.geos[t], w = new THREE.InstancedMesh(g.wood, this.mats.wood[t], NEAR_MAX); let l: THREE.InstancedMesh | null = null; w.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      if (g.leaf) { l = new THREE.InstancedMesh(g.leaf, this.mats.leaf[t], NEAR_MAX); l.instanceMatrix = w.instanceMatrix; l.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(NEAR_MAX * 3), 3); l.instanceColor.setUsage(THREE.DynamicDrawUsage); }
      const n: Near = { wood: w, leaf: l, view: 0, all: 0, m: w.instanceMatrix.array as Float32Array, c: (l?.instanceColor?.array as Float32Array) ?? null }; this.near.push(n);
      // Instances are ordered [in view | behind the camera]; the shadow pass draws all of them, the colour pass only the visible prefix.
      for (const im of l ? [w, l] : [w]) { im.count = 0; im.frustumCulled = false; im.castShadow = im.receiveShadow = true; im.onBeforeShadow = () => { im.count = n.all; }; im.onAfterShadow = () => { im.count = n.view; }; this.group.add(im); }
    }
    this.group.add(this.imp);
  }
  private place() {
    const L = this.land, r = rng(77); let id = 0;
    const add = (x: number, z: number, type: number, s: number) => { const y = L.h(x, z); if (y < WATER + 0.3) return; const t: Tree = { x, y, z, r: (type === 2 ? 0.17 : 0.25) * s, h: (type === 3 ? 8 : 15) * s, type, rot: r() * 6.28, cut: false, id: id++, tint: 0.72 + r() * 0.5 }; this.trees.push(t); this.phys.addTree(t); };
    for (let z = -HALF + 12; z < HALF - 12; z += 9) for (let x = -HALF + 12; x < HALF - 12; x += 9) {
      const px = x + (r() - 0.5) * 7, pz = z + (r() - 0.5) * 7; const f = L.ctrlAt(px, pz, 2) / 255; if (r() > f * 0.92 || L.trenchDist(px, pz) < 3 || L.ctrlAt(px, pz, 1) > 90) continue;
      const mix = noise(px * 0.006 + 40, pz * 0.006), edge = f < 0.7; let t = mix < 0.42 ? 0 : mix < 0.6 ? 1 : 2; if (r() < 0.22) t = Math.floor(r() * 3); const s = r() < (edge ? 0.45 : 0.2) ? 0.3 + r() * 0.35 : 0.8 + r() * 0.5; add(px, pz, t, s);
    }
    // windbreak strips between fields, the signature of the region
    const c = Math.cos(0.18), s = Math.sin(0.18); const strip = (u: number, v: number) => { const x = u * c - v * s, z = u * s + v * c; if (Math.abs(x) > HALF - 20 || Math.abs(z) > HALF - 20 || L.ctrlAt(x, z, 0) > 20 || L.ctrlAt(x, z, 1) > 120 || L.ctrlAt(x, z, 2) > 60 || L.trenchDist(x, z) < 4 || (Math.abs(x + 285) < 200 && Math.abs(z) < 900 && r() < 0.7) || Math.abs(x - riverX(z)) < 25) return; for (const p of POIS) if (p.kind !== 'trench' && Math.hypot(x - p.x, z - p.z) < p.r * 1.05) return; const front = Math.abs(x + 285) < 260 && Math.abs(z) < 950; add(x, z, front && r() < 0.65 ? 3 : r() < 0.72 ? 2 : 1, 0.55 + r() * 0.6); };
    for (let k = -14; k < 15; k++) { if (noise(k * 3.3, 9) < 0.42) continue; for (let v = -2700; v < 2700; v += 4.6) if (fbm(k * 9, v * 0.004, 2) > 0.42) for (const o of [-3, 2]) strip(k * 330 + o + r() * 3, v + r() * 4); }
    for (let k = -22; k < 23; k++) { if (noise(k * 5.1, 33) < 0.6) continue; for (let u = -2700; u < 2700; u += 4.8) if (fbm(u * 0.004, k * 7, 2) > 0.45) strip(u + r() * 4, k * 210 + r() * 5); }
    for (let i = 0; i < 160; i++) { const x = -285 + (r() * 2 - 1) * 240, z = (r() * 2 - 1) * 900; if (L.trenchDist(x, z) > 3 && L.ctrlAt(x, z, 0) < 20) add(x, z, 3, 0.5 + r() * 0.7); }
    for (const p of POIS) if (p.kind === 'village' || p.kind === 'church' || p.kind === 'town') for (let i = 0; i < 90; i++) { const a = r() * 6.28, d = Math.sqrt(r()) * p.r; const x = p.x + Math.cos(a) * d, z = p.z + Math.sin(a) * d; if (L.ctrlAt(x, z, 0) > 10 || L.ctrlAt(x, z, 1) > 150) continue; let ok = true; for (const R of ROADS) for (const q of R.pts) if (Math.hypot(q[0] - x, q[1] - z) < 9) ok = false; if (ok) (this.pending.push([x, z, r() < 0.75 ? 2 : 1, 0.5 + r() * 0.5])); }
  }
  /** Settlement trees wait until buildings exist so none end up inside a house. */
  pending: [number, number, number, number][] = [];
  placePending() { for (const [x, z, t, s] of this.pending) { let hit = false; this.phys.forBoxes(x, z, 3, b => { const rx = x - b.x, rz = z - b.z; if (Math.abs(rx * b.c - rz * b.s) < b.hx + 1.4 && Math.abs(rx * b.s + rz * b.c) < b.hz + 1.4) hit = true; }); if (hit) continue; const y = this.land.h(x, z); if (y < WATER) continue; const T: Tree = { x, y, z, r: 0.2 * s, h: 15 * s, type: t, rot: x % 6, cut: false, id: this.trees.length, tint: 0.9 }; this.trees.push(T); this.phys.addTree(T); } this.pending = []; this.buildImp(); }

  private impTex!: THREE.WebGLRenderTarget;
  private bake() {
    const rt = new THREE.WebGLRenderTarget(1024, 512, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, anisotropy: 4, colorSpace: THREE.NoColorSpace, samples: 4 }); const cam = new THREE.OrthographicCamera(-4, 4, 16, 0, 0.1, 60); cam.position.set(0, 0, 25); const sc = new THREE.Scene();
    const gl = this.gl; const oc = new THREE.Color(); gl.getClearColor(oc); const oa = gl.getClearAlpha(); gl.setRenderTarget(rt); gl.setClearColor(0x3a4030, 0); gl.clear(); const ac = gl.autoClear; gl.autoClear = false;
    for (let t = 0; t < 4; t++) {
      const g = this.geos[t]; const w = this.mats.wood[t] as THREE.MeshLambertMaterial, l = this.mats.leaf[t] as THREE.MeshLambertMaterial; sc.clear(); sc.add(new THREE.Mesh(g.wood, new THREE.MeshBasicMaterial({ map: w.map, color: w.color })));
      if (g.leaf) { const lm = new THREE.MeshBasicMaterial({ map: l.map, color: l.color, alphaTest: 0.4, side: THREE.DoubleSide }); sc.add(new THREE.Mesh(g.leaf, lm)); const dk = new THREE.Mesh(g.leaf, new THREE.MeshBasicMaterial({ map: l.map, color: l.color.clone().multiplyScalar(0.5), alphaTest: 0.4, side: THREE.DoubleSide })); dk.scale.set(0.8, 0.97, 0.8); sc.add(dk); }
      rt.viewport.set(t * 256, 0, 256, 512); rt.scissor.set(t * 256, 0, 256, 512); rt.scissorTest = true; gl.setRenderTarget(rt); gl.render(sc, cam);
    }
    gl.setRenderTarget(null); gl.setClearColor(oc, oa); gl.autoClear = ac; this.impTex = rt;
  }
  private buildImp() {
    const pos = new THREE.Float32BufferAttribute([-4, 0, 0, 4, 0, 0, 4, 16, 0, -4, 16, 0], 3), nor = new THREE.Float32BufferAttribute([0, 0.4, 1, 0, 0.4, 1, 0, 0.8, 1, 0, 0.8, 1], 3), uv = new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2);
    const m = fx(new THREE.MeshLambertMaterial({ map: this.impTex.texture, alphaTest: 0.35, side: THREE.DoubleSide }), {
      key: 'imp', snow: 0.45, wet: 0.3, uniforms: { uNear: U.uNear, uEye: U.uEye }, patch: s => {
        s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 iP; attribute vec3 iD; uniform float uNear; uniform vec3 uEye; varying vec3 vT;')
          .replace('#include <uv_vertex>', 'vMapUv = vec2( ( iD.x + ( iD.y > .5 ? 1. - uv.x : uv.x ) * .984 + .008 ) / 4., uv.y );')
          .replace('#include <beginnormal_vertex>', 'vec2 td = normalize( cameraPosition.xz - iP.xz + .001 ); vec3 rt = vec3( td.y, 0., -td.x ); vec3 objectNormal = normalize( rt * position.x * .2 + vec3( td.x, 0., td.y ) * .75 + vec3( 0., normal.y, 0. ) );')
          .replace('#include <begin_vertex>', 'float dd = distance( uEye.xz, iP.xz ); float kp = step( uNear, dd ) * iP.w; vec3 transformed = vec3( iP.x, iP.y - .2, iP.z ) + ( rt * position.x + vec3( 0., position.y, 0. ) ) * kp; if ( kp <= 0. ) transformed.y -= 5000.; vT = vec3( iD.z * .92 );');
        s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vT;').replace('#include <map_fragment>', 'vec4 q = texture2D( map, vMapUv ); diffuseColor = vec4( max( q.rgb / max( q.a, .2 ), 0. ) * vT, q.a * 1.35 );').replace('#include <normal_fragment_begin>', 'vec3 normal = normalize( vNormal ); vec3 nonPerturbedNormal = normal;');
      },
    });
    const L: Tree[][] = Array.from({ length: CELLN * CELLN }, () => []); const cl = (v: number) => Math.min(CELLN - 1, Math.max(0, Math.floor((v + HALF) / CELLM))); for (const t of this.trees) L[cl(t.z) * CELLN + cl(t.x)].push(t);
    L.forEach((list, k) => {
      if (!list.length) return; const g = new THREE.InstancedBufferGeometry(), n = list.length, a = new Float32Array(n * 4), b = new Float32Array(n * 3); g.setAttribute('position', pos); g.setAttribute('normal', nor); g.setAttribute('uv', uv); g.setIndex([0, 1, 2, 0, 2, 3]);
      let y0 = 1e9, y1 = -1e9; list.forEach((t, i) => { a.set([t.x, t.y, t.z, t.h / (t.type === 3 ? 8 : 15)], i * 4); b.set([t.type, t.rot > 3.14 ? 1 : 0, t.tint], i * 3); this.where[t.id] = this.cells.length * 1e6 + i; y0 = Math.min(y0, t.y); y1 = Math.max(y1, t.y + 20); });
      const at = new THREE.InstancedBufferAttribute(a, 4); g.setAttribute('iP', at); g.setAttribute('iD', new THREE.InstancedBufferAttribute(b, 3)); g.instanceCount = n; const x = ((k % CELLN) + 0.5) * CELLM - HALF, z = (Math.floor(k / CELLN) + 0.5) * CELLM - HALF; g.boundingSphere = new THREE.Sphere(new THREE.Vector3(x, (y0 + y1) / 2, z), CELLM * 0.71 + (y1 - y0) / 2);
      const mesh = new THREE.Mesh(g, m); mesh.matrixAutoUpdate = false; this.imp.add(mesh); this.cells.push({ m: mesh, x, z, a: at });
    });
  }

  private buildGrass() {
    this.grassU.uTrench.value = makeTrenchTexture(this.land);
    const q: THREE.BufferGeometry[] = []; for (let i = 0; i < 2; i++) { const p = new THREE.PlaneGeometry(1.15, 0.62, 1, 1); p.translate(0, 0.27, 0); p.rotateY(i * 1.57); const u = p.attributes.uv; for (let k = 0; k < u.count; k++) u.setXY(k, 0.505 + u.getX(k) * 0.49, u.getY(k) * 0.485 + 0.006); const n = p.attributes.normal; for (let k = 0; k < n.count; k++) n.setXYZ(k, 0, 1, 0); q.push(p); }
    const base = mergeGeometries(q)!; const g = new THREE.InstancedBufferGeometry(); g.index = base.index; for (const k of ['position', 'normal', 'uv']) g.setAttribute(k, base.attributes[k]);
    const N = 34000, a = new Float32Array(N * 4), r = rng(3); for (let i = 0; i < N; i++) a.set([r(), r(), r(), r()], i * 4); g.setAttribute('iR', new THREE.InstancedBufferAttribute(a, 4)); g.instanceCount = N;
    this.grassMat = fx(new THREE.MeshLambertMaterial({ map: tex.foliage, alphaTest: 0.4, side: THREE.DoubleSide, alphaToCoverage: true }), {
      key: 'grass', snow: 0, uniforms: { ...this.grassU, uEye: U.uEye }, patch: s => {
        s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>
          attribute vec4 iR; uniform sampler2D uHgt, uCtl, uTrench; uniform float uRad, uTime, uWind, uSnow; uniform vec3 uEye; varying vec3 vT, vG;
          float hAt( vec2 p ) { vec2 q = ( p + 2048. ) * .5; ivec2 i = ivec2( floor( q ) ); vec2 f = fract( q ); return mix( mix( texelFetch( uHgt, i, 0 ).r, texelFetch( uHgt, i + ivec2( 1, 0 ), 0 ).r, f.x ), mix( texelFetch( uHgt, i + ivec2( 0, 1 ), 0 ).r, texelFetch( uHgt, i + ivec2( 1, 1 ), 0 ).r, f.x ), f.y ); }`)
          .replace('#include <begin_vertex>', `vec2 gp = iR.xy * uRad * 2.; gp = mod( gp - uEye.xz, uRad * 2. ) - uRad + uEye.xz; float gd = distance( gp, uEye.xz );
          vec4 gc = texture2D( uCtl, ( gp + 2048. ) / 4096. ); float pn = texture2D( uCtl, gp * .0021 ).g;
          vec2 tm = texture2D( uTrench, ( gp + 2048. ) / 4096. ).rg; float td = tm.r * 4.5;
          float dens = 1. - smoothstep( .10, .42, max( max( gc.r, gc.g ), gc.a ) ) - gc.b * .72;
          float keep = smoothstep( 2.6, 4.5, td ) * ( 1. - smoothstep( .12, .72, tm.g ) );
          float gs = step( iR.z, dens ) * keep * ( .6 + .75 * iR.w ) * ( 1. - smoothstep( uRad * .72, uRad, gd ) ) * step( abs( gp.x ), 2040. ) * step( abs( gp.y ), 2040. ) * ( .75 + pn * .6 );
          float ca = cos( iR.w * 31. ), sa = sin( iR.w * 31. ); vec3 q = position * gs; q.xz = mat2( ca, sa, -sa, ca ) * q.xz; float sw = max( position.y, 0. ) * gs;
          float gy = hAt( gp ), de = td - 1.95;
          gy += -1.85 * ( 1. - smoothstep( .72, 1.3, td ) ) + .42 * exp( -de * de * 2.6 ); if ( gy < 5.5 || gs <= 0. ) gy -= 900.;
          q.xz += sw * uWind * ( .16 * sin( uTime * 1.7 + gp.x * .22 + gp.y * .17 ) + .07 * sin( uTime * 4.1 + gp.x * 1.3 ) + .12 );
          vec3 transformed = vec3( gp.x, gy - uSnow * .12, gp.y ) + q; vG = vec3( position.xy, iR.w ); vT = mix( vec3( .56, .60, .42 ), vec3( .92, .84, .64 ), iR.w ) * ( .30 + .75 * smoothstep( -.05, .5, position.y ) );`);
        s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vT, vG; uniform float uSnow, uWet;').replace('#include <color_fragment>', 'diffuseColor.rgb *= vT * ( 1. - .25 * uWet ); diffuseColor.rgb = mix( diffuseColor.rgb, vec3( .72, .76, .8 ), uSnow * .5 );').replace('#include <alphatest_fragment>', 'diffuseColor.a = ( diffuseColor.a - alphaTest ) / max( fwidth( diffuseColor.a ), .0001 ) + .5; diffuseColor.a *= smoothstep( .0, .22, vG.x * ( .5 - vG.y ) + .25 ) * smoothstep( 1., .72, abs( vG.x ) ); if ( diffuseColor.a < .36 ) discard;').replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal = normalize( vNormal );');
      },
    });
    this.grass = new THREE.Mesh(g, this.grassMat); this.grass.frustumCulled = false; this.grass.receiveShadow = true; this.group.add(this.grass);
  }
  bindTerrain(h: THREE.Texture, c: THREE.Texture) { this.grassU.uHgt.value = h; this.grassU.uCtl.value = c; }
  setGrass(count: number, rad: number) { (this.grass.geometry as THREE.InstancedBufferGeometry).instanceCount = count; this.grassU.uRad.value = rad; this.grass.visible = count > 0; }

  private Q = new THREE.Quaternion(); private UP = new THREE.Vector3(0, 1, 0); private extra: Tree[][] = [[], [], [], []];
  private put(n: Near, i: number, t: Tree, k: number) { const s = t.h / (k === 3 ? 8 : 15), c = Math.cos(t.rot) * s, q = Math.sin(t.rot) * s, o = i * 16, m = n.m; m[o] = c; m[o + 1] = 0; m[o + 2] = -q; m[o + 3] = 0; m[o + 4] = 0; m[o + 5] = s; m[o + 6] = 0; m[o + 7] = 0; m[o + 8] = q; m[o + 9] = 0; m[o + 10] = c; m[o + 11] = 0; m[o + 12] = t.x; m[o + 13] = t.y; m[o + 14] = t.z; m[o + 15] = 1; if (n.c) { n.c[i * 3] = n.c[i * 3 + 1] = t.tint; n.c[i * 3 + 2] = t.tint * 0.95; } }
  update(cam: THREE.PerspectiveCamera, dt: number) {
    const eye = cam.position, e = cam.matrixWorld.elements; let fx = -e[8], fz = -e[10]; const l = Math.hypot(fx, fz), steep = l < 0.6 || cam.fov > 90; fx /= l || 1; fz /= l || 1;
    if (this.dirty || eye.distanceToSquared(this.last) > 4 || fx * this.lf.x + fz * this.lf.z < 0.9982 || (steep ? 1 : 0) !== this.lf.y) {
      this.last.copy(eye); this.lf.set(fx, steep ? 1 : 0, fz); this.dirty = false; const R = U.uNear.value, SR = Math.min(R, this.shadowR * 1.2), tan = Math.tan(cam.fov * Math.PI / 360) * cam.aspect + 0.14, N = this.near; for (const n of N) n.view = n.all = 0; for (const x of this.extra) x.length = 0;
      this.phys.forTrees(eye.x, eye.z, R, t => { const dx = t.x - eye.x, dz = t.z - eye.z, d2 = dx * dx + dz * dz; if (d2 > R * R) return; const f = dx * fx + dz * fz; const k = t.type, n = N[k]; if (steep || (f > -7 && Math.abs(dx * fz - dz * fx) < Math.max(0, f) * tan + 8)) { if (n.view < NEAR_MAX) this.put(n, n.view++, t, k); } else if (d2 < SR * SR) this.extra[k].push(t); });
      N.forEach((n, k) => { n.all = n.view; for (const t of this.extra[k]) if (n.all < NEAR_MAX) this.put(n, n.all++, t, k); n.wood.count = n.view; n.wood.visible = n.all > 0; n.wood.instanceMatrix.clearUpdateRanges(); n.wood.instanceMatrix.addUpdateRange(0, n.all * 16); n.wood.instanceMatrix.needsUpdate = true; if (n.leaf) { n.leaf.count = n.view; n.leaf.visible = n.all > 0; const c = n.leaf.instanceColor!; c.clearUpdateRanges(); c.addUpdateRange(0, n.all * 3); c.needsUpdate = true; } });
      for (const c of this.cells) c.m.visible = Math.hypot(Math.max(0, Math.abs(c.x - eye.x) - CELLM / 2), Math.max(0, Math.abs(c.z - eye.z) - CELLM / 2)) < this.treeFar;
    }
    U.uEye.value.copy(this.last);
    for (let i = this.falling.length - 1; i >= 0; i--) { const f = this.falling[i]; f.v += Math.sin(Math.max(0.06, f.a)) * 1.3 * dt; f.a += f.v * dt; if (f.a > 1.5) { f.a = 1.5; f.v *= -0.12; if (Math.abs(f.v) < 0.05) { this.falling.splice(i, 1); } } f.g.quaternion.setFromAxisAngle(f.ax, f.a).multiply(this.Q.setFromAxisAngle(this.UP, f.t.rot)); }
  }
  /** Knock a tree over, away from (x,z). */
  fell(t: Tree, x: number, z: number) {
    if (t.cut) return; t.cut = true; this.dirty = true; { const w = this.where[t.id], c = this.cells[Math.floor(w / 1e6)]?.a, i = w % 1e6; if (c) { c.setW(i, 0); c.addUpdateRange(i * 4, 4); c.needsUpdate = true; } } const g = new THREE.Group(), G = this.geos[t.type]; const s = t.h / (t.type === 3 ? 8 : 15); const a = new THREE.Mesh(G.wood, this.mats.wood[t.type]); a.castShadow = true; g.add(a); if (G.leaf) { const b = new THREE.Mesh(G.leaf, this.mats.leaf[t.type]); b.castShadow = true; g.add(b); }
    g.scale.setScalar(s); g.position.set(t.x, t.y + 0.25, t.z); const d = new THREE.Vector3(t.x - x, 0, t.z - z).normalize(); this.group.add(g); this.felled.push(g); if (this.felled.length > 26) this.group.remove(this.felled.shift()!); this.falling.push({ t, g, ax: new THREE.Vector3(d.z, 0, -d.x), a: 0.02, v: 0.35 });
  }
  private felled: THREE.Group[] = [];
}
