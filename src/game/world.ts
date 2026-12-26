import * as THREE from 'three';
import { loadAssets, models, flatten } from './assets';
import { Land, type LandData } from './land';
import LandWorker from './land.worker?worker&inline';
import { Phys } from './phys';
import { Terrain } from './terrain';
import { Sky, SKIES, type SkyId, type Weather } from './sky';
import { Flora } from './flora';
import { Effects } from './effects';
import { Builder } from './build';
import { Post } from './post';
import { U, fx } from './fx';
import { droneModel, grenadeGeo, initModels, mats, vehicleModel, wheelGeo } from './models';
import { initRig, Rig, setAkLo } from './rig';
import { clamp, nextFrame } from './util';

export type Quality = 'low' | 'medium' | 'high' | 'ultra';
export const TIERS: Quality[] = ['low', 'medium', 'high', 'ultra'];
/** mp: internal pixel budget in megapixels. every: shadow map refresh interval in frames. */
interface Preset { mp: number; msaa: number; hdr: boolean; shadow: number; sr: number; every: number; soft: boolean; grass: number; gr: number; near: number; ao: boolean; bloom: boolean; far: number; trees: number; parts: number; det: number; wx: number; an: number; bn: number }
/** Per-phase load timings, printed with console.debug so a slow load can be read off the console. */
const DEBUG_LOAD = true;

const Q: Record<Quality, Preset> = {
  low: { mp: 0.8, msaa: 0, hdr: false, shadow: 1024, sr: 40, every: 3, soft: false, grass: 6500, gr: 30, near: 46, ao: false, bloom: false, far: 460, trees: 1000, parts: 0.5, det: 0.85, wx: 2500, an: 2, bn: 3 },
  medium: { mp: 1.35, msaa: 2, hdr: false, shadow: 1536, sr: 56, every: 2, soft: false, grass: 13500, gr: 42, near: 66, ao: false, bloom: true, far: 720, trees: 2000, parts: 0.75, det: 1.0, wx: 4000, an: 2, bn: 4 },
  high: { mp: 2.1, msaa: 4, hdr: true, shadow: 2048, sr: 74, every: 2, soft: true, grass: 22000, gr: 54, near: 90, ao: true, bloom: true, far: 1100, trees: 4500, parts: 1, det: 1.25, wx: 6000, an: 4, bn: 5 },
  ultra: { mp: 3.7, msaa: 4, hdr: true, shadow: 4096, sr: 100, every: 1, soft: true, grass: 34000, gr: 68, near: 125, ao: true, bloom: true, far: 1800, trees: 6000, parts: 1.25, det: 1.5, wx: 7000, an: 8, bn: 5 },
};
interface TimerExt { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number }

