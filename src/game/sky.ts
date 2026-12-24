import * as THREE from 'three';
import { U } from './fx';
import { tex } from './assets';

export type SkyId = 'overcast' | 'day' | 'dusk' | 'night' | 'mist';
export type Weather = 'clear' | 'rain' | 'snow' | 'fog';
interface Preset { u: number; v: number; sun: number; col: [number, number, number]; env: number; sky: number; fog: number; fogSun: [number, number, number]; exp: number; label: string }
export const SKIES: Record<SkyId, Preset> = {
  overcast: { u: 0.504, v: 0.281, sun: 2.0, col: [1, 0.95, 0.87], env: 2.5, sky: 1.2, fog: 0.00062, fogSun: [0.62, 0.62, 0.62], exp: 1.05, label: 'Overcast noon' },
  day: { u: 0.594, v: 0.227, sun: 4.4, col: [1, 0.94, 0.84], env: 1.35, sky: 1.0, fog: 0.00036, fogSun: [0.85, 0.86, 0.86], exp: 0.92, label: 'Clear day' },
  dusk: { u: 0.641, v: 0.449, sun: 2.4, col: [1, 0.58, 0.3], env: 1.25, sky: 0.95, fog: 0.00068, fogSun: [1.05, 0.62, 0.34], exp: 1.0, label: 'Sunset' },
  night: { u: 0.617, v: 0.33, sun: 0.16, col: [0.55, 0.7, 1], env: 0.09, sky: 0.045, fog: 0.0009, fogSun: [0.012, 0.016, 0.022], exp: 1.15, label: 'Night' },
  mist: { u: 0.59, v: 0.24, sun: 1.4, col: [1, 0.96, 0.88], env: 1.35, sky: 0.85, fog: 0.0021, fogSun: [0.8, 0.78, 0.74], exp: 1.0, label: 'Morning mist' },
};

