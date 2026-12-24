import * as THREE from 'three';
import { AUDIO } from './assets';
import { clamp, dataToBuffer, pick, rand } from './util';
import type { Surf } from './phys';

export type GunSound = 'ak' | 'mg' | 'svd' | 'pistol';
const SOUND = 343;
interface Loop { src: AudioBufferSourceNode; g: GainNode; f: BiquadFilterNode; p: PannerNode; key: string; pos: THREE.Vector3; base: number; ref: number; rate: number; last: THREE.Vector3; dop: number }

/** WebAudio mixer. Every world sound is delayed by distance / 343 m/s and loses its highs to air absorption. */
export class Audio {
  ctx: AudioContext | null = null; private buf: Record<string, AudioBuffer> = {}; private master!: GainNode; private lp!: BiquadFilterNode; private sfx!: GainNode; private amb!: GainNode; private rev!: ConvolverNode; private revIn!: GainNode; private ui!: GainNode; private ring: OscillatorNode | null = null; private ringG!: GainNode;
  private _rt = -9; ear = new THREE.Vector3(); private fwd = new THREE.Vector3(); private up = new THREE.Vector3(); volume = 0.8; private loops = new Set<Loop>(); private beds: Record<string, GainNode> = {}; private voices = 0; private nextFar = 3; war = 1; ready = false; private deaf = 0; private lastConcuss = -99; private shotAt = new Map<string, number>(); private ring2: OscillatorNode | null = null; muted = false;

