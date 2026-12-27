import * as THREE from 'three';

const VS = 'varying vec2 v; void main(){ v = uv; gl_Position = vec4( position.xy, 0., 1. ); }';
export const enum View { Normal, NVG, FPV, Thermal, Recon }

/** HDR target → half-res AO → bloom pyramid → a single composite with grading and sensor simulation. */
export class Post {
  rt!: THREE.WebGLRenderTarget; private ao!: THREE.WebGLRenderTarget; private b: THREE.WebGLRenderTarget[] = []; private q: THREE.Mesh; private sc = new THREE.Scene(); private cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private mAO: THREE.ShaderMaterial; private mDn: THREE.ShaderMaterial; private mUp: THREE.ShaderMaterial; private mC: THREE.ShaderMaterial; useAO = true; useBloom = true; samples = 4; compact = false; bloomN = 5; w = 1; h = 1;
  u: Record<string, { value: any }>;
  constructor(private gl: THREE.WebGLRenderer) {
    const M = (fs: string, u: Record<string, { value: unknown }>) => new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: fs, uniforms: u, depthTest: false, depthWrite: false });
    this.mAO = M(`uniform sampler2D tD; uniform vec2 px; uniform vec2 nf; uniform vec2 pr; varying vec2 v;
      float lz( vec2 u ) { float d = texture2D( tD, u ).r; return nf.x * nf.y / ( nf.y - d * ( nf.y - nf.x ) ); }
      vec3 vp( vec2 u ) { float z = lz( u ); return vec3( ( u * 2. - 1. ) * pr * z, z ); }
      void main(){ vec3 p = vp( v ); if ( p.z > 90. || p.z < .068 ) { gl_FragColor = vec4( 1. ); return; } vec3 a = vp( v + vec2( px.x, 0. ) ), b = vp( v - vec2( px.x, 0. ) ), c = vp( v + vec2( 0., px.y ) ), d = vp( v - vec2( 0., px.y ) );
      vec3 dx = abs( a.z - p.z ) < abs( b.z - p.z ) ? a - p : p - b; vec3 dy = abs( c.z - p.z ) < abs( d.z - p.z ) ? c - p : p - d; vec3 n = normalize( cross( dy, dx ) ); n = n.z > 0. ? -n : n;
      float R = clamp( .55 / p.z, .004, .11 ); float ph = fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( .06711056, .00583715 ) ) ) ) * 6.283; float o = 0.;
      for ( int i = 0; i < 8; i++ ) { float t = ( float( i ) + .6 ) / 8.; float g = ph + float( i ) * 2.39996; vec3 s = vp( v + vec2( cos( g ), sin( g ) * pr.x / pr.y ) * R * t ) - p; float l = length( s ); o += max( 0., dot( s, n ) / ( l + .002 ) - .12 ) * smoothstep( 1.5, .15, l ); }
      gl_FragColor = vec4( vec3( clamp( 1. - o * .26, 0., 1. ) ), 1. ); }`, { tD: { value: null }, px: { value: new THREE.Vector2() }, nf: { value: new THREE.Vector2() }, pr: { value: new THREE.Vector2() } });
    this.mDn = M('uniform sampler2D t; uniform vec2 px; uniform float th; varying vec2 v; vec3 s( vec2 o ) { vec3 c = min( texture2D( t, v + o * px ).rgb, vec3( 24. ) ); if ( th > 0. ) { float l = max( c.r, max( c.g, c.b ) ); c *= smoothstep( th, th * 2.2, l ); } return c; } void main(){ gl_FragColor = vec4( s( vec2( 0. ) ) * .5 + ( s( vec2( 1., 1. ) ) + s( vec2( -1., 1. ) ) + s( vec2( 1., -1. ) ) + s( vec2( -1., -1. ) ) ) * .125, 1. ); }', { t: { value: null }, px: { value: new THREE.Vector2() }, th: { value: 0 } });
    this.mUp = M('uniform sampler2D t, hi; uniform vec2 px; varying vec2 v; void main(){ vec3 c = vec3( 0. ); for ( int i = -1; i < 2; i++ ) for ( int j = -1; j < 2; j++ ) c += texture2D( t, v + vec2( float( i ), float( j ) ) * px ).rgb * ( i == 0 ? 2. : 1. ) * ( j == 0 ? 2. : 1. ) / 16.; gl_FragColor = vec4( c + texture2D( hi, v ).rgb, 1. ); }', { t: { value: null }, hi: { value: null }, px: { value: new THREE.Vector2() } });
    this.u = { t: { value: null }, tA: { value: null }, tB: { value: null }, px: { value: new THREE.Vector2() }, ex: { value: 1 }, time: { value: 0 }, mode: { value: 0 }, sig: { value: 1 }, hurt: { value: 0 }, supp: { value: 0 }, white: { value: 0 }, sat: { value: 1.0 }, bl: { value: 0.09 }, aoK: { value: 1 }, scope: { value: 0 }, asp: { value: 1.6 }, fxaa: { value: 0 }, gopro: { value: 0 }, tint: { value: new THREE.Vector3(1, 1, 1) }, dead: { value: 0 } };
    this.mC = M(`uniform sampler2D t, tA, tB; uniform vec2 px; uniform float fxaa, ex, time, mode, sig, hurt, supp, white, sat, bl, aoK, scope, asp, dead, gopro; uniform vec3 tint; varying vec2 v;
      float h( vec2 p ) { vec3 q = fract( vec3( p.xyx ) * .1031 ); q += dot( q, q.yzx + 33.33 ); return fract( ( q.x + q.y ) * q.z ); }
      vec3 aces( vec3 x ) { x *= .62; return clamp( ( x * ( 2.51 * x + .03 ) ) / ( x * ( 2.43 * x + .59 ) + .14 ), 0., 1. ); }
      void main(){ vec2 u = v; vec2 c = v - .5; float n = 1. - sig;
      if ( mode > 1.5 && mode < 2.5 ) { float ln = floor( v.y * 288. ); float tear = step( 1. - n * .55, h( vec2( floor( ln / 7. ), floor( time * 13. ) ) ) ); u.x += ( h( vec2( ln, floor( time * 30. ) ) ) - .5 ) * ( .0016 + n * n * .05 ) + tear * ( h( vec2( floor( time * 21. ), 3. ) ) - .5 ) * n * .3; u.y = fract( u.y + step( .8, n ) * time * .3 ); c = u - .5; u = .5 + c * ( .93 + .17 * dot( c, c ) ); }
      // Quantize the scene lookup, not the HUD or the simulation, for a cheap body-camera look.
      if ( gopro > .5 ) { u = ( floor( u * vec2( 160., 90. ) ) + .5 ) / vec2( 160., 90. ); c = u - .5; }
      vec3 col; float ca = ( mode > 1.5 && mode < 2.5 ? .0022 : .0004 + supp * .003 ) ; vec2 cc = ( u - .5 ) * ca * 2.; col.r = texture2D( t, u + cc ).r; col.g = texture2D( t, u ).g; col.b = texture2D( t, u - cc ).b;
      vec3 bn = texture2D( t, u + vec2( px.x, 0. ) ).rgb + texture2D( t, u - vec2( px.x, 0. ) ).rgb + texture2D( t, u + vec2( 0., px.y ) ).rgb + texture2D( t, u - vec2( 0., px.y ) ).rgb; if ( fxaa > .5 ) { // compact luma-directed edge blur for presets without multisampling
        vec3 lw = vec3( .3, .6, .1 ); float lM = sqrt( dot( col, lw ) ), a = sqrt( dot( texture2D( t, u + vec2( -px.x, -px.y ) ).rgb, lw ) ), b = sqrt( dot( texture2D( t, u + vec2( px.x, -px.y ) ).rgb, lw ) ), c2 = sqrt( dot( texture2D( t, u + vec2( -px.x, px.y ) ).rgb, lw ) ), d = sqrt( dot( texture2D( t, u + vec2( px.x, px.y ) ).rgb, lw ) );
        float mn = min( lM, min( min( a, b ), min( c2, d ) ) ), mx = max( lM, max( max( a, b ), max( c2, d ) ) ); if ( mx - mn > max( .03, mx * .12 ) ) { vec2 dir = vec2( ( c2 + d ) - ( a + b ), ( a + c2 ) - ( b + d ) ); dir = vec2( dir.x, dir.y ) ; dir = clamp( dir / ( min( abs( dir.x ), abs( dir.y ) ) + max( ( a + b + c2 + d ) * .03, .008 ) ), -5., 5. ) * px; col = .5 * ( texture2D( t, u + dir * -.17 ).rgb + texture2D( t, u + dir * .17 ).rgb ); } else col = max( col + ( col - bn * .25 ) * .22 / ( 1. + col ), 0. ); }
      else col = max( col + ( col - bn * .25 ) * .22 / ( 1. + col ), 0. );
      if ( supp > .01 || scope > .5 ) { float d = length( c * vec2( asp, 1. ) ); float bz = scope > .5 ? smoothstep( .44, .5, d ) : supp * smoothstep( .15, .8, d ); if ( bz > .02 ) { vec3 s = vec3( 0. ); for ( int i = 0; i < 6; i++ ) { float a = float( i ) * 1.047; s += texture2D( t, u + vec2( cos( a ), sin( a ) * asp ) * .006 * bz ).rgb; } col = mix( col, s / 6., min( 1., bz ) ); } }
      float ao = 0.; for ( int i = 0; i < 4; i++ ) ao += texture2D( tA, u + ( vec2( float( i % 2 ), float( i / 2 ) ) * 2. - 1. ) * px ).r; ao = mix( 1., ao * .25, aoK ); col *= ao;
      vec3 bloom = texture2D( tB, u ).rgb;
      if ( mode < .5 ) { col += bloom * bl; col *= ex * tint; col = aces( col ); float l = dot( col, vec3( .2126, .7152, .0722 ) ); col = mix( vec3( l ), col, sat * ( 1. - hurt * .75 ) * ( 1. - dead ) ); col = mix( col, col * vec3( .96, 1.0, 1.045 ) + vec3( .0, .004, .009 ), 1. - l ); float vg = dot( c, c ); col *= 1. - vg * ( .62 + hurt * 1.5 + supp * 1.6 ); col.gb *= 1. - hurt * smoothstep( .05, .5, vg ) * .8; }
      else if ( mode < 1.5 ) { float l = dot( col + bloom * .35, vec3( .35, .55, .1 ) ) * 22.; l = l / ( l + .75 ); l += ( h( v * 900. + time ) - .5 ) * .13 * ( 1.2 - l ); col = l * vec3( .62, 1., .78 ) * ( .95 ) + l * l * vec3( .2, .1, .2 ); float d = length( c * vec2( asp, 1. ) ); col *= smoothstep( .62, .5, d ) ; }
      else if ( mode < 2.5 ) { col = aces( ( col + bloom * .12 ) * ex * 1.2 ); float l = dot( col, vec3( .3, .6, .1 ) ); col = mix( vec3( l ), col, .72 ) * vec3( 1.04, 1., .93 ); col = ( col - .5 ) * 1.18 + .5; float sn = h( floor( v * vec2( 720., 576. ) ) + fract( time ) * 91. ); col += ( sn - .5 ) * .07; float ns = smoothstep( .12, .95, n + ( h( vec2( floor( v.y * 90. ), floor( time * 17. ) ) ) - .5 ) * n * .9 ); col = mix( col, vec3( sn ), ns ); col *= .93 + .07 * sin( v.y * 1800. ); float vg = dot( c, c ); col *= 1. - vg * .9; }
      else if ( mode < 3.5 ) { float l = dot( col, vec3( .333 ) ); l = clamp( l * 1.12, 0., 1. ); l += ( h( floor( v * vec2( 640., 512. ) ) + time ) - .5 ) * .035; col = vec3( l ); }
      else { col = aces( ( col + bloom * .05 ) * ex * 1.05 ); col = mix( vec3( dot( col, vec3( .333 ) ) ), col, .92 ); float ns = smoothstep( .5, 1., n ); vec2 bk = floor( v * vec2( 48., 27. ) ); col = mix( col, vec3( h( bk + floor( time * 8. ) ) * .4 ), ns * step( h( bk + floor( time * 5. ) ), n ) ); }
      col = mix( col, vec3( 1. ), white ); if ( mode < 3.5 ) col = pow( max( col, 0. ), vec3( 1. / 2.2 ) ); else col = pow( max( col, 0. ), vec3( 1. / 2.2 ) );
      if ( mode < 1.5 ) col += ( h( v * 1000. + fract( time ) * 7. ) - .5 ) * .022; if ( scope > .5 ) { float d = length( c * vec2( asp, 1. ) ); col *= smoothstep( .485, .475, d ); }
      if ( gopro > .5 ) {
        float gl = dot( col, vec3( .2126, .7152, .0722 ) );
        col = mix( vec3( gl ), col, .58 );
        col = ( col - .5 ) * 1.12 + .5;
        col *= vec3( .88, 1.04, 1.12 );
        col += vec3( .018, .012, .006 );
        float gn = h( floor( gl_FragCoord.xy / 3. ) + floor( time * 12. ) ) - .5;
        col += gn * .045;
        float gv = dot( c, c );
        col *= 1. - gv * .38;
        col = clamp( col, 0., 1. );
      }
      gl_FragColor = vec4( col, 1. ); }`, this.u);
    this.q = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.mC); this.q.frustumCulled = false; this.sc.add(this.q);
  }
  resize(w: number, h: number) {
    w = Math.max(2, Math.floor(w)); h = Math.max(2, Math.floor(h)); this.w = w; this.h = h; this.rt?.depthTexture?.dispose(); this.rt?.dispose(); this.ao?.dispose(); this.b.forEach(x => x.dispose());
    this.rt = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples: this.samples }); if (this.compact) { this.rt.texture.format = THREE.RGBFormat; this.rt.texture.internalFormat = 'R11F_G11F_B10F'; } this.rt.depthTexture = new THREE.DepthTexture(w, h, THREE.UnsignedIntType);
    this.ao = new THREE.WebGLRenderTarget(w >> 1, h >> 1, { depthBuffer: false }); this.b = []; for (let i = 0; i < this.bloomN; i++) this.b.push(new THREE.WebGLRenderTarget(Math.max(2, w >> (i + 1)), Math.max(2, h >> (i + 1)), { type: THREE.HalfFloatType, depthBuffer: false }));
    this.u.px.value.set(1 / w, 1 / h); this.u.asp.value = w / h;
  }
  private pass(m: THREE.ShaderMaterial, t: THREE.WebGLRenderTarget | null) { this.q.material = m; this.gl.setRenderTarget(t); this.gl.render(this.sc, this.cam); }
  render(scene: THREE.Scene, cam: THREE.PerspectiveCamera) {
    const gl = this.gl; gl.setRenderTarget(this.rt); gl.clear(); gl.render(scene, cam);
    if (this.useAO) { const m = this.mAO.uniforms; m.tD.value = this.rt.depthTexture; m.px.value.set(2 / this.w, 2 / this.h); m.nf.value.set(cam.near, cam.far); const t = Math.tan(cam.fov * Math.PI / 360) / cam.zoom; m.pr.value.set(t * cam.aspect, t); this.pass(this.mAO, this.ao); }
    if (this.useBloom) { let s = this.rt.texture, w = this.w, h = this.h; for (let i = 0; i < this.bloomN; i++) { this.mDn.uniforms.t.value = s; this.mDn.uniforms.px.value.set(1 / w, 1 / h); this.mDn.uniforms.th.value = i === 0 ? 1.15 : 0; this.pass(this.mDn, this.b[i]); s = this.b[i].texture; w = this.b[i].width; h = this.b[i].height; }
      gl.autoClear = false; for (let i = this.bloomN - 2; i >= 0; i--) { this.mUp.uniforms.t.value = this.b[i + 1].texture; this.mUp.uniforms.px.value.set(1 / this.b[i + 1].width, 1 / this.b[i + 1].height); this.add(this.b[i + 1], this.b[i]); } gl.autoClear = true; }
    this.u.t.value = this.rt.texture; this.u.tA.value = this.ao.texture; this.u.tB.value = this.b[0].texture; this.u.aoK.value = this.useAO && this.u.mode.value !== View.Thermal ? 1 : 0; this.pass(this.mC, null);
  }
  private mAdd?: THREE.ShaderMaterial;
  private add(src: THREE.WebGLRenderTarget, dst: THREE.WebGLRenderTarget) { this.mAdd ??= new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: 'uniform sampler2D t; uniform vec2 px; varying vec2 v; void main(){ vec3 c = vec3( 0. ); for ( int i = -1; i < 2; i++ ) for ( int j = -1; j < 2; j++ ) c += texture2D( t, v + vec2( float( i ), float( j ) ) * px ).rgb * ( i == 0 ? 2. : 1. ) * ( j == 0 ? 2. : 1. ) / 16.; gl_FragColor = vec4( c, 1. ); }', uniforms: { t: { value: null }, px: { value: new THREE.Vector2() } }, blending: THREE.AdditiveBlending, depthTest: false, depthWrite: false, transparent: true }); this.mAdd.uniforms.t.value = src.texture; this.mAdd.uniforms.px.value.set(1 / src.width, 1 / src.height); this.pass(this.mAdd, dst); }
}
