import * as THREE from 'three';
import { CN, HALF, HN, Land, WATER, WORLD } from './land';
import { fx, U } from './fx';
import { tex } from './assets';
import { clamp, rng } from './util';

/** Tileable 4-channel fractal noise used for every macro variation lookup. */
function noiseTex() { const S = 256, d = new Uint8Array(S * S * 4); const r = rng(11); for (let ch = 0; ch < 4; ch++) { const out = new Float32Array(S * S); let amp = 0.5; for (let f = 4; f <= 64; f *= 2) { const g = new Float32Array(f * f); for (let i = 0; i < g.length; i++) g[i] = r(); for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const u = x / S * f, v = y / S * f, a = Math.floor(u), b = Math.floor(v), p = u - a, q = v - b, s = p * p * (3 - 2 * p), t = q * q * (3 - 2 * q), A = a % f, B = b % f, C = (a + 1) % f, D = (b + 1) % f; out[y * S + x] += amp * ((g[B * f + A] * (1 - s) + g[B * f + C] * s) * (1 - t) + (g[D * f + A] * (1 - s) + g[D * f + C] * s) * t); } amp *= 0.55; } let mn = 9, mx = -9; for (const v of out) { mn = Math.min(mn, v); mx = Math.max(mx, v); } for (let i = 0; i < out.length; i++) d[i * 4 + ch] = (out[i] - mn) / (mx - mn) * 255; } const t = new THREE.DataTexture(d, S, S, THREE.RGBAFormat); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true; return t; }

const SEG = 48, LEAF = 32, VN = SEG + 1;
interface Node { x: number; z: number; s: number; mesh: THREE.Mesh | null; dirty: boolean; kids: Node[] | null; used: number }

