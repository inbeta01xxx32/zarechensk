import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { loadBuffer } from './util';
import trooperJson from '../assets/models/trooper.json';

const g = <T,>(m: Record<string, unknown>) => Object.fromEntries(Object.entries(m).map(([k, v]) => [k.split('/').pop()!.replace(/\.\w+$/, ''), v])) as Record<string, T>;
export const AUDIO = g<string>(import.meta.glob('../assets/audio/*.mp3', { eager: true, query: '?url', import: 'default' }));
const TEX = g<string>(import.meta.glob('../assets/tex/*.webp', { eager: true, query: '?url', import: 'default' }));
const MODELS = g<string>(import.meta.glob('../assets/models/*.glb', { eager: true, query: '?url', import: 'default' }));

export const tex: Record<string, THREE.Texture> = {};
export const models: Record<string, THREE.Group> = {};
export interface TrooperData {
  bones: [string, number, number[], number[]][];
  anims: Record<string, { d: number; f: number; q: string; h: number[] }>;
  hi: Record<'p' | 'n' | 'u' | 'c' | 'j' | 'w' | 'i', string>; lo: Record<'p' | 'n' | 'u' | 'c' | 'j' | 'w' | 'i', string>;
}
export const trooper = trooperJson as unknown as TrooperData;

export async function loadAssets(progress: (f: number, label: string) => void) {
  const tn = Object.keys(TEX), mn = Object.keys(MODELS); let done = 0; const total = tn.length + mn.length;
  const tick = (l: string) => progress(++done / total, l);
  await Promise.all(tn.map(async n => {
    const im = new Image(); await new Promise<void>((res, rej) => { im.onload = () => res(); im.onerror = () => rej(new Error('image ' + n)); im.src = TEX[n]; });
    const t = new THREE.Texture(im); t.needsUpdate = true; t.name = n;
    if (!n.endsWith('_n') && !n.endsWith('_normal') && !n.endsWith('_metallic') && !n.endsWith('_roughness')) t.colorSpace = THREE.SRGBColorSpace;
    if (!n.startsWith('sky')) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; } else { t.wrapS = THREE.RepeatWrapping; t.generateMipmaps = false; t.minFilter = THREE.LinearFilter; }
    if (n === 'foliage') { t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; }
    tex[n] = t; tick('Textures');
  }));
  // Start every model fetch at once (14 MB across twenty files) and parse each one as it lands, so the
  // parses overlap the downloads instead of queueing behind them one file at a time.
  const L = new GLTFLoader();
  const buffers = new Map(mn.map(n => [n, loadBuffer(MODELS[n])] as const));
  for (const n of mn) { const b = await buffers.get(n)!; models[n] = (await L.parseAsync(b, '')).scene; tick('Models'); }
}

/** Collapse a glTF scene into a single geometry in metres (props are single material). */
export function flatten(root: THREE.Object3D): { geo: THREE.BufferGeometry; mat: THREE.MeshStandardMaterial } {
  root.updateMatrixWorld(true); const P: number[] = [], N: number[] = [], T: number[] = [], C: number[] = [], I: number[] = []; let mat!: THREE.MeshStandardMaterial, colors = false;
  const v = new THREE.Vector3(), nm = new THREE.Matrix3();
  root.traverse(o => {
    const m = o as THREE.Mesh; if (!m.isMesh) return; mat = m.material as THREE.MeshStandardMaterial; const base = P.length / 3; const G = m.geometry; nm.getNormalMatrix(m.matrixWorld);
    const p = G.attributes.position, n = G.attributes.normal, u = G.attributes.uv, c = G.attributes.color; if (c) colors = true;
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).applyMatrix4(m.matrixWorld); P.push(v.x, v.y, v.z);
      if (n) { v.fromBufferAttribute(n, i).applyMatrix3(nm).normalize(); N.push(v.x, v.y, v.z); } else N.push(0, 1, 0);
      T.push(u ? u.getX(i) : 0, u ? u.getY(i) : 0); if (c) { C.push(c.getX(i), c.getY(i), c.getZ(i)); } else C.push(1, 1, 1);
    }
    const ix = G.index; const count = ix ? ix.count : p.count; for (let i = 0; i < count; i++) I.push(base + (ix ? ix.getX(i) : i));
  });
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); geo.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(T, 2)); if (colors) geo.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); geo.setIndex(I);
  return { geo, mat };
}

