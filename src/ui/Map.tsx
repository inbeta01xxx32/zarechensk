import { useEffect, useRef, useState } from 'react';
import type { Game } from '../game/game';
export function MapOrders({ game }: { game: Game }) {
  const [mode, setMode] = useState(game.cmdMode);
  const set = (m: 'attack' | 'defend') => { game.cmdMode = m; setMode(m); };
  return <div className="map-orders"><button className={`btn ${mode === 'attack' ? 'primary' : ''}`} onClick={() => set('attack')}>ATTACK POINT</button><button className={`btn ${mode === 'defend' ? 'primary' : ''}`} onClick={() => set('defend')}>DEFEND POINT</button><button className="btn" onClick={() => { game.selMate = null; }}>CLEAR SELECTION</button></div>;
}
export function MapCanvas({ game, full = false, onTeleport }: { game: Game; full?: boolean; onTeleport?: (x: number, z: number) => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => { let id = 0, last = 0; const draw = (t: number) => { id = requestAnimationFrame(draw); if (t - last < 110 || !ref.current) return; last = t; const c = ref.current, r = c.getBoundingClientRect(), W = Math.round(r.width * Math.min(devicePixelRatio, 1.5)), H = Math.round(r.height * Math.min(devicePixelRatio, 1.5)); if (c.width !== W || c.height !== H) { c.width = W; c.height = H; } game.drawMap(c, full); }; id = requestAnimationFrame(draw); return () => cancelAnimationFrame(id); }, [game, full]);
  return <canvas ref={ref} className={full ? 'map-full' : 'minimap'} onClick={full ? e => { const r = e.currentTarget.getBoundingClientRect(), x = ((e.clientX - r.left) / r.width - 0.5) * 4096, z = ((e.clientY - r.top) / r.height - 0.5) * 4096; if (e.shiftKey && onTeleport) onTeleport(x, z); else game.mapClick(x, z); } : undefined} />;
}
