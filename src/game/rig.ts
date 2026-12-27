import * as THREE from 'three';
import { trooper } from './assets';
import { fx } from './fx';
import { camo, GUNS, GUNS_LO, GUN_MATS_LO, mats } from './models';
import { reloadHand, WEAPON_FIT } from './weaponFit';
import type { Phys } from './phys';
import { clamp, damp, dataToBuffer, lerp, rand, smooth, V } from './util';

const NB = trooper.bones.length; const B = Object.fromEntries(trooper.bones.map((b, i) => [b[0], i])) as Record<string, number>; const PAR = trooper.bones.map(b => b[1]);
const T0 = trooper.bones.map(b => V(...(b[2] as [number, number, number]))), Q0 = trooper.bones.map(b => new THREE.Quaternion(...(b[3] as [number, number, number, number])).normalize());
// bind pose in model space
const RP = T0.map(() => V()), RQ = Q0.map(() => new THREE.Quaternion()); for (let i = 0; i < NB; i++) { if (PAR[i] < 0) { RP[i].copy(T0[i]); RQ[i].copy(Q0[i]); } else { RQ[i].copy(RQ[PAR[i]]).multiply(Q0[i]); RP[i].copy(T0[i]).applyQuaternion(RQ[PAR[i]]).add(RP[PAR[i]]); } }
const RQI = RQ.map(q => q.clone().invert());
interface Clip { d: number; f: number; q: Int16Array; h: number[] }
const CLIPS = Object.fromEntries(Object.entries(trooper.anims).map(([k, a]) => [k, { d: a.d, f: a.f, q: new Int16Array(dataToBuffer(',' + a.q)), h: a.h }])) as Record<'Idle' | 'Walk' | 'Run', Clip>;

function geo(d: typeof trooper.hi) {
  const g = new THREE.BufferGeometry(); const P = new Int16Array(dataToBuffer(',' + d.p)), n = P.length / 3, p = new Float32Array(P.length); for (let i = 0; i < P.length; i++) p[i] = P[i] / 10000; const U = new Int16Array(dataToBuffer(',' + d.u)), u = new Float32Array(U.length); for (let i = 0; i < U.length; i++) u[i] = U[i] / 2000 * 0.9;
  g.setAttribute('position', new THREE.BufferAttribute(p, 3)); const N = new Int8Array(dataToBuffer(',' + d.n)), nn = new Float32Array(N.length); for (let i = 0; i < N.length; i++) nn[i] = N[i] / 127; g.setAttribute('normal', new THREE.BufferAttribute(nn, 3)); g.setAttribute('uv', new THREE.BufferAttribute(u, 2)); g.setAttribute('color', new THREE.BufferAttribute(new Uint8Array(dataToBuffer(',' + d.c)), 4, true)); g.setAttribute('skinIndex', new THREE.BufferAttribute(new Uint8Array(dataToBuffer(',' + d.j)), 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(new Uint8Array(dataToBuffer(',' + d.w)), 4, true)); g.setIndex(new THREE.BufferAttribute(new Uint16Array(dataToBuffer(',' + d.i)), 1)); g.boundingSphere = new THREE.Sphere(V(0, 1, 0), 1.7); void n; return g;
}
let GH: THREE.BufferGeometry, GL: THREE.BufferGeometry; const MAT: Record<string, THREE.MeshStandardMaterial> = {}; let gunM: THREE.Material;
/** uniform drab gun material for distant weapons */
export function initRig() {
  GH = geo(trooper.hi); GL = geo(trooper.lo);
  const mk = (f: 0 | 1, heat: number) => { const c = camo(f); const m = fx(new THREE.MeshStandardMaterial({ roughness: 0.92, color: 0xffffff, map: c, vertexColors: true }), { key: 'troop', heat, snow: 0.12, wet: 0.5, uniforms: { uBand: { value: f === 0 ? new THREE.Color(0.95, 0.72, 0.08) : new THREE.Color(0.75, 0.06, 0.05) } }, patch: s => { s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vRest;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvRest = position;'); s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 uBand; varying vec3 vRest;').replace('#include <map_fragment>', 'vec3 cm = texture2D( map, vMapUv ).rgb; float fb = texture2D( map, vMapUv * 5.3 ).g;').replace('#include <color_fragment>', `vec3 base = pow( vColor.rgb, vec3( 1. ) ); diffuseColor.rgb = vColor.a > .8 ? cm * 1.12 : mix( base, cm * .8, vColor.a ) * ( .8 + fb * 1.3 ); float ax = abs( vRest.x ); if ( vColor.a > .8 && ax > .315 && ax < .372 ) diffuseColor.rgb = uBand * ( .75 + fb ); diffuseColor.rgb *= .82 + .18 * smoothstep( 0., .5, vRest.y ); diffuseColor.a = 1.;`); } }); return m; };
  MAT.a = mk(0, 1); MAT.b = mk(1, 1); MAT.ac = mk(0, 0.45); MAT.bc = mk(1, 0.45); gunM = mats.gun;
}

