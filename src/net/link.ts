import { decodeMsg, encodeMsg, type Msg } from './proto';

/**
 * WebRTC transport.
 *
 * There is no game server anywhere in this: two browsers talk directly. On a LAN the connection is a
 * straight host-to-host path with no internet involved at all (no STUN is used unless the operator asks
 * for it). Off the LAN it falls back to STUN to discover a public path.
 *
 * Signalling is the only thing that would normally need a server, and this avoids one two ways:
 *   • `LAN room`  — a BroadcastChannel mux: two tabs on the same browser pair themselves by room code,
 *                   offer/answer/ICE all exchanged automatically. Also the transport the tests use.
 *   • `codes`     — copy-paste SDP: the host pastes one blob to a friend over any chat app, the friend
 *                   pastes the shorter answer blob back. Works across the internet with no infrastructure.
 */

export type LinkState = 'new' | 'signaling' | 'connecting' | 'open' | 'closed' | 'failed';

export interface RtcLike {
  createDataChannel(label: string, opts?: RTCDataChannelInit): RTCDataChannelLike;
  createOffer(): Promise<{ type: string; sdp?: string }>;
  createAnswer(): Promise<{ type: string; sdp?: string }>;
  setLocalDescription(d: { type: string; sdp?: string }): Promise<void>;
  setRemoteDescription(d: { type: string; sdp?: string }): Promise<void>;
  addIceCandidate?(c: unknown): Promise<void>;
  close(): void;
  onconnectionstatechange: ((e?: unknown) => void) | null;
  oniceconnectionstatechange: ((e?: unknown) => void) | null;
  onicecandidate: ((e: { candidate: unknown | null }) => void) | null;
  ondatachannel: ((e: { channel: RTCDataChannelLike }) => void) | null;
  connectionState?: string;
  iceGatheringState?: string;
  addEventListener?(t: string, f: () => void): void;
  removeEventListener?(t: string, f: () => void): void;
}
export interface RTCDataChannelLike {
  readyState: string; bufferedAmount?: number; binaryType?: string;
  send(d: string): void; close(): void;
  onopen: ((e?: unknown) => void) | null;
  onclose: ((e?: unknown) => void) | null;
  onerror: ((e?: unknown) => void) | null;
  onmessage: ((e: { data: unknown }) => void) | null;
}

/** Injected so the headless harness can run the real link logic without a browser. */
let RTC_CTOR: (() => RtcLike) | null = null;
export function setRtcFactory(f: (() => RtcLike) | null) { RTC_CTOR = f; }
export function rtcAvailable() { return !!(RTC_CTOR || (globalThis as { RTCPeerConnection?: unknown }).RTCPeerConnection); }
function newRtc(stun: boolean): RtcLike {
  if (RTC_CTOR) return RTC_CTOR();
  const C = (globalThis as unknown as { RTCPeerConnection: new (c: RTCConfiguration) => RtcLike }).RTCPeerConnection;
  return new C(stun
    ? { iceServers: [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }], bundlePolicy: 'max-bundle' }
    : { iceServers: [], bundlePolicy: 'max-bundle' });
}

const B64 = {
  enc(s: string) {
    if (typeof btoa === 'function') return btoa(unescape(encodeURIComponent(s)));
    return Buffer.from(s, 'utf8').toString('base64');
  },
  dec(s: string) {
    if (typeof atob === 'function') return decodeURIComponent(escape(atob(s)));
    return Buffer.from(s, 'base64').toString('utf8');
  },
};

export interface LinkHandlers {
  onmsg?: (m: Msg) => void;
  onstate?: (s: LinkState, detail?: string) => void;
}

export class Link {
  pc: RtcLike | null = null;
  dc: RTCDataChannelLike | null = null;
  state: LinkState = 'new';
  rtt = 0; sentBytes = 0; gotBytes = 0; drops = 0;
  private h: LinkHandlers; private pingAt = 0; private lastState = '';
  constructor(public stun = false, h: LinkHandlers = {}) { this.h = h; }
  /** Register (or replace) the message handler after the link has been created. */
  set onMsg(f: ((m: Msg) => void) | undefined) { this.h.onmsg = f; }
  /** Register the state callback (open/failed/closed) after creation. */
  set onState(f: ((s: LinkState, detail?: string) => void) | undefined) { this.h.onstate = f; }

