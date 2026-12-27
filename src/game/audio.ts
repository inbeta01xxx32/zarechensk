import * as THREE from 'three';
import { AUDIO } from './assets';
import { clamp, loadBuffer, pick, rand } from './util';
import type { Surf } from './phys';

export type GunSound = 'ak' | 'mg' | 'svd' | 'mosin' | 'pm' | 'rpg';
const SOUND = 343;
/**
 * Recorded near/mid/far families. The project-supplied takes are used for the weapons they name;
 * Mosin and RPG retain their separately documented recorded families because gunsounds/ has no
 * matching files. `indoor`/`outdoor` select the supplied AKM room or exterior take.
 */
interface GunSet { own: string[]; close: string[]; mid: string[]; far: string[]; gain: number; indoor?: string[]; outdoor?: string[] }
const GUN_SETS: Record<GunSound, GunSet> = {
  ak: { own: ['akm_outdoors'], close: ['akm_outdoors'], mid: ['akm_outdoors'], far: ['akm_outdoors'], indoor: ['akm_indoor'], outdoor: ['akm_outdoors'], gain: 0.9 },
  mg: { own: ['pkm_single'], close: ['pkm_single'], mid: ['pkm_single'], far: ['pkm_single'], gain: 1.0 },
  svd: { own: ['svd_fire'], close: ['svd_fire'], mid: ['svd_fire'], far: ['svd_fire'], gain: 0.9 },
  mosin: { own: ['mosin0', 'mosin1', 'mosin2'], close: ['mosin0', 'mosin1', 'mosin2'], mid: ['mosin_mid0'], far: ['mosin_far0', 'mosin_far1'], gain: 1.1 },
  pm: { own: ['makarov_fire'], close: ['makarov_fire'], mid: ['makarov_fire'], far: ['makarov_fire'], gain: 0.72 },
  rpg: { own: ['rpg0', 'rpg1'], close: ['rpg0', 'rpg1'], mid: ['rpg_mid0'], far: ['rpg_far0', 'rpg_far1'], gain: 1.1 },
};
/** Procedural one-shot buffer: f(t, i) returns a sample in -1..1 for time t (seconds). */
function synth(c: BaseAudioContext & { sampleRate: number; createBuffer(ch: number, len: number, sr: number): AudioBuffer }, dur: number, f: (t: number, i: number) => number): AudioBuffer {
  const n = Math.floor(c.sampleRate * dur), b = c.createBuffer(1, n, c.sampleRate), d = b.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = f(i / c.sampleRate, i);
  return b;
}
/** Explosion sub-bass: a falling sine plus a long filtered rumble tail. */
function boomBuffer(c: AudioContext, dur: number): AudioBuffer {
  let ph = 0, lp = 0, lp2 = 0; const sr = c.sampleRate;
  return synth(c, dur, t => {
    const fr = 46 * Math.exp(-t * 1.5) + 18; ph += 2 * Math.PI * fr / sr; const sub = Math.sin(ph) * Math.min(1, t / 0.005) * Math.exp(-t * 1.05);
    const n = Math.random() * 2 - 1; lp += (n - lp) * 0.02; lp2 += (lp - lp2) * 0.06; const rumble = lp2 * Math.exp(-t * 1.3) * 2.6;
    const crack = (n - lp) * Math.exp(-t * 55) * 0.9;
    return Math.tanh((sub * 1.7 + rumble + crack) * 1.3) * 0.95;
  });
}
/**
 * Heavy blast design (40-100 kg class). Real large-charge reports are dominated by a long, very low
 * pressure wave rather than the mid-range "crack" of a grenade: a 4 ms front, two detuned sub sweeps
 * around 15-60 Hz, a slow rumbling body and a debris patter tail. Layered under the recorded reports.
 */
