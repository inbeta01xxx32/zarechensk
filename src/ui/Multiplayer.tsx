import { useEffect, useRef, useState } from 'react';
import { Net } from '../net/net';
import { rtcAvailable } from '../net/link';
import type { Game, GameConfig } from '../game/game';

/**
 * Multiplayer screen: host or join a direct peer-to-peer session.
 *
 * Two ways in, both serverless:
 *   • LAN ROOM — a four-letter code. Two tabs on the same machine (or two browsers on the same computer
 *     profile) pair themselves through a BroadcastChannel; nothing is typed but the code.
 *   • LINK CODE — one blob pasted to a friend over any chat app and one blob pasted back. This is the
 *     path that works across the internet with no server of any kind, and it also works between two
 *     machines on a LAN (leave STUN off and the connection never leaves the local network).
 */
export function MultiplayerPanel({ net, onStart, onAttach, game }: {
  net: Net | null; onStart: (cfg: GameConfig) => void; onAttach: (n: Net | null) => void; game?: Game | null;
}) {
  const [, bump] = useState(0);
  const [name, setName] = useState(() => { try { return localStorage.getItem('zarechensk.name') ?? 'OPERATOR'; } catch { return 'OPERATOR'; } });
  const [room, setRoom] = useState('');
  const [stun, setStun] = useState(false);
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  const [offer, setOffer] = useState('');
  const [answerIn, setAnswerIn] = useState('');
  const [answerOut, setAnswerOut] = useState('');
  const [codeIn, setCodeIn] = useState('');
  const tickRef = useRef(0);

  // repaint while a session is live so pings and rosters update
  useEffect(() => { const id = setInterval(() => bump(t => t + 1), 400); return () => clearInterval(id); }, []);
  useEffect(() => { if (net) { net.onState = () => bump(t => t + 1); net.onChat = () => bump(t => t + 1); } }, [net]);
  useEffect(() => { try { localStorage.setItem('zarechensk.name', name); } catch { /* private mode */ } }, [name]);

  const say = (e: unknown) => setErr(e instanceof Error ? e.message : String(e));

  const host = async (lan: boolean) => {
    setErr(''); setBusy(lan ? 'opening room' : 'creating code');
    const n = new Net({ name });
    n.onChat = () => bump(t => t + 1);
    onAttach(n);
    try {
      if (lan) { const r = room || randomRoom(); setRoom(r); await n.host(r, name, { lan: true, stun }); }
      else { setRoom('CODE'); const code = await n.hostCode(true); setOffer(code); }
    } catch (e) { say(e); } finally { setBusy(''); }
  };
  const pasteAnswer = async () => { setErr(''); if (!net) return; try { await net.applyAnswer(answerIn.trim()); setAnswerIn(''); } catch (e) { say(e); } };
  const join = async (lan: boolean) => {
    setErr(''); setBusy('connecting');
    const n = new Net({ name });
    n.onChat = () => bump(t => t + 1);
    onAttach(n);
    try {
      if (lan) await n.join((room || '').toUpperCase() || 'XXXX', name);
      else { const ans = await n.joinCode(codeIn.trim()); setAnswerOut(ans); }
    } catch (e) { say(e); } finally { setBusy(''); }
  };
  const start = () => {
    const cfg: GameConfig = { mode: 'sandbox', sky: 'overcast', weather: 'clear', winter: false, infinite: true, bottomless: false, difficulty: 1, allies: 20, enemies: 24, seed: 7 };
    net?.broadcastStart(cfg);
    onStart(cfg);
  };

  const live = net?.status === 'connected';
  const hosting = net?.role === 'host';
  return <div className="mp">
    <div className="section-head"><div><div className="title-kicker">PEER TO PEER · NO SERVER</div><h2>Direct link</h2></div>
      <span className="mono">{rtcAvailable() ? 'WEBRTC READY' : 'NO WEBRTC IN THIS BROWSER'}</span></div>
    <p className="section-intro">
      Two browsers, one battlefield, no middleman. The host runs the simulation and streams it; the joiner flies its own body and
      everything else is interpolated from the host. On a LAN the traffic never leaves the network — leave STUN off and the
      connection is a direct host-to-host path. Off the LAN, turn STUN on or use the paste codes, which need nothing at all.
    </p>
    <div className="mp-grid">
      <div className="mp-card">
        <label>OPERATOR NAME</label>
        <input className="mp-input" value={name} maxLength={18} onChange={e => setName(e.target.value.toUpperCase())} />
        <label>ROOM CODE</label>
        <div className="mp-row"><input className="mp-input mono" value={room} maxLength={8} placeholder="auto" onChange={e => setRoom(e.target.value.toUpperCase())} />
          <button className="btn" onClick={() => setRoom(randomRoom())}>NEW</button></div>
        <button className={'rule ' + (stun ? 'on' : 'rule')} onClick={() => setStun(!stun)}><i /><div><b>STUN (INTERNET)</b><small>Off: host candidates only, so the link stays on your own network. On: discovers a public path for players who are not on the same LAN.</small></div></button>
        <div className="mp-actions">
          <button className="btn primary" disabled={!!busy || (!!net?.role && net.status === 'connected')} onClick={() => host(true)}>HOST ROOM</button>
          <button className="btn" disabled={!room || !!busy || (!!net?.role && net.status === 'connected')} onClick={() => join(true)}>JOIN ROOM</button>
        </div>
        <div className="mp-hint mono">LAN rooms pair two tabs or two browsers on the same machine automatically. On separate machines use the paste codes below.</div>
      </div>
      <div className="mp-card">
        <label>PASTE CODES · WORKS ANYWHERE</label>
        <div className="mp-row"><button className="btn" disabled={!!busy} onClick={() => host(false)}>CREATE HOST CODE</button></div>
        {offer && <><textarea className="mp-code mono" readOnly value={offer} onFocus={e => e.currentTarget.select()} /><div className="mp-hint mono">Send this to your friend. Paste their answer below.</div>
          <textarea className="mp-code mono" placeholder="paste the answer code here" value={answerIn} onChange={e => setAnswerIn(e.target.value)} />
          <button className="btn" disabled={!answerIn.trim()} onClick={pasteAnswer}>CONNECT</button></>}
        {!offer && <><textarea className="mp-code mono" placeholder="paste the host code here" value={codeIn} onChange={e => setCodeIn(e.target.value)} />
          <button className="btn" disabled={!codeIn.trim() || !!busy} onClick={() => join(false)}>ANSWER CODE</button>
          {answerOut && <><textarea className="mp-code mono" readOnly value={answerOut} onFocus={e => e.currentTarget.select()} /><div className="mp-hint mono">Send this back to the host.</div></>}</>}
      </div>
    </div>
    <div className="mp-status">
      <div className={'mp-pill' + (live ? ' ok' : net?.status === 'error' ? ' bad' : '')}>{net ? net.statusText() : 'OFFLINE'}</div>
      {net && <span className="mono">{net.role ? net.role.toUpperCase() : ''} {net.room ? '· ' + net.room : ''} {busy ? '· ' + busy : ''}</span>}
      {net && <button className="btn" onClick={() => { net.close(); onAttach(null); }}>LEAVE</button>}
      {hosting && live && <button className="btn primary" onClick={start}>{game?.running ? 'RESTART BATTLE' : 'START BATTLE'}</button>}
      {!hosting && live && <span className="mono">waiting for the host to start the battle…</span>}
      {err && <span className="mp-err mono">{err}</span>}
    </div>
    {net && net.peers.length > 0 && <div className="mp-roster">{net.peers.map(p => <div key={p.id} className="mp-player">
      <b>{p.name}</b><span className="mono">{p.host ? 'HOST' : 'CLIENT'} · {p.ping || 0} MS</span></div>)}</div>}
    {net && <div className="mp-hint mono">
      {net.role === 'host' ? 'You host the simulation: as host you own the world, the clients see it a fraction of a second behind.' : 'You are a client: your own body is local, everything else is streamed from the host.'}
      {' '}Snapshot {Math.round(1 / 0.066)} Hz · {net.stats.entities} entities · {net.stats.snapshots} frames sent
    </div>}
    <span style={{ display: 'none' }}>{tickRef.current}</span>
  </div>;
}

const randomRoom = () => { const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; let s = ''; for (let i = 0; i < 4; i++) s += A[Math.floor(Math.random() * A.length)]; return s; };