/**
 * Collapse a glTF scene into one geometry but keep a group per *mesh*, returning the mesh names in group
 * order. Multi-part guns (body / bolt / magazine / scope) arrive as separate meshes that share a single
 * material in the source file, so grouping by material would merge them; this keeps them apart so each
 * part can be given its own steel.
 */
export function flattenParts(root: THREE.Object3D): { geo: THREE.BufferGeometry; names: string[] } {
  root.updateMatrixWorld(true);
  const P: number[] = [], N: number[] = [], T: number[] = [], I: number[] = [], names: string[] = [];
  const v = new THREE.Vector3(), nm = new THREE.Matrix3(); const groups: [number, number, string][] = [];
  root.traverse(o => {
    const m = o as THREE.Mesh; if (!m.isMesh || Array.isArray(m.material)) return;
    const G = m.geometry; nm.getNormalMatrix(m.matrixWorld); const base = P.length / 3;
    const p = G.attributes.position, n = G.attributes.normal, u = G.attributes.uv;
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).applyMatrix4(m.matrixWorld); P.push(v.x, v.y, v.z);
      if (n) { v.fromBufferAttribute(n, i).applyMatrix3(nm).normalize(); N.push(v.x, v.y, v.z); } else N.push(0, 1, 0);
      T.push(u ? u.getX(i) : 0, u ? u.getY(i) : 0);
    }
    const ix = G.index, count = ix ? ix.count : p.count;
    for (let i = 0; i < count; i++) I.push(base + (ix ? ix.getX(i) : i));
    const name = o.name || m.name || `part${groups.length}`;
    groups.push([base, count, name]); names.push(name);
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(T, 2));
  geo.setIndex(I);
  groups.forEach(([start, count], i) => geo.addGroup(start, count, i));  // group order == material order
  return { geo, names };
}

/** Preserve separate material slots when a real asset has, for example, wood and several kinds of steel. */
export function flattenMaterials(root: THREE.Object3D): { geo: THREE.BufferGeometry; mat: THREE.Material[] } {
  const groups = new Map<THREE.Material, THREE.BufferGeometry>(); const geometries: THREE.BufferGeometry[] = [], materials: THREE.Material[] = [];
  root.updateMatrixWorld(true); root.traverse(o => { const m = o as THREE.Mesh; if (!m.isMesh || Array.isArray(m.material)) return; const material = m.material; if (!groups.has(material)) groups.set(material, new THREE.BufferGeometry()); const target = groups.get(material)!; const g = m.geometry.clone().applyMatrix4(m.matrixWorld); if (g.index) { const flat = g.toNonIndexed(); g.dispose(); geometries.push(flat); } else geometries.push(g); const list = (target.userData.parts ??= []) as THREE.BufferGeometry[]; list.push(geometries[geometries.length - 1]); });
  const all = new THREE.BufferGeometry(), P: number[] = [], N: number[] = [], U: number[] = [], I: number[] = [];
  for (const [material, target] of groups) { const start = I.length; for (const g of target.userData.parts as THREE.BufferGeometry[]) { const p = g.attributes.position, n = g.attributes.normal, u = g.attributes.uv; const base = P.length / 3; for (let i = 0; i < p.count; i++) { P.push(p.getX(i), p.getY(i), p.getZ(i)); N.push(n?.getX(i) ?? 0, n?.getY(i) ?? 1, n?.getZ(i) ?? 0); U.push(u?.getX(i) ?? 0, u?.getY(i) ?? 0); I.push(base + i); } } if (I.length > start) { all.addGroup(start, I.length - start, materials.length); materials.push(material); } }
  all.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); all.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); all.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); all.setIndex(I); for (const g of geometries) g.dispose(); return { geo: all, mat: materials };
}
