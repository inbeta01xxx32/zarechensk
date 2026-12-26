import { useEffect, useRef, useState } from 'react';
import { Net } from '../net/net';
import { rtcAvailable } from '../net/link';
import type { Game, GameConfig } from '../game/game';

/**
 * Multiplayer: two buttons and a four-letter code.
 *
 * Host: press HOST, read out the code (or press "open a second player" and let it hand itself the code
 * in a new tab), press START BATTLE. Join: type the code, press JOIN, wait for the host to start.
 *
 * Everything else — the copy-paste SDP codes for playing across machines that are not on the same
 * network, and the STUN switch — lives under ADVANCED, because it is a fallback, not the way in.
 */
export function MultiplayerPanel({ net, onStart, onAttach, game }: {
  net: Net | null; onStart: (cfg: GameConfig) => void; onAttach: (n: Net | null) => void; game?: Game | null;
}) {
  const [, bump] = useState(0);
  const [room, setRoom] = useState(() => randomRoom());
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState('');
  const [copied, setCopied] = useState(false);
  const [stun, setStun] = useState(false);
  const [name, setName] = useState(() => { try { return localStorage.getItem('zarechensk.name') ?? 'OPERATOR'; } catch { return 'OPERATOR'; } });
  const [offer, setOffer] = useState('');
  const [answerIn, setAnswerIn] = useState('');
  const [answerOut, setAnswerOut] = useState('');
  const [codeIn, setCodeIn] = useState('');
  const autoJoined = useRef(false);

  useEffect(() => { const id = setInterval(() => bump(t => t + 1), 350); return () => clearInterval(id); }, []);
  useEffect(() => { if (net) { net.onState = () => bump(t => t + 1); net.onChat = () => bump(t => t + 1); } }, [net]);
  useEffect(() => { try { localStorage.setItem('zarechensk.name', name); } catch { /* private mode */ } }, [name]);

  const say = (e: unknown) => setErr(e instanceof Error ? e.message : String(e));
  const hosted = net?.role === 'host';
  const joined = net?.role === 'client';
  const live = net?.status === 'connected';
  const players = net?.players.size ?? 0;

  const host = async () => {
    setErr(''); setBusy('opening the room');
    const n = new Net({ name });
    n.onChat = () => bump(t => t + 1);
    onAttach(n);
    try { await n.host(room, name, { lan: true, stun }); } catch (e) { say(e); } finally { setBusy(''); }
  };
  const join = async (code = room) => {
    setErr(''); setBusy('connecting');
    const n = new Net({ name });
    n.onChat = () => bump(t => t + 1);
    onAttach(n);
    try { await n.join(code.toUpperCase(), name); } catch (e) { say(e); } finally { setBusy(''); }
  };
  const start = () => {
    const cfg: GameConfig = { mode: 'sandbox', sky: 'overcast', weather: 'clear', winter: false, infinite: true, bottomless: false, difficulty: 1, allies: 20, enemies: 24, seed: 7 };
    net?.broadcastStart(cfg);
    onStart(cfg);
  };
  /** Hand this tab's room to a second window: it opens straight into the join screen with the code filled in. */
  const openSecond = () => {
    const url = `${location.origin}${location.pathname}#join=${room}`;
    window.open(url, '_blank', 'noopener');
  };
  const copy = async () => {
    try { await navigator.clipboard.writeText(room); setCopied(true); setTimeout(() => setCopied(false), 1600); } catch { setErr('clipboard blocked — read the code aloud'); }
  };

  // a tab opened with #join=CODE joins on its own as soon as the audio gate is out of the way
  useEffect(() => {
    const m = /^#join=([A-Z0-9]{4})$/i.exec(location.hash);
    if (!m || autoJoined.current || net) return;
    autoJoined.current = true;
    setRoom(m[1].toUpperCase());
    void join(m[1]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return <div className="mp">
    <div className="section-head"><div><div className="title-kicker">PEER TO PEER · NO SERVER</div><h2>Play together</h2></div>
      <span className="mono">{rtcAvailable() ? 'DIRECT LINK READY' : 'THIS BROWSER HAS NO WEBRTC'}</span></div>

    {!hosted && !joined && <div className="mp-simple">
      <button className="mp-big primary" onClick={host} disabled={!!busy}>
        <b>HOST A GAME</b><small>opens a room on this machine</small>
      </button>
      <div className="mp-or">or</div>
      <div className="mp-join">
        <input className="mp-code-in mono" value={room} maxLength={8} onChange={e => setRoom(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))} />
        <button className="mp-big" onClick={() => join()} disabled={!!busy || room.length < 3}><b>JOIN</b><small>type the host's code</small></button>
      </div>
      {busy && <div className="mp-hint mono">{busy}…</div>}
      {err && <div className="mp-err mono">{err}</div>}
      <p className="mp-lead">
        Two tabs or two windows in this browser: that is all it takes. The host runs the battle and the
        other player sees it a fraction of a second later. On a second computer or phone? Open
        ADVANCED below and swap one code each way.
      </p>
    </div>}

    {(hosted || joined) && <div className="mp-live">
      {hosted && <div className="mp-room">
        <div><label>ROOM CODE</label><b className="mp-room-code mono">{room}</b></div>
        <div className="mp-room-actions">
          <button className="btn" onClick={copy}>{copied ? 'COPIED' : 'COPY CODE'}</button>
          <button className="btn" onClick={openSecond} disabled={players > 1}>OPEN A SECOND PLAYER</button>
        </div>
      </div>}
      <div className={'mp-pill' + (live ? ' ok' : net?.status === 'error' ? ' bad' : '')}>{plainStatus(net, players)}</div>
      <div className="mp-actions">
        {hosted && <button className="btn primary" onClick={start} disabled={!live}>{game?.running ? 'RESTART BATTLE' : 'START BATTLE'}</button>}
        <button className="btn" onClick={() => { net?.close(); onAttach(null); setErr(''); }}>LEAVE</button>
      </div>
      {hosted && players < 2 && <div className="mp-hint mono">waiting for a player · share the code, or press OPEN A SECOND PLAYER</div>}
      {!hosted && live && <div className="mp-hint mono">the host starts the battle</div>}
      {err && <div className="mp-err mono">{err}</div>}
      {net && net.peers.length > 0 && <div className="mp-roster">{net.peers.map(p => <div key={p.id} className="mp-player">
        <b>{p.name}</b><span className="mono">{p.host ? 'HOST' : 'CLIENT'} · {p.ping || 0} MS</span></div>)}</div>}
      <div className="mp-hint mono">
        {hosted ? 'You are the host: your machine runs the battle.' : 'You are the client: your own body is local, everything else comes from the host.'}
        {net && net.role === 'client' && ` Showing the world ${Math.round(net.lag * 1000)} ms behind the host.`}
      </div>
      {hosted && players > 1 && <div className="mp-hint mono">Two windows on one machine halves both frame rates. For a smooth host, play the second player from another device.</div>}
    </div>}

    <details className="mp-adv">
      <summary className="mono">ADVANCED · two machines, paste codes, STUN</summary>
      <div className="mp-adv-body">
        <p className="mp-lead">If both machines are on the same network the room code above may work directly. If it does not, use these: one blob to your friend over any chat app, one blob back.</p>
        <div className="mp-row"><button className="btn" disabled={!!busy} onClick={async () => {
          setErr('');
          const n = new Net({ name }); n.onChat = () => bump(t => t + 1); onAttach(n);
          try { setOffer(await n.hostCode(stun)); } catch (e) { say(e); }
        }}>CREATE HOST CODE</button>
          <button className={'rule ' + (stun ? 'on' : 'rule')} onClick={() => setStun(!stun)} style={{ flex: 1 }}><i /><div><b>STUN</b><small>Only for players who are not on your network.</small></div></button>
        </div>
        {offer && <><textarea className="mp-code mono" readOnly value={offer} onFocus={e => e.currentTarget.select()} />
          <div className="mp-hint mono">send that to your friend, then paste their answer here</div>
          <textarea className="mp-code mono" placeholder="their answer code" value={answerIn} onChange={e => setAnswerIn(e.target.value)} />
          <button className="btn" disabled={!answerIn.trim() || !net} onClick={async () => { setErr(''); try { await net!.applyAnswer(answerIn.trim()); setAnswerIn(''); } catch (e) { say(e); } }}>CONNECT</button></>}
        {!offer && <><textarea className="mp-code mono" placeholder="paste the host code here" value={codeIn} onChange={e => setCodeIn(e.target.value)} />
          <div className="mp-row"><button className="btn" disabled={!codeIn.trim() || !!busy} onClick={async () => {
            setErr(''); const n = new Net({ name }); n.onChat = () => bump(t => t + 1); onAttach(n);
            try { setAnswerOut(await n.joinCode(codeIn.trim())); } catch (e) { say(e); }
          }}>ANSWER CODE</button></div>
          {answerOut && <><textarea className="mp-code mono" readOnly value={answerOut} onFocus={e => e.currentTarget.select()} />
            <div className="mp-hint mono">send this back to the host</div></>}</>}
        <label>YOUR NAME</label>
        <input className="mp-input" value={name} maxLength={18} onChange={e => setName(e.target.value.toUpperCase())} />
      </div>
    </details>
  </div>;
}

function plainStatus(net: Net | null, players: number) {
  if (!net) return 'OFFLINE';
  if (net.status === 'error') return (net.detail || 'connection lost').toUpperCase();
  if (net.status === 'hosting') return 'WAITING FOR A PLAYER';
  if (net.status === 'joining') return 'CONNECTING';
  if (net.status === 'connected') return net.role === 'host' ? `CONNECTED · ${players} IN THE ROOM` : 'CONNECTED TO THE HOST';
  return 'OFFLINE';
}
const randomRoom = () => { const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; let s = ''; for (let i = 0; i < 4; i++) s += A[Math.floor(Math.random() * A.length)]; return s; };