export class Sky {
  sun = new THREE.DirectionalLight(0xffffff, 2); mesh: THREE.Mesh; private mat: THREE.ShaderMaterial; exposure = 1; id: SkyId = 'overcast'; weather: Weather = 'clear'; flash = 0; private envRT: THREE.WebGLRenderTarget | null = null;
  constructor(private scene: THREE.Scene, private gl: THREE.WebGLRenderer) {
    this.mat = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false, uniforms: { t: { value: null }, k: { value: 1 }, haze: { value: new THREE.Color() }, hz: { value: 0.08 }, uThermal: U.uThermal, uSunDir: U.uSunDir, uFogSun: U.uFogSun, flat: { value: 0 } },
      vertexShader: 'varying vec3 d; void main(){ d = position; vec4 p = projectionMatrix * vec4( mat3( modelViewMatrix ) * position, 1. ); gl_Position = p.xyww; gl_Position.z *= .99999; }',
      fragmentShader: `uniform sampler2D t; uniform float k, hz, uThermal, flat_; uniform vec3 haze, uSunDir, uFogSun; varying vec3 d;
        void main(){ vec3 v = normalize( d ); float e = asin( clamp( v.y, -1., 1. ) ) / 3.14159265; vec2 q = vec2( atan( v.z, v.x ) / 6.2831853 + .5, clamp( e / .5, .004, .996 ) );
        vec3 c = textureGrad( t, q, vec2( 0. ), vec2( 0. ) ).rgb * k; vec3 h = mix( haze, uFogSun, pow( max( dot( v, uSunDir ), 0. ), 5. ) ); c = mix( h, c, smoothstep( -.01, hz, e ) * ( 1. - flat_ ) );
        if ( uThermal > .5 ) c = vec3( .03 + .05 * smoothstep( .1, 0., e ) ); gl_FragColor = vec4( c, 1. ); }`,
    });
    this.mat.uniforms.flat_ = this.mat.uniforms.flat;
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(100, 48, 24), this.mat); this.mesh.frustumCulled = false; this.mesh.renderOrder = 10; scene.add(this.mesh);
    const s = this.sun; s.castShadow = true; s.shadow.bias = -0.0004; s.shadow.normalBias = 0.035; s.shadow.camera.near = 1; s.shadow.camera.far = 420; scene.add(s, s.target);
    scene.fog = new THREE.FogExp2(0x999999, 0.001);
  }
  setShadow(size: number, range: number, soft = true) { const s = this.sun.shadow; s.radius = soft ? 2 : 1; s.mapSize.set(size, size); s.map?.dispose(); s.map = null; const c = s.camera; c.left = c.bottom = -range; c.right = c.top = range; c.updateProjectionMatrix(); this.range = range; this.texel = range * 2 / size; }
  range = 90; private texel = 0.1;
  set(id: SkyId, weather: Weather, winter: boolean) {
    this.id = id; this.weather = weather; const p = SKIES[id], t = tex['sky_' + id]; const a = (p.u - 0.5) * Math.PI * 2, el = (0.5 - p.v) * Math.PI; U.uSunDir.value.set(Math.cos(a) * Math.cos(el), Math.sin(el), Math.sin(a) * Math.cos(el)).normalize();
    // horizon colour from the photograph itself so fog and sky always agree
    const im = t.image as HTMLImageElement, cv = document.createElement('canvas'); cv.width = 64; cv.height = 1; const c = cv.getContext('2d')!; c.drawImage(im, 0, im.height * 0.86, im.width, im.height * 0.1, 0, 0, 64, 1); const px = c.getImageData(0, 0, 64, 1).data; const hz = new THREE.Color(0, 0, 0), q = new THREE.Color();
    for (let i = 0; i < 64; i++) { q.setRGB(px[i * 4] / 255, px[i * 4 + 1] / 255, px[i * 4 + 2] / 255, THREE.SRGBColorSpace); hz.add(q); } hz.multiplyScalar(p.sky / 64);
    const l = hz.r * 0.3 + hz.g * 0.6 + hz.b * 0.1; hz.lerp(q.setRGB(l * 0.98, l, l * 1.03), id === 'dusk' ? 0.3 : 0.55); const bad = weather === 'rain' || weather === 'snow' || weather === 'fog';
    this.mat.uniforms.t.value = t; this.mat.uniforms.k.value = p.sky * (bad ? 0.82 : 1); this.mat.uniforms.haze.value.copy(hz); this.mat.uniforms.flat.value = weather === 'fog' ? 0.85 : weather === 'snow' ? 0.5 : id === 'mist' ? 0.4 : 0; this.mat.uniforms.hz.value = id === 'mist' ? 0.2 : 0.075;
    const f = this.scene.fog as THREE.FogExp2; f.color.copy(hz); f.density = p.fog * (weather === 'fog' ? 9 : weather === 'snow' ? 4.2 : weather === 'rain' ? 2.6 : 1); U.uFogSun.value.setRGB(...p.fogSun); if (bad) U.uFogSun.value.lerp(hz, 0.75);
    U.uFogG.value = weather === 'fog' ? 0.012 : id === 'mist' ? 0.006 : id === 'dusk' ? 0.0011 : 0.0005; U.uFogB.value = 12; U.uFogH.value = 9;
    U.uSnow.value = winter ? 1 : 0; U.uWet.value = weather === 'rain' ? 1 : winter ? 0 : id === 'overcast' ? 0.45 : id === 'mist' ? 0.6 : id === 'night' ? 0.4 : 0.12;
    this.sun.color.setRGB(...p.col); this.sun.intensity = p.sun * (weather === 'clear' ? 1 : 0.35); this.exposure = p.exp;
    // cosine-weighted sky radiance for the cheap foliage lighting
    { const w = 32, h = 12; cv.width = w; cv.height = h; c.drawImage(im, 0, 0, im.width, im.height * 0.97, 0, 0, w, h); const d = c.getImageData(0, 0, w, h).data, acc = new THREE.Color(0, 0, 0), k = p.sky * (bad ? 0.82 : 1), fl = this.mat.uniforms.flat.value as number; let W = 0;
      for (let y = 0; y < h; y++) { const e = (1 - (y + 0.5) / h) * Math.PI / 2, ww = Math.cos(e) * Math.sin(e); for (let x = 0; x < w; x++) { const i = (y * w + x) * 4; q.setRGB(d[i] / 255, d[i + 1] / 255, d[i + 2] / 255, THREE.SRGBColorSpace).multiplyScalar(k).lerp(hz, fl); acc.add(q.multiplyScalar(ww)); W += ww; } }
      U.uAmbS.value.copy(acc).multiplyScalar(p.env / W); U.uAmbG.value.set(winter ? 0xa8b0ba : 0x6a6050).multiplyScalar(p.sky * p.env * 0.9); }
    // image based lighting
    const s = new THREE.Scene(); const m = new THREE.Mesh(new THREE.SphereGeometry(50, 48, 24), this.mat); s.add(m); const g = new THREE.Mesh(new THREE.CircleGeometry(49, 32), new THREE.MeshBasicMaterial({ color: winter ? 0xa8b0ba : 0x6a6050 })); (g.material as THREE.MeshBasicMaterial).color.multiplyScalar(p.sky); g.rotation.x = -Math.PI / 2; g.position.y = -2.5; s.add(g);
    const pm = new THREE.PMREMGenerator(this.gl); const th = U.uThermal.value; U.uThermal.value = 0; const rt = pm.fromScene(s, 0.02, 0.1, 100); U.uThermal.value = th; pm.dispose(); this.scene.environment = rt.texture; this.scene.environmentIntensity = p.env; this.envRT?.dispose(); this.envRT = rt; this.baseEnv = p.env;
  }
  baseEnv = 1;
  /** Texel-snapped shadow frustum around the focus point. */
  update(eye: THREE.Vector3, fwd: THREE.Vector3) {
    this.mesh.position.copy(eye); this.mesh.updateMatrixWorld(); const d = U.uSunDir.value, s = this.sun; const f = this.range * 0.55; let x = eye.x + fwd.x * f, z = eye.z + fwd.z * f; const k = this.texel * 4; x = Math.round(x / k) * k; z = Math.round(z / k) * k; const y = Math.round(Math.min(eye.y, 60) / 4) * 4;
    s.target.position.set(x, y, z); s.position.set(x + d.x * 200, y + d.y * 200, z + d.z * 200); s.target.updateMatrixWorld(); s.updateMatrixWorld();
  }
}
