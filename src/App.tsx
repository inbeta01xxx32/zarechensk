import { useCallback, useEffect, useRef, useState } from 'react';
import { World } from './game/world';
import { Game, type GameConfig, type Settings } from './game/game';
import { MainMenu, Pause, EndScreen, type Screen } from './ui/Menu';
import { Hud } from './ui/Hud';
import { MapCanvas, MapOrders, StrikePanel } from './ui/Map';
import { TouchControls, isTouchDevice } from './ui/Touch';
import { MISSIONS } from './game/missions';
import type { Net } from './net/net';

export default function App() {
  const canvas = useRef<HTMLCanvasElement>(null), W = useRef<World | null>(null), G = useRef<Game | null>(null);
  const [touch] = useState(isTouchDevice);
  const [portrait, setPortrait] = useState(false);
  useEffect(() => { const f = () => setPortrait(typeof window !== 'undefined' && window.innerHeight > window.innerWidth); f(); addEventListener('resize', f); addEventListener('orientationchange', f); return () => { removeEventListener('resize', f); removeEventListener('orientationchange', f); }; }, []);
  /** Ask the browser to lock landscape; silently ignored where unsupported (e.g. iOS Safari). */
  const lockLandscape = () => { try { (window.screen as unknown as { orientation?: { lock?: (o: string) => Promise<void> } }).orientation?.lock?.('landscape').catch?.(() => {}); } catch { /* orientation lock unsupported */ } };
  const [pauseTab, setPauseTab] = useState('pause');
  const [audioReady, setAudioReady] = useState(false);
  const [ready, setReady] = useState(false), [load, setLoad] = useState('Initialising renderer'), [audioP, setAudioP] = useState(0), [screen, setScreen] = useState<Screen>(() => { try { return /^#join=/i.test(location.hash) ? 'net' : 'main'; } catch { return 'main'; } }), [mode, setMode] = useState<'menu' | 'play' | 'pause' | 'map' | 'end'>('menu'), [, setTick] = useState(0), [win, setWin] = useState(false);
  const [settings, setSettingsState] = useState<Settings>({ sens: 1, fov: 78, volume: 0.8, quality: 'high', qualityAuto: true, bob: 1, dynRes: true, res: 1, bright: 1 });
  const attract = useRef(0), modeRef = useRef(mode); modeRef.current = mode;
  const netRef = useRef<Net | null>(null); const [net, setNetState] = useState<Net | null>(null);
  const setNet = (n: Net | null) => { netRef.current = n; setNetState(n); };
  const setSettings = (s: Settings) => { setSettingsState(s); G.current?.settings(s); localStorage.setItem('zarechensk.settings', JSON.stringify(s)); };
  useEffect(() => { try { const s = JSON.parse(localStorage.getItem('zarechensk.settings') ?? 'null'); if (s) setSettingsState({ ...settings, ...s }); } catch { /* defaults */ } }, []);
  useEffect(() => {
    const w = W.current = new World(canvas.current!); (window as any).W = w; (window as any).done = 0; let g: Game | undefined;
    let raf = 0, t = 0, drew = 0; const loop = (n: number) => { raf = requestAnimationFrame(loop); if (modeRef.current !== 'menu' || !w.sky || !w.post.rt || g?.running) return; if (document.hidden || n - drew < 33) return; const step = Math.min(0.1, (n - drew) / 1000); drew = n; t += step; const p = t * 0.018; w.cam.position.set(-360 + Math.sin(p) * 35, w.land.h(-360, -180) + 9 + Math.sin(t * 0.1) * 2, -180 + Math.cos(p) * 35); w.cam.rotation.set(-0.06, -1.4 + Math.sin(p * 0.6) * 0.22, 0, 'YXZ'); w.cam.fov = 62; w.cam.updateProjectionMatrix(); w.render(step, w.cam.position); }; raf = requestAnimationFrame(loop); attract.current = raf;
    w.init((f, l) => setLoad(`${l} · ${Math.round(f * 100)}%`)).then(() => { g = G.current = new Game(w); (window as any).G = g; g.onHud = () => setTick(t => t + 1); g.onPause = (tab = 'pause') => { if (modeRef.current === 'play') { g!.paused = true; g!.audio.suspend(); if (document.pointerLockElement) document.exitPointerLock?.(); setPauseTab(tab === 'map' ? 'pause' : tab); setMode(tab === 'map' ? 'map' : 'pause'); } }; g.onEnd = (v: boolean) => { setWin(v); setMode('end'); document.exitPointerLock?.(); }; setReady(true); setLoad('World ready'); (window as any).done = 1; w.menu(true); }).catch(e => { console.error(e); setLoad('ERROR: ' + e.message); }); return () => { cancelAnimationFrame(raf); g?.dispose(); w.gl.dispose(); };
  }, []);
  useEffect(() => { const kick = () => { if (G.current?.audio.ready) setAudioReady(true); }; addEventListener('pointerdown', kick); addEventListener('keydown', kick); return () => { removeEventListener('pointerdown', kick); removeEventListener('keydown', kick); }; }, []);
  const initAudio = async () => { const g = G.current!; setLoad('Decoding recorded firearm and battlefield audio'); await g.initAudio(f => setAudioP(f)); g.settings(settings); setLoad('Audio ready'); setAudioP(0); setAudioReady(true); };
  /** A start order that arrived before the renderer finished loading (a client tab opened by a code). */
  const pending = useRef<GameConfig | null>(null);
  const launch = useCallback((cfg: GameConfig) => { const g = G.current; if (!g) { pending.current = cfg; return; } W.current?.menu(false); g.settings(settings); g.audio.kick(); netRef.current?.attach(g); g.start(cfg); if (netRef.current) g.netSay(`MULTIPLAYER · ${netRef.current.statusText()}`); setMode('play'); setScreen('main'); g.lock(); lockLandscape(); }, [settings]);
  // the world finished loading after the host said start: launch now
  useEffect(() => { if (!ready || !pending.current) return; const c = pending.current; pending.current = null; launch(c); }, [ready, launch]);
  // a client launches the battle its host announced
  useEffect(() => { if (net) net.onStart = cfg => launch(cfg as GameConfig); }, [net, launch]);
  const resume = () => { setMode('play'); G.current?.resume(); };
  const abort = () => { G.current?.dispose(); netRef.current?.unbind(); W.current?.menu(true); setMode('menu'); setScreen('main'); };
  const restart = () => { const g = G.current!; const c = { ...g.cfg, checkpoint: g.mission ? Math.min(g.checkpoint, g.mission.def.phases.length - 1) : 0 }; launch(c); };
  const next = () => { const g = G.current!, i = MISSIONS.findIndex(m => m.id === g.mission?.def.id), m = MISSIONS[Math.min(MISSIONS.length - 1, i + 1)]; launch({ ...g.cfg, mission: m.id, checkpoint: 0, sky: m.sky, weather: m.weather, winter: !!m.winter }); };
  const g = G.current;
  return <div className="app"><canvas ref={canvas} className="game-canvas" onClick={() => { if (mode === 'play') G.current?.lock(); }} />
    {mode === 'menu' && <MainMenu onLaunch={launch} onScreen={() => {}} screen={screen} setScreen={setScreen} loading={load} ready={ready} initAudio={initAudio} audioProgress={audioP} audioOn={audioReady} game={g} net={net} onNet={setNet} />}
    {(mode === 'play' || mode === 'pause' || mode === 'map') && g && <Hud game={g} h={g.hud} />}
    {touch && mode === 'play' && g && <TouchControls game={g} onPause={() => g.pause()} />}
    {mode === 'pause' && g && <Pause key={pauseTab} game={g} initialTab={pauseTab} onResume={resume} onAbort={abort} onMap={() => setMode('map')} settings={settings} setSettings={setSettings} />}
    {mode === 'map' && g && <div className="overlay map-overlay"><div className="map-head"><div><div className="title-kicker">TACTICAL MAP · 1:24 000</div><h2>VOLKHOVKA DISTRICT</h2></div><div className="mono">{g.gridRef(g.player.pos)}{g.cfg.mode === 'sandbox' && <span> · SHIFT-CLICK TO REDEPLOY</span>}</div></div><MapCanvas game={g} full onTeleport={g.cfg.mode === 'sandbox' ? (x, z) => { g.teleport(x, z); resume(); } : undefined} /><div className="map-bottom"><span>WHITE: YOU · BLUE: FRIENDLY · RED: HOSTILE · YELLOW: DESIGNATED TARGET · GREEN: OBJECTIVE · CLICK TEAMMATE TO SELECT · CLICK GROUND TO ORDER · MOUNT VEHICLE LOADS THE SQUAD · SPECIAL WEAPON BOTTOM RIGHT</span><MapOrders game={g} /><button className="btn" onClick={() => G.current?.screenshot()}>SCREENSHOT</button><button className="btn primary" onClick={resume}>RETURN TO COMBAT</button></div>
      <StrikePanel game={g} onDeploy={resume} /></div>}
    {mode === 'end' && g && <EndScreen win={win} game={g} onRestart={restart} onMenu={abort} onNext={win && g.mission && MISSIONS.findIndex(m => m.id === g.mission?.def.id) < MISSIONS.length - 1 ? next : undefined} />}
    {touch && portrait && mode === 'play' && <div className="rotate-hint"><div className="rot">⟳</div><b>ROTATE TO LANDSCAPE</b><small>Hold your device sideways to play</small></div>}
    <div className="build-tag mono">PROTOTYPE 0.9 · LOCAL SIMULATION</div>
  </div>;
}
