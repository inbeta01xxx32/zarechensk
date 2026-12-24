import * as THREE from 'three';

/** Uniforms shared by every world material; mutate `.value` once per frame and everything follows. */
export const U = {
  uTime: { value: 0 }, uSnow: { value: 0 }, uWet: { value: 0 }, uWind: { value: 1 }, uThermal: { value: 0 },
  uSunDir: { value: new THREE.Vector3(0.4, 0.6, 0.3).normalize() }, uFogSun: { value: new THREE.Color(0.7, 0.68, 0.62) },
  uFogG: { value: 0.0 }, uFogB: { value: 10 }, uFogH: { value: 14 }, uNear: { value: 110 }, uEye: { value: new THREE.Vector3() },
  /** Cosine-weighted sky / ground radiance for the cheap foliage lighting path. */
  uAmbS: { value: new THREE.Color(0.5, 0.52, 0.55) }, uAmbG: { value: new THREE.Color(0.2, 0.18, 0.15) },
  /** Two transient flash lights (muzzle, explosion). Costs one uniform branch when dark instead of two real point lights. */
  uFlA: { value: new THREE.Vector4(0, 0, 0, 20) }, uFlAc: { value: new THREE.Color(0, 0, 0) }, uFlB: { value: new THREE.Vector4(0, 0, 0, 40) }, uFlBc: { value: new THREE.Color(0, 0, 0) },
  /** Ratio between world and view-model projection so the weapon keeps natural proportions at any FOV. */
  uVM: { value: 1 },
};

const C = THREE.ShaderChunk as unknown as Record<string, string>;
C.fog_pars_vertex = `
#ifdef USE_FOG
  varying vec3 vFxW;
#endif`;
C.fog_vertex = `
#ifdef USE_FOG
  { vec4 fxw = vec4( transformed, 1.0 );
  #ifdef USE_INSTANCING
    fxw = instanceMatrix * fxw;
  #endif
  vFxW = ( modelMatrix * fxw ).xyz; }
#endif`;
C.fog_pars_fragment = `
#ifdef USE_FOG
  uniform vec3 fogColor; uniform float fogDensity; varying vec3 vFxW;
  uniform vec3 uSunDir, uFogSun; uniform float uFogG, uFogB, uFogH, uThermal, uHeat;
  uniform vec4 uFlA, uFlB; uniform vec3 uFlAc, uFlBc, uAmbS, uAmbG;
  vec3 fxPt( vec4 L, vec3 c, vec3 n, vec3 wp ) { vec3 d = L.xyz - wp; float q = dot( d, d ), w = max( 0., 1. - q / ( L.w * L.w ) ); return c * ( max( dot( n, d ) / sqrt( q + .001 ), 0. ) * .8 + .2 ) * w * w / ( q + .4 ); }
  vec3 fxFlash( vec3 n, vec3 wp ) { vec3 r = vec3( 0. ); if ( uFlAc.r > .003 ) r += fxPt( uFlA, uFlAc, n, wp ); if ( uFlBc.r > .003 ) r += fxPt( uFlB, uFlBc, n, wp ); return r; }
  vec3 fxFog( vec3 col, vec3 wp ) {
    vec3 fd = wp - cameraPosition; float D = length( fd ); vec3 v = fd / max( D, .001 );
    float dn = fogDensity * D; float f = exp( -dn - dn * dn * .35 );
    float k = v.y / uFogH; float I = abs( k * D ) < .001 ? D : ( 1. - exp( -clamp( k * D, -40., 40. ) ) ) / k;
    f *= exp( -min( uFogG * exp( -clamp( ( cameraPosition.y - uFogB ) / uFogH, -2., 20. ) ) * I, 30. ) );
    if ( uThermal > .5 ) { float l = dot( col, vec3( .33 ) ); l = .05 + .32 * l / ( l + .35 ); f = sqrt( f );
      return vec3( uHeat > .01 ? mix( .12, uHeat * ( .75 + l ), f ) : mix( .11, l, f ) ); }
    if ( f > .995 ) return col;
    float s = max( dot( v, uSunDir ), 0. ); float s2 = s * s; vec3 fc = mix( fogColor, uFogSun, s2 * s2 * s );
    return mix( fc, col, f );
  }
#endif`;
C.fog_fragment = `
#ifdef USE_FOG
  gl_FragColor.rgb = fxFog( gl_FragColor.rgb, vFxW );
#endif`;