/** Renderer plus every static system; one instance lives for the whole page session. */
export class World {
  gl: THREE.WebGLRenderer; scene = new THREE.Scene(); cam = new THREE.PerspectiveCamera(64, 1.6, 0.06, 5200); land = new Land(); phys = new Phys(this.land); terrain!: Terrain; sky!: Sky; flora!: Flora; fx = new Effects(this.land); build!: Builder; post: Post; q = Q.medium; quality: Quality = 'medium'; auto: Quality = 'medium'; isAuto = true; scale = 1; resScale = 1; far = 1200; dynRes = true; vmFov = 52; exposure = 1; private fr = 0;
  private ring = new Float32Array(48); private ri = 0; private rn = 0; private acc = 0; private good = 0; private wait = 5; private raised = false; private slow = 0; private menuOn = false; private savedPost: { ao: boolean; bloom: boolean; samples: number } | null = null; private ext: TimerExt | null = null; private tq: WebGLQuery | null = null; gpuMs = 0; private ft = 16.7; private inited = false;
  constructor(canvas: HTMLCanvasElement) {
    this.gl = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false }); this.gl.shadowMap.enabled = true; this.gl.shadowMap.type = THREE.PCFSoftShadowMap; this.gl.shadowMap.autoUpdate = false; this.gl.info.autoReset = false; this.gl.toneMapping = THREE.NoToneMapping; this.post = new Post(this.gl); this.ext = this.gl.getContext().getExtension('EXT_disjoint_timer_query_webgl2') as TimerExt | null;
    addEventListener('resize', () => { if (this.inited) this.resize(); });
  }
  /**
   * Terrain in a worker, assets in parallel.
   *
   * Generation is 4–10 s of noise on one core and the asset set is 23 MB of models and textures. They do
   * not depend on each other, so they run at the same time: the worker samples the heightmap while the
   * browser streams and decodes the assets, and the main thread builds the model set in between. If the
   * worker cannot start (no module workers, or a single-file build without them) it falls back to the
   * same code on the main thread.
   */
  private landJob(): Promise<LandData> {
    try {
      const w = new LandWorker();
      return new Promise<LandData>((res, rej) => {
        // a worker that never answers must not hang the load: fall back to the main thread instead
        const kill = setTimeout(() => { rej(new Error('terrain worker timed out')); w.terminate(); }, 45000);
        w.onmessage = (e: MessageEvent<LandData>) => { clearTimeout(kill); res(e.data); w.terminate(); };
        w.onerror = () => { clearTimeout(kill); rej(new Error('terrain worker failed')); w.terminate(); };
        w.postMessage('go');
      });
    } catch (e) { return Promise.reject(e); }
  }

  async init(progress: (f: number, l: string) => void) {
    const t0 = performance.now();
    const job = this.landJob().catch(() => { const l = new Land(); l.generate(); return l.data(); });
    await loadAssets((f, l) => progress(f * 0.4, 'Unpacking ' + l.toLowerCase())); progress(0.42, 'Surveying 16 km² of terrain'); await nextFrame();
    initModels(); initRig(); setAkLo(fx(flatten(models.akm).mat.clone(), { key: 'akm', snow: 0 }));
    this.land.adopt(await job);
    if (DEBUG_LOAD) console.debug(`[load] terrain ready at ${Math.round(performance.now() - t0)} ms`);
    progress(0.54, 'Building settlements'); await nextFrame();
    this.build = new Builder(this.land, this.phys); this.build.settle(); await nextFrame(); this.build.finish(); if (DEBUG_LOAD) console.debug(`[load] settlements at ${Math.round(performance.now() - t0)} ms`);
    progress(0.66, 'Planting forests'); await nextFrame(); this.sky = new Sky(this.scene, this.gl); this.terrain = new Terrain(this.land, this.gl); this.flora = new Flora(this.land, this.phys, this.gl); this.flora.placePending(); this.flora.bindTerrain(this.terrain.hTex, this.terrain.ctrlTex); this.scene.add(this.terrain.group, this.flora.group, this.build.group, this.fx.group, this.cam);
    if (DEBUG_LOAD) console.debug(`[load] forests at ${Math.round(performance.now() - t0)} ms`);
    progress(0.74, 'Compiling shaders'); await nextFrame(); this.env('overcast', 'clear', false); this.setQuality('medium'); await this.prewarm(); if (DEBUG_LOAD) console.debug(`[load] shaders compiled at ${Math.round(performance.now() - t0)} ms`);
    progress(0.86, 'Calibrating to your graphics hardware'); await nextFrame(); this.auto = this.calibrate(); this.setQuality(this.auto, true); this.inited = true;
    if (DEBUG_LOAD) console.debug(`[load] ready at ${Math.round(performance.now() - t0)} ms`);
  }
  /** Touch every material once so nothing compiles in the middle of a fight. */
  private async prewarm() {
    const c = this.cam; c.position.set(-420, this.land.h(-420, -120) + 2, -120); c.rotation.set(0, -1.57, 0, 'YXZ'); c.updateMatrixWorld(); const g = new THREE.Group(), x = c.position.x + 7, y = c.position.y - 1, z = c.position.z; const add = (geo: THREE.BufferGeometry, m: THREE.Material, dz: number) => { const e = new THREE.Mesh(geo, m); e.position.set(x + 4, y, z + dz); e.castShadow = e.receiveShadow = true; g.add(e); };
    const rigs = [new Rig(0), new Rig(1)]; rigs.forEach((r, i) => { r.setGun(i ? 'pkm' : 'ak'); r.place(x, y - 0.6, z + i * 1.2, 0); r.pose(0.1, { speed: 0, fwd: 1, crouch: 0, prone: 0, aim: 1, pitch: 0, gun: i ? 'pkm' : 'ak', reload: 0, lean: 0, flinch: 0 }); g.add(r.mesh, r.gun); });
    for (const [i, k] of (['tank', 'bmp', 'uaz', 'truck', 'humvee'] as const).entries()) { const v = vehicleModel(k); add(v.hull, i % 2 ? mats.veh2 : mats.veh, -8 + i * 5); add(v.hull, mats.wreck, -7 + i * 5); for (const w of v.wheels.slice(0, 1)) add(wheelGeo(w.r, w.w), mats.veh, 3); } for (const k of ['fpv', 'fiber', 'recon', 'bomber'] as const) add(droneModel(k).body, mats.drone, 0); add(grenadeGeo(), mats.gun, 1);
    this.scene.add(g); for (let k = 0; k < 8; k++) this.fx.spawn(k, x, y, z, 0, 1, 0, 3, 0.4, 1, 1, 1, 1, 0.5, 0, 0, k === 3 || k === 6 ? 1 : 0); this.fx.hole(new THREE.Vector3(x, y, z), new THREE.Vector3(0, 0, 1), 0.1); this.fx.setTracers(1, (_, a, b) => { a.set([x, y, z, 0.03]); b.set([x + 1, y, z, 1]); }); const wx = this.fx.wx.visible; this.fx.wx.visible = true; this.fx.flush(0.001, () => 0);
    this.gl.setRenderTarget(this.post.rt); try { await this.gl.compileAsync(this.scene, c); } catch { /* falls back to synchronous compilation */ } this.gl.setRenderTarget(null); this.render(0.016, c.position); this.sync();
    this.fx.wx.visible = wx; this.fx.setTracers(0, () => {}); this.scene.remove(g); rigs.forEach(r => r.skel.dispose()); await nextFrame();
  }
  private sync() { const gl = this.gl.getContext(); gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4)); this.gl.resetState(); }
  /** Times real frames of a heavy view on this GPU and picks the richest preset that leaves headroom at 60 Hz. */
  private calibrate(): Quality { const t = (n: number) => { this.render(0.016, this.cam.position); this.sync(); const a = performance.now(); for (let i = 0; i < n; i++) this.render(0.016, this.cam.position); this.sync(); return (performance.now() - a) / n; }; const first = t(1); if (first > 90) return 'low'; const ms = t(4); this.gpuMs = ms; return ms < 4.2 ? 'high' : ms < 10.5 ? 'medium' : 'low'; }

  env(id: SkyId, w: Weather, winter: boolean) {
    this.sky.set(id, w, winter); const l = id === 'night' ? 0.05 : id === 'dusk' ? 0.6 : 1; const lit = (id === 'dusk' ? [0.95, 0.68, 0.5] : id === 'night' ? [0.03, 0.035, 0.05] : id === 'day' ? [1.25, 1.2, 1.1] : [0.85, 0.86, 0.88]) as [number, number, number]; (this.fx.mat.uniforms.uLit.value as THREE.Color).setRGB(...lit); this.fx.setWeather(w === 'rain' ? 'rain' : w === 'snow' ? 'snow' : 'none', l); this.post.u.ex.value = SKIES[id].exp * this.exposure; U.uWind.value = w === 'rain' ? 2 : w === 'snow' ? 1.4 : 1; this.reach();
  }
  /** Nothing is drawn past the distance at which fog has fully absorbed it. */
  private reach() { const d = 2.4 / (this.scene.fog as THREE.FogExp2).density; this.far = Math.min(this.q.far, d); this.flora.treeFar = Math.min(this.q.trees, d); this.flora.dirty = true; }
  setQuality(q: Quality, force = false) { if (q === this.quality && this.inited && !force) return; this.quality = q; const s = this.q = Q[q]; if (!this.sky) return; this.sky.setShadow(s.shadow, s.sr, s.soft); this.flora.setGrass(s.grass, s.gr); this.flora.shadowR = s.sr; U.uNear.value = s.near; this.post.samples = s.msaa; this.post.compact = !s.hdr; this.post.useAO = s.ao; this.post.useBloom = s.bloom; this.post.bloomN = s.bn; this.post.u.fxaa.value = s.msaa ? 0 : 1; this.fx.quality = s.parts; this.fx.setWeatherCount(s.wx); this.terrain.detail = s.det; this.terrain.setAniso(s.an); this.scale = 1; this.good = 0; this.wait = 5; this.reach(); this.resize(); }
  /**
   * Cheap mode for the attract loop behind the main menu.
   *
   * The menu used to render the whole battlefield at gameplay quality, at full resolution, with
   * ambient occlusion, bloom, MSAA and a shadow pass every few frames, at display refresh rate. That
   * is a lot of GPU for a backdrop nobody is playing on, and it starved the compositor, which is why
   * the menu — and the rest of the browser — felt sluggish. In this mode the menu gets 62 % of the
   * pixels, no post-processing and frozen shadows, and the caller caps it at 30 fps.
   */
  menu(on: boolean) {
    if (on === this.menuOn) return;
    this.menuOn = on; if (!this.sky) return;
    if (on) {
      this.savedPost = { ao: this.post.useAO, bloom: this.post.useBloom, samples: this.post.samples };
      this.post.useAO = false; this.post.useBloom = false; this.post.samples = 0;
      this.flora.setGrass(0, this.q.gr);
    } else if (this.savedPost) {
      this.post.useAO = this.savedPost.ao; this.post.useBloom = this.savedPost.bloom; this.post.samples = this.q.msaa;
      this.flora.setGrass(this.q.grass, this.q.gr); this.savedPost = null;
    }
    this.resize();
  }

  /** Manual render-resolution multiplier (user setting), independent of the dynamic governor. */
  setRes(v: number) { v = Math.max(0.4, Math.min(2, v)); if (Math.abs(v - this.resScale) < 0.001) return; this.resScale = v; this.resize(); }
  /** User brightness multiplier, layered on top of the per-sky photographic exposure. */
  setExposure(v: number) { this.exposure = Math.max(0.3, Math.min(2.2, v)); if (this.sky) this.post.u.ex.value = SKIES[this.sky.id].exp * this.exposure; }
  resize() { const c = this.gl.domElement, w = c.clientWidth || innerWidth, h = c.clientHeight || innerHeight; const d = Math.min(devicePixelRatio || 1, 2), px = w * h * d * d; const pr = d * Math.min(1, Math.sqrt(this.q.mp * 1e6 / px)) * this.scale * this.resScale * (this.menuOn ? 0.62 : 1); this.gl.setPixelRatio(1); const W = Math.max(320, Math.round(w * pr)), H = Math.max(180, Math.round(h * pr)); if (this.post.rt && this.post.w === W && this.post.h === H && this.post.rt.samples === this.post.samples) return; this.gl.setSize(W, H, false); this.post.resize(W, H); this.cam.aspect = w / h; this.cam.updateProjectionMatrix(); }
  /** Resolution governor driven by delivered frame intervals (plus GPU timers where the browser exposes them). */
  govern(ms: number) {
    if (ms > 220 || ms <= 0) return; this.ft += (ms - this.ft) * 0.07; this.ring[this.ri] = ms; this.ri = (this.ri + 1) % 48; this.rn = Math.min(48, this.rn + 1); this.acc += ms; if (!this.dynRes || this.acc < 800 || this.rn < 12) return; this.acc = 0;
    const p = Float32Array.from(this.ring.subarray(0, this.rn)).sort()[Math.floor(this.rn * 0.6)]; this.rn = this.ri = 0; let s = this.scale;
    if (p > 19.5) { s *= clamp(Math.sqrt(16 / p), 0.74, 0.94); this.good = 0; if (this.raised) { this.wait = Math.min(90, this.wait * 2); this.raised = false; } this.slow = this.scale < 0.8 && p > 23 ? this.slow + 1 : 0; if (this.isAuto && this.slow > (this.scale < 0.6 ? 1 : 3) && this.quality !== 'low') { this.slow = 0; this.setQuality(TIERS[TIERS.indexOf(this.quality) - 1]); return; } }
    else if (p < 17.6 && s < 1) { this.good += 0.8; if (this.gpuMs > 0 && this.ext ? this.gpuMs < 10.5 && this.good > 1.5 : this.good > this.wait) { s *= 1.09; this.good = 0; this.raised = true; } }
    s = clamp(s, 0.5, 1); if (Math.abs(s - this.scale) > 0.025) { this.scale = s; this.resize(); }
  }
  fps() { return 1000 / Math.max(1, this.ft); }
  /** Smoothed frame time in milliseconds, for the on-screen performance readout. */
  get frameMs() { return this.ft; }
  private poll() { const gl = this.gl.getContext() as WebGL2RenderingContext, e = this.ext; if (!e || !this.tq || !gl.getQueryParameter(this.tq, gl.QUERY_RESULT_AVAILABLE)) return; if (!gl.getParameter(e.GPU_DISJOINT_EXT)) { const ms = gl.getQueryParameter(this.tq, gl.QUERY_RESULT) / 1e6; this.gpuMs = this.gpuMs ? this.gpuMs + (ms - this.gpuMs) * 0.2 : ms; } gl.deleteQuery(this.tq); this.tq = null; }
  private fwd = new THREE.Vector3();
  /** Suspends the adaptive governor for a few seconds (used while the user is setting resolution manually). */
  holdRes(sec = 4) { this.acc = -sec * 1000; }
  render(dt: number, focus: THREE.Vector3) {
    U.uTime.value += dt; this.cam.updateMatrixWorld(); const f = this.fwd.set(0, 0, -1).applyQuaternion(this.cam.quaternion); U.uVM.value = Math.tan(this.cam.fov * Math.PI / 360) / Math.tan(this.vmFov * Math.PI / 360); this.sky.update(focus, f); this.terrain.update(this.cam.position, 1.4); this.flora.update(this.cam, dt); this.fr++; if (this.fr % 10 === 1) this.build.cull(this.cam.position, this.far, this.q.sr); this.fx.flush(dt, (x, z, y) => this.phys.floor(x, z, y, 0.3)); this.gl.shadowMap.needsUpdate = this.menuOn ? this.fr % 60 === 1 || this.fr < 4 : this.fr % this.q.every === 0 || this.fr < 4; this.gl.info.reset(); this.post.u.time.value = U.uTime.value % 100;
    this.poll(); const gl = this.gl.getContext() as WebGL2RenderingContext, q = this.ext && !this.tq ? gl.createQuery() : null; if (q) { gl.beginQuery(this.ext!.TIME_ELAPSED_EXT, q); this.tq = q; } this.post.render(this.scene, this.cam); if (q) gl.endQuery(this.ext!.TIME_ELAPSED_EXT);
  }
}