  private set(s: LinkState, detail?: string) {
    if (this.state === s) return;
    this.state = s; this.h.onstate?.(s, detail);
  }

  /** Adopt a raw data channel (from `createDataChannel` or an inbound one). Public for the harness. */
  attachChannel(dc: RTCDataChannelLike) {
    this.dc = dc;
    try { dc.binaryType = 'arraybuffer'; } catch { /* not every impl exposes it */ }
    dc.onopen = () => this.set('open');
    dc.onclose = () => this.set('closed');
    dc.onerror = () => this.set('failed', 'data channel error');
    dc.onmessage = e => {
      const raw = typeof e.data === 'string' ? e.data : '';
      if (!raw) return;
      this.gotBytes += raw.length;
      const m = decodeMsg(raw);
      if (!m) return;
      if (m.t === 'ping') { this.send({ t: 'pong', s: m.s }); return; }
      if (m.t === 'pong') { this.rtt = Math.max(0, (Date.now() - m.s) / 2000); return; }
      this.h.onmsg?.(m);
    };
  }

  private wirePc(pc: RtcLike) {
    this.pc = pc;
    pc.onconnectionstatechange = () => {
      const s = pc.connectionState ?? '';
      if (s === this.lastState) return; this.lastState = s;
      if (s === 'connected') this.set(this.dc?.readyState === 'open' ? 'open' : 'connecting');
      else if (s === 'connecting') this.set('connecting');
      else if (s === 'failed') this.set('failed', 'connection failed');
      else if (s === 'disconnected') this.set('connecting', 'link lost, recovering');
      else if (s === 'closed') this.set('closed');
    };
    pc.oniceconnectionstatechange = () => {
      const s = (pc as { iceConnectionState?: string }).iceConnectionState;
      if (s === 'failed') this.set('failed', 'ICE failed');
      if (s === 'disconnected') this.set('connecting', 'link lost, recovering');
    };
    pc.ondatachannel = e => this.attachChannel(e.channel);
  }

  /** Offerer side: create the channel and produce the code to send to the joiner. */
  async createOffer(): Promise<string> {
    const pc = newRtc(this.stun); this.wirePc(pc); this.set('signaling');
    this.attachChannel(pc.createDataChannel('zar', { ordered: true }));
    const off = await pc.createOffer();
    await pc.setLocalDescription(off);
    await gather(pc);
    return seal(pc);
  }

  /** Answerer side: consume the host's code and produce the code to send back. */
  async acceptOffer(code: string): Promise<string> {
    const pc = newRtc(this.stun); this.wirePc(pc); this.set('signaling');
    await pc.setRemoteDescription(open2(code));
    const ans = await pc.createAnswer();
    await pc.setLocalDescription(ans);
    await gather(pc);
    return seal(pc);
  }

  /** Offerer side: the joiner's answer completes the handshake. */
  async acceptAnswer(code: string) {
    if (!this.pc) throw new Error('no pending offer');
    await this.pc.setRemoteDescription(open2(code));
    this.set('connecting');
  }

