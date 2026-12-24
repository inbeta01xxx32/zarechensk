import { useRef, useState } from 'react';
import type { Game } from '../game/game';

/** Touch controls: left thumbstick, right-side look drag, and action buttons. Writes into the same Input state as keyboard/mouse. */
export function TouchControls({ game, onPause }: { game: Game; onPause: () => void }) {
  const [stick, setStick] = useState<{ x: number; y: number; dx: number; dy: number } | null>(null);
  const joyId = useRef(-1), lookId = useRef(-1), lookLast = useRef({ x: 0, y: 0 });
  const I = game.input, piloting = !!game.piloting, aircraft = !!game.aircraftPilot;
  const joyDown = (e: React.PointerEvent<HTMLDivElement>) => { if (joyId.current >= 0) return; joyId.current = e.pointerId; (e.target as HTMLElement).setPointerCapture(e.pointerId); setStick({ x: e.clientX, y: e.clientY, dx: 0, dy: 0 }); };
  const joyMove = (e: React.PointerEvent<HTMLDivElement>) => { if (e.pointerId !== joyId.current || !stick) return; let dx = e.clientX - stick.x, dy = e.clientY - stick.y; const l = Math.hypot(dx, dy), m = 52; if (l > m) { dx *= m / l; dy *= m / l; } setStick({ ...stick, dx, dy }); I.touchMove(dx / m, dy / m); };
  const joyUp = (e: React.PointerEvent<HTMLDivElement>) => { if (e.pointerId !== joyId.current) return; joyId.current = -1; setStick(null); I.touchMove(0, 0); };
  const lookDown = (e: React.PointerEvent<HTMLDivElement>) => { if (lookId.current >= 0) return; lookId.current = e.pointerId; (e.target as HTMLElement).setPointerCapture(e.pointerId); lookLast.current = { x: e.clientX, y: e.clientY }; };
  const lookMove = (e: React.PointerEvent<HTMLDivElement>) => { if (e.pointerId !== lookId.current) return; I.touchLook((e.clientX - lookLast.current.x) * 2.4, (e.clientY - lookLast.current.y) * 2.4); lookLast.current = { x: e.clientX, y: e.clientY }; };
  const lookUp = (e: React.PointerEvent<HTMLDivElement>) => { if (e.pointerId === lookId.current) lookId.current = -1; };
  const Btn = ({ label, onDown, onUp, big = false, className = '' }: any) => <button className={'tbtn ' + (big ? 'big ' : '') + className} onPointerDown={e => { e.preventDefault(); onDown(); }} onPointerUp={e => { e.preventDefault(); onUp?.(); }} onPointerCancel={() => onUp?.()} onContextMenu={e => e.preventDefault()}>{label}</button>;
  return <div className="touch-ui">
    <div className="tjoy" onPointerDown={joyDown} onPointerMove={joyMove} onPointerUp={joyUp} onPointerCancel={joyUp}>
      <div className="tjoy-base" style={{ left: (stick?.x ?? 96) - 56, top: (stick?.y ?? window.innerHeight - 150) - 56 }} />
      {stick && <div className="tjoy-knob" style={{ left: stick.x + stick.dx - 26, top: stick.y + stick.dy - 26 }} />}
      <span>MOVE</span>
    </div>
    <div className="tlook" onPointerDown={lookDown} onPointerMove={lookMove} onPointerUp={lookUp} onPointerCancel={lookUp} onContextMenu={e => e.preventDefault()} />
    <div className="tbtns">
      <Btn label="II" onDown={onPause} className="pause" />
      {aircraft ? <>
        <Btn label="CANNON" big onDown={() => I.setLmb(true)} onUp={() => I.setLmb(false)} />
        <Btn label="ROCKET" onDown={() => I.setRmb(true)} onUp={() => I.setRmb(false)} />
        <Btn label="CLIMB" onDown={() => I.press('Space')} onUp={() => I.release('Space')} />
        <Btn label="DESCEND" onDown={() => I.press('ControlLeft')} onUp={() => I.release('ControlLeft')} />
        <Btn label="CAMERA" onDown={() => I.tap('KeyV')} />
        <Btn label="EXIT" onDown={() => I.tap('KeyF')} />
      </> : piloting ? <>
        <Btn label="DETONATE" big onDown={() => I.setLmb(true)} onUp={() => I.setLmb(false)} />
        <Btn label="DROP" onDown={() => I.setRmb(true)} onUp={() => I.setRmb(false)} />
        <Btn label="ACRO" onDown={() => I.tap('KeyV')} />
        <Btn label="MARK" onDown={() => I.tap('KeyG')} />
        <Btn label="RETURN" onDown={() => I.tap('KeyF')} />
      </> : <>
        <Btn label="FIRE" big onDown={() => I.setLmb(true)} onUp={() => I.setLmb(false)} />
        <Btn label="ADS" onDown={() => I.setRmb(true)} onUp={() => I.setRmb(false)} />
        <Btn label="JUMP" onDown={() => I.tap('Space')} />
        <Btn label="CROUCH" onDown={() => I.tap('KeyC')} />
        <Btn label="RELOAD" onDown={() => I.tap('KeyR')} />
        <Btn label="GRENADE" onDown={() => I.tap('KeyG')} />
        <Btn label="USE" onDown={() => I.tap('KeyF')} />
        <Btn label="WEAPON" onDown={() => I.tap('KeyY')} />
        <Btn label="HEAL" onDown={() => I.tap('KeyH')} />
        <Btn label="MAP" onDown={() => I.tap('KeyM')} />
        <Btn label="DRONE" onDown={() => I.tap('Digit8')} />
      </>}
    </div>
  </div>;
}
export const isTouchDevice = () => typeof window !== 'undefined' && ('ontouchstart' in window || navigator.maxTouchPoints > 0);
