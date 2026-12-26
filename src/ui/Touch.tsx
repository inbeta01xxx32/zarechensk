import { useRef, useState, type PointerEvent as RPointerEvent } from 'react';
import type { Game } from '../game/game';

/** True on phones/tablets so the app can show touch controls and request landscape. */
export const isTouchDevice = typeof window !== 'undefined' && ('ontouchstart' in window || (navigator.maxTouchPoints || 0) > 0);

const M = 52; // joystick ring radius in px (matches the radius used by I.touchMove)
/** A short tap on the glass, when the phone supports it, so the controls feel mechanical. */
const buzz = () => { try { navigator.vibrate?.(8); } catch { /* unsupported */ } };

/**
 * On-screen controls for phones and tablets.
 *
 * Movement: a *floating* joystick — wherever you press on the left half, the ring appears
 * under your thumb and the knob tracks your drag. The offset is fed to `input.touchMove` in
 * raw pixels (which normalises it against its own radius), so full deflection = full speed.
 *
 * Look: drag anywhere on the right half to rotate the view.
 * Extra actions: fire, aim, reload, jump, grenade, weapon 1–3, sprint, pause.
 */
export function TouchControls({ game, onPause }: { game: Game; onPause: () => void }) {
  const I = game.input;
  const active = useRef(-1);
  const origin = useRef({ x: 0, y: 0 });
  const base = useRef<HTMLDivElement>(null);
  const [knob, setKnob] = useState({ x: 0, y: 0 });
  const lookId = useRef(-1);

  const start = (e: RPointerEvent) => { e.preventDefault(); (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); active.current = e.pointerId; origin.current = { x: e.clientX, y: e.clientY }; if (base.current) { base.current.style.left = `${e.clientX}px`; base.current.style.top = `${e.clientY}px`; base.current.style.opacity = '1'; } setKnob({ x: 0, y: 0 }); };
  const move = (e: RPointerEvent) => { if (active.current !== e.pointerId) return; const dx = e.clientX - origin.current.x, dy = e.clientY - origin.current.y; const d = Math.hypot(dx, dy), r = Math.min(d, M), a = Math.atan2(dy, dx); const kx = Math.cos(a) * r, ky = Math.sin(a) * r; setKnob({ x: kx, y: ky }); I.touchMove(kx, ky); };
  const end = (e: RPointerEvent) => { if (active.current !== e.pointerId) return; active.current = -1; I.touchMove(0, 0); setKnob({ x: 0, y: 0 }); if (base.current) base.current.style.opacity = '0'; };

  const lookDown = (e: RPointerEvent) => { lookId.current = e.pointerId; (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); };
  const lookMove = (e: RPointerEvent) => { if (e.pointerId !== lookId.current) return; I.touchLook(e.movementX * 2.4, e.movementY * 2.4); };
  const lookUp = (e: RPointerEvent) => { if (e.pointerId === lookId.current) lookId.current = -1; };

  return <div className="touch-ui">
    <div id="tjoy" className="tjoy" onPointerDown={start} onPointerMove={move} onPointerUp={end} onPointerCancel={end}>
      <div ref={base} className="tjoy-base">
        <div className="tjoy-knob" style={{ transform: `translate(-50%, -50%) translate(${knob.x}px, ${knob.y}px)` }} />
      </div>
    </div>
    <div id="tlook" className="tlook" onPointerDown={lookDown} onPointerMove={lookMove} onPointerUp={lookUp} onPointerCancel={lookUp} />
    <button className="tbtn" style={{ left: '54%', top: '46%' }} onPointerDown={e => { e.preventDefault(); buzz(); I.setLmb(true); }} onPointerUp={e => { e.preventDefault(); I.setLmb(false); }} onPointerCancel={() => I.setLmb(false)}>FIRE</button>
    <button className="tbtn" style={{ left: '70%', top: '46%' }} onPointerDown={e => { e.preventDefault(); buzz(); I.setRmb(true); }} onPointerUp={e => { e.preventDefault(); I.setRmb(false); }} onPointerCancel={() => I.setRmb(false)}>AIM</button>
    <button className="tbtn small" style={{ left: '85%', top: '40%' }} onPointerDown={e => { e.preventDefault(); I.press('KeyR'); }} onPointerUp={() => I.release('KeyR')}>RELOAD</button>
    <button className="tbtn small" style={{ left: '85%', top: '62%' }} onPointerDown={e => { e.preventDefault(); I.tap('Space'); }}>JUMP</button>
    <button className="tbtn small" style={{ left: '85%', top: '80%' }} onPointerDown={e => { e.preventDefault(); I.tap('KeyG'); }}>NADE</button>
    <button className="tbtn small" style={{ left: '54%', top: '70%' }} onPointerDown={e => { e.preventDefault(); I.tap('Digit1'); }}>1</button>
    <button className="tbtn small" style={{ left: '64%', top: '70%' }} onPointerDown={e => { e.preventDefault(); I.tap('Digit2'); }}>2</button>
    <button className="tbtn small" style={{ left: '74%', top: '70%' }} onPointerDown={e => { e.preventDefault(); I.tap('Digit3'); }}>3</button>
    <button className="tbtn" style={{ left: '70%', top: '80%' }} onPointerDown={e => { e.preventDefault(); I.press('Space'); }} onPointerUp={() => I.release('Space')}>SPRINT</button>
    <button className="tbtn small" style={{ left: '85%', top: '24%' }} onPointerDown={e => { e.preventDefault(); buzz(); I.tap('KeyC'); }}>CROUCH</button>
    <button className="tbtn small" style={{ left: '54%', top: '20%' }} onPointerDown={e => { e.preventDefault(); buzz(); I.tap('KeyB'); }}>ASSAULT</button>
    <button className="tbtn small" style={{ left: '66%', top: '20%' }} onPointerDown={e => { e.preventDefault(); buzz(); I.tap('KeyN'); }}>SUPPRESS</button>
    <button className="tbtn small" style={{ left: '78%', top: '20%' }} onPointerDown={e => { e.preventDefault(); buzz(); I.tap('KeyM'); }}>MAP</button>
    <button className="tbtn small" style={{ left: '54%', top: '88%' }} onPointerDown={e => { e.preventDefault(); buzz(); I.tap('KeyV'); }}>DRONE</button>
    <button className="tbtn icon" style={{ right: '3%', top: 'max(3%,env(safe-area-inset-top))' }} onPointerDown={e => { e.preventDefault(); onPause(); }}>❚❚</button>
  </div>;
}
