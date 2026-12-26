import { lerpN, yawDelta } from './proto';

export type AnyRec = Record<string, number | string>;

/**
 * Keeps the local object for every replicated entity, creating and retiring them as the host's
 * snapshots come and go, and moves them along the interpolation parameter the jitter buffer produced.
 * Generic on purpose: soldiers, hulls and remote players all use the same machinery, and the harness
 * can drive it with plain objects.
 */
export interface Recon<T> {
  key(rec: AnyRec): number;
  create(rec: AnyRec): T;
  move(obj: T, cur: AnyRec, prev: AnyRec | null, k: number): void;
  remove(obj: T): void;
}

export class Reconciler<T> {
  items = new Map<number, T>();
  constructor(private r: Recon<T>) {}

  /** Apply frame `b` at parameter `k` from frame `a` (k ∈ [0,1], >1 when extrapolating). */
  apply(a: AnyRec[], b: AnyRec[], k: number) {
    const prev = new Map<number, AnyRec>();
    for (const rec of a) prev.set(this.r.key(rec), rec);
    const seen = new Set<number>();
    for (const rec of b) {
      const id = this.r.key(rec); seen.add(id);
      let obj = this.items.get(id);
      if (!obj) { obj = this.r.create(rec); this.items.set(id, obj); }
      this.r.move(obj, rec, prev.get(id) ?? null, k);
    }
    for (const [id, obj] of [...this.items]) if (!seen.has(id)) { this.r.remove(obj); this.items.delete(id); }
  }

  get(id: number) { return this.items.get(id); }
  clear() { for (const obj of this.items.values()) this.r.remove(obj); this.items.clear(); }
}

/** Position from `prev` to `cur` with a null-tolerant lerp: a brand-new entity appears in place. */
export function pos(prev: AnyRec | null, cur: AnyRec, k: number, key = 'x'): number {
  const c = +cur[key] || 0;
  if (!prev) return c;
  return lerpN(+prev[key] || 0, c, k);
}
/** Yaw takes the short way round, so 350° to 10° sweeps twenty degrees and not three hundred. */
export function yawOf(prev: AnyRec | null, cur: AnyRec, k: number): number {
  const c = +cur.yaw || 0;
  if (!prev) return c;
  return (+prev.yaw || 0) + yawDelta(+prev.yaw || 0, c) * k;
}

/**
 * One peer's pose history. Inputs arrive at a fixed rate but in bursts (a Wi-Fi hiccup delivers six
 * packets at once), so the avatar is sampled a fixed delay behind the newest input and interpolated,
 * exactly like the host's snapshots are on the client.
 */
export class PoseTrack {
  private t: number[] = []; private v: number[][] = [];
  push(t: number, data: number[], max = 32) {
    if (this.t.length && t <= this.t[this.t.length - 1]) return;      // stale or duplicate
    this.t.push(t); this.v.push(data);
    while (this.t.length > max) { this.t.shift(); this.v.shift(); }
  }
  /** Sample the pose at local time `t`, `delay` seconds behind the newest sample. */
  sample(t: number, delay = 0.09): number[] | null {
    const n = this.t.length; if (!n) return null;
    const at = t - delay;
    if (n === 1 || at <= this.t[0]) return this.v[0].slice();
    const last = n - 1;
    if (at >= this.t[last]) return this.v[last].slice();
    let i = last - 1; while (i > 0 && this.t[i] > at) i--;
    const span = Math.max(1e-4, this.t[i + 1] - this.t[i]), k = (at - this.t[i]) / span;
    return this.v[i].map((x, j) => x + (this.v[i + 1][j] - x) * k);
  }
  get newest() { return this.t.length ? this.v[this.t.length - 1] : null; }
  get lastAt() { return this.t.length ? this.t[this.t.length - 1] : -1; }
  clear() { this.t.length = 0; this.v.length = 0; }
}