/** Skeleton stand-in: three uploads our matrices without ever touching Bone objects. */
class FastSkel { bones: unknown[] = new Array(NB); boneInverses: unknown[] = []; boneMatrices: Float32Array<ArrayBuffer>; boneTexture: THREE.DataTexture; frame = -1; uuid = THREE.MathUtils.generateUUID(); constructor() { const s = 12; this.boneMatrices = new Float32Array(s * s * 4); this.boneTexture = new THREE.DataTexture(this.boneMatrices, s, s, THREE.RGBAFormat, THREE.FloatType); this.boneTexture.needsUpdate = true; } update() { /* driven by Rig */ } computeBoneTexture() { return this; } dispose() { this.boneTexture.dispose(); } }

const q1 = new THREE.Quaternion(), q2 = new THREE.Quaternion(), q3 = new THREE.Quaternion(), v1 = V(), v2 = V(), v3 = V(), v4 = V(), X = V(1, 0, 0), Y = V(0, 1, 0), m1 = new THREE.Matrix4();
const LU = [B.LeftArm, B.LeftForeArm, B.LeftHand], RU = [B.RightArm, B.RightForeArm, B.RightHand], LL = [B.LeftUpLeg, B.LeftLeg, B.LeftFoot], RL = [B.RightUpLeg, B.RightLeg, B.RightFoot];
const axisOf = (a: number, b: number) => RP[b].clone().sub(RP[a]).normalize().applyQuaternion(RQI[a]);
const AX: Record<number, THREE.Vector3> = {}; for (const c of [LU, RU, LL, RL]) { AX[c[0]] = axisOf(c[0], c[1]); AX[c[1]] = axisOf(c[1], c[2]); }
const LEN = (a: number, b: number) => RP[a].distanceTo(RP[b]);

export interface PoseIn { speed: number; fwd: number; crouch: number; prone: number; aim: number; pitch: number; gun: string; reload: number; lean: number; flinch: number; tablet?: boolean; noGun?: boolean }
export const JOINTS = ['Hips', 'Spine2', 'Head', 'LeftArm', 'RightArm', 'LeftForeArm', 'RightForeArm', 'LeftHand', 'RightHand', 'LeftUpLeg', 'RightUpLeg', 'LeftLeg', 'RightLeg', 'LeftFoot', 'RightFoot'] as const; const JI = JOINTS.map(n => B[n]);

