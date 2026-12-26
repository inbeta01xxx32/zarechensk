import { INTERP_MAX, INTERP_MIN, lerpN, yawDelta, type Snap } from './proto';

/**
 * Jitter buffer for host snapshots.
 *
 * Two things make peer-to-peer feel smooth: never show the newest snapshot directly (it arrives at an
 * irregular rate, so the world would stutter), and render at a fixed delay behind the host estimate so
 * there is always a snapshot on both sides of the render time to interpolate between.
 *
 * The clock offset is estimated from the arrival of every snapshot: the snapshot that took the least
 * time to arrive gives the best estimate of host time, so the maximum offset seen wins and the estimate
 * only creeps down to follow drift. No NTP round trip needed.
 */
export class Interp {
  buf: Snap[] = [];
  off = 0; rtt = 0; starved = 0; private init = false;

  /** Feed a snapshot; `now` is the local receive time in seconds on the same clock as `sample`. */
  push(s: Snap, now: number) {
    const o = s.st - now;
    if (!this.init) { this.off = o; this.init = true; }
    else if (o > this.off) this.off = o;                    // new best case: faster packet
    else this.off += (o - this.off) * 0.04;                 // otherwise follow the drift, slowly
    const b = this.buf;
    if (!b.length || s.st >= b[b.length - 1].st) b.push(s);
    else {
      // out of order: put it where it belongs so the sampler stays monotonic
      let i = b.length - 1; while (i > 0 && b[i].st > s.st) i--;
      b.splice(i + 1, 0, s);
    }
    if (b.length > 24) b.splice(0, b.length - 24);
    this.starved = 0;
  }

  get hostNow() { return this.off; }
  /** How far behind the host we render: half the round trip plus a couple of frames of slack. */
  get delay() { return Math.min(INTERP_MAX, Math.max(INTERP_MIN, this.rtt / 2 + 0.045)); }

  /** Render time on the host clock. */
  time(now: number) { return now + this.off - this.delay; }

  /**
   * Bracketing pair for the given local time. `k` runs 0..1 between `a` and `b`; when the buffer runs
   * dry `k` goes slightly past 1 and the caller extrapolates, which is far smoother than freezing.
   */
  at(now: number): { a: Snap; b: Snap; k: number; extrapolated: boolean } | null {
    const b = this.buf; if (!b.length) return null;
    const rt = this.time(now);
    if (b.length === 1) return { a: b[0], b: b[0], k: 0, extrapolated: false };
    if (rt <= b[0].st) return { a: b[0], b: b[1], k: 0, extrapolated: false };
    const last = b[b.length - 1];
    if (rt >= last.st) {
      const prev = b[b.length - 2], dt = Math.max(1e-3, last.st - prev.st);
      // bounded extrapolation: at most a fifth of a second of prediction, then hold
      const k = Math.min(1.2, (rt - last.st) / dt) + 1;
      this.starved++;
      return { a: prev, b: last, k, extrapolated: true };
    }
    let i = b.length - 2;
    while (i > 0 && b[i].st > rt) i--;
    const a = b[i], c = b[i + 1], span = Math.max(1e-3, c.st - a.st);
    return { a, b: c, k: (rt - a.st) / span, extrapolated: false };
  }

  /** Drop snapshots that can no longer be sampled. */
  prune(now: number) {
    const rt = this.time(now) - 0.5; let n = 0;
    while (n < this.buf.length - 2 && this.buf[n + 1].st < rt) n++;
    if (n) this.buf.splice(0, n);
  }

  reset() { this.buf.length = 0; this.off = 0; this.init = false; this.rtt = 0; this.starved = 0; }
}

/** Pair up records by id, tolerating entities that only exist on one side of the interpolation. */
export function samplePairs<T extends { id: string | number }>(a: T[], b: T[], id: (t: T) => string | number): { cur: T; prev: T | null }[] {
  const byPrev = new Map<string | number, T>(); for (const t of a) byPrev.set(id(t), t);
  return b.map(t => ({ cur: t, prev: byPrev.get(id(t)) ?? null }));
}

export { lerpN, yawDelta };