function heavyBoomBuffer(c: AudioContext): AudioBuffer {
  let p1 = 0, p2 = 0, lp = 0, lp2 = 0, pn = 0; const sr = c.sampleRate;
  return synth(c, 4.6, t => {
    const n = Math.random() * 2 - 1, hp = n - pn; pn = n;
    const crack = hp * Math.exp(-t * 210) * 1.2;
    const f1 = 64 * Math.exp(-t * 1.15) + 17, f2 = 41 * Math.exp(-t * 0.75) + 13;
    p1 += 2 * Math.PI * f1 / sr; p2 += 2 * Math.PI * f2 / sr;
    const env = Math.min(1, t / 0.004) * Math.exp(-t * 1.3);
    const sub = (Math.sin(p1) * 0.78 + Math.sin(p2) * 0.55) * env;
    lp += (n - lp) * 0.012; lp2 += (lp - lp2) * 0.05;
    const mod = 0.7 + 0.3 * Math.sin(t * 7.3 + Math.sin(t * 2.1) * 2);
    const rumble = lp2 * Math.exp(-t * 0.5) * 3.6 * mod;
    const body = lp * Math.exp(-t * 3.2) * 2.1;
    const tick = Math.random() < 0.0022 ? (Math.random() * 2 - 1) * Math.exp(-t * 0.18) * 0.45 : 0;
    return Math.tanh((crack + sub * 1.55 + body + rumble + tick) * 1.25) * 0.96;
  });
}
/**
 * Strategic-yield report. Nothing about a multi-kiloton burst is a bigger grenade: there is a faint
 * air-crack, then a pressure wave whose fundamental falls from ~50 Hz to under 10 Hz while it lasts,
 * and the rumble keeps coming for ten seconds because the cloud is still thousands of feet tall.
 */
function nukeBuffer(c: AudioContext): AudioBuffer {
  let p1 = 0, p2 = 0, lp = 0, lp2 = 0, pn = 0; const sr = c.sampleRate;
  return synth(c, 13, t => {
    const n = Math.random() * 2 - 1, hp = n - pn; pn = n;
    const crack = hp * Math.exp(-t * 110) * 1.7;
    const f1 = 54 * Math.exp(-t * 0.4) + 9, f2 = 34 * Math.exp(-t * 0.26) + 6;
    p1 += 2 * Math.PI * f1 / sr; p2 += 2 * Math.PI * f2 / sr;
    const env = Math.min(1, t / 0.01) * (0.5 + 0.5 * Math.exp(-t * 0.7));
    const sub = (Math.sin(p1) * 0.92 + Math.sin(p2) * 0.64) * env * Math.exp(-t * 0.17);
    lp += (n - lp) * 0.0062; lp2 += (lp - lp2) * 0.026;
    const mod = 0.6 + 0.4 * Math.sin(t * 3.1 + Math.sin(t * 0.9) * 3.2);
    const rumble = lp2 * Math.exp(-t * 0.17) * 6.4 * mod;
    const body = lp * Math.exp(-t * 1.05) * 2.6;
    const tick = Math.random() < 0.0015 ? (Math.random() * 2 - 1) * Math.exp(-t * 0.08) * 0.42 : 0;
    return Math.tanh((crack + sub * 1.9 + body + rumble + tick) * 1.15) * 0.98;
  });
}
/**
 * Mechanical escapement, not a synth beep: a hard broadband click with a short metallic ring and a
 * little body from the case. `tock` is the same mechanism on the other swing — lower and heavier.
 */
function tickBuffer(c: AudioContext, tock = false): AudioBuffer {
  const f1 = tock ? 1160 : 1960, f2 = tock ? 620 : 1120;
  return synth(c, tock ? 0.17 : 0.12, t => {
    const n = Math.random() * 2 - 1;
    const click = n * Math.exp(-t * (tock ? 780 : 950)) * 0.95;
    const ring = (Math.sin(2 * Math.PI * f1 * t) * 0.5 + Math.sin(2 * Math.PI * f2 * t) * 0.3) * Math.exp(-t * (tock ? 24 : 36));
    const body = Math.sin(2 * Math.PI * 172 * t) * Math.exp(-t * 58) * (tock ? 0.34 : 0.17);
    return Math.tanh((click + ring + body) * 1.7) * 0.78;
  });
}
/** Incoming munition: a falling shriek that ends when the missile does. */
function whistleBuffer(c: AudioContext): AudioBuffer {
  const sr = c.sampleRate, D = 5.2; let ph = 0;
  return synth(c, D, t => {
    const k = t / D, f = 2300 * Math.pow(0.28, k) + 150; ph += 2 * Math.PI * f / sr;
    const env = Math.min(1, t / 0.3) * Math.min(1, (D - t) / 0.25);
    const tone = Math.sin(ph) * 0.5 + Math.sin(ph * 2.02) * 0.16;
    return Math.tanh((tone + (Math.random() * 2 - 1) * 0.07) * env * 1.15) * 0.85;
  });
}
interface Loop { src: AudioBufferSourceNode; g: GainNode; f: BiquadFilterNode; p: PannerNode; key: string; pos: THREE.Vector3; base: number; ref: number; rate: number; last: THREE.Vector3; dop: number }