export class Rig {
  mesh: THREE.SkinnedMesh; gun: THREE.Mesh; skel = new FastSkel(); P = RP.map(p => p.clone()); Q = RQ.map(q => q.clone()); private L = Q0.map(q => q.clone()); phase = Math.random(); private idle = Math.random() * 2; private animSpeed = 0; gunPos = V(); gunQ = new THREE.Quaternion(); muzzle = V(); rag: Ragdoll | null = null; private lod = false; gunKind = '';
  constructor(public faction: 0 | 1) { this.mesh = new THREE.SkinnedMesh(GH, faction ? MAT.b : MAT.a); this.mesh.skeleton = this.skel as unknown as THREE.Skeleton; this.mesh.bindMatrix.identity(); this.mesh.bindMatrixInverse.identity(); this.mesh.bindMode = THREE.DetachedBindMode; this.mesh.boundingSphere = new THREE.Sphere(V(0, 1, 0), 1.7); this.mesh.castShadow = this.mesh.receiveShadow = true; this.mesh.updateMatrixWorld = function (this: THREE.SkinnedMesh) { if (this.matrixAutoUpdate) this.updateMatrix(); this.matrixWorld.copy(this.matrix); } as never; this.gun = new THREE.Mesh(GUNS_LO.ak, gunM); this.gun.castShadow = true; this.gun.matrixAutoUpdate = false; }
  setGun(k: string) { if (k === this.gunKind) return; this.gunKind = k; this.gun.geometry = GUNS_LO[k] ?? GUNS_LO.ak; this.gun.material = k === 'ak' ? akLo : GUN_MATS_LO[k] ?? gunM; }
  setLod(lo: boolean) { if (lo !== this.lod) { this.lod = lo; this.mesh.geometry = lo ? GL : GH; } }
  corpse() { this.mesh.material = this.faction ? MAT.bc : MAT.ac; }
  private sample(c: Clip, t: number, w: number, first: boolean) { const f = ((t % 1) + 1) % 1 * c.f, a = Math.floor(f) % c.f, b = (a + 1) % c.f, u = f - Math.floor(f); for (let i = 0; i < NB; i++) { const o = (a * NB + i) * 4, p = (b * NB + i) * 4, q = c.q; q1.set(q[o], q[o + 1], q[o + 2], q[o + 3]); q2.set(q[p], q[p + 1], q[p + 2], q[p + 3]); q1.normalize().slerp(q2.normalize(), u); if (first) this.L[i].copy(q1); else this.L[i].slerp(q1, w); } v1.set(lerp(c.h[a * 3], c.h[b * 3], u), lerp(c.h[a * 3 + 1], c.h[b * 3 + 1], u), lerp(c.h[a * 3 + 2], c.h[b * 3 + 2], u)); if (first) this.P[0].copy(v1); else this.P[0].lerp(v1, w); }
  private fk(from: number) { for (let i = from; i < NB; i++) { const p = PAR[i]; if (p < 0) { this.Q[i].copy(this.L[i]); continue; } this.Q[i].copy(this.Q[p]).multiply(this.L[i]); this.P[i].copy(T0[i]).applyQuaternion(this.Q[p]).add(this.P[p]); } }
  /** Two-bone IK in model space with a pole hint. */
  private ik(c: number[], target: THREE.Vector3, pole: THREE.Vector3) {
    const [a, b, e] = c, A = this.P[a], la = LEN(a, b), lb = LEN(b, e); const d = v1.copy(target).sub(A); let D = d.length(); const mx = (la + lb) * 0.995; if (D > mx) D = mx; if (D < 0.08) D = 0.08; d.normalize(); const ca = clamp((la * la + D * D - lb * lb) / (2 * la * D), -1, 1), sa = Math.sqrt(1 - ca * ca); const pl = v2.copy(pole).addScaledVector(d, -pole.dot(d)); if (pl.lengthSq() < 1e-6) pl.set(0, -1, 0); pl.normalize();
    const k = v3.copy(A).addScaledVector(d, la * ca).addScaledVector(pl, la * sa); const end = v4.copy(A).addScaledVector(d, D);
    this.aimBone(a, b, k); this.P[b].copy(k); this.Q[b].copy(this.Q[a]).multiply(this.L[b]); this.aimBone(b, e, end); this.P[e].copy(end); this.Q[e].copy(this.Q[b]).multiply(this.L[e]);
  }
  private aimBone(i: number, _c: number, to: THREE.Vector3) { const cur = v5.copy(AX[i]).applyQuaternion(this.Q[i]); const want = v6.copy(to).sub(this.P[i]).normalize(); q1.setFromUnitVectors(cur, want); this.Q[i].premultiply(q1); if (PAR[i] >= 0) { q2.copy(this.Q[PAR[i]]).invert(); this.L[i].copy(q2).multiply(this.Q[i]); } else this.L[i].copy(this.Q[i]); }
  private rotWorld(i: number, axis: THREE.Vector3, a: number) { q1.setFromAxisAngle(axis, a); q2.copy(this.Q[PAR[i]]); q3.copy(q2).invert().multiply(q1).multiply(q2); this.L[i].premultiply(q3); }