  private loading?: Promise<void>; private progress = new Set<(f: number) => void>();
  init(progress: (f: number) => void) { if (this.ready) { progress(1); return Promise.resolve(); } this.progress.add(progress); if (!this.loading) this.loading = this.load().finally(() => this.progress.clear()); return this.loading; }
  private async load() {
    const C = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext; const c = this.ctx = new C({ latencyHint: 'interactive' });
    const comp = c.createDynamicsCompressor(); comp.threshold.value = -14; comp.knee.value = 12; comp.ratio.value = 5; comp.attack.value = 0.002; comp.release.value = 0.18;
    this.master = c.createGain(); this.master.gain.value = this.volume; this.lp = c.createBiquadFilter(); this.lp.type = 'lowpass'; this.lp.frequency.value = 22000; this.sfx = c.createGain(); this.amb = c.createGain(); this.ui = c.createGain(); this.amb.gain.value = 0.5;
    this.sfx.connect(this.lp); this.amb.connect(this.lp); this.lp.connect(comp); this.ui.connect(comp); comp.connect(this.master); this.master.connect(c.destination);
    this.rev = c.createConvolver(); const n = c.sampleRate * 2.6, ir = c.createBuffer(2, n, c.sampleRate); for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch); let y = 0; for (let i = 0; i < n; i++) { const t = i / c.sampleRate; const k = 0.5 * Math.exp(-t * 1.2) + 0.04; y += ((Math.random() * 2 - 1) - y) * k; d[i] = y * Math.exp(-t * 2.5) * (t < 0.03 ? t / 0.03 : 1); } for (const e of [0.11, 0.19, 0.31, 0.47]) { const o = Math.floor((e + ch * 0.017) * c.sampleRate); for (let i = 0; i < 900; i++) d[o + i] += (Math.random() * 2 - 1) * 0.35 * Math.exp(-i / 260) * (1 - e); } }
    this.rev.buffer = ir; this.revIn = c.createGain(); this.revIn.gain.value = 0.5; this.revIn.connect(this.rev); this.rev.connect(this.lp);
    this.ringG = c.createGain(); this.ringG.gain.value = 0; this.ringG.connect(comp);
    const names = Object.keys(AUDIO); let done = 0; await Promise.all(names.map(async k => { try { this.buf[k] = await c.decodeAudioData(dataToBuffer(AUDIO[k])); } catch (e) { console.warn('[audio] decode failed:', k, e); } const f = ++done / names.length; for (const cb of this.progress) cb(f); })); this.ready = true;
  }
  /** Create/resume the context from a user gesture. Safe to call on every input event. */
  kick() { if (!this.ctx) { void this.init(() => {}).catch(e => { this.loading = undefined; console.warn('[audio]', e); }); return; } if (this.ctx.state !== 'running') void this.ctx.resume(); }
  status() { return !this.ctx ? 'off' : this.ctx.state === 'running' ? 'on' : 'blocked'; }
  resume() { void this.ctx?.resume(); }
  suspend() { void this.ctx?.suspend(); }
  setVolume(v: number) { this.volume = v; if (this.ctx) this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.05); }

  listen(cam: THREE.Camera, dt: number) {
    const c = this.ctx; if (!c) return; cam.getWorldPosition(this.ear); this.fwd.set(0, 0, -1).applyQuaternion(cam.getWorldQuaternion(new THREE.Quaternion())); this.up.set(0, 1, 0).applyQuaternion(cam.getWorldQuaternion(new THREE.Quaternion())); const l = c.listener, t = c.currentTime;
    if (l.positionX) { l.positionX.value = this.ear.x; l.positionY.value = this.ear.y; l.positionZ.value = this.ear.z; l.forwardX.value = this.fwd.x; l.forwardY.value = this.fwd.y; l.forwardZ.value = this.fwd.z; l.upX.value = this.up.x; l.upY.value = this.up.y; l.upZ.value = this.up.z; }
    else { l.setPosition(this.ear.x, this.ear.y, this.ear.z); l.setOrientation(this.fwd.x, this.fwd.y, this.fwd.z, this.up.x, this.up.y, this.up.z); }
    this.deaf = Math.max(0, this.deaf - dt * 0.75); const cutoff = this.deaf > 0.01 ? 22000 * Math.pow(0.22, Math.min(1, this.deaf)) : 22000; this.lp.frequency.setTargetAtTime(cutoff, t, 0.08); this.ringG.gain.setTargetAtTime(this.deaf > 0.5 ? (this.deaf - 0.5) * 0.018 : 0, t, 0.08); if (this.deaf < 0.02 && this.ring) { this.ring.stop(); this.ring2?.stop(); this.ring.disconnect(); this.ring2?.disconnect(); this.ring = this.ring2 = null; }
    for (const L of this.loops) { const d = L.pos.distanceTo(this.ear); if (dt > 0) { const v = (L.last.distanceTo(this.ear) - d) / dt; L.dop += (clamp(1 + v / SOUND, 0.7, 1.4) - L.dop) * Math.min(1, dt * 6); } L.last.copy(L.pos); L.p.positionX.value = L.pos.x; L.p.positionY.value = L.pos.y; L.p.positionZ.value = L.pos.z; L.f.frequency.value = this.air(d); L.src.playbackRate.value = L.rate * L.dop; }
    // the war elsewhere: sporadic far artillery and rifle fire on the horizon
    if (this.war > 0) { this.nextFar -= dt * this.war; if (this.nextFar < 0) { this.nextFar = rand(1.2, 7); const a = Math.random() * 6.28, d = rand(900, 2600), p = new THREE.Vector3(this.ear.x + Math.cos(a) * d, 20, this.ear.z + Math.sin(a) * d); const r = Math.random(); if (r < 0.4) { const n = 1 + Math.floor(Math.random() * 4); for (let i = 0; i < n; i++) this.farBoom(p, rand(0.25, 0.6), i * rand(0.4, 1.4)); } else { const mg = Math.random() < 0.5, n = mg ? 5 + Math.floor(Math.random() * 9) : 1 + Math.floor(Math.random() * 5), gap = mg ? 0.09 : rand(0.1, 0.5); for (let i = 0; i < n; i++) this.play(pick(mg ? ['mg_far0', 'mg_far1'] : ['ak_far0', 'ak_far1']), { pos: p, gain: rand(0.10, 0.2), delay: i * gap * rand(0.95, 1.05), raw: true, rate: rand(0.94, 1.03) }); } } }
  }
  private air(d: number) { return clamp(20000 * Math.exp(-d / 190) + 420, 300, 20000); }
  private farBoom(p: THREE.Vector3, g: number, delay: number) { this.play(pick(['exp_far0', 'exp_far1', 'exp_far2', 'art0', 'art1']), { pos: p, gain: g, delay, raw: true, rate: rand(0.7, 0.95) }); }

  /** Core one-shot. `raw` skips distance gain so pre-attenuated far recordings can be used as is. */
  play(name: string, o: { pos?: THREE.Vector3; gain?: number; rate?: number; delay?: number; ref?: number; raw?: boolean; wet?: number; bus?: 'ui'; lp?: number } = {}) {
    const c = this.ctx, b = this.buf[name]; if (!c || !b || this.muted) return;
    if (c.state !== 'running') { if (c.state === 'suspended' && c.currentTime - this._rt > 1) { this._rt = c.currentTime; void c.resume(); } return; } let gain = o.gain ?? 1, delay = o.delay ?? 0, freq = o.lp ?? 20000;
    if (o.pos) { const d = o.pos.distanceTo(this.ear); delay += d / SOUND; if (!o.raw) { const ref = o.ref ?? 4; gain *= ref / (ref + Math.max(0, d - ref)); freq = Math.min(freq, this.air(d)); } }
    const ui = o.bus === 'ui'; if (gain < 0.0025 || (!ui && this.voices > 32 && gain < 0.10) || (!ui && this.voices >= 48)) return;
    const s = c.createBufferSource(); s.buffer = b; s.playbackRate.value = o.rate ?? 1; const g = c.createGain(); g.gain.value = gain; let node: AudioNode = s; const nodes: AudioNode[] = [s, g]; if (freq < 18000) { const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = freq; f.Q.value = 0.3; s.connect(f); node = f; nodes.push(f); } node.connect(g);
    const out = ui ? this.ui : this.sfx; if (o.pos && o.pos.distanceToSquared(this.ear) > 0.6) { const p = c.createPanner(); p.panningModel = 'equalpower'; p.distanceModel = 'linear'; p.rolloffFactor = 0; p.positionX.value = o.pos.x; p.positionY.value = o.pos.y; p.positionZ.value = o.pos.z; g.connect(p); p.connect(out); nodes.push(p); } else g.connect(out);
    if (o.wet) { const w = c.createGain(); w.gain.value = o.wet; g.connect(w); w.connect(this.revIn); nodes.push(w); }
    this.voices++; s.onended = () => { this.voices = Math.max(0, this.voices - 1); for (const n of nodes) n.disconnect(); }; s.start(c.currentTime + delay);
  }

  /** Gun report built from the right recording for the range, plus the outdoor slap-back. */
  gun(kind: GunSound, pos: THREE.Vector3, own = false) {
    const d = pos.distanceTo(this.ear); const r = rand(0.96, 1.05); if (own) { const n = kind === 'ak' ? 'ak' + Math.floor(Math.random() * 4) : kind === 'mg' ? 'mg' + Math.floor(Math.random() * 3) : kind === 'svd' ? 'svd' + Math.floor(Math.random() * 2) : 'pistol'; this.play(n, { gain: kind === 'svd' ? 0.95 : 0.78, rate: r, wet: 0.5 }); return; }
    const bucket = `${kind}:${Math.round(pos.x / 8)}:${Math.round(pos.z / 8)}`, now = this.ctx?.currentTime ?? 0; if (this.voices > 24 && now - (this.shotAt.get(bucket) ?? -99) < (d < 75 ? 0.065 : 0.18)) return; this.shotAt.set(bucket, now); if (this.shotAt.size > 96) this.shotAt.delete(this.shotAt.keys().next().value!);
    const big = kind === 'mg' || kind === 'svd'; const close = clamp(1 - (d - 25) / 55, 0, 1), far = clamp((d - 170) / 260, 0, 1), mid = Math.max(0, 1 - close * 0.75) * (1 - far);
    if (close > 0) this.play(big ? 'mg' + Math.floor(Math.random() * 3) : 'ak' + Math.floor(Math.random() * 4), { pos, gain: close * 0.85, ref: 14, rate: r, wet: 0.3 });
    if (mid > 0 && (close < 0.65 || this.voices < 28)) this.play(big ? 'mg_mid0' : 'ak_mid' + Math.floor(Math.random() * 2), { pos, gain: mid * 0.9, ref: 26, rate: r, wet: 0.4 });
    if (far > 0 && (mid < 0.65 || this.voices < 28)) this.play(pick(big ? ['mg_far0', 'mg_far1'] : ['ak_far0', 'ak_far1']), { pos, gain: far * clamp(0.62 * (1 - (d - 200) / 2200), 0.08, 0.6), raw: true, rate: r });
  }
  explosion(pos: THREE.Vector3, size: number) {
    const d = pos.distanceTo(this.ear); const near = clamp(1 - (d - 60) / 160, 0, 1), far = clamp((d - 90) / 220, 0, 1); const big = size > 5;
    if (near > 0) { this.play(big ? pick(['exp0', 'exp1']) : 'exp2', { pos, gain: near * (big ? 1.25 : 0.9), ref: big ? 26 : 14, rate: rand(0.88, 1.06), wet: 0.55 }); if (d < 45) for (let i = 0; i < 5; i++) this.play(pick(['imp1', 'imp2']), { pos: new THREE.Vector3(pos.x + rand(-9, 9), pos.y, pos.z + rand(-9, 9)), gain: rand(0.2, 0.6), delay: rand(0.5, 2.1), rate: rand(0.7, 1.4), ref: 6 }); }
    if (far > 0) this.play(pick(['exp_far0', 'exp_far1', 'exp_far2']), { pos, gain: far * clamp((big ? 1 : 0.55) * (1 - (d - 90) / 2600), 0.08, 1), raw: true, rate: rand(0.8, 1), wet: 0.2 });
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
  stopAll() { for (const L of [...this.loops]) { this.loops.delete(L); try { L.src.stop(); } catch { /* noop */ } L.src.disconnect(); L.f.disconnect(); L.g.disconnect(); L.p.disconnect(); } this.deaf = 0; this.lastConcuss = -99; this.shotAt.clear(); if (this.ring) { this.ring.stop(); this.ring2?.stop(); this.ring.disconnect(); this.ring2?.disconnect(); this.ring = this.ring2 = null; } if (this.ctx && this.ringG) { this.ringG.gain.setValueAtTime(0, this.ctx.currentTime); this.lp.frequency.setValueAtTime(22000, this.ctx.currentTime); } }
}