/** WebAudio mixer. Every world sound is delayed by distance / 343 m/s and loses its highs to air absorption. */
export class Audio {
  ctx: AudioContext | null = null; private buf: Record<string, AudioBuffer> = {}; private master!: GainNode; private lp!: BiquadFilterNode; private sfx!: GainNode; private amb!: GainNode; private rev!: ConvolverNode; private revIn!: GainNode; private ui!: GainNode; private ring: OscillatorNode | null = null; private ringG!: GainNode;
  private _rt = -9; ear = new THREE.Vector3(); private fwd = new THREE.Vector3(); private up = new THREE.Vector3(); volume = 0.8; private loops = new Set<Loop>(); private beds: Record<string, GainNode> = {}; private live = new Set<AudioScheduledSourceNode>(); /** Simultaneously sounding one-shots. */ get voices() { return this.live.size; } private nextFar = 3; war = 1; ready = false; private deaf = 0; private lastConcuss = -99; private shotAt = new Map<string, number>(); private ring2: OscillatorNode | null = null; muted = false;

  private loading?: Promise<void>; private progress = new Set<(f: number) => void>();
  private captureNode: MediaStreamAudioDestinationNode | null = null;
  init(progress: (f: number) => void) { if (this.ready) { progress(1); return Promise.resolve(); } this.progress.add(progress); if (!this.loading) this.loading = this.load().finally(() => this.progress.clear()); return this.loading; }
  private async load() {
    const C = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext; const c = this.ctx = new C({ latencyHint: 'interactive' });
    const comp = c.createDynamicsCompressor(); comp.threshold.value = -14; comp.knee.value = 12; comp.ratio.value = 5; comp.attack.value = 0.002; comp.release.value = 0.18;
    this.master = c.createGain(); this.master.gain.value = this.volume; this.lp = c.createBiquadFilter(); this.lp.type = 'lowpass'; this.lp.frequency.value = 22000; this.sfx = c.createGain(); this.amb = c.createGain(); this.ui = c.createGain(); this.amb.gain.value = 0.5;
    this.sfx.connect(this.lp); this.amb.connect(this.lp); this.lp.connect(comp); this.ui.connect(comp); comp.connect(this.master); this.master.connect(c.destination);
    this.rev = c.createConvolver(); const n = c.sampleRate * 2.6, ir = c.createBuffer(2, n, c.sampleRate); for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch); let y = 0; for (let i = 0; i < n; i++) { const t = i / c.sampleRate; const k = 0.5 * Math.exp(-t * 1.2) + 0.04; y += ((Math.random() * 2 - 1) - y) * k; d[i] = y * Math.exp(-t * 2.5) * (t < 0.03 ? t / 0.03 : 1); } for (const e of [0.11, 0.19, 0.31, 0.47]) { const o = Math.floor((e + ch * 0.017) * c.sampleRate); for (let i = 0; i < 900; i++) d[o + i] += (Math.random() * 2 - 1) * 0.35 * Math.exp(-i / 260) * (1 - e); } }
    this.rev.buffer = ir; this.revIn = c.createGain(); this.revIn.gain.value = 0.5; this.revIn.connect(this.rev); this.rev.connect(this.lp);
    this.ringG = c.createGain(); this.ringG.gain.value = 0; this.ringG.connect(comp);
    this.buf.synth_boom = boomBuffer(c, 2.6); this.buf.synth_boom_heavy = heavyBoomBuffer(c); this.buf.synth_thud = boomBuffer(c, 0.9); this.buf.synth_nuke = nukeBuffer(c); this.buf.synth_tick = tickBuffer(c); this.buf.synth_tock = tickBuffer(c, true); this.buf.synth_whistle = whistleBuffer(c);
    // Fetch/decode a few at a time: decoding every clip at once blocks the main thread for long enough to be felt.
    const names = Object.keys(AUDIO); let done = 0, next = 0;
    const worker = async () => { for (let i = next++; i < names.length; i = next++) { const k = names[i]; try { this.buf[k] = await c.decodeAudioData(await loadBuffer(AUDIO[k])); } catch (e) { console.warn('[audio] decode failed:', k, e); } const f = ++done / names.length; for (const cb of this.progress) cb(f); } };
    await Promise.all(Array.from({ length: Math.min(6, names.length) }, worker)); this.ready = true;
  }
  /** Create/resume the context from a user gesture. Safe to call on every input event. */
  kick() { if (!this.ctx) { void this.init(() => {}).catch(e => { this.loading = undefined; console.warn('[audio]', e); }); return; } if (this.ctx.state !== 'running') void this.ctx.resume(); }
  status() { return !this.ctx ? 'off' : this.ctx.state === 'running' ? 'on' : 'blocked'; }
  resume() { void this.ctx?.resume(); }
  suspend() { void this.ctx?.suspend(); }
  setVolume(v: number) { this.volume = v; if (this.ctx) this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.05); }

  /** Tap the existing master bus without changing speaker output or creating another audio graph. */
  captureAudio(): MediaStream | null {
    const c = this.ctx;
    if (!c || !this.master || c.state === 'closed') return null;
    try {
      if (this.captureNode) return this.captureNode.stream;
      const out = c.createMediaStreamDestination();
      this.master.connect(out); this.captureNode = out;
      return out.stream;
    } catch { return null; }
  }
  stopAudioCapture() {
    const node = this.captureNode;
    if (!node) return;
    try { this.master.disconnect(node); } catch { /* already disconnected */ }
    node.disconnect(); this.captureNode = null;
  }

  listen(cam: THREE.Camera, dt: number) {
    const c = this.ctx; if (!c) return; cam.getWorldPosition(this.ear); this.fwd.set(0, 0, -1).applyQuaternion(cam.getWorldQuaternion(new THREE.Quaternion())); this.up.set(0, 1, 0).applyQuaternion(cam.getWorldQuaternion(new THREE.Quaternion())); const l = c.listener, t = c.currentTime;
    if (l.positionX) { l.positionX.value = this.ear.x; l.positionY.value = this.ear.y; l.positionZ.value = this.ear.z; l.forwardX.value = this.fwd.x; l.forwardY.value = this.fwd.y; l.forwardZ.value = this.fwd.z; l.upX.value = this.up.x; l.upY.value = this.up.y; l.upZ.value = this.up.z; }
    else { l.setPosition(this.ear.x, this.ear.y, this.ear.z); l.setOrientation(this.fwd.x, this.fwd.y, this.fwd.z, this.up.x, this.up.y, this.up.z); }
    this.deaf = Math.max(0, this.deaf - dt * 0.75); const cutoff = this.deaf > 0.01 ? 22000 * Math.pow(0.22, Math.min(1, this.deaf)) : 22000; this.lp.frequency.setTargetAtTime(cutoff, t, 0.08); this.ringG.gain.setTargetAtTime(this.deaf > 0.5 ? (this.deaf - 0.5) * 0.018 : 0, t, 0.08); if (this.deaf < 0.02 && this.ring) { this.ring.stop(); this.ring2?.stop(); this.ring.disconnect(); this.ring2?.disconnect(); this.ring = this.ring2 = null; }
    for (const L of this.loops) { const d = L.pos.distanceTo(this.ear); if (dt > 0) { const v = (L.last.distanceTo(this.ear) - d) / dt; L.dop += (clamp(1 + v / SOUND, 0.7, 1.4) - L.dop) * Math.min(1, dt * 6); } L.last.copy(L.pos); L.p.positionX.value = L.pos.x; L.p.positionY.value = L.pos.y; L.p.positionZ.value = L.pos.z; L.f.frequency.value = this.air(d); L.src.playbackRate.value = L.rate * L.dop; }
    // the war elsewhere: sporadic far artillery and rifle fire on the horizon
    if (this.war > 0) { this.nextFar -= dt * this.war; if (this.nextFar < 0) { this.nextFar = rand(1.2, 7); const a = Math.random() * 6.28, d = rand(900, 2600), p = new THREE.Vector3(this.ear.x + Math.cos(a) * d, 20, this.ear.z + Math.sin(a) * d); const r = Math.random(); if (r < 0.4) { const n = 1 + Math.floor(Math.random() * 4); for (let i = 0; i < n; i++) this.farBoom(p, rand(0.25, 0.6), i * rand(0.4, 1.4)); } else {
        // The auto takes already contain a burst. Play one distant burst rather than
        // stacking several copies of a single-shot recording on every simulated round.
        const mg = Math.random() < 0.5;
        this.play(mg ? 'pkm_auto' : 'akm_auto4shots', { pos: p, gain: rand(mg ? 0.10 : 0.07, mg ? 0.18 : 0.13), raw: true, rate: rand(0.94, 1.03), lp: this.air(d), wet: 0.15 });
      } } }
  }
  private air(d: number) { return clamp(20000 * Math.exp(-d / 190) + 420, 300, 20000); }
  private farBoom(p: THREE.Vector3, g: number, delay: number) { this.play(pick(['exp_far0', 'exp_far1', 'exp_far2', 'art0', 'art1']), { pos: p, gain: g, delay, raw: true, rate: rand(0.7, 0.95) }); }

  /** Core one-shot. `raw` skips distance gain so pre-attenuated far recordings can be used as is. */
  play(name: string, o: { pos?: THREE.Vector3; gain?: number; rate?: number; delay?: number; ref?: number; raw?: boolean; wet?: number; bus?: 'ui'; lp?: number; prio?: boolean } = {}) {
    const c = this.ctx, b = this.buf[name]; if (!c || !b || this.muted) return;
    if (c.state !== 'running') { if (c.state === 'suspended' && c.currentTime - this._rt > 1) { this._rt = c.currentTime; void c.resume(); } return; } let gain = o.gain ?? 1, delay = o.delay ?? 0, freq = o.lp ?? 20000;
    if (o.pos) { const d = o.pos.distanceTo(this.ear); delay += d / SOUND; if (!o.raw) { const ref = o.ref ?? 4; gain *= ref / (ref + Math.max(0, d - ref)); freq = Math.min(freq, this.air(d)); } }
    const ui = o.bus === 'ui', prio = !!o.prio; if (gain < 0.0025 || (!ui && !prio && this.voices > 32 && gain < 0.10) || (!ui && !prio && this.voices >= 48) || this.voices >= 96) return;
    const s = c.createBufferSource(); s.buffer = b; s.playbackRate.value = o.rate ?? 1; const g = c.createGain(); g.gain.value = gain; let node: AudioNode = s; const nodes: AudioNode[] = [s, g]; if (freq < 18000) { const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = freq; f.Q.value = 0.3; s.connect(f); node = f; nodes.push(f); } node.connect(g);
    const out = ui ? this.ui : this.sfx; if (o.pos && o.pos.distanceToSquared(this.ear) > 0.6) { const p = c.createPanner(); p.panningModel = 'equalpower'; p.distanceModel = 'linear'; p.rolloffFactor = 0; p.positionX.value = o.pos.x; p.positionY.value = o.pos.y; p.positionZ.value = o.pos.z; g.connect(p); p.connect(out); nodes.push(p); } else g.connect(out);
    if (o.wet) { const w = c.createGain(); w.gain.value = o.wet; g.connect(w); w.connect(this.revIn); nodes.push(w); }
    this.live.add(s); s.onended = () => { this.live.delete(s); for (const n of nodes) n.disconnect(); }; s.start(c.currentTime + delay);
  }

  /** Gun report built from the right recording for the range, plus environment-dependent reverb. */
  gun(kind: GunSound, pos: THREE.Vector3, own = false, indoor = false) {
    const set = GUN_SETS[kind], d = pos.distanceTo(this.ear), r = rand(0.96, 1.05);
    const take = (bucket: 'own' | 'close' | 'mid') => {
      const environmental = indoor ? set.indoor : set.outdoor;
      return environmental?.length ? pick(environmental) : pick(set[bucket]);
    };
    if (own) {
      // Small arms use the recording itself; no synthetic shot is layered over the transient.
      this.play(take('own'), { gain: set.gain, rate: r, wet: indoor ? 0.85 : 0.35, prio: true });
      if (kind === 'rpg') this.play('launch', { gain: 0.38, rate: 0.82, wet: 0.4, prio: true });
      return;
    }
    const bucket = `${kind}:${Math.round(pos.x / 8)}:${Math.round(pos.z / 8)}`, now = this.ctx?.currentTime ?? 0; if (this.voices > 24 && now - (this.shotAt.get(bucket) ?? -99) < (d < 75 ? 0.065 : 0.18)) return; this.shotAt.set(bucket, now); if (this.shotAt.size > 96) this.shotAt.delete(this.shotAt.keys().next().value!);
    const close = clamp(1 - (d - 25) / 55, 0, 1), far = clamp((d - 170) / 260, 0, 1), mid = Math.max(0, 1 - close * 0.75) * (1 - far);
    if (close > 0) this.play(take('close'), { pos, gain: close * 0.85, ref: 14, rate: r, wet: indoor ? 0.65 : 0.3 });
    if (mid > 0 && (close < 0.65 || this.voices < 28)) this.play(take('mid'), { pos, gain: mid * 0.9, ref: 26, rate: r, wet: indoor ? 0.75 : 0.4 });
    if (far > 0 && (mid < 0.65 || this.voices < 28)) this.play(pick(set.far), { pos, gain: far * clamp(0.62 * (1 - (d - 200) / 2200), 0.08, 0.6), raw: true, rate: r, lp: this.air(d), wet: 0.15 });
  }
  explosion(pos: THREE.Vector3, size: number, grenade = false) {
    const d = pos.distanceTo(this.ear); const big = size > 3.6, mega = size >= 6.5; const ref = mega ? 58 : big ? 34 : 14;
    const near = clamp(1 - (d - (mega ? 150 : 60)) / (mega ? 380 : 160), 0, 1), far = clamp((d - 90) / 220, 0, 1);
    if (near > 0) {
      // the charge itself: recorded report, pitched down and low-passed by mass, plus the sub layer
      if (mega) {
        this.play('synth_boom_heavy', { pos, gain: near * 1.5, ref, rate: rand(0.9, 1), wet: 0.95, prio: true });
        this.play(pick(['exp0', 'exp1', 'exp2', 'exp3']), { pos, gain: near * 1.2, ref, rate: rand(0.66, 0.76), lp: 5400, wet: 0.7, prio: true });
        this.play('exp2', { pos, gain: near * 0.55, ref, rate: 0.52, lp: 2600, delay: rand(0.05, 0.12), wet: 0.6 });
        // outdoor slap-back off the treeline, then the very low tail that carries for seconds
        this.play('synth_boom', { pos, gain: near * 0.62, ref: 60, rate: 0.56, delay: 0.42, wet: 1, lp: 900 });
        this.play('synth_boom_heavy', { pos, gain: near * 0.34, ref: 60, rate: 0.55, delay: 1.3, wet: 0.85, lp: 220 });
      } else if (big) {
        this.play('synth_boom', { pos, gain: near * 1.32, ref, rate: rand(0.9, 1.02), wet: 0.8, prio: true });
        this.play(pick(['exp0', 'exp1', 'exp2', 'exp3']), { pos, gain: near * 1.2, ref: 26, rate: rand(0.82, 0.94), wet: 0.6 });
        this.play('synth_boom', { pos, gain: near * 0.4, ref: 42, rate: 0.62, delay: 0.34, wet: 0.9, lp: 700 });
      } else {
        this.play('synth_thud', { pos, gain: near * 0.95, ref, rate: rand(0.92, 1.04), wet: 0.75, prio: true });
        // The supplied grenade take is the primary report for hand grenades and VOG drops.
        this.play(grenade ? 'grenade' : 'exp2', { pos, gain: near * 0.9, ref, rate: rand(0.88, 1.06), wet: 0.55, prio: grenade });
      }
      // debris and rubble: more of it, thrown further and falling for longer, the heavier the charge
      const n = mega ? 14 : big ? 8 : 5, spread = mega ? 30 : 12;
      if (d < (mega ? 160 : 60)) for (let i = 0; i < n; i++) this.play(pick(['imp1', 'imp2', 'crack']), { pos: new THREE.Vector3(pos.x + rand(-spread, spread), pos.y + rand(0, 2), pos.z + rand(-spread, spread)), gain: rand(0.16, mega ? 0.7 : 0.5), delay: rand(0.35, mega ? 3.6 : 2.1), rate: rand(0.6, 1.3), ref: 6 });
    }
    if (far > 0) this.play(pick(['exp_far0', 'exp_far1', 'exp_far2']), { pos, gain: far * clamp((mega ? 1.35 : big ? 1 : 0.55) * (1 - (d - 90) / 2600), 0.08, 1.35), raw: true, rate: mega ? rand(0.6, 0.72) : rand(0.8, 1), wet: 0.25 });
    if (mega) this.farBoom(pos, 0.5, 1.1);
  }
  /**
   * The whole report, layered: pressure front, the low tail behind it, two slap-backs off the hills,
   * and enough concussion to leave your ears ringing. Distance delay comes from play().
   */
  nuke(pos: THREE.Vector3) {
    if (!this.ctx || this.muted) return;
    const d = pos.distanceTo(this.ear), ref = 1400;
    this.play('synth_nuke', { pos, gain: 2.1, ref, wet: 1, prio: true });
    this.play('synth_boom_heavy', { pos, gain: 1.05, ref, rate: 0.34, delay: 0.1, wet: 1, lp: 620, prio: true });
    this.play('exp0', { pos, gain: 0.8, ref, rate: 0.4, lp: 3400, wet: 0.85, prio: true });
    this.play('synth_nuke', { pos, gain: 0.55, ref, rate: 0.64, delay: 2.3, wet: 1, lp: 420 });
    this.play('synth_nuke', { pos, gain: 0.3, ref, rate: 0.5, delay: 5.8, wet: 1, lp: 260 });
    if (d < 1500) this.play('synth_boom_heavy', { pos, gain: 0.5, ref, rate: 0.22, delay: 4.5, wet: 0.9, lp: 180 });
    this.concuss(1.4);
    this.deaf = Math.max(this.deaf, clamp(0.66 - d / 6000, 0.16, 0.66));
    this.war = 0;
  }
  /** Temporary threshold shift from blasts. */
  concuss(k: number) { const c = this.ctx; if (!c || !this.ringG || k < 0.18) return; const now = c.currentTime; if (now - this.lastConcuss < 0.25) return; this.lastConcuss = now; if (k > 0.6 && !this.ring) { const o = this.ring = c.createOscillator(); o.frequency.value = 4150; const o2 = this.ring2 = c.createOscillator(); o2.frequency.value = 6230; o.connect(this.ringG); o2.connect(this.ringG); o.start(); o2.start(); } this.deaf = Math.max(this.deaf, clamp(k * 0.6, 0, 0.65)); }
  crack(pos: THREE.Vector3, dist: number) { this.play('crack', { pos, gain: clamp(1.1 - dist * 0.11, 0.2, 1), rate: rand(0.85, 1.2), raw: true, wet: 0.2 }); if (dist < 2.5 && Math.random() < 0.6) this.play('whiz0', { pos, gain: 0.35, rate: rand(1, 1.5), raw: true }); }
  impact(s: Surf, pos: THREE.Vector3) { const d = pos.distanceTo(this.ear); if (d > 90) return; if (s === 'metal' || (s === 'concrete' && Math.random() < 0.3)) this.play(pick(['ric0', 'ric1', 'ric2']), { pos, gain: 0.5, rate: rand(0.85, 1.25), ref: 5 }); this.play(s === 'flesh' ? 'imp0' : pick(['imp0', 'imp1', 'imp2']), { pos, gain: s === 'flesh' ? 0.9 : 0.75, rate: s === 'metal' ? rand(1.5, 1.9) : s === 'wood' ? rand(1.1, 1.4) : rand(0.8, 1.15), ref: 4 }); }
  step(surf: 'd' | 's' | 'w', pos: THREE.Vector3 | undefined, gain: number) { this.play(`step_${surf}${Math.floor(Math.random() * 4)}`, { pos, gain, rate: rand(0.9, 1.1), ref: 2.5 }); }

  loop(name: string, pos: THREE.Vector3, gain: number, ref = 6): { set(g: number, rate: number): void; pos: THREE.Vector3; stop(): void } {
    const c = this.ctx, b = this.buf[name]; if (!c || !b || this.loops.size >= 16) return { set() {}, pos: pos.clone(), stop() {} };
    const src = c.createBufferSource(); src.buffer = b; src.loop = true; src.loopStart = 0.1; src.loopEnd = Math.max(0.3, b.duration - 0.12); const f = c.createBiquadFilter(); f.type = 'lowpass'; const g = c.createGain(); g.gain.value = 0; const p = c.createPanner(); p.panningModel = 'equalpower'; p.distanceModel = 'inverse'; p.refDistance = ref; p.rolloffFactor = 1.15; src.connect(f); f.connect(g); g.connect(p); p.connect(this.sfx); src.start(0, 0.1 + Math.random() * 0.2);
    const L: Loop = { src, g, f, p, key: name, pos: pos.clone(), base: gain, ref, rate: 1, last: pos.clone(), dop: 1 }; this.loops.add(L); g.gain.setTargetAtTime(gain, c.currentTime, 0.1);
    return { pos: L.pos, set: (v, r) => { L.rate = r; g.gain.setTargetAtTime(v * L.base, c.currentTime, 0.06); }, stop: () => { if (!this.loops.delete(L)) return; g.gain.setTargetAtTime(0, c.currentTime, 0.04); try { src.stop(c.currentTime + 0.3); } catch { /* already stopped */ } src.onended = () => { src.disconnect(); f.disconnect(); g.disconnect(); p.disconnect(); }; } };
  }
  /** Non-positional ambience beds with crossfade. */
  bed(name: string, gain: number) { const c = this.ctx, b = this.buf[name]; if (!c || !b) return; let g = this.beds[name]; if (!g) { if (gain <= 0) return; g = this.beds[name] = c.createGain(); g.gain.value = 0; const s = c.createBufferSource(); s.buffer = b; s.loop = true; s.loopStart = 0.1; s.loopEnd = b.duration - 0.12; s.connect(g); g.connect(this.amb); s.start(0, 0.1); } g.gain.setTargetAtTime(gain, c.currentTime, 0.8); }
  stopAll() { for (const s of this.live) { try { s.stop(); } catch { /* already ended */ } } this.live.clear(); for (const L of [...this.loops]) { this.loops.delete(L); try { L.src.stop(); } catch { /* noop */ } L.src.disconnect(); L.f.disconnect(); L.g.disconnect(); L.p.disconnect(); } this.deaf = 0; this.lastConcuss = -99; this.shotAt.clear(); if (this.ring) { this.ring.stop(); this.ring2?.stop(); this.ring.disconnect(); this.ring2?.disconnect(); this.ring = this.ring2 = null; } if (this.ctx && this.ringG) { this.ringG.gain.setValueAtTime(0, this.ctx.currentTime); this.lp.frequency.setValueAtTime(22000, this.ctx.currentTime); } }
}
