import * as THREE from 'three';
import { U } from './fx';
import type { Surf } from './phys';
import type { Land } from './land';
import { clamp, fbm, noise, rand, rng } from './util';

const MAXP = 5000, BS = 200, NB = MAXP / BS, ST = 20;
/** Kinds in the 4x2 atlas */
export const enum K { Smoke, Smoke2, Dirt, Flash, Spark, Chunk, Fire, Ring }

function atlas() {
  const S = 128, c = document.createElement('canvas'); c.width = S * 4; c.height = S * 2; const g = c.getContext('2d')!; const r = rng(8);
  const cell = (k: number, f: (x: number, y: number, d: number) => [number, number]) => { const im = g.createImageData(S, S); for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const u = (x + 0.5) / S * 2 - 1, v = (y + 0.5) / S * 2 - 1; const [l, a] = f(u, v, Math.hypot(u, v)); const i = (y * S + x) * 4; im.data[i] = im.data[i + 1] = im.data[i + 2] = Math.max(0, Math.min(1, l)) * 255; im.data[i + 3] = Math.max(0, Math.min(1, a)) * 255; } g.putImageData(im, (k & 3) * S, (k >> 2) * S); };
  const ss = (a: number, b: number, x: number) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const puff = (o: number) => (u: number, v: number, d: number): [number, number] => { const n = fbm(u * 2.6 + o, v * 2.6 + o, 5), e = fbm(u * 2.2 + o + 9, v * 2.2 - o, 5); const nx = fbm(u * 2.6 + o + 0.12, v * 2.6 + o - 0.16, 5); return [0.62 + (n - nx) * 3.4 + (n - 0.5) * 0.5 - v * 0.16, ss(0.98, 0.1, d + (e - 0.5) * 0.9) * ss(0.99, 0.82, d) * (0.4 + n * 0.8)]; };
  cell(0, puff(3)); cell(1, puff(21)); cell(2, (u, v, d) => { const n = noise(u * 14 + 40, v * 14), e = fbm(u * 5 + 2, v * 5 + 7, 4); return [0.35 + n * 0.75, ss(0.95, 0.25, d + (e - 0.5) * 1.1) * ss(0.3, 0.55, n + (0.55 - d)) * ss(0.99, 0.85, d)]; });
  cell(3, (u, v, d) => { const a = Math.atan2(v, u); const s = 0.5 + 0.5 * Math.sin(a * 5 + 1.2) * Math.sin(a * 3 + 0.4) + noise(a * 3 + 10, 4) * 0.35; return [1, Math.pow(Math.max(0, 1 - d / (0.35 + 0.62 * s)), 1.6) * 1.4]; });
  cell(4, (_u, _v, d) => [1, Math.pow(Math.max(0, 1 - d), 2.2)]); const ks = Array.from({ length: 9 }, () => 0.45 + r() * 0.5); cell(5, (u, v, d) => { const a = ((Math.atan2(v, u) / 6.283 + 1) % 1) * 9, i = Math.floor(a), f = a - i; const R = ks[i % 9] * (1 - f) + ks[(i + 1) % 9] * f; return [0.45 + noise(u * 6 + 3, v * 6) * 0.4 - v * 0.2, ss(R + 0.05, R - 0.05, d)]; });
  cell(6, (u, v, d) => { const n = fbm(u * 3 + 50, v * 3 + 4, 5); return [0.6 + n * 0.6, ss(0.95, 0.15, d + (n - 0.5) * 1.3) * ss(0.99, 0.8, d)]; }); cell(7, (_u, _v, d) => [1, ss(0.55, 0.88, d) * ss(1, 0.92, d)]);
  const t = new THREE.CanvasTexture(c); t.premultiplyAlpha = false; t.colorSpace = THREE.NoColorSpace; t.generateMipmaps = true; return t;
}
const VERT_FOG = 'uniform vec3 fogColor; uniform float fogDensity;';

