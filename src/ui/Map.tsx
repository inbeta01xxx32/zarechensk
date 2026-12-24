import { useEffect, useRef } from 'react';
import type { Game } from '../game/game';
export function MapCanvas({ game, full = false, onTeleport }: { game: Game; full?: boolean; onTeleport?: (x: number, z: number) => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => { let id = 0, last = 0; const draw = (t: number) => { id = requestAnimationFrame(draw); if (t - last < 110 || !ref.current) return; last = t; const c = ref.current, r = c.getBoundingClientRect(), W = Math.round(r.width * Math.min(devicePixelRatio, 1.5)), H = Math.round(r.height * Math.min(devicePixelRatio, 1.5)); if (c.width !== W || c.height !== H) { c.width = W; c.height = H; } game.drawMap(c, full); }; id = requestAnimationFrame(draw); return () => cancelAnimationFrame(id); }, [game, full]);
  return <canvas ref={ref} className={full ? 'map-full' : 'minimap'} onClick={full && onTeleport ? e => { const r = e.currentTarget.getBoundingClientRect(); onTeleport(((e.clientX - r.left) / r.width - 0.5) * 4096, ((e.clientY - r.top) / r.height - 0.5) * 4096); } : undefined} />;
}