/** Quadtree chunked-LOD terrain. Leaves are 0.67 m resolution and are rebuilt live when shells dig craters. */
export class Terrain {
  group = new THREE.Group(); mat: THREE.MeshStandardMaterial; ctrlTex: THREE.DataTexture; hTex: THREE.DataTexture;
  private root: Node; private index: THREE.BufferAttribute; private pool: THREE.Mesh[] = []; private frame = 0; private queue: Node[] = []; water: THREE.Mesh; detail = 1.25;
  constructor(private land: Land, private gl: THREE.WebGLRenderer) {
    this.ctrlTex = new THREE.DataTexture(land.ctrl, CN, CN, THREE.RGBAFormat); this.ctrlTex.magFilter = THREE.LinearFilter; this.ctrlTex.minFilter = THREE.LinearMipmapLinearFilter; this.ctrlTex.generateMipmaps = true; this.ctrlTex.anisotropy = 4; this.ctrlTex.needsUpdate = true;
    this.hTex = new THREE.DataTexture(land.base, HN, HN, THREE.RedFormat, THREE.FloatType); this.hTex.needsUpdate = true;
    this.root = { x: 0, z: 0, s: WORLD, mesh: null, dirty: true, kids: null, used: 0 };
    const ix: number[] = []; const id = (i: number, j: number) => j * VN + i;
    for (let j = 0; j < SEG; j++) for (let i = 0; i < SEG; i++) { const a = id(i, j), b = id(i + 1, j), c = id(i, j + 1), d = id(i + 1, j + 1); if ((i + j) & 1) ix.push(a, c, b, b, c, d); else ix.push(a, c, d, a, d, b); }
    const sk = VN * VN; const edge = (k: number, a: number, b: number) => { ix.push(a, b, sk + k, b, sk + k + 1, sk + k, a, sk + k, b, b, sk + k, sk + k + 1); };
    for (let i = 0; i < SEG; i++) { edge(i, id(i, 0), id(i + 1, 0)); edge(VN + i, id(i, SEG), id(i + 1, SEG)); edge(2 * VN + i, id(0, i), id(0, i + 1)); edge(3 * VN + i, id(SEG, i), id(SEG, i + 1)); }
    this.index = new THREE.BufferAttribute(new Uint16Array(ix), 1);
    const u = { tCtrl: { value: this.ctrlTex }, tField: { value: tex.field_d }, tFieldN: { value: tex.field_n }, tForest: { value: tex.forest_d }, tMud: { value: tex.mud_d }, tMudN: { value: tex.mud_n }, tAsph: { value: tex.asphalt_d }, tSnow: { value: tex.snow_d }, tNo: { value: noiseTex() } };
    this.mat = fx(new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0 }), {
      key: 'terrain', snow: 0, uniforms: u, patch: s => {
        s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float aDirt; varying float vDirt; varying vec2 vNo; uniform sampler2D tNo;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvDirt = aDirt; vNo = textureLod( tNo, ( modelMatrix * vec4( position, 1. ) ).xz * .0031, 0. ).rb;');
        s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
          uniform sampler2D tCtrl, tField, tFieldN, tForest, tMud, tMudN, tAsph, tSnow, tNo; uniform float uSnow, uWet; varying float vDirt; varying vec2 vNo;
          vec3 gN; float gRough; vec2 gX, gY;
          vec3 tx( sampler2D t, vec2 p, float s ) { return textureGrad( t, p * s, gX * s, gY * s ).rgb; }
          vec3 duo( sampler2D t, vec2 p, float s, float f ) { vec3 a = tx( t, p, s ); if ( f > .03 ) { float q = s * .21; a = mix( a, textureGrad( t, p.yx * q + .37, gX.yx * q, gY.yx * q ).rgb, f ); } return a; }`)
          .replace('#include <map_fragment>', `
          vec2 P = vFxW.xz; gX = dFdx( P ); gY = dFdy( P ); float dist = distance( vFxW, cameraPosition ); float fr = smoothstep( 12., 110., dist ) * .65; vec4 ct = texture2D( tCtrl, ( P + 2048. ) / 4096. );
          vec4 nq = texture2D( tNo, P * .027 + .31 ); float n1 = vNo.x, n2 = nq.g, n3 = vNo.y, fl = .42, ml = .5;
          float hard = smoothstep( .35, .6, ct.r + ( n2 - .55 ) * .28 ) * ( 1. - vDirt ), kMud = max( ct.g, vDirt * 1.1 ) + ( n2 - .5 ) * .30;
          float fur = sin( dot( P, vec2( .184, .983 ) ) * 8.2 ) * .5 + .5, fa = 1. - smoothstep( 30., 140., dist ), wPl = 0., wMud = 0.; vec3 col = vec3( .2 ), cMud = vec3( .1 );
          if ( hard < .99 ) {
            if ( kMud > .1 || ct.a > .05 ) { cMud = duo( tMud, P, .24, fr ) * vec3( 1.04, .93, .80 ); ml = cMud.g * 3.; wMud = smoothstep( .30, .70, kMud + ( ml - .5 ) * .22 ); }
            if ( wMud < .99 ) {
              col = duo( tField, P, .31, fr ); fl = col.g; col *= mix( vec3( .52, .58, .37 ), vec3( .86, .77, .55 ), smoothstep( .28, .72, n1 * .7 + nq.r * .3 ) ) * ( .66 + .6 * n3 );
              float wForest = smoothstep( .28, .65, ct.b + ( fl - .5 ) * .45 ); if ( wForest > .01 ) col = mix( col, duo( tForest, P, .27, fr ) * vec3( .60, .58, .46 ) * ( .7 + .3 * n2 ), wForest );
              if ( ct.a > .05 ) { wPl = smoothstep( .3, .6, ct.a + ( fl - .5 ) * .4 ); col = mix( col, cMud * mix( .95, .62 + .65 * fur, fa ) * vec3( .92, .86, .8 ), wPl ); }
              col = mix( col, ( cMud * .45 + vec3( .105, .082, .058 ) ), smoothstep( .12, .5, max( ct.g, vDirt ) + ( fl - .4 ) * .4 ) * .8 * step( .1, kMud ) );
            }
            col = mix( col, cMud, wMud );
          }
          if ( hard > .01 ) col = mix( col, duo( tAsph, P, .22, fr ) * .42, hard );
          float pud = 0.; if ( uSnow < .5 && ( wMud > .02 || hard > .02 ) ) pud = smoothstep( .0, .10, ct.g * .34 + hard * .16 + nq.b * .62 + uWet * .10 - ml * .42 - .50 ) * max( wMud * ( .35 + .65 * uWet ), hard * uWet * .7 ) * smoothstep( .955, .99, normalize( vNormal * mat3( viewMatrix ) ).y );
          col *= 1. - .32 * uWet * ( 1. - hard * .4 ); col = mix( col, col * .42, pud );
          gRough = mix( mix( .96, .80 - .22 * uWet, wMud ), .82 - .42 * uWet, hard ); gRough = mix( gRough, .045, pud );
          vec2 nn = vec2( 0. ); float nk = ( 1. - smoothstep( 70., 150., dist ) ) * ( 1. - hard * .75 ) * ( 1. - pud );
          if ( nk > .02 ) { float mm = max( wMud, wPl * .7 ); nn = mm > .4 ? ( textureGrad( tMudN, P * .24, gX * .24, gY * .24 ).xy - .5 ) * 2.4 * mm : ( textureGrad( tFieldN, P * .31, gX * .31, gY * .31 ).xy - .5 ) * 1.1 * ( 1. - mm ); nn *= nk * ( 1. - fr * .7 ); }
          nn += vec2( .184, .983 ) * cos( dot( P, vec2( .184, .983 ) ) * 8.2 ) * -.42 * wPl * fa * ( 1. - wMud );
          if ( uSnow > .01 ) { float sn = uSnow * smoothstep( .26, .60, .92 - max( vDirt * .62, ct.g * .42 ) - hard * .32 - ct.b * .16 + ( n2 - .55 ) * .5 - ( ml - .5 ) * .10 );
            col = mix( col, duo( tSnow, P, .12, fr ) * vec3( 1.02, 1.07, 1.15 ) * 1.25, sn ); gRough = mix( gRough, .78, sn ); nn *= 1. - .75 * sn; }
          gN = vec3( nn.x, 0., -nn.y ); diffuseColor.rgb = col;`)
          .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = gRough;')
          .replace('#include <normal_fragment_maps>', 'normal = normalize( normal + ( viewMatrix * vec4( gN, 0. ) ).xyz );');
      },
    });
    const wg = new THREE.PlaneGeometry(1100, WORLD, 1, 1); wg.rotateX(-Math.PI / 2);
    const wm = fx(new THREE.MeshStandardMaterial({ color: 0x1b211c, roughness: 0.06, metalness: 0, transparent: true, opacity: 0.93 }), {
      key: 'water', snow: 0, uniforms: { tN: { value: tex.mud_n }, uTime: U.uTime }, patch: s => {
        s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D tN; uniform float uTime, uSnow;')
          .replace('#include <normal_fragment_maps>', `{ vec2 q = vFxW.xz * .035; vec2 a = texture2D( tN, q + uTime * vec2( .004, .013 ) ).xy + texture2D( tN, q * 2.3 - uTime * vec2( .009, -.011 ) ).xy - 1.; float k = .13 / ( 1. + distance( vFxW, cameraPosition ) * .012 ); normal = normalize( normal + ( viewMatrix * vec4( a.x * k, 0., a.y * k, 0. ) ).xyz ); diffuseColor.rgb = mix( diffuseColor.rgb, vec3( .5, .55, .6 ), uSnow * .75 ); roughnessFactor = mix( roughnessFactor, .4, uSnow ); }`);
      },
    });
    this.water = new THREE.Mesh(wg, wm); this.water.position.set(212, WATER, 0); this.water.receiveShadow = true; this.water.renderOrder = 1; this.group.add(this.water);
  }
  /** Anisotropic filtering is the most expensive part of ground shading, so it follows the quality preset. */
  setAniso(n: number) { for (const k of ['field_d', 'field_n', 'forest_d', 'mud_d', 'mud_n', 'asphalt_d', 'snow_d']) { const t = tex[k]; if (t && t.anisotropy !== n) { t.anisotropy = n; t.needsUpdate = true; } } }
  private build(n: Node) {
    const L = this.land; let m = n.mesh;
    if (!m) {
      m = this.pool.pop() ?? null;
      if (!m) { const g = new THREE.BufferGeometry(); const c = VN * VN + VN * 4; g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(c * 3), 3)); g.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(c * 4), 4, true)); g.setAttribute('aDirt', new THREE.BufferAttribute(new Uint8Array(c), 1, true)); g.setIndex(this.index); g.boundingSphere = new THREE.Sphere(); m = new THREE.Mesh(g, this.mat); m.receiveShadow = true; m.matrixAutoUpdate = false; this.group.add(m); }
      n.mesh = m; m.visible = false;
    }
    const st = n.s / SEG, x0 = n.x - n.s / 2, z0 = n.z - n.s / 2; const G = m.geometry, P = G.attributes.position.array as Float32Array, N = G.attributes.normal.array as Int8Array, D = G.attributes.aDirt.array as Uint8Array;
    const W = VN + 2, H = Terrain.H; let mn = 1e9, mx = -1e9; const dirt = Terrain.D;
    for (let j = 0; j < W; j++) for (let i = 0; i < W; i++) { const k = j * W + i; H[k] = L.h(clamp(x0 + (i - 1) * st, -HALF, HALF), clamp(z0 + (j - 1) * st, -HALF, HALF)); dirt[k] = L.dirt; }
    for (let j = 0; j < VN; j++) for (let i = 0; i < VN; i++) {
      const k = j * VN + i, q = (j + 1) * W + i + 1, y = H[q]; P[k * 3] = i * st - n.s / 2; P[k * 3 + 1] = y; P[k * 3 + 2] = j * st - n.s / 2; if (y < mn) mn = y; if (y > mx) mx = y;
      const nx = H[q - 1] - H[q + 1], nz = H[q - W] - H[q + W], l = 127 / Math.hypot(nx, 2 * st, nz); N[k * 4] = nx * l; N[k * 4 + 1] = 2 * st * l; N[k * 4 + 2] = nz * l; D[k] = dirt[q] * 255;
    }
    const sk = VN * VN, drop = st * 1.5 + 0.25; const cp = (d: number, s: number) => { P[d * 3] = P[s * 3]; P[d * 3 + 1] = P[s * 3 + 1] - drop; P[d * 3 + 2] = P[s * 3 + 2]; N[d * 4] = N[s * 4]; N[d * 4 + 1] = N[s * 4 + 1]; N[d * 4 + 2] = N[s * 4 + 2]; D[d] = D[s]; };
    for (let i = 0; i < VN; i++) { cp(sk + i, i); cp(sk + VN + i, SEG * VN + i); cp(sk + 2 * VN + i, i * VN); cp(sk + 3 * VN + i, i * VN + SEG); }
    G.attributes.position.needsUpdate = G.attributes.normal.needsUpdate = G.attributes.aDirt.needsUpdate = true;
    G.boundingSphere!.center.set(0, (mn + mx) / 2, 0); G.boundingSphere!.radius = Math.hypot(n.s * 0.71, (mx - mn) / 2 + 1); m.position.set(n.x, 0, n.z); m.updateMatrix(); m.updateMatrixWorld(true); m.castShadow = n.s <= LEAF * 2; n.dirty = false;
  }
  private static H = new Float32Array((VN + 2) ** 2); private static D = new Float32Array((VN + 2) ** 2);

  private visit(n: Node, cx: number, cy: number, cz: number): void {
    n.used = this.frame; const dx = Math.max(0, Math.abs(cx - n.x) - n.s / 2), dz = Math.max(0, Math.abs(cz - n.z) - n.s / 2), d = Math.hypot(dx, dz, cy);
    if (n.s > LEAF && d < n.s * this.detail) {
      if (!n.kids) { const h = n.s / 2, q = n.s / 4; n.kids = [[-q, -q], [q, -q], [-q, q], [q, q]].map(([a, b]) => ({ x: n.x + a, z: n.z + b, s: h, mesh: null, dirty: true, kids: null, used: 0 })); }
      if (n.kids.every(k => k.mesh || (k.kids && k.kids.length))) { for (const k of n.kids) this.visit(k, cx, cy, cz); if (n.mesh) n.mesh.visible = false; return; }
      for (const k of n.kids) if (!k.mesh) { this.queue.push(k); k.used = this.frame; }
    }
    if (!n.mesh) this.build(n); else if (n.dirty) this.queue.unshift(n);
    n.mesh!.visible = true;
  }
  private prune(n: Node) {
    if (!n.kids) return; let stale = true; for (const k of n.kids) { this.prune(k); if (k.kids || this.frame - k.used < 240) stale = false; }
    for (const k of n.kids) if (k.mesh && k.used !== this.frame) k.mesh.visible = false;
    if (stale) { for (const k of n.kids) if (k.mesh) { k.mesh.visible = false; this.pool.push(k.mesh); k.mesh = null; } n.kids = null; }
  }
  update(eye: THREE.Vector3, budgetMs = 2.5) {
    this.frame++; this.queue.length = 0; this.hideAll(this.root); const g = Math.max(0, eye.y - this.land.baseAt(clamp(eye.x, -HALF, HALF), clamp(eye.z, -HALF, HALF)));
    this.visit(this.root, eye.x, g * 0.8, eye.z); if (this.frame % 30 === 0) this.prune(this.root);
    const t0 = performance.now(); for (const n of this.queue) { this.build(n); if (performance.now() - t0 > budgetMs) break; }
    return this.queue.length;
  }
  private hideAll(n: Node) { if (n.mesh) n.mesh.visible = false; if (n.kids) for (const k of n.kids) this.hideAll(k); }
  /** Rebuild everything touching a freshly made crater, and update the GPU control map. */
  stamp(x: number, z: number, r: number) {
    const mark = (n: Node) => { if (Math.abs(x - n.x) > n.s / 2 + r || Math.abs(z - n.z) > n.s / 2 + r) return; if (n.s <= 256) n.dirty = true; n.kids?.forEach(mark); }; mark(this.root);
    const i0 = clamp(Math.floor((x - r + HALF) / 2), 0, CN - 1), j0 = clamp(Math.floor((z - r + HALF) / 2), 0, CN - 1), w = Math.min(CN - i0, Math.ceil(r) + 2), h = Math.min(CN - j0, Math.ceil(r) + 2); const d = new Uint8Array(w * h * 4);
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const s = ((j + j0) * CN + i + i0) * 4, q = (j * w + i) * 4; for (let k = 0; k < 4; k++) d[q + k] = this.land.ctrl[s + k]; }
    const t = new THREE.DataTexture(d, w, h, THREE.RGBAFormat); t.needsUpdate = true; this.gl.copyTextureToTexture(t, this.ctrlTex, null, new THREE.Vector2(i0, j0)); t.dispose();
  }
}