  pose(dt: number, o: PoseIn) {
    const raw = Math.abs(o.speed); this.animSpeed = damp(this.animSpeed, raw, 12, dt); const s = this.animSpeed; this.idle += dt; const run = smooth(2.2, 4.0, s), mv = smooth(0.08, 0.9, s); const cyc = lerp(1.5, 2.7, run); this.phase += dt * s / cyc * (o.fwd < -0.2 ? -1 : 1) * (o.crouch > 0.5 ? 1.25 : 1);
    this.sample(CLIPS.Idle, this.idle / CLIPS.Idle.d, 1, true); if (mv > 0.01) { this.sample(CLIPS.Walk, this.phase, mv, false); if (run > 0.01) this.sample(CLIPS.Run, this.phase, run * mv, false); }
    const c = o.crouch * (1 - o.prone), p = o.prone; this.fk(0);
    // ground contacts from the clip before lowering the hips
    const fl = f1.copy(this.P[B.LeftFoot]), fr = f2.copy(this.P[B.RightFoot]); const drop = c * lerp(0.40, 0.25, mv) - Math.sin(this.idle * 1.7) * 0.004 * (1 - mv); this.P[0].y -= drop; this.P[0].z += c * 0.06; if (c > 0.01) { fl.z -= c * (1 - mv) * 0.26; fr.z += c * (1 - mv) * 0.2; fr.x += c * 0.05; }
    const lean = 0.10 * o.aim + 0.24 * c + run * mv * 0.12 + o.flinch * 0.3; const yawT = 0.42 * o.aim * (1 - p); const pit = o.pitch * (p > 0.5 ? 0.35 : 0.85);
    for (const [b, k] of [[B.Spine, 0.3], [B.Spine1, 0.35], [B.Spine2, 0.35]] as const) { this.rotWorld(b, Y, -yawT * k); this.rotWorld(b, X, (-lean + pit) * k); if (o.lean) this.rotWorld(b, Z, -o.lean * 0.4 * k); this.fk(b); }
    this.rotWorld(B.Head, Y, yawT * 0.85); this.rotWorld(B.Head, X, lean * 0.8 + pit * 0.1); if (o.aim > 0.4) this.rotWorld(B.Head, Z, -0.16 * o.aim); this.fk(1);
    if (c > 0.01 && p < 0.99) { this.ik(LL, fl, v5b.set(-0.18, 0.1, -1)); this.ik(RL, fr, v5b.set(0.25, 0, -1)); this.P[B.LeftToeBase].copy(T0[B.LeftToeBase]).applyQuaternion(this.Q[B.LeftFoot]).add(this.P[B.LeftFoot]); this.P[B.RightToeBase].copy(T0[B.RightToeBase]).applyQuaternion(this.Q[B.RightFoot]).add(this.P[B.RightFoot]); }
    if (p > 0.01) this.prone(p, s);
    // weapon placement, then hands to it
    const G = GUNS[o.gun] ?? GUNS.ak, fit = WEAPON_FIT[o.gun as keyof typeof WEAPON_FIT] ?? WEAPON_FIT.ak; const e = V0.set(0, 0, 0); const sh = this.P[B.RightArm], a = o.aim; const pi = o.pitch * (p > 0.5 ? 0.6 : 1);
    if (o.tablet) { this.gun.visible = false; const h = f3.copy(this.P[B.Spine2]).add(v1.set(0, -0.12, -0.32)); this.ik(LU, f4.copy(h).add(v2.set(-0.12, 0, 0)), v5b.set(-0.5, -1, 0.3)); this.ik(RU, f4.copy(h).add(v2.set(0.12, 0, 0)), v5b.set(0.5, -1, 0.3)); }
    else {
      this.gun.visible = !o.noGun; const lowP = lerp(-0.62, -0.95, run * mv) * (1 - p), lowY = lerp(0.42, 0.75, run * mv) * (1 - p); const rk = clamp(o.reload, 0, 1), rl = Math.sin(rk * Math.PI), rr = fit.reload;
      e.set(lerp(lowP, pi, a) + rl * rr.tilt + Math.sin(this.idle * 0.9) * 0.012 * (1 - run), lerp(lowY, 0, a) + rl * rr.yaw + Math.sin(this.idle * 1.3 + 1) * 0.008, rl * rr.roll); gq.setFromEuler(E0.set(e.x, e.y, e.z, 'YXZ'));
      const butt = f3.copy(sh).add(v1.set(lerp(-0.02, -0.045, a), lerp(-0.13, 0.055, a) - (p > 0.5 ? 0.02 : 0), -0.04)); if (o.gun === 'rpg') butt.set(sh.x + 0.02, sh.y + 0.13, sh.z + 0.35); if (a < 0.99 && p < 0.5) butt.add(v2.set(-0.02, -0.06, -0.05).multiplyScalar(1 - a));
      this.gunPos.copy(v1.set(0, 0, -G.butt)).applyQuaternion(gq).add(butt); this.gunQ.copy(gq);
      const toWorld = (v: THREE.Vector3) => v.applyQuaternion(gq).add(this.gunPos), ro = fit.right.offset, lo = fit.left.offset;
      const h1 = toWorld(f4.copy(G.grip).add(v1.set(ro[0], ro[1], ro[2]))), baseLeft = V(G.fore.x + lo[0], G.fore.y + lo[1], G.fore.z + lo[2]);
      const h2 = toWorld(f5.copy(rk > 0 ? reloadHand(fit, rk, baseLeft) : baseLeft));
      this.ik(RU, h1, v5b.set(...fit.right.pole)); this.ik(LU, h2, v5b.set(...fit.left.pole));
      // Knuckles follow the same weapon-specific grip directions as the first-person view.
      this.aimHand(B.RightHand, f6.set(...fit.right.finger).applyQuaternion(gq)); this.aimHand(B.LeftHand, f6.set(...fit.left.finger).applyQuaternion(gq)); this.muzzle.copy(G.muzzle).applyQuaternion(gq).add(this.gunPos);
    }
    this.write();
  }
  private aimHand(i: number, d: THREE.Vector3) { const cur = v5.copy(HAX[i]).applyQuaternion(this.Q[i]); q1.setFromUnitVectors(cur, d.normalize()); this.Q[i].premultiply(q1); }
  private prone(p: number, s: number) {
    // pitch the whole body forward about the hips and lift chest and head
    const h = f3.copy(this.P[0]); const a = -1.47 * p; q1.setFromAxisAngle(X, a); const hy = lerp(h.y, 0.19, p); for (let i = 0; i < NB; i++) { this.P[i].sub(h).applyQuaternion(q1); this.P[i].x += h.x; this.P[i].y += hy; this.P[i].z += lerp(0, 0.35, p); this.Q[i].premultiply(q1); }
    const pv = f4.copy(this.P[B.Spine]); q1.setFromAxisAngle(X, 0.26 * p); for (const i of UP) { this.P[i].sub(pv).applyQuaternion(q1).add(pv); this.Q[i].premultiply(q1); } const nk = f5.copy(this.P[B.Neck]); q1.setFromAxisAngle(X, 1.0 * p); for (const i of [B.Head]) { this.P[i].sub(nk).applyQuaternion(q1).add(nk); this.Q[i].premultiply(q1); }
    if (p > 0.5) { const w = Math.sin(this.phase * 6.28) * Math.min(1, s) * 0.16; this.ik(LL, f6.set(-0.26, 0.1, 1.12 + w), v5b.set(-1, 0.1, -0.4)); this.ik(RL, f6.set(0.26, 0.1, 1.12 - w), v5b.set(1, 0.1, -0.4)); for (const [f, t] of [[B.LeftFoot, B.LeftToeBase], [B.RightFoot, B.RightToeBase]]) this.P[t].copy(T0[t]).applyQuaternion(this.Q[f]).add(this.P[f]); }
  }
  write() { const M = this.skel.boneMatrices; for (let i = 0; i < NB; i++) { q1.copy(this.Q[i]).multiply(RQI[i]); v1.copy(RP[i]).applyQuaternion(q1); v2.copy(this.P[i]).sub(v1); m1.makeRotationFromQuaternion(q1).setPosition(v2); m1.toArray(M, i * 16); } this.skel.boneTexture.needsUpdate = true; if (this.gun.parent) { m1.makeRotationFromQuaternion(this.gunQ).setPosition(this.gunPos); this.gun.matrix.multiplyMatrices(this.mesh.matrix, m1); } }
  place(x: number, y: number, z: number, yaw: number) { this.mesh.position.set(x, y, z); this.mesh.quaternion.setFromAxisAngle(Y, yaw); this.mesh.updateMatrix(); }
  joint(n: number, out: THREE.Vector3) { return out.copy(this.P[JI[n]]).applyMatrix4(this.mesh.matrix); }
}
const Z = V(0, 0, 1), v5 = V(), v6 = V(), v5b = V(), V0 = V(), f1 = V(), f2 = V(), f3 = V(), f4 = V(), f5 = V(), f6 = V(), gq = new THREE.Quaternion(), E0 = new THREE.Euler();
const UP = [B.Spine, B.Spine1, B.Spine2, B.Neck, B.Head, B.LeftShoulder, B.LeftArm, B.LeftForeArm, B.LeftHand, B.RightShoulder, B.RightArm, B.RightForeArm, B.RightHand];
const HAX: Record<number, THREE.Vector3> = { [B.LeftHand]: V(-1, 0, 0).applyQuaternion(RQI[B.LeftHand]), [B.RightHand]: V(1, 0, 0).applyQuaternion(RQI[B.RightHand]) };
let akLo: THREE.Material; export const setAkLo = (m: THREE.Material) => { akLo = m; };