  /**
   * Same-browser (and same-device, across tabs) pairing over a BroadcastChannel: the joiner keeps
   * shouting its offer with the room code until a host answers. No server, no copy-paste.
   */
  async pair(code: string, side: 'host' | 'join', timeoutMs = 45000): Promise<void> {
    const BC = (globalThis as { BroadcastChannel?: new (n: string) => BroadcastChannel }).BroadcastChannel;
    if (!BC) throw new Error('this browser has no BroadcastChannel');
    const ch = new BC(`zarechensk.sig.${code.toUpperCase().trim()}`);
    const me = Math.random().toString(36).slice(2, 9);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const close = () => { clearTimeout(timer); try { ch.close(); } catch { /* already closed */ } };
    try {
      if (side === 'host') {
        await new Promise<void>((resolve, reject) => {
          timer = setTimeout(() => { close(); reject(new Error('nobody joined this room')); }, timeoutMs);
          ch.onmessage = async e => {
            const d = e.data as { k?: string; from?: string; sdp?: string };
            if (!d || d.k !== 'offer' || !d.sdp) return;
            try {
              const answer = await this.acceptOffer(d.sdp);
              ch.postMessage({ k: 'answer', to: d.from, sdp: answer });
              resolve();
            } catch (err) { close(); reject(err); }
          };
        });
      } else {
        const offer = await this.createOffer();
        await new Promise<void>((resolve, reject) => {
          let done = false;
          const finish = (err?: Error) => {
            if (done) return; done = true; clearInterval(shout); clearTimeout(timer);
            if (err) reject(err); else resolve();
          };
          // keep offering: the host may open the room a moment after we start shouting
          const shout = setInterval(() => { if (!done) ch.postMessage({ k: 'offer', from: me, sdp: offer }); }, 700);
          timer = setTimeout(() => finish(new Error('no host answered this room')), timeoutMs);
          ch.onmessage = async e => {
            const d = e.data as { k?: string; to?: string; sdp?: string };
            if (done || !d || d.k !== 'answer' || d.to !== me || !d.sdp) return;
            try { await this.acceptAnswer(d.sdp); finish(); } catch (err) { finish(err as Error); }
          };
          ch.postMessage({ k: 'offer', from: me, sdp: offer });
        });
      }
      // let the data channel come up before returning to the caller
      await this.waitOpen(8000);
      close();
    } catch (e) { close(); throw e; }
  }

  /** Resolve when the channel is open, reject on failure or timeout. */
  waitOpen(ms = 10000): Promise<void> {
    if (this.state === 'open') return Promise.resolve();
    return new Promise((res, rej) => {
      const t = setTimeout(() => { cleanup(); rej(new Error('handshake timed out')); }, ms);
      const prev = this.h.onstate;
      const cleanup = () => { clearTimeout(t); this.h.onstate = prev; };
      this.h.onstate = (s, d) => { prev?.(s, d); if (s === 'open') { cleanup(); res(); } else if (s === 'failed' || s === 'closed') { cleanup(); rej(new Error(d || s)); } };
    });
  }

  send(m: Msg) {
    const dc = this.dc;
    if (!dc || dc.readyState !== 'open') { this.drops++; return false; }
    // never let a slow link build an unbounded backlog: snapshots are disposable, order is not
    if ((dc.bufferedAmount ?? 0) > 192 * 1024) { this.drops++; return false; }
    const s = encodeMsg(m);
    try { dc.send(s); this.sentBytes += s.length; return true; } catch { this.drops++; return false; }
  }

  /** Application-level ping, measured in whole milliseconds. */
  tickPing() { const now = Date.now(); if (now - this.pingAt < 1000) return; this.pingAt = now; this.send({ t: 'ping', s: now }); }

  get buffered() { return this.dc?.bufferedAmount ?? 0; }
  close() { try { this.dc?.close(); } catch { /* already gone */ } try { this.pc?.close(); } catch { /* already gone */ } this.dc = null; this.set('closed'); }
}

function seal(pc: RtcLike): string {
  const d = (pc as unknown as { localDescription?: { type: string; sdp?: string } }).localDescription;
  if (!d?.sdp) throw new Error('no local description');
  return 'ZAR1:' + B64.enc(JSON.stringify({ type: d.type, sdp: d.sdp }));
}
function open2(code: string): { type: string; sdp: string } {
  const s = code.trim(); if (!s.startsWith('ZAR1:')) throw new Error('that is not a Zarechensk code');
  const j = JSON.parse(B64.dec(s.slice(5))) as { type: string; sdp: string };
  if (!j?.sdp) throw new Error('code is missing its session description');
  return j;
}
/** Wait for ICE gathering (non-trickle, so one paste is enough) with a hard cap. */
function gather(pc: RtcLike, ms = 3000): Promise<void> {
  if (pc.iceGatheringState === 'complete') return Promise.resolve();
  return new Promise<void>(res => {
    let done = false; const fin = () => { if (done) return; done = true; pc.removeEventListener?.('icegatheringstatechange', check); res(); };
    const check = () => { if (pc.iceGatheringState === 'complete') fin(); };
    pc.addEventListener?.('icegatheringstatechange', check);
    pc.onicecandidate = e => { if (!e.candidate) fin(); };
    setTimeout(fin, ms);
  });
}
export function codeSize(code: string) { return Math.round(code.length / 1024); }
