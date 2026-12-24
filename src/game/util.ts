import * as THREE from 'three';

export const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smooth = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
/** Framerate independent exponential approach. */
export const damp = (a: number, b: number, k: number, dt: number) => lerp(a, b, 1 - Math.exp(-k * dt));
export const wrapPi = (a: number) => { a = (a + Math.PI) % (Math.PI * 2); if (a < 0) a += Math.PI * 2; return a - Math.PI; };
export const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

export function rng(seed: number) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
export const rand = (a = 1, b?: number) => (b === undefined ? Math.random() * a : a + Math.random() * (b - a));
export const pick = <T,>(a: readonly T[], r = Math.random) => a[Math.floor(r() * a.length)];
export const gauss = () => { let s = 0; for (let i = 0; i < 4; i++) s += Math.random(); return (s - 2) * 0.87; };

const PERM = new Uint8Array(65536);
{ const r = rng(1337); for (let i = 0; i < 65536; i++) PERM[i] = Math.floor(r() * 256); }
const hsh = (x: number, y: number) => PERM[((x & 255) | ((y & 255) << 8)) & 65535] / 255;
/** Smooth value noise in 0..1 */
export function noise(x: number, y: number) {
  const a = Math.floor(x), b = Math.floor(y), f = x - a, g = y - b;
  const u = f * f * f * (f * (f * 6 - 15) + 10), v = g * g * g * (g * (g * 6 - 15) + 10);
  const p = hsh(a, b), q = hsh(a + 1, b), r = hsh(a, b + 1), s = hsh(a + 1, b + 1);
  return p + (q - p) * u + (r - p) * v + (p - q - r + s) * u * v;
}
export function fbm(x: number, y: number, o = 4) {
  let s = 0, a = 0.5, n = 0;
  for (let i = 0; i < o; i++) { s += noise(x, y) * a; n += a; a *= 0.5; const t = x * 1.97 + y * 0.35 + 17.3; y = y * 1.97 - x * 0.35 + 9.1; x = t; }
  return s / n;
}

export function dataToBuffer(uri: string): ArrayBuffer {
  const b = atob(uri.slice(uri.indexOf(',') + 1)); const u = new Uint8Array(b.length);
  for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i);
  return u.buffer;
}
export async function loadBuffer(url: string) { return url.startsWith('data:') ? dataToBuffer(url) : (await fetch(url)).arrayBuffer(); }

export const nextFrame = () => new Promise<void>(r => setTimeout(r, 0));