export class Effects {
  group = new THREE.Group(); private head = 0; private left = 0; private blk = 0; private exp = new Float64Array(NB); private lo = new Int32Array(NB).fill(1 << 30); private hi = new Int32Array(NB).fill(-1); private ib: THREE.InstancedInterleavedBuffer; private A: Float32Array; private pm: THREE.Mesh; private pg: THREE.InstancedBufferGeometry; mat: THREE.ShaderMaterial; live = 0; private lt = 0; private lt2 = 0;
  private decals: THREE.InstancedMesh; private dN = 0; private tr: THREE.InstancedBufferGeometry; private trA: THREE.InstancedBufferAttribute; private trB: THREE.InstancedBufferAttribute; density = 1; quality = 1; wx: THREE.Mesh; private wxU: Record<string, { value: number }>;
  private shells: { im: THREE.InstancedMesh; p: THREE.Vector3[]; v: THREE.Vector3[]; r: THREE.Vector3[]; t: Float32Array; i: number };
  wind = new THREE.Vector3(1.6, 0, 0.7); onShell?: (p: THREE.Vector3) => void;
  constructor(private land?: Land) {
    const base = new THREE.PlaneGeometry(1, 1), g = new THREE.InstancedBufferGeometry(); g.index = base.index; g.setAttribute('position', base.attributes.position); g.setAttribute('uv', base.attributes.uv);
    this.pg = g; this.A = new Float32Array(MAXP * ST); this.ib = new THREE.InstancedInterleavedBuffer(this.A, ST); this.ib.setUsage(THREE.DynamicDrawUsage); for (let i = 0; i < 5; i++) g.setAttribute('a' + i, new THREE.InterleavedBufferAttribute(this.ib, 4, i * 4)); for (let i = 0; i < MAXP; i++) this.A[i * ST + 3] = -1e4; g.instanceCount = 0;
    this.mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendEquation: THREE.AddEquation, fog: true, side: THREE.DoubleSide,
      uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), map: { value: atlas() }, uTime: U.uTime, uW: { value: this.wind }, uLit: { value: new THREE.Color(0.7, 0.7, 0.7) }, uThermal: U.uThermal },
      vertexShader: `attribute vec4 a0, a1, a2, a3, a4; uniform float uTime; uniform vec3 uW; varying vec2 vU; varying vec4 vC; varying float vAdd, vF; ${VERT_FOG}
        void main(){ float t = uTime - a0.w, L = a1.w; float q = t / L; if ( t < 0. || q > 1. ) { gl_Position = vec4( 2., 2., 2., 1. ); return; }
        float dr = a4.y; float kv = dr > .001 ? ( 1. - exp( -dr * t ) ) / dr : t; vec3 p = a0.xyz + a1.xyz * kv; p.y -= a4.x * t * t * .5; p += uW * a4.w * ( t - kv * .6 ) * step( .001, a4.w );
        float s = mix( a3.x, a3.y, 1. - pow( 1. - q, 2.6 ) ); float r = a3.z + a3.z * .35 * t; float ca = cos( r ), sa = sin( r ); vec2 c = position.xy; float k = floor( a3.w + .5 );
        vec4 mv = viewMatrix * vec4( p, 1. ); float nf = a4.z < .5 ? smoothstep( .25, 1.5, -mv.z ) : 1.; if ( nf < .01 ) { gl_Position = vec4( 2., 2., 2., 1. ); return; } if ( a4.z > 1.5 ) { vec3 vv = ( viewMatrix * vec4( a1.xyz * exp( -dr * t ) - vec3( 0., a4.x * t, 0. ), 0. ) ).xyz; vec2 d = normalize( vv.xy + 1e-4 ); c = vec2( c.x * s, c.y * ( s + length( vv.xy ) * .022 ) ); mv.xy += vec2( c.x * d.y + c.y * d.x, c.y * d.y - c.x * d.x ); } else mv.xy += mat2( ca, sa, -sa, ca ) * c * s;
        gl_Position = projectionMatrix * mv; vU = ( vec2( mod( k, 4. ), 1. - floor( k / 4. ) ) + uv ) / vec2( 4., 2. ); float add = min( a4.z, 1. ); float fd = add > .5 ? 1. - q * q : min( 1., t * 14. ) * pow( 1. - q, 1.15 ); vC = vec4( a2.rgb, a2.a * fd * nf ); vAdd = add; float D = length( mv.xyz ) * fogDensity; vF = exp( -D - D * D * .35 ); }`,
      fragmentShader: `uniform sampler2D map; uniform vec3 uLit; uniform float uThermal; varying vec2 vU; varying vec4 vC; varying float vAdd, vF; ${VERT_FOG}
        void main(){ vec4 t = texture2D( map, vU ); float a = t.a * vC.a; if ( a < .004 ) discard; vec3 c = vAdd > .5 ? vC.rgb * t.r : mix( fogColor, vC.rgb * t.r * uLit, vF ); if ( uThermal > .5 ) { c = vAdd > .5 ? vec3( 1.6 ) : vec3( .16 ); a *= vAdd > .5 ? 1. : .35; } if ( vAdd > .5 ) c *= vF; gl_FragColor = vec4( c * a, vAdd > .5 ? a * .25 : a ); }`,
    });
    const m = new THREE.Mesh(g, this.mat); m.frustumCulled = false; m.renderOrder = 20; m.visible = false; this.pm = m; this.group.add(m);
    // bullet marks
    const dc = document.createElement('canvas'); dc.width = dc.height = 64; const dg = dc.getContext('2d')!; const gr = dg.createRadialGradient(32, 32, 2, 32, 32, 30); gr.addColorStop(0, 'rgba(8,7,6,1)'); gr.addColorStop(0.22, 'rgba(15,13,12,.95)'); gr.addColorStop(0.3, 'rgba(150,140,130,.55)'); gr.addColorStop(1, 'rgba(120,110,100,0)'); dg.fillStyle = gr; dg.fillRect(0, 0, 64, 64); const dt = new THREE.CanvasTexture(dc); dt.colorSpace = THREE.SRGBColorSpace;
    this.decals = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: dt, color: 0x8a8580, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }), 260); this.decals.frustumCulled = false; this.decals.count = 0; this.group.add(this.decals);
    // tracers
    const tg = this.tr = new THREE.InstancedBufferGeometry(); tg.index = base.index; tg.setAttribute('position', base.attributes.position); this.trA = new THREE.InstancedBufferAttribute(new Float32Array(256 * 4), 4); this.trB = new THREE.InstancedBufferAttribute(new Float32Array(256 * 4), 4); tg.setAttribute('iA', this.trA); tg.setAttribute('iB', this.trB); tg.instanceCount = 0;
    const tm = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, vertexShader: 'attribute vec4 iA, iB; varying vec2 q; varying float g; void main(){ vec4 a = viewMatrix * vec4( iA.xyz, 1. ), b = viewMatrix * vec4( iB.xyz, 1. ); a.z = min( a.z, -.1 ); b.z = min( b.z, -.1 ); vec4 p = mix( a, b, position.y + .5 ); vec3 d = normalize( b.xyz - a.xyz + 1e-5 ); vec3 s = normalize( cross( d, normalize( p.xyz ) ) + 1e-5 ); p.xyz += s * position.x * iA.w * max( 1., -p.z * .028 ); q = position.xy * 2.; g = iB.w; gl_Position = projectionMatrix * p; }', fragmentShader: 'varying vec2 q; varying float g; void main(){ float a = pow( max( 0., 1. - abs( q.x ) ), 1.5 ) * smoothstep( -1., .9, q.y ); gl_FragColor = vec4( mix( vec3( 3.2, .8, .2 ), vec3( .5, 3.2, .6 ), g ) * a, a ); }' });
    const tmesh = new THREE.Mesh(tg, tm); tmesh.frustumCulled = false; tmesh.renderOrder = 21; this.group.add(tmesh);
    // rain / snow: wrapped volume around the camera, all motion on the GPU
    const wg = new THREE.InstancedBufferGeometry(); wg.index = base.index; wg.setAttribute('position', base.attributes.position); const W = 7000, wa = new Float32Array(W * 4); for (let i = 0; i < W * 4; i++) wa[i] = Math.random(); wg.setAttribute('iR', new THREE.InstancedBufferAttribute(wa, 4)); wg.instanceCount = W;
    this.wxU = { uTime: U.uTime, uS: { value: 0 }, uA: { value: 0 } }; const wm = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { ...this.wxU, uL: { value: new THREE.Color(0.8, 0.82, 0.85) } }, vertexShader: `attribute vec4 iR; uniform float uTime, uS; varying vec2 q; varying float f; void main(){ vec3 B = vec3( 34., 22., 34. ); vec3 v = mix( vec3( 1.6, -11., .8 ), vec3( 1.5, -1.5, .7 ), uS ) * ( .8 + .4 * iR.w ); vec3 p = iR.xyz * B + v * uTime + uS * vec3( sin( uTime * 1.1 + iR.w * 40. ), 0., cos( uTime * .9 + iR.w * 60. ) ) * .5; p = mod( p - cameraPosition, B ) - B * .5 + cameraPosition; vec4 a = viewMatrix * vec4( p, 1. ); vec3 d = ( viewMatrix * vec4( normalize( v ), 0. ) ).xyz; vec3 s = normalize( cross( d, normalize( a.xyz ) ) ); float w = mix( .0045, .026 + .02 * iR.w, uS ); a.xyz += s * position.x * w * mix( 1., 1., uS ) + mix( d * position.y * .42, normalize( cross( s, normalize( a.xyz ) ) ) * position.y * w, uS ); q = position.xy * 2.; f = smoothstep( .6, 2., -a.z ) * smoothstep( 17., 9., -a.z ); gl_Position = projectionMatrix * a; }`, fragmentShader: 'uniform float uS, uA; uniform vec3 uL; varying vec2 q; varying float f; void main(){ float a = uS > .5 ? smoothstep( 1., .2, length( q ) ) * .85 : ( 1. - abs( q.x ) ) * .22 * ( 1. - abs( q.y ) ); gl_FragColor = vec4( uL, a * f * uA ); }' });
    this.wx = new THREE.Mesh(wg, wm); this.wx.frustumCulled = false; this.wx.visible = false; this.wx.renderOrder = 22; this.group.add(this.wx);
    const sm = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.0055, 0.0065, 0.042, 6), new THREE.MeshStandardMaterial({ color: 0x8a6a35, metalness: 0.7, roughness: 0.35 }), 40); sm.frustumCulled = false; sm.instanceMatrix.array.fill(0); this.group.add(sm); this.shells = { im: sm, p: Array.from({ length: 40 }, () => new THREE.Vector3()), v: Array.from({ length: 40 }, () => new THREE.Vector3()), r: Array.from({ length: 40 }, () => new THREE.Vector3()), t: new Float32Array(40), i: 0 };
  }
  setWeather(k: 'none' | 'rain' | 'snow', light: number) { this.wx.visible = k !== 'none'; this.wxU.uS.value = k === 'snow' ? 1 : 0; this.wxU.uA.value = k === 'rain' ? 0.75 : 1; ((this.wx.material as THREE.ShaderMaterial).uniforms.uL.value as THREE.Color).setRGB(0.8 * light, 0.84 * light, 0.9 * light); }

  setWeatherCount(n: number) { (this.wx.geometry as THREE.InstancedBufferGeometry).instanceCount = Math.min(7000, n); }
  spawn(k: K, x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, s0: number, s1: number, r: number, g: number, b: number, a: number, grav = 0, drag = 0, add = 0, wind = 0, delay = 0) {
    const t = U.uTime.value;
    if (this.left === 0) { let b = -1, old = 1e18, ob = 0; for (let i = 0; i < NB; i++) { if (this.exp[i] <= t) { b = i; break; } if (this.exp[i] < old) { old = this.exp[i]; ob = i; } } this.blk = b < 0 ? ob : b; this.exp[this.blk] = t; this.head = this.blk * BS; this.left = BS; }
    this.left--; const n = this.head++, o = n * ST, A = this.A, B = this.blk; A[o] = x; A[o + 1] = y; A[o + 2] = z; A[o + 3] = t + delay; A[o + 4] = vx; A[o + 5] = vy; A[o + 6] = vz; A[o + 7] = life; A[o + 8] = r; A[o + 9] = g; A[o + 10] = b; A[o + 11] = a; A[o + 12] = s0; A[o + 13] = s1; A[o + 14] = Math.random() * 6.28 - 3.14; A[o + 15] = k; A[o + 16] = grav; A[o + 17] = drag; A[o + 18] = add; A[o + 19] = wind;
    this.exp[B] = Math.max(this.exp[B], t + delay + life); if (n < this.lo[B]) this.lo[B] = n; if (n > this.hi[B]) this.hi[B] = n;
  }
  flush(dt: number, floor: (x: number, z: number, y: number) => number) {
    // upload only touched blocks, draw only up to the last block that still has something alive
    let any0 = false, top = 0; const t = U.uTime.value; for (let b = 0; b < NB; b++) { if (this.hi[b] >= 0) { if (!any0) { this.ib.clearUpdateRanges(); any0 = true; } this.ib.addUpdateRange(this.lo[b] * ST, (this.hi[b] - this.lo[b] + 1) * ST); this.lo[b] = 1 << 30; this.hi[b] = -1; } if (this.exp[b] > t) top = b + 1; }
    if (any0) this.ib.needsUpdate = true; this.live = top; this.pg.instanceCount = top * BS; this.pm.visible = top > 0;
    this.lt = Math.max(0, this.lt - dt); if (this.lt <= 0) U.uFlAc.value.multiplyScalar(Math.exp(-dt * 40)); this.lt2 = Math.max(0, this.lt2 - dt); U.uFlBc.value.multiplyScalar(Math.exp(-dt * (this.lt2 > 0 ? 2 : 9)));
    const s = this.shells, M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), O = new THREE.Vector3(1, 1, 1); let any = false;
    for (let i = 0; i < 40; i++) { if (s.t[i] <= 0) continue; s.t[i] -= dt; any = true; if (s.t[i] > 6) { s.v[i].y -= 9.8 * dt; s.p[i].addScaledVector(s.v[i], dt); s.r[i].x += dt * 22; s.r[i].y += dt * 13; const f = floor(s.p[i].x, s.p[i].z, s.p[i].y) + 0.007; if (s.p[i].y < f) { s.p[i].y = f; if (s.v[i].y < -1.2) { this.onShell?.(s.p[i]); s.v[i].y *= -0.3; s.v[i].multiplyScalar(0.5); } else { s.t[i] = 6; s.r[i].x = Math.PI / 2; } } } E.set(s.r[i].x, s.r[i].y, 0); if (s.t[i] <= 0) O.setScalar(0); else O.setScalar(1); M.compose(s.p[i], Q.setFromEuler(E), O); s.im.setMatrixAt(i, M); }
    if (any) s.im.instanceMatrix.needsUpdate = true;
  }
  shell(p: THREE.Vector3, v: THREE.Vector3, scale = 1) { const s = this.shells, i = s.i; s.i = (i + 1) % 40; s.p[i].copy(p); s.v[i].copy(v); s.r[i].set(rand(6), rand(6), 0); s.t[i] = 14; void scale; }
  setTracers(n: number, f: (i: number, a: Float32Array, b: Float32Array, o: number) => void) { const c = Math.min(n, 256); for (let i = 0; i < c; i++) f(i, this.trA.array as Float32Array, this.trB.array as Float32Array, i * 4); this.tr.instanceCount = c; if (c) { this.trA.needsUpdate = this.trB.needsUpdate = true; } }

  muzzle(p: THREE.Vector3, d: THREE.Vector3, size = 1, own = false) {
    this.spawn(K.Flash, p.x + d.x * 0.08, p.y + d.y * 0.08, p.z + d.z * 0.08, d.x, d.y, d.z, 0.045, 0.16 * size, 0.42 * size, 7, 4.2, 1.7, own ? 0.55 : 0.95, 0, 0, 1); for (let i = 1; i < 3; i++) this.spawn(K.Fire, p.x + d.x * 0.13 * i * size, p.y + d.y * 0.13 * i * size, p.z + d.z * 0.13 * i * size, d.x * 3, d.y * 3, d.z * 3, 0.05, 0.1 * size, 0.2 * size, 8, 4, 1.4, 0.7, 0, 0, 1);
    this.spawn(K.Smoke, p.x + d.x * 0.3, p.y + d.y * 0.3, p.z + d.z * 0.3, d.x * 4 + rand(-0.3, 0.3), d.y * 4 + 0.4, d.z * 4 + rand(-0.3, 0.3), rand(0.5, 1.1), 0.12, 0.85 * size, 0.75, 0.74, 0.72, 0.13, -0.3, 5, 0, 0.4);
    if (U.uFlAc.value.r < 1.2 || own) { const q = U.uFlA.value; q.set(p.x + d.x * 0.35, p.y + d.y * 0.35, p.z + d.z * 0.35, 20); U.uFlAc.value.setRGB(5.2, 3.0, 1.25).multiplyScalar((own ? 0.8 : 1.2) * size); this.lt = 0.03; }
  }
  impact(s: Surf, p: { x: number; y: number; z: number }, n: { x: number; y: number; z: number }, pow = 1, big = 1) {
    const q = this.quality; const v = (k: number, j: number): [number, number, number] => [n.x * k + rand(-j, j), n.y * k + rand(-j, j) + 0.3 * k, n.z * k + rand(-j, j)];
    if (s === 'flesh') {
      // entry wound: a couple of dark droplets and a whisker of mist — nothing that hangs in the air
      for (let i = 0; i < Math.round(3 * q); i++) this.spawn(K.Chunk, p.x, p.y, p.z, ...v(rand(0.9, 2.8), 0.8), rand(0.1, 0.24), 0.005, 0.012, 0.3, 0.014, 0.012, 0.9, 9.81, 0.9);
      if (Math.random() < 0.5) this.spawn(K.Smoke2, p.x, p.y, p.z, n.x * 0.45 + rand(-0.2, 0.2), n.y * 0.45 + rand(0, 0.3), n.z * 0.45 + rand(-0.2, 0.2), rand(0.12, 0.2), 0.02, 0.06, 0.26, 0.012, 0.01, 0.16, -0.4, 4);
      return;
    }
    if (s === 'water') { for (let i = 0; i < 5; i++) this.spawn(K.Dirt, p.x, p.y, p.z, rand(-0.6, 0.6), rand(2, 5) * pow, rand(-0.6, 0.6), 0.7, 0.1, 0.6 * big, 0.7, 0.74, 0.76, 0.5, 9, 0.8); return; }
    const snow = U.uSnow.value > 0.5 && s === 'dirt'; const c: Record<string, number[]> = { dirt: snow ? [0.85, 0.88, 0.92] : [0.34, 0.27, 0.19], concrete: [0.72, 0.7, 0.66], brick: [0.6, 0.4, 0.32], wood: [0.52, 0.42, 0.3], metal: [0.4, 0.38, 0.36], glass: [0.8, 0.85, 0.85] }; const [r, g, b] = c[s] ?? c.dirt;
    const N = Math.round((s === 'dirt' ? 6 : 4) * q); for (let i = 0; i < N; i++) this.spawn(i % 2 ? K.Smoke2 : K.Dirt, p.x, p.y, p.z, ...v(rand(0.8, 3.4) * pow, 0.6), rand(0.45, 1.3), 0.07 * big, rand(0.45, 1.05) * big, r, g, b, s === 'dirt' ? 0.55 : 0.42, i % 2 ? -0.1 : 3.5, 3, 0, 0.5);
    for (let i = 0; i < 5 * q; i++) this.spawn(K.Chunk, p.x, p.y, p.z, ...v(rand(1.5, 5) * pow, 1.6), rand(0.4, 0.9), 0.025 * big, 0.02 * big, r * 0.7, g * 0.7, b * 0.7, 1, 9.8, 0.3);
    if (s === 'metal' || s === 'concrete') for (let i = 0; i < (s === 'metal' ? 9 : 3); i++) this.spawn(K.Spark, p.x, p.y, p.z, ...v(rand(3, 9), 3.5), rand(0.12, 0.4), 0.02, 0.012, 7, 3.6, 1.1, 1, 9.8, 1, 2);
  }
  private DM = new THREE.Matrix4(); private DQ = new THREE.Quaternion(); private DZ = new THREE.Vector3(0, 0, 1);
  hole(p: { x: number; y: number; z: number }, n: THREE.Vector3, size: number) { const i = this.dN % 260; this.dN++; this.DM.compose(new THREE.Vector3(p.x + n.x * 0.006, p.y + n.y * 0.006, p.z + n.z * 0.006), this.DQ.setFromUnitVectors(this.DZ, n), new THREE.Vector3(size, size, 1)); this.decals.setMatrixAt(i, this.DM); this.decals.count = Math.min(260, this.dN); this.decals.instanceMatrix.needsUpdate = true; }

  /** Arterial spray: droplets arc with the bullet and die where they meet the ground, plus a thin mist. */
  blood(p: { x: number; y: number; z: number }, dir: { x: number; y: number; z: number }, size = 1) {
    const q = this.quality, n = Math.max(3, Math.round(9 * q * Math.min(1.9, size)));
    const L = Math.hypot(dir.x, dir.y, dir.z) || 1, dx = dir.x / L, dy = dir.y / L, dz = dir.z / L;
    const g0 = this.land ? this.land.h(p.x, p.z) : p.y - 1.6; let lx = 0, lz = 0;
    for (let i = 0; i < n; i++) {
      const sp = rand(2.0, 5.2) * (0.75 + size * 0.3), vx = dx * sp + rand(-1.2, 1.2), vy = dy * sp * 0.45 + rand(0.3, 1.6), vz = dz * sp + rand(-1.2, 1.2);
      // the vertex shader integrates the parabola, so cut the life exactly where the drop lands
      const t = Math.min(0.45, (vy + Math.sqrt(vy * vy + 19.62 * Math.max(0, p.y - g0))) / 9.81);
      lx += p.x + vx * t; lz += p.z + vz * t;
      const fat = i < 2; this.spawn(K.Chunk, p.x, p.y, p.z, vx, vy, vz, Math.max(0.05, t), (fat ? 0.03 : 0.015) * size, (fat ? 0.05 : 0.031) * size, 0.36, 0.016, 0.013, 0.96, 9.81, 0.6);
    }
    for (let i = 0, m = Math.round(3 * q); i < m; i++) this.spawn(K.Smoke2, p.x, p.y, p.z, dx * rand(0.5, 1.5) + rand(-0.3, 0.3), rand(-0.1, 0.6), dz * rand(0.5, 1.5) + rand(-0.3, 0.3), rand(0.18, 0.36), 0.045 * size, 0.16 * size, 0.3, 0.014, 0.012, 0.34, -0.35, 3.6);
    this.stain(lx / n, lz / n, 0.16 + 0.16 * size);
  }
  // ── blood decals: a small fan of quads sampled off the terrain, so a stain follows a crater or a bank
  // instead of hovering over it on a fixed horizontal plane.
  private poolGeo?: THREE.BufferGeometry; private poolA?: Float32Array; private poolN = 0; private poolTotal = 0; private static RIM = 14;
  private initPools() {
    if (this.poolGeo) return; const RIM = Effects.RIM, V = RIM + 1, max = 160, a = this.poolA = new Float32Array(max * V * 3), uv = new Float32Array(max * V * 2), idx = new Uint16Array(max * RIM * 3);
    for (let k = 0; k < max; k++) {
      const o = k * V; uv[o * 2] = uv[o * 2 + 1] = 0.5; for (let i = 0; i < RIM; i++) { const m = (o + 1 + i) * 2, ang = i / RIM * 6.2832; uv[m] = 0.5 + Math.cos(ang) * 0.5; uv[m + 1] = 0.5 + Math.sin(ang) * 0.5; }
      for (let i = 0; i < RIM; i++) { const t = (k * RIM + i) * 3; idx[t] = o; idx[t + 1] = o + 1 + (i + 1) % RIM; idx[t + 2] = o + 1 + i; }
    }
    const g = this.poolGeo = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(a, 3).setUsage(THREE.DynamicDrawUsage)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(max * V * 3).fill(0).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3)); g.setIndex(new THREE.BufferAttribute(idx, 1)); g.setDrawRange(0, 0);
    const S = 64, c = document.createElement('canvas'); c.width = c.height = S; const x = c.getContext('2d')!, im = x.createImageData(S, S);
    for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
      const u = (i + .5) / S * 2 - 1, v2 = (j + .5) / S * 2 - 1, d = Math.hypot(u, v2), nz = fbm(u * 2.7 + 6, v2 * 2.7 + 2, 4), blot = fbm(u * 7 + 21, v2 * 7 + 5, 3);
      let al = clamp((1 - d / (0.60 + 0.46 * nz)) * 1.75, 0, 1); al = al * al * (3 - 2 * al) * (0.58 + 0.42 * blot); const k = (j * S + i) * 4;
      im.data[k] = 74 + blot * 40; im.data[k + 1] = 6 + blot * 8; im.data[k + 2] = 5 + blot * 7; im.data[k + 3] = al * 236;
    }
    x.putImageData(im, 0, 0); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    const mesh = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: t, transparent: true, depthWrite: false, side: THREE.DoubleSide, roughness: 0.38, metalness: 0, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8 }));
    mesh.frustumCulled = false; mesh.renderOrder = 6; this.group.add(mesh);
  }
  /** Dark pool on the ground under a body or a wound. */
  bloodPool(p: { x: number; y: number; z: number }, size = 1) {
    const s = clamp(size, 0.2, 2);
    this.blob(p.x, p.z, (0.52 + Math.random() * 0.34) * s);
    this.blob(p.x + rand(-0.12, 0.12) * s, p.z + rand(-0.12, 0.12) * s, (0.3 + Math.random() * 0.22) * s);
    for (let i = 0, n = 2 + (Math.random() < 0.7 ? 1 : 0); i < n; i++) { const a = rand(6.283), d = (0.5 + Math.random() * 1.0) * s; this.blob(p.x + Math.cos(a) * d, p.z + Math.sin(a) * d, (0.07 + Math.random() * 0.17) * s); }
  }
  /** Highest ground inside a footprint — the render mesh is a triangulated sample of land.h, so the raw
   *  field can sit a few centimetres *under* a concave patch of triangles and swallow a flat decal. */
  private groundY(x: number, z: number, r: number) {
    const land = this.land; if (!land) return 0;
    let y = land.h(x, z); const d = r * 0.62;
    for (let i = 0; i < 4; i++) { const a = i * 1.5708; const q = land.h(x + Math.cos(a) * d, z + Math.sin(a) * d); if (q > y) y = q; }
    return y;
  }
  /** A single splat, laid onto the terrain height field vertex by vertex. */
  private blob(x: number, z: number, r: number) {
    this.initPools(); const RIM = Effects.RIM, V = RIM + 1, a = this.poolA!, k = this.poolN % 160, o = k * V;
    this.poolN++; this.poolTotal++;
    const gy = this.groundY(x, z, r) + 0.016, rot = Math.random() * 6.283; a[o * 3] = x; a[o * 3 + 1] = gy; a[o * 3 + 2] = z;
    for (let i = 0; i < RIM; i++) {
      const ang = rot + i / RIM * 6.2832, rr = r * (0.55 + Math.random() * 0.6), px = x + Math.cos(ang) * rr, pz = z + Math.sin(ang) * rr, q = (o + 1 + i) * 3;
      a[q] = px; a[q + 1] = this.groundY(px, pz, rr * 0.7) + 0.016; a[q + 2] = pz;
    }
    this.poolGeo!.attributes.position.needsUpdate = true; this.poolGeo!.setDrawRange(0, Math.min(this.poolTotal, 160) * RIM * 3);
  }
  /** Only the pools that fall near a visible patch of ground need to exist at all. */
  private stain(x: number, z: number, size: number) { if (!isFinite(x) || !isFinite(z) || Math.random() > 0.55) return; this.blob(x, z, size); }
  /** Wipe every transient decal (blood, bullet holes) when a new match starts. */
  resetDecals() { this.poolGeo?.setDrawRange(0, 0); this.poolN = this.poolTotal = 0; this.dN = 0; this.decals.count = 0; }

  /** size ≈ kilograms of filler; frag grenade 0.5, FPV 2, 152 mm 7 */
  blast(p: THREE.Vector3, size: number, ground: boolean) {
    const s = Math.cbrt(size) * 1.25, q = this.quality; const snow = U.uSnow.value > 0.5; const dr = snow ? 0.6 : 0.2, dg = snow ? 0.6 : 0.165, db = snow ? 0.62 : 0.125;
    const small = size < 1, fireK = small ? 0.45 : 1, smokeK = small ? 1.8 : 1;
    this.spawn(K.Flash, p.x, p.y + 0.4 * s, p.z, 0, 0, 0, small ? 0.07 : 0.09, (small ? 2.2 : 4) * s, (small ? 4 : 7.5) * s, 14, 9, 4.5, 1, 0, 0, 1); for (let i = 0; i < Math.round(9 * q * fireK); i++) this.spawn(K.Fire, p.x + rand(-0.4, 0.4) * s, p.y + rand(0.1, 0.8) * s, p.z + rand(-0.4, 0.4) * s, rand(-5, 5) * s, rand(1, 7) * s, rand(-5, 5) * s, rand(0.16, 0.42), 0.8 * s, rand(1.6, 3) * s, 6, 2.6, 0.7, 0.9, 0, 5, 1);
    this.spawn(K.Ring, p.x, p.y + 0.5, p.z, 0, 0, 0, 0.16, 1 * s, 15 * s, 0.9, 0.9, 0.9, 0.18, 0, 0, 1);
    if (size >= 2) this.spawn(K.Ring, p.x, p.y + 0.5, p.z, 0, 0, 0, 0.26, 1.4 * s, 24 * s, 0.7, 0.7, 0.7, 0.1, 0, 0, 1);
    if (ground) {
      for (let i = 0; i < 24 * q; i++) { const a = rand(6.28), k = rand(0.05, 0.42) * s; this.spawn(K.Dirt, p.x, p.y, p.z, Math.cos(a) * k * 11, rand(7, 19) * s, Math.sin(a) * k * 11, rand(1.1, 2.6), 0.5 * s, rand(1.3, 2.8) * s, dr, dg, db, 0.92, 9.8, 0.85, 0, 0.2); }
      for (let i = 0; i < 34 * q; i++) { const a = rand(6.28), k = rand(2, 11) * s; this.spawn(K.Chunk, p.x, p.y + 0.2, p.z, Math.cos(a) * k, rand(5, 17) * s, Math.sin(a) * k, rand(1.2, 3.2), rand(0.05, 0.2) * s, rand(0.05, 0.16) * s, dr * 0.7, dg * 0.7, db * 0.7, 1, 9.8, 0.12); }
      for (let i = 0; i < Math.round(14 * q * smokeK); i++) { const a = (i / 14) * 6.28 + rand(0.3), k = rand(4, 9) * s; this.spawn(K.Smoke2, p.x, p.y + 0.3, p.z, Math.cos(a) * k, rand(0.2, 1.2), Math.sin(a) * k, rand(1.6, 3.6), 0.8 * s, rand(2.8, 4.6) * s, dr * 2, dg * 2.05, db * 2.15, 0.42, -0.05, 2.6, 0, 0.7); }
      if (small) for (let i = 0; i < Math.round(12 * q); i++) this.spawn(K.Dirt, p.x, p.y, p.z, rand(-6, 6), rand(2, 7), rand(-6, 6), rand(0.6, 1.3), 0.4 * s, rand(1, 2.4) * s, dr, dg, db, 0.7, 9.8, 0.8, 0, 0.3);
    }
    for (let i = 0; i < Math.round(15 * q * smokeK); i++) this.spawn(i % 2 ? K.Smoke : K.Smoke2, p.x + rand(-0.6, 0.6) * s, p.y + rand(0.2, 1.6) * s, p.z + rand(-0.6, 0.6) * s, rand(-2.4, 2.4) * s, rand(1.5, 6.5) * s, rand(-2.4, 2.4) * s, rand(2.6, 6.5), 1 * s, rand(3.6, 6.8) * s, 0.2, 0.19, 0.18, 0.55, -0.35, 1.9, 0, 1, rand(0.05));
    for (let i = 0; i < 22 * q; i++) { const a = rand(6.28), e = rand(-0.1, 1.4); this.spawn(K.Spark, p.x, p.y + 0.3, p.z, Math.cos(a) * Math.cos(e) * rand(14, 42), Math.sin(e) * rand(8, 32), Math.sin(a) * Math.cos(e) * rand(14, 42), rand(0.2, 0.75), 0.05, 0.02, 9, 4, 1, 1, 9.8, 1.6, 2); }
    // Heavy ordnance (40-100 kg class): a second, wider dust ring, a rising mushroom stem and a
    // long-lived plume so a big bomb reads as a different event, not a scaled-up grenade.
    if (size >= 5.5) {
      this.spawn(K.Ring, p.x, p.y + 0.6, p.z, 0, 0, 0, 0.42, 2.2 * s, 46 * s, 0.62, 0.58, 0.52, 0.16, 0, 0, 1);
      for (let i = 0; i < Math.round(30 * q); i++) { const a = rand(6.28), k = rand(0.6, 1.15) * s; this.spawn(K.Dirt, p.x, p.y + 0.2, p.z, Math.cos(a) * k * 26, rand(2, 7) * s, Math.sin(a) * k * 26, rand(2.2, 4.4), 0.7 * s, rand(2.4, 4.2) * s, dr, dg, db, 0.8, 3.2, 1.15, 0, 0.2); }
      for (let i = 0; i < Math.round(16 * q); i++) { const a = rand(6.28), k = rand(0.3, 1.4) * s; this.spawn(K.Smoke2, p.x + Math.cos(a) * k, p.y + rand(0.6, 3.4) * s, p.z + Math.sin(a) * k, Math.cos(a) * rand(0.5, 3), rand(4.5, 11) * s, Math.sin(a) * rand(0.5, 3), rand(5, 11), 1.5 * s, rand(5, 9) * s, 0.14, 0.13, 0.125, 0.5, -0.12, 0.55, 0, 1, rand(0.05)); }
      for (let i = 0; i < Math.round(9 * q); i++) this.spawn(K.Fire, p.x + rand(-1.2, 1.2) * s, p.y + rand(0.2, 1.4) * s, p.z + rand(-1.2, 1.2) * s, rand(-9, 9) * s, rand(3, 15) * s, rand(-9, 9) * s, rand(0.5, 1.1), 1.5 * s, rand(3, 6) * s, 7, 3.4, 0.9, 0.9, 0, 3.4, 1);
    }
    U.uFlB.value.set(p.x, p.y + 1.6, p.z, 34 * s + 16); U.uFlBc.value.setRGB(125, 66, 26).multiplyScalar(s); this.lt2 = 0.07;
  }
  /**
   * Strategic surface burst. The sequence follows the real one: a double flash, an incandescent
   * fireball that lifts off the ground, a dust stem sucked up under it, the cap spreading out at the
   * top, and a ground shock ring plus base surge running outward ahead of the wind. Particle counts
   * are sized so the whole event fits in the ring buffer without recycling itself.
   */
  nuclear(p: THREE.Vector3, R: number) {
    const q = this.quality, y = p.y, snow = U.uSnow.value > 0.5, dr = snow ? 0.62 : 0.24, dg = snow ? 0.62 : 0.18, db = snow ? 0.64 : 0.13;
    // 1 · double flash: the fireball, then the shock front overtaking it and brightening it again.
    this.spawn(K.Flash, p.x, y + 46, p.z, 0, 0, 0, 0.09, 40, 900, 20, 15, 9, 1, 0, 0, 1);
    this.spawn(K.Flash, p.x, y + 30, p.z, 0, 0, 0, 0.5, 24, 1500, 14, 10, 5.5, 0.92, 0, 0, 1, 0, 0.18);
    // 2 · fireball: a rising ball of incandescent gas, cooling from white-hot to soot.
    for (let i = 0; i < Math.round(48 * q); i++) {
      const a = rand(6.28), e = rand(-0.9, 1.0), sp = rand(5, 22), r0 = rand(0, 24) * (R / 420);
      this.spawn(K.Fire, p.x + Math.cos(a) * r0, y + rand(3, 34), p.z + Math.sin(a) * r0,
        Math.cos(a) * Math.cos(e) * sp, Math.sin(e) * sp + rand(5, 17), Math.sin(a) * Math.cos(e) * sp,
        rand(0.9, 2.6), rand(10, 24), rand(34, 74), 9, 4.6, 1.25, 0.95, -1.4, 1.0, 1);
    }
    // 3 · stem: ground dust and smoke pulled up into the column as the cloud organises.
    for (let i = 0; i < Math.round(56 * q); i++) {
      const a = rand(6.28), r0 = rand(3, 44), delay = rand(0.1, 2.4);
      this.spawn(i % 3 ? K.Smoke2 : K.Smoke, p.x + Math.cos(a) * r0, y + rand(2, 26), p.z + Math.sin(a) * r0,
        Math.cos(a) * rand(1, 7), rand(13, 33), Math.sin(a) * rand(1, 7), rand(7, 15), rand(9, 20), rand(36, 84), 0.34, 0.31, 0.28, 0.5, 1.5, 0.22, 0, 0.35, delay);
    }
    // 4 · cap: it mushrooms out sideways once buoyancy stops pushing it up.
    for (let i = 0; i < Math.round(64 * q); i++) {
      const a = (i / 64) * 6.28 * 3.7 + rand(0.5), r0 = rand(6, 34), delay = rand(2.4, 5.6);
      this.spawn(K.Smoke2, p.x + Math.cos(a) * r0, y + rand(110, 195), p.z + Math.sin(a) * r0,
        Math.cos(a) * rand(5, 26), rand(1, 12), Math.sin(a) * rand(5, 26), rand(9, 17), rand(24, 44), rand(80, 165), 0.38, 0.35, 0.32, 0.44, 0.7, 0.18, 0, 0.3, delay);
    }
    // 5 · base surge: the dust cloud rolling out along the ground ahead of the blast.
    for (let i = 0; i < Math.round(58 * q); i++) {
      const a = (i / 58) * 6.28 + rand(0.4), sp = rand(28, 74) * (R / 420);
      this.spawn(i % 2 ? K.Dirt : K.Smoke2, p.x + Math.cos(a) * rand(2, 16), y + rand(1, 9), p.z + Math.sin(a) * rand(2, 16),
        Math.cos(a) * sp, rand(0.5, 5), Math.sin(a) * sp, rand(3.4, 7.5), rand(9, 18), rand(30, 70), dr, dg, db, 0.5, 0.4, 0.9, 0, 0.6);
    }
    // 6 · the visible shock front on the ground, then a second, slower dust wall.
    this.spawn(K.Ring, p.x, y + 1.2, p.z, 0, 0, 0, 0.55, 20 * (R / 420), R * 2.3, 1.5, 1.4, 1.2, 0.5, 0, 0, 1);
    this.spawn(K.Ring, p.x, y + 3.5, p.z, 0, 0, 0, 1.15, 10 * (R / 420), R * 1.55, 0.55, 0.5, 0.44, 0.24, 0, 0, 1);
    // 7 · debris thrown clear and raining back down for a minute.
    for (let i = 0; i < Math.round(46 * q); i++) {
      const a = rand(6.28), k = rand(12, 52) * (R / 420);
      this.spawn(K.Chunk, p.x + Math.cos(a) * rand(0, 20), y + rand(1, 16), p.z + Math.sin(a) * rand(0, 20),
        Math.cos(a) * k, rand(24, 96), Math.sin(a) * k, rand(4, 9), rand(0.2, 0.8), rand(0.15, 0.5), dr * 0.6, dg * 0.6, db * 0.6, 1, 9.81, 0.05);
      if (i % 3 === 0) this.spawn(K.Spark, p.x, y + 2, p.z, Math.cos(a) * rand(40, 140), rand(20, 90), Math.sin(a) * rand(40, 140), rand(1, 2.6), 0.4, 0.1, 9, 3.4, 0.9, 1, 9.81, 0.4, 2);
    }
    // 8 · the light: a flash that carries across the whole map and dies back slowly.
    U.uFlB.value.set(p.x, y + 70, p.z, 2600); U.uFlBc.value.setRGB(340, 205, 120).multiplyScalar(1); this.lt2 = 2.6;
  }
  fire(p: THREE.Vector3, s: number) { this.spawn(K.Fire, p.x + rand(-0.6, 0.6) * s, p.y, p.z + rand(-0.6, 0.6) * s, 0, rand(1.2, 2.6), 0, rand(0.35, 0.8), 0.7 * s, 0.25 * s, 4.4, 1.9, 0.45, 0.8, -0.8, 0.5, 1, 0.3); if (Math.random() < 0.55) this.spawn(Math.random() < 0.5 ? K.Smoke : K.Smoke2, p.x + rand(-0.4, 0.4) * s, p.y + 1.1 * s, p.z + rand(-0.4, 0.4) * s, rand(-0.3, 0.3), rand(2.2, 3.8), rand(-0.3, 0.3), rand(5, 10), 0.9 * s, rand(4.5, 7.5) * s, 0.065, 0.062, 0.06, 0.6, -0.1, 0.35, 0, 1); }
}