// ───────────────────────────── ragdoll
const RN = JOINTS.length; const RR = JI.map(i => RP[i]); const RAD = [0.13, 0.14, 0.12, 0.08, 0.08, 0.055, 0.055, 0.05, 0.05, 0.1, 0.1, 0.07, 0.07, 0.06, 0.06], MASS = [15, 18, 6, 4, 4, 2, 2, 1.2, 1.2, 9, 9, 5, 5, 2.5, 2.5];
const CON: [number, number, number, number][] = []; { const c = (a: number, b: number, k = 1, min = 0) => CON.push([a, b, RR[a].distanceTo(RR[b]), min || k]); for (const [a, b] of [[0, 1], [0, 9], [0, 10], [9, 10], [1, 3], [1, 4], [3, 4], [0, 3], [0, 4], [9, 1], [10, 1], [9, 3], [10, 4], [9, 4], [10, 3], [1, 2], [2, 3], [2, 4], [3, 5], [5, 7], [4, 6], [6, 8], [9, 11], [11, 13], [10, 12], [12, 14]]) c(a, b); }
const MINC: [number, number, number][] = [[3, 7, 0.17], [4, 8, 0.17], [9, 13, 0.32], [10, 14, 0.32], [2, 0, 0.42], [11, 12, 0.12], [13, 14, 0.12], [7, 0, 0.2], [8, 0, 0.2], [11, 1, 0.34], [12, 1, 0.34], [5, 6, 0.24]];
const nrm = V(), t1 = V(), t2 = V(), t3 = V(), bq = new THREE.Quaternion(), bm = new THREE.Matrix4();
const basis = (r: THREE.Vector3, u: THREE.Vector3, out: THREE.Quaternion) => { const x = t1.copy(r).normalize(), z = t2.crossVectors(x, u).normalize(), y = t3.crossVectors(z, x); bm.makeBasis(x, y, z); return out.setFromRotationMatrix(bm); };
const HB = basis(RR[10].clone().sub(RR[9]), RR[1].clone().sub(RR[0]), new THREE.Quaternion()).clone().invert(), CB = basis(RR[4].clone().sub(RR[3]), RR[1].clone().sub(RR[0]), new THREE.Quaternion()).clone().invert();

