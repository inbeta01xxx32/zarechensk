import { useEffect, useRef, useState } from 'react';
import { NUKE, type Game } from '../game/game';
export function MapOrders({ game }: { game: Game }) {
  const [mode, setMode] = useState(game.cmdMode);
  const set = (m: 'attack' | 'defend' | 'mount' | 'dismount') => { game.cmdMode = m; setMode(m); };
  return <div className="map-orders"><button className={`btn ${mode === 'attack' ? 'primary' : ''}`} onClick={() => set('attack')}>ATTACK POINT</button><button className={`btn ${mode === 'defend' ? 'primary' : ''}`} onClick={() => set('defend')}>DEFEND POINT</button><button className={`btn ${mode === 'mount' ? 'primary' : ''}`} onClick={() => set('mount')}>MOUNT VEHICLE</button><button className={`btn ${mode === 'dismount' ? 'primary' : ''}`} onClick={() => set('dismount')}>DISMOUNT</button><button className="btn" onClick={() => { game.selMate = null; }}>CLEAR SELECTION</button></div>;
}

/** Nuclear release: arm, click the map for the aim point, then choose a countdown or a short fuse. */
export function NukePanel({ game, onDeploy }: { game: Game; onDeploy?: () => void }) {
  const [, tick] = useState(0); useEffect(() => { const id = setInterval(() => tick(t => t + 1), 150); return () => clearInterval(id); }, []);
  // read the warhead state live off the game: the HUD snapshot is frozen while the map screen is open
  const armed = game.nukeArm, pending = game.nukeT > 0, cd = game.nukeCd, pt = game.nukePoint;
  const go = (f: () => void) => { f(); tick(t => t + 1); };
  const launch = (sec: number) => { go(() => game.startNuke(sec)); onDeploy?.(); };
  return <div className={'nuke-panel' + (pending ? ' live' : armed ? ' armed' : '')}>
    <div className="nuke-head"><b>SPECIAL WEAPON</b><span className="mono">{cd > 0 && !pending ? `RELOAD ${Math.ceil(cd)}s` : pending ? 'RELEASE IN PROGRESS' : armed ? 'ARMED' : 'SAFE'}</span></div>
    {pending
      ? <div className="nuke-count"><b>{Math.max(0, game.nukeT).toFixed(1)}</b><span>s TO DETONATION{pt ? ' · GRID ' + game.gridRef(pt) : ''}</span></div>
      : <div className="nuke-body">
        <div className="nuke-row"><button className={`btn ${armed ? '' : 'primary'}`} disabled={cd > 0} onClick={() => go(() => game.armNuke())}>{armed ? 'SAFE THE WARHEAD' : 'ARM WARHEAD'}</button>
          <button className="btn" disabled={!pt || !armed} onClick={() => launch(15)}>COUNTDOWN 15 s</button>
          <button className="btn danger" disabled={!pt || !armed} onClick={() => launch(4)}>DETONATE</button></div>
        <div className="nuke-note mono">{armed ? (pt ? `AIM POINT SET · RING ${NUKE.r} m · CLICK MAP TO MOVE IT` : 'CLICK THE MAP TO PLACE THE AIM POINT') : 'WARHEAD SAFED · ARM TO PLAN A STRIKE'}</div>
      </div>}
    {(pending || armed) && <button className="btn nuke-abort" onClick={() => go(() => game.abortNuke())}>ABORT</button>}
  </div>;
}
export function MapCanvas({ game, full = false, onTeleport }: { game: Game; full?: boolean; onTeleport?: (x: number, z: number) => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => { let id = 0, last = 0; const draw = (t: number) => { id = requestAnimationFrame(draw); if (t - last < 110 || !ref.current) return; last = t; const c = ref.current, r = c.getBoundingClientRect(), W = Math.round(r.width * Math.min(devicePixelRatio, 1.5)), H = Math.round(r.height * Math.min(devicePixelRatio, 1.5)); if (c.width !== W || c.height !== H) { c.width = W; c.height = H; } game.drawMap(c, full); }; id = requestAnimationFrame(draw); return () => cancelAnimationFrame(id); }, [game, full]);
  return <canvas ref={ref} className={full ? 'map-full' : 'minimap'} onClick={full ? e => { const r = e.currentTarget.getBoundingClientRect(), x = ((e.clientX - r.left) / r.width - 0.5) * 4096, z = ((e.clientY - r.top) / r.height - 0.5) * 4096; if (e.shiftKey && onTeleport) onTeleport(x, z); else game.mapClick(x, z); } : undefined} />;
}
