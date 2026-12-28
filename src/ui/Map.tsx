import { useEffect, useRef, useState } from 'react';
import { STRIKE, type CmdMode, type Game } from '../game/game';
export function MapOrders({ game }: { game: Game }) {
  const [mode, setMode] = useState<CmdMode>(game.cmdMode);
  const set = (m: CmdMode) => { game.cmdMode = m; setMode(m); };
  return <div className="map-orders"><button className={`btn ${mode === 'attack' ? 'primary' : ''}`} onClick={() => set('attack')}>ATTACK POINT</button><button className={`btn ${mode === 'defend' ? 'primary' : ''}`} onClick={() => set('defend')}>DEFEND POINT</button><button className={`btn ${mode === 'suppress' ? 'primary' : ''}`} onClick={() => set('suppress')}>SUPPRESS AREA</button><button className={`btn ${mode === 'flank' ? 'primary' : ''}`} onClick={() => set('flank')}>FLANK POSITION</button><button className={`btn ${mode === 'smoke' ? 'primary' : ''}`} onClick={() => set('smoke')}>POP SMOKE</button><button className={`btn ${mode === 'drive' ? 'primary' : ''}`} onClick={() => set('drive')}>SEND VEHICLE</button><button className={`btn ${mode === 'mount' ? 'primary' : ''}`} onClick={() => set('mount')}>MOUNT VEHICLE</button><button className={`btn ${mode === 'dismount' ? 'primary' : ''}`} onClick={() => set('dismount')}>DISMOUNT</button><button className="btn" onClick={() => { game.selMate = null; }}>CLEAR SELECTION</button><button className={game.terrainGrid ? 'btn primary' : 'btn'} onClick={() => { game.terrainGrid = !game.terrainGrid; }}>GRID</button></div>;
}

/**
 * Special weapons. Three canisters, one aim point: pick the munition, click the map, release. Nothing
 * is rationed. The panel reads live state off the game because the HUD snapshot freezes while the map
 * screen is open.
 */
export function StrikePanel({ game, onDeploy }: { game: Game; onDeploy?: () => void }) {
  const [, tick] = useState(0); useEffect(() => { const id = setInterval(() => tick(t => t + 1), 200); return () => clearInterval(id); }, []);
  const mode = game.strikeMode, armed = game.nukeArm, pending = game.nukeT > 0, pt = game.nukePoint;
  const flying = game.strikes.length + game.bombers.length, eta = Math.min(99, ...game.strikes.map(m => m.eta)), manual = !!game.missilePilot;
  const go = (f: () => void) => { f(); tick(t => t + 1); };
  const fire = () => { go(() => game.launchStrike()); onDeploy?.(); };
  const st = STRIKE[mode];
  return <div className={'nuke-panel' + (pending ? ' live' : armed ? ' armed' : '')}>
    <div className="nuke-head"><b>SPECIAL WEAPON</b><span className="mono">{pending ? 'RELEASE' : flying ? 'IN FLIGHT' : armed ? 'ARMED' : 'SAFE'}</span></div>
    <div className="nuke-modes">{(['nuke', 'icbm', 'cruise', 'missile', 'bomber'] as const).map(m => <button key={m} className={mode === m && armed ? 'on' : ''} onClick={() => go(() => game.setStrikeMode(m))}>{STRIKE[m].short}</button>)}</div>
    <p className="nuke-info">{st.info}</p>
    <div className="nuke-aim"><span>AIM POINT</span><b>{pt ? `${game.gridRef(pt)} · ${st.r} M` : 'NOT SET'}</b></div>
    {pending && <div className="nuke-count"><b>{Math.max(0, game.nukeT).toFixed(1)}</b><span>SECONDS TO DETONATION</span></div>}
    {!pending && flying > 0 && <div className="nuke-count"><b>{flying}</b><span>{manual ? 'MANUAL MISSILE LINK ACTIVE' : game.bombers.length ? `BOMBER RUN · ${game.bombers.length} AIRCRAFT INBOUND` : `INBOUND · IMPACT IN ${eta.toFixed(0)} S`}</span></div>}
    {!pending && flying === 0 && <div className="nuke-row">
      {mode === 'nuke'
        ? <><button className="btn" disabled={!pt || !armed} onClick={() => { go(() => game.startNuke(15)); onDeploy?.(); }}>15 S</button>
          <button className="btn primary" disabled={!pt || !armed} onClick={() => { go(() => game.nukeNow()); onDeploy?.(); }}>IMMEDIATE</button></>
        : <button className="btn primary" disabled={!pt || !armed} onClick={fire}>{mode === 'bomber' ? 'LAUNCH BOMBER RUN' : mode === 'missile' ? 'LAUNCH & PILOT' : 'RELEASE SALVO'}</button>}
      <button className="btn" disabled={!armed && !pending} onClick={() => go(() => game.abortNuke())}>SAFE</button>
    </div>}
    {(armed || pending) && !pt && <div className="nuke-abort" style={{ border: 0, color: '#6f7568' }}>CLICK THE MAP TO PLACE THE AIM POINT</div>}
  </div>;
}
export function MapCanvas({ game, full = false, onTeleport }: { game: Game; full?: boolean; onTeleport?: (x: number, z: number) => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => { let id = 0, last = 0; const draw = (t: number) => { id = requestAnimationFrame(draw); if (t - last < 110 || !ref.current) return; last = t; const c = ref.current, r = c.getBoundingClientRect(), W = Math.round(r.width * Math.min(devicePixelRatio, 1.5)), H = Math.round(r.height * Math.min(devicePixelRatio, 1.5)); if (c.width !== W || c.height !== H) { c.width = W; c.height = H; } game.drawMap(c, full); }; id = requestAnimationFrame(draw); return () => cancelAnimationFrame(id); }, [game, full]);
  return <canvas ref={ref} className={full ? 'map-full' : 'minimap'} onClick={full ? e => { const r = e.currentTarget.getBoundingClientRect(), x = ((e.clientX - r.left) / r.width - 0.5) * 4096, z = ((e.clientY - r.top) / r.height - 0.5) * 4096; if (e.shiftKey && onTeleport) onTeleport(x, z); else game.mapClick(x, z); } : undefined} />;
}