/** Verlet particle ragdoll with rigid torso bracing, joint limits and world contacts; drives the same skin. */
export class Ragdoll {
  p: THREE.Vector3[] = []; o: THREE.Vector3[] = []; still = 0; asleep = false; age = 0; private acc = 0; onHit?: (p: THREE.Vector3, v: number) => void; private hitCd = 0; origin = V(); /** muscle tone: pulls the body back toward its bind shape (0 = limp) */ tone = 0; private base = 0; private decay = 0; hold = 0;
  gp: THREE.Vector3; gv: THREE.Vector3; gq = new THREE.Quaternion(); gw = V(rand(-5, 5), rand(-5, 5), rand(-5, 5)); gRest = false;
  constructor(private rig: Rig, private phys: Phys, vel: THREE.Vector3, opts: { tone?: number; hold?: number } = {}) {
    this.base = opts.tone ?? 0.45; this.decay = this.base / 1.1; this.hold = opts.hold ?? 0; this.tone = this.hold > 0 ? 1 : this.base;
    const h = 1 / 60; for (let i = 0; i < RN; i++) { const p = rig.joint(i, V()); const j = V(rand(-1, 1), rand(-0.4, 0.4), rand(-1, 1)).multiplyScalar(0.35); this.p.push(p); this.o.push(p.clone().addScaledVector(vel, -h).addScaledVector(j, -h)); } this.gp = rig.gunPos.clone().applyMatrix4(rig.mesh.matrix); this.gq.copy(rig.mesh.quaternion).multiply(rig.gunQ); this.gv = vel.clone().add(V(rand(-1, 1), rand(0.5, 2), rand(-1, 1))); rig.rag = this; rig.mesh.quaternion.identity(); this.map();
  }
  impulse(at: THREE.Vector3, dir: THREE.Vector3, j: number, r = 0.4) { this.asleep = false; this.still = 0; for (let i = 0; i < RN; i++) { const d = this.p[i].distanceTo(at); const k = Math.max(0.06, 1 - d / r); this.o[i].addScaledVector(dir, -(j * k) / MASS[i] / 60); } }
  blast(c: THREE.Vector3, pow: number) { this.asleep = false; this.still = 0; for (let i = 0; i < RN; i++) { const d = t1.copy(this.p[i]).sub(c); const l = Math.max(0.8, d.length()); d.y += 0.55 * l; this.o[i].addScaledVector(d.normalize(), -Math.min(17, pow / (l * l)) / 60 * rand(0.75, 1.25)); } }
  update(dt: number) {
    this.age += dt; if (this.hold > 0) { this.hold -= dt; this.tone = 1; if (this.hold <= 0) this.tone = this.base; this.asleep = false; } else { this.tone = Math.max(0, this.tone - this.decay * dt); if (this.tone > 0.01) this.asleep = false; } if (this.asleep) return; this.hitCd -= dt; this.acc = Math.min(this.acc + dt, 0.05); const h = 1 / 60; let en = 0;
    while (this.acc >= h) {
      this.acc -= h; const p = this.p, o = this.o; for (let i = 0; i < RN; i++) { const vx = (p[i].x - o[i].x) * 0.992, vy = (p[i].y - o[i].y) * 0.994, vz = (p[i].z - o[i].z) * 0.992; o[i].copy(p[i]); p[i].x += clamp(vx, -0.5, 0.5); p[i].y += clamp(vy - 9.81 * h * h, -0.5, 0.5); p[i].z += clamp(vz, -0.5, 0.5); en += vx * vx + vy * vy + vz * vz; }
      if (this.tone > 0.002) this.shape(this.tone);
      for (let it = 0; it < 9; it++) {
        for (const [a, b, L] of CON) { const A = p[a], C = p[b]; const dx = C.x - A.x, dy = C.y - A.y, dz = C.z - A.z, d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-6, wa = 1 / MASS[a], wb = 1 / MASS[b], k = (d - L) / d / (wa + wb); A.x += dx * k * wa; A.y += dy * k * wa; A.z += dz * k * wa; C.x -= dx * k * wb; C.y -= dy * k * wb; C.z -= dz * k * wb; }
        for (const [a, b, L] of MINC) { const A = p[a], C = p[b]; const dx = C.x - A.x, dy = C.y - A.y, dz = C.z - A.z, d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-6; if (d >= L) continue; const wa = 1 / MASS[a], wb = 1 / MASS[b], k = (d - L) / d / (wa + wb) * 0.6; A.x += dx * k * wa; A.y += dy * k * wa; A.z += dz * k * wa; C.x -= dx * k * wb; C.y -= dy * k * wb; C.z -= dz * k * wb; }
        if (it % 3 === 0) { // knees may not hyper-extend: keep each knee in front of the hip–ankle line
          basis(t1.copy(p[10]).sub(p[9]).clone(), p[1].clone().sub(p[0]), bq); const f = V(0, 0, -1).applyQuaternion(bq); for (const [a, k, e] of [[9, 11, 13], [10, 12, 14]]) { const mx = (p[a].x + p[e].x) / 2, my = (p[a].y + p[e].y) / 2, mz = (p[a].z + p[e].z) / 2; const s = (p[k].x - mx) * f.x + (p[k].y - my) * f.y + (p[k].z - mz) * f.z; if (s < 0.015) { const q = (0.015 - s) * 0.5; p[k].addScaledVector(f, q); p[e].addScaledVector(f, -q * 0.5); } }
        }
        if (it % 2 === 0) for (let i = 0; i < RN; i++) this.contact(i);
      }
    }
    const n = RN; if (en / n < 0.000006) { this.still += dt; if (this.still > 0.7) this.asleep = true; } else this.still = Math.max(0, this.still - dt * 0.5); if (this.age > 14) this.asleep = true; this.map(); this.dropGun(dt);
  }
  /** shape matching: every joint is nudged toward the bind shape expressed in the torso frame */
  private shape(k: number) { const p = this.p, c = p[0]; const q = basis(v3.copy(p[10]).sub(p[9]), v4.copy(p[1]).sub(p[0]), new THREE.Quaternion()).multiply(HB); const a = Math.min(0.5, k * 0.07); for (let i = 1; i < RN; i++) { const t = v5.copy(RR[i]).sub(RR[0]).applyQuaternion(q).add(c); p[i].lerp(t, a); } }
  private contact(i: number) { const p = this.p[i], r = RAD[i], L = this.phys.land; const g = L.h(p.x, p.z) + r * 0.75; if (p.y < g) { const v = (this.o[i].y - p.y) * 60; if (v > 1.6 && this.hitCd < 0 && i < 3) { this.hitCd = 0.5; this.onHit?.(p, v); } L.normal(p.x, p.z, nrm, 0.3); const d = (g - p.y) * nrm.y; p.addScaledVector(nrm, d); this.fric(i, nrm, 0.62); } if (this.phys.sphere(p, r, nrm) > 0) this.fric(i, nrm, 0.5); }
  private fric(i: number, n: THREE.Vector3, k: number) { const v = t1.copy(this.p[i]).sub(this.o[i]); const vn = v.dot(n); v.addScaledVector(n, -vn); this.o[i].addScaledVector(v, k).addScaledVector(n, vn > 0 ? 0 : vn * 0.9); }
  private map() {
    const R = this.rig, p = this.p; R.mesh.position.copy(p[0]); R.mesh.updateMatrix(); R.mesh.boundingSphere!.center.set(0, 0, 0); const loc = (i: number, out: THREE.Vector3) => out.copy(p[i]).sub(p[0]);
    const hq = basis(v3.copy(p[10]).sub(p[9]), v4.copy(p[1]).sub(p[0]), new THREE.Quaternion()).multiply(HB), cq = basis(v3.copy(p[4]).sub(p[3]), v4.copy(p[1]).sub(p[0]), new THREE.Quaternion()).multiply(CB);
    // pelvis particle coincides with the hip bone; upper body placed from chest delta
    const set = (b: number, d: THREE.Quaternion, pos: THREE.Vector3) => { R.Q[b].copy(d).multiply(RQ[b]); R.P[b].copy(pos); }; const hp = V(0, 0, 0); set(B.Hips, hq, hp); const ch = loc(1, V()); const mid = new THREE.Quaternion();
    for (const [b, k] of [[B.Spine, 0.28], [B.Spine1, 0.64], [B.Spine2, 1]] as const) { mid.copy(hq).slerp(cq, k); set(b, mid, v5.copy(hp).lerp(ch, (RP[b].y - RP[0].y) / (RP[B.Spine2].y - RP[0].y))); }
    const chOff = (b: number) => v5.copy(RP[b]).sub(RP[B.Spine2]).applyQuaternion(cq).add(ch); set(B.Neck, cq, chOff(B.Neck)); set(B.LeftShoulder, cq, chOff(B.LeftShoulder)); set(B.RightShoulder, cq, chOff(B.RightShoulder));
    const hd = v3.copy(loc(2, v4)).sub(R.P[B.Neck]).normalize(); const rest = v6.copy(RP[B.Head]).sub(RP[B.Neck]).normalize().applyQuaternion(cq); q3.setFromUnitVectors(rest, hd).multiply(cq); set(B.Head, q3, loc(2, v5));
    const limb = (c: number[], a: number, k: number, e: number, base: THREE.Quaternion) => { const A = loc(a, f1), K = loc(k, f2), E = loc(e, f3); q3.setFromUnitVectors(v5.copy(RP[c[1]]).sub(RP[c[0]]).normalize().applyQuaternion(base), v6.copy(K).sub(A).normalize()).multiply(base); const u = q3.clone(); set(c[0], u, A); q3.setFromUnitVectors(v5.copy(RP[c[2]]).sub(RP[c[1]]).normalize().applyQuaternion(u), v6.copy(E).sub(K).normalize()).multiply(u); set(c[1], q3, K); set(c[2], q3, E); return q3; };
    limb(LU, 3, 5, 7, cq); limb(RU, 4, 6, 8, cq); limb(LL, 9, 11, 13, hq); R.P[B.LeftToeBase].copy(T0[B.LeftToeBase]).applyQuaternion(R.Q[B.LeftFoot]).add(R.P[B.LeftFoot]); R.Q[B.LeftToeBase].copy(R.Q[B.LeftFoot]).multiply(Q0[B.LeftToeBase]); limb(RL, 10, 12, 14, hq); R.P[B.RightToeBase].copy(T0[B.RightToeBase]).applyQuaternion(R.Q[B.RightFoot]).add(R.P[B.RightFoot]); R.Q[B.RightToeBase].copy(R.Q[B.RightFoot]).multiply(Q0[B.RightToeBase]);
    const g = R.gunPos; void g; R.write();
  }
  private dropGun(dt: number) { const R = this.rig; if (!R.gun.parent) return; if (!this.gRest) { this.gv.y -= 9.81 * dt; this.gp.addScaledVector(this.gv, dt); const a = this.gw.length(); if (a > 0.01) { bq.setFromAxisAngle(t1.copy(this.gw).divideScalar(a), a * dt); this.gq.premultiply(bq); } const f = this.phys.floor(this.gp.x, this.gp.z, this.gp.y + 0.2, 0.2) + 0.03; if (this.gp.y < f) { this.gp.y = f; if (this.gv.y < -1.5) { this.onHit?.(this.gp, 0.5); this.gv.multiplyScalar(0.35); this.gv.y = Math.abs(this.gv.y) * 0.4; this.gw.multiplyScalar(0.4); } else { this.gRest = true; this.phys.land.normal(this.gp.x, this.gp.z, nrm); const e = new THREE.Euler().setFromQuaternion(this.gq, 'YXZ'); this.gq.setFromUnitVectors(Y, nrm).multiply(bq.setFromEuler(new THREE.Euler(0, e.y, 1.5, 'YXZ'))); } } } bm.compose(this.gp, this.gq, t2.set(1, 1, 1)); R.gun.matrix.copy(bm); }
}