// Shadow filter: 4-tap bilinear (radius ≤ 1.5) or 9-tap tent, replacing the ~20-tap stock kernel, with a soft fade at the edge of the map.
{
  const s = C.shadowmap_pars_fragment, a = s.indexOf('float getShadow('); let d = 0, k = s.indexOf('{', a); for (; k < s.length; k++) { if (s[k] === '{') d++; else if (s[k] === '}' && --d === 0) break; }
  C.shadowmap_pars_fragment = s.slice(0, a) + `
  #define FXT( i, j ) texture2DCompare( shadowMap, b + vec2( i, j ) * px, c.z )
  float getShadow( sampler2D shadowMap, vec2 shadowMapSize, float shadowIntensity, float shadowBias, float shadowRadius, vec4 shadowCoord ) {
    vec3 c = shadowCoord.xyz / shadowCoord.w; c.z += shadowBias; vec2 e = min( c.xy, 1. - c.xy ); float m = min( e.x, e.y );
    if ( m <= 0. || c.z > 1. ) return 1.;
    vec2 px = 1. / shadowMapSize, t = c.xy * shadowMapSize; float s;
    if ( shadowRadius > 1.5 ) { vec2 b = ( floor( t ) + .5 ) * px, f = fract( t ), g = 1. - f;
      s = ( ( FXT( -1, -1 ) * g.x + FXT( 0, -1 ) + FXT( 1, -1 ) * f.x ) * g.y + FXT( -1, 0 ) * g.x + FXT( 0, 0 ) + FXT( 1, 0 ) * f.x + ( FXT( -1, 1 ) * g.x + FXT( 0, 1 ) + FXT( 1, 1 ) * f.x ) * f.y ) * .25;
    } else { vec2 b = ( floor( t - .5 ) + .5 ) * px, f = fract( t - .5 ); s = mix( mix( FXT( 0, 0 ), FXT( 1, 0 ), f.x ), mix( FXT( 0, 1 ), FXT( 1, 1 ), f.x ), f.y ); }
    return mix( 1., mix( 1., s, smoothstep( 0., .07, m ) ), shadowIntensity );
  }` + s.slice(k + 1);
}

export type Shader = { uniforms: Record<string, { value: unknown }>; vertexShader: string; fragmentShader: string };
export interface FxOpt { heat?: number; snow?: number; wet?: number; key?: string; vm?: boolean; patch?: (s: Shader) => void; uniforms?: Record<string, { value: unknown }> }
const UPV = 'normalize( ( viewMatrix * vec4( 0., 1., 0., 0. ) ).xyz )';

/** Adds fog scattering, snow cover, wetness, flash lighting and thermal response to a stock three material. */
export function fx<T extends THREE.Material>(m: T, o: FxOpt = {}): T {
  const heat = { value: o.heat ?? 0 }; m.userData.heat = heat;
  const std = (m as unknown as THREE.MeshStandardMaterial).isMeshStandardMaterial, lam = (m as unknown as THREE.MeshLambertMaterial).isMeshLambertMaterial;
  m.onBeforeCompile = (s0) => {
    const s = s0 as unknown as Shader; Object.assign(s.uniforms, U, { uHeat: heat }, o.uniforms);
    if (std || lam) {
      if ((o.snow ?? 1) > 0) {
        const sn = (o.snow ?? 1).toFixed(2), wt = (o.wet ?? 1).toFixed(2);
        s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uSnow, uWet;')
          .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
          { float up = dot( normal, ${UPV} ); float sn = uSnow * ${sn} * smoothstep( .32, .72, up + ( diffuseColor.g - .3 ) * .35 );
            diffuseColor.rgb *= 1. - .34 * uWet * ${wt}; ${std ? `roughnessFactor = mix( roughnessFactor, roughnessFactor * .5 + .04, uWet * ${wt} * clamp( up + .35, 0., 1. ) ); roughnessFactor = mix( roughnessFactor, .82, sn );` : ''}
            diffuseColor.rgb = mix( diffuseColor.rgb, vec3( .78, .82, .88 ), sn ); }`);
      }
      s.fragmentShader = s.fragmentShader.replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\nreflectedLight.directDiffuse += diffuseColor.rgb * fxFlash( inverseTransformDirection( normal, viewMatrix ), vFxW );');
      if (lam) s.fragmentShader = s.fragmentShader.replace('#include <lights_fragment_begin>', `#include <lights_fragment_begin>\nirradiance += PI * mix( uAmbG, uAmbS, clamp( dot( normal, ${UPV} ) * .5 + .5, 0., 1. ) );`);
    }
    if (o.vm) s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float uVM;').replace('#include <project_vertex>', '#include <project_vertex>\ngl_Position.xy *= uVM; gl_Position.z = gl_Position.z * .08 - gl_Position.w * .92;');
    o.patch?.(s);
  };
  const key = `${o.key ?? ''}${o.snow ?? 1}_${o.wet ?? 1}${o.vm ? 'v' : ''}`;
  m.customProgramCacheKey = () => key;
  return m;
}
