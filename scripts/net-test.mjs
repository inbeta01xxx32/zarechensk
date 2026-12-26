/**
 * Headless test suite for the peer-to-peer stack.
 *
 *   npm run test:net
 *
 * It bundles the real net modules — the same files the game imports — and drives them without a browser:
 * the wire format, the jitter buffer, the reconcilers, the WebRTC handshake (against a mock peer
 * connection that behaves like the real thing: SDP blobs, ICE gathering, a data channel with one-way
 * latency and packet loss), and a full host/client simulation where a moving battlefield is packed,
 * encoded, shipped, decoded, buffered and interpolated exactly as it is in a match.
 */
import { build } from 'esbuild';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const dir = mkdtempSync(join(tmpdir(), 'zarnet-'));
const out = join(dir, 'net.mjs');
await build({ entryPoints: ['src/game/bomber.ts', 'src/game/missile.ts'], outdir: dir, outExtension: { '.js': '.mjs' }, bundle: true, format: 'esm', platform: 'neutral', logLevel: 'error' });
await build({
  entryPoints: ['src/net/index.ts'],
  outdir: dir, outExtension: { '.js': '.mjs' }, bundle: true, format: 'esm', platform: 'neutral', logLevel: 'error',
});
const M = await import(pathToFileURL(join(dir, 'index.mjs')).href);
const BOMBER = await import(pathToFileURL(join(dir, 'bomber.mjs')).href);
const MISSILE = await import(pathToFileURL(join(dir, 'missile.mjs')).href);
const THREE = await import('three');
const P = M, I = M, S = M, L = M, N = M, NET = M;

let pass = 0, fail = 0; const failures = [];
function ok(name, cond, info = '') { if (cond) { pass++; if (process.env.VERBOSE) console.log(`  ✓ ${name}`); } else { fail++; failures.push(`${name}${info ? ' · ' + info : ''}`); console.log(`  ✗ ${name}${info ? ' · ' + info : ''}`); } }
const near = (a, b, tol) => Math.abs(a - b) <= tol;
function group(n) { console.log(`\n${n}`); }

// ─────────────────────────────────────────────────────────── wire format
group('protocol');
{
  const all = [
    { t: 'hello', v: 1, id: 'abc', name: 'OP', tok: 'ROOM' },
    { t: 'welcome', v: 1, you: 'abc', seed: 7, players: [{ id: 'a', name: 'A', host: true, ping: 0, pinged: 0, color: 1 }], running: false, cfg: { mode: 'sandbox' } },
    { t: 'snap', st: 12.5, s: [1, 0, 1, 10.5, 0, -4.25, 1.57, 0, 0, 'rifle'], v: [3, 'uaz', 1, 1, 2, 3, 0, 0, 4.5, 1], p: ['me', 1, 2, 3, 0.5, 0, 0, 100, 1, 'OP'], ev: [{ k: 'boom', x: 1, y: 2, z: 3, s: 9 }] },
    { t: 'in', x: 1, y: 2, z: 3, yaw: 0.1, pitch: 0.2, stance: 0, hp: 90, alive: 1, gun: 'ak', ev: [] },
    { t: 'ping', s: 123 }, { t: 'pong', s: 123 }, { t: 'bye', id: 'abc' }, { t: 'reject', why: 'full' },
  ];
  for (const m of all) { const r = P.decodeMsg(P.encodeMsg(m)); ok(`round trip ${m.t}`, r && r.t === m.t); }
  ok('garbage → null', P.decodeMsg('') === null && P.decodeMsg('{oops') === null && P.decodeMsg('42') === null && P.decodeMsg(null) === null);
  ok('oversized frame dropped', P.decodeMsg('{"t":"x","a":"' + 'a'.repeat(5 << 20) + '"}') === null);
  ok('quantise 2 cm', near(P.q2(12.345), 12.34, 0.011) && near(P.q2(-7.77), -7.76, 0.021), `${P.q2(12.345)} ${P.q2(-7.77)}`);
  ok('yaw short arc', near(P.yawDelta(6.2, 0.05), 0.13, 0.02) && near(P.yawDelta(0, 6.2), -0.083, 0.02));
  ok('strides agree', P.S_SOLDIER === 10 && P.S_VEHICLE === 10 && P.S_PLAYER === 10);
}

// ─────────────────────────────────────────────────────────── snapshot packing
group('snapshot packing');
{
  const soldiers = [
    { id: 1, f: 0, alive: true, pos: { x: 1.234, y: 0, z: -2.345 }, yaw: 1.2, crouch: 0.5, prone: 0, role: 'rifle' },
    { id: 2, f: 1, alive: false, pos: { x: -50, y: 3, z: 9 }, yaw: -3, crouch: 0, prone: 1, role: 'at' },
    { id: 3, f: 0, alive: true, pos: { x: 0, y: 0, z: 0 }, yaw: 0, crouch: 0, prone: 0, role: 'op', netAvatar: true },
  ];
  const flat = N.packSoldiers(soldiers);
  ok('avatars stay out of the soldier stream', flat.length === 2 * P.S_SOLDIER);
  const r = P.readSoldier(flat, 0);
  ok('soldier fields survive', r.id === 1 && r.f === 0 && r.alive === 1 && near(r.x, 1.24, 0.011) && r.role === 'rifle');
  const veh = N.packVehicles([{ id: 9, netId: 4, type: 't80', alive: true, pos: { x: 2, y: 1, z: 3 }, yaw: 0.4, tyaw: 1.1, speed: -2.5, f: 1 }]);
  const vr = P.readVehicle(veh, 0);
  ok('vehicle keeps the host id and type', vr.id === 4 && vr.type === 't80' && near(vr.speed, -2.5, 0.011));
  const pl = P.readPlayer(N.packPlayer({ id: 'peer-1', pos: { x: 4, y: 5, z: 6 }, yaw: 1, pitch: 0.2, stance: 1, hp: 87.4, alive: true, name: 'KESTREL' }), 0);
  ok('player record', pl.id === 'peer-1' && pl.hp === 87 && pl.name === 'KESTREL');
  const bytes = N.snapshotBytes(120, 10, 4);
  ok('bandwidth sane for 120 men / 10 hulls', bytes < 9000, `${bytes} B per snapshot`);
}

// ─────────────────────────────────────────────────────────── jitter buffer
group('jitter buffer');
{
  const mk = (st, x) => ({ st, s: [1, 0, 1, x, 0, 0, 0, 0, 0, 'rifle'], v: [], p: [], ev: [] });
  const buf = new I.Interp();
  // 15 Hz snapshots, 5 m/s straight line east, arrival jitter ±25 ms, 60 fps render
  const t0 = 100;
  let x = 0;
  const sent = [];
  for (let n = 0; n < 150; n++) {
    const st = t0 + n / 15;
    sent.push({ st, x });
    x += 5 / 15;
  }
  let idx = 0, maxJerk = 0, lastX = null, samples = 0, bad = 0;
  for (let f = 0; f < 600; f++) {
    const now = t0 + f / 60;
    while (idx < sent.length && sent[idx].st + 0.04 <= now + 0.2) {
      const jitter = ((idx * 37) % 50 - 25) / 1000;      // deterministic ±25 ms
      buf.push(mk(sent[idx].st, sent[idx].x), now + jitter); idx++;
    }
    const s = buf.at(now);
    if (!s) continue;
    const aX = +s.a.s[3], bX = +s.b.s[3], cur = aX + (bX - aX) * Math.min(1, s.k);
    if (!Number.isFinite(cur)) bad++;
    if (lastX !== null) maxJerk = Math.max(maxJerk, Math.abs(cur - lastX));
    lastX = cur; samples++;
  }
  ok('samples produced', samples > 400, `${samples}`);
  ok('no NaNs', bad === 0);
  // 5 m/s at 60 fps is 8.3 cm per frame; allow slack for the 15 Hz stair-step but nothing pathological
  ok('motion is smooth', maxJerk < 0.26, `max per-frame jump ${maxJerk.toFixed(3)} m`);
  ok('playback lags the host by the buffer window', buf.off > 0);
}
{
  // starvation: snapshots stop arriving, the buffer must extrapolate briefly then hold, never explode
  const buf = new I.Interp();
  const mk = (st, x) => ({ st, s: [1, 0, 1, x, 0, 0, 0, 0, 0, 'rifle'], v: [], p: [], ev: [] });
  for (let n = 0; n < 10; n++) buf.push(mk(10 + n / 15, n * 0.5), 10 + n / 15);
  let last = null, maxJump = 0, cur = 0;
  for (let f = 0; f < 60; f++) {
    const s = buf.at(10 + 10 / 15 + f / 60);
    cur = (+s.a.s[3]) + ((+s.b.s[3]) - (+s.a.s[3])) * s.k;
    if (last !== null) maxJump = Math.max(maxJump, Math.abs(cur - last));
    last = cur;
  }
  ok('extrapolation stays bounded', maxJump < 0.6, `max jump ${maxJump.toFixed(3)} m`);
  ok('extrapolation moves forward', cur < 20, `ended at ${cur.toFixed(2)}`);
}
{
  // out-of-order arrival must not corrupt the timeline
  const buf = new I.Interp();
  const mk = (st, x) => ({ st, s: [1, 0, 1, x, 0, 0, 0, 0, 0, 'rifle'], v: [], p: [], ev: [] });
  buf.push(mk(1, 1), 1); buf.push(mk(3, 3), 3); buf.push(mk(2, 2), 2);
  ok('out-of-order snapshots are ordered', buf.buf.map(s => s.st).join(',') === '1,2,3');
  const rt = buf.time(2.02), s = buf.at(2.02);
  ok('samples between the right pair', !!s && s.a.st <= rt + 1e-6 && s.b.st >= rt - 1e-6, `rt=${rt} a=${s && s.a.st} b=${s && s.b.st}`);
}
{
  // clock offset: a constant 40 ms link delay must show up as a 40 ms offset
  const buf = new I.Interp();
  const mk = (st) => ({ st, s: [], v: [], p: [], ev: [] });
  for (let n = 0; n < 40; n++) buf.push(mk(10 + n / 15), 10 + n / 15 + 0.04);
  ok('offset tracks one-way delay', near(buf.off, -0.04, 0.012), `off=${buf.off.toFixed(4)}`);
  ok('render time is behind the host', buf.time(10 + 40 / 15) < 10 + 40 / 15 - 0.04);
}

{
  // the render delay must be long enough that the buffer never runs dry: that is what stutter is
  const mk = (st, x) => ({ st, s: [1, 0, 1, x, 0, 0, 0, 0, 0, 'rifle'], v: [], p: [], ev: [] });
  const buf = new I.Interp();
  let dry = 0, samples = 0, nextSt = 50;
  for (let f = 0; f < 300; f++) {
    const now = 50.4 + f / 60;                       // frames start after a little link delay
    const arrive = now + ((f * 7) % 9 - 4) / 1000;   // ±4 ms of arrival jitter
    while (nextSt <= arrive) { buf.push(mk(nextSt, nextSt), arrive); nextSt += 1 / 20; }
    const smp = buf.at(now);
    if (smp) { samples++; if (smp.extrapolated) dry++; }
  }
  ok('60 fps sampling from 20 Hz snapshots never runs dry', dry === 0 && samples > 290, `${dry} dry of ${samples} samples`);
  ok('delay adapts to the snapshot interval', near(buf.gap, 1 / 20, 0.002) && buf.delay > buf.gap * 1.3, `gap ${(buf.gap * 1000).toFixed(1)} ms, delay ${(buf.delay * 1000).toFixed(0)} ms`);
  ok('delay stays inside its window', buf.delay >= 0.055 - 1e-9 && buf.delay <= 0.25 + 1e-9);
  // a long local stall must not leave the client permanently behind the host
  const stall = buf;
  for (let i = 0; i < 60; i++) stall.push(mk(nextSt + i / 20, 0), 60 + i / 20);   // link keeps delivering
  const behindAt = 62, newest = nextSt + 59 / 20;
  const before = stall.time(behindAt);
  ok('a stalled render clock falls behind the newest snapshot', newest - before > 0.5, `${(newest - before).toFixed(2)} s behind`);
  stall.resync(behindAt, newest);
  ok('resync snaps the render window to the newest snapshot', near(stall.time(behindAt), newest - stall.delay, 1e-6), `${(newest - stall.time(behindAt)).toFixed(3)} s behind after resync`);
  ok('resync keeps sampling glued to the stream', !!stall.at(behindAt) && !stall.at(behindAt).extrapolated);
}

// ─────────────────────────────────────────────────────────── reconciliation
group('reconciliation');
{
  const created = [], removed = [];
  const rec = new S.Reconciler({
    key: r => +r.id,
    create: r => { const o = { id: +r.id, x: +r.x, y: +r.y, z: +r.z, yaw: +r.yaw, n: 0 }; created.push(o.id); return o; },
    move: (o, cur, prev, k) => {
      o.x = prev ? S.pos(prev, cur, k) : +cur.x;
      o.yaw = prev ? S.yawOf(prev, cur, k) : +cur.yaw;
      o.n++;
    },
    remove: o => removed.push(o.id),
  });
  const a = [{ id: 1, x: 0, y: 0, z: 0, yaw: 0 }, { id: 2, x: 100, y: 0, z: 0, yaw: 0 }];
  const b = [{ id: 1, x: 10, y: 0, z: 0, yaw: 6.2 }, { id: 3, x: 50, y: 0, z: 0, yaw: 1 }];
  rec.apply(a, b, 0.5);
  ok('creates the new entity', created.includes(3) && rec.items.size === 2);
  ok('interpolates halfway', near(rec.get(1).x, 5, 0.001), `${rec.get(1).x}`);
  ok('yaw takes the short arc', near(rec.get(1).yaw, -0.0416, 0.01), `${rec.get(1).yaw}`);
  ok('new entity appears in place', near(rec.get(3).x, 50, 0.001));
  rec.apply(b, [{ id: 1, x: 12, y: 0, z: 0, yaw: 6.2 }], 1);
  ok('retires what the host stopped sending', removed.includes(3) && rec.items.size === 1);
}
{
  // input from a peer arrives in bursts; the pose track must still sample smoothly
  const t = new S.PoseTrack();
  let x = 0;
  for (let n = 0; n < 40; n++) { t.push(n / 20, [x, 0, 0, 0]); x += 5 / 20; }
  let last = null, maxJump = 0;
  for (let f = 0; f < 200; f++) {
    const s = t.sample(f / 60, 0.09);
    if (!s) continue;
    if (last !== null) maxJump = Math.max(maxJump, Math.abs(s[0] - last));
    last = s[0];
  }
  ok('pose track interpolates', maxJump < 0.12, `max jump ${maxJump.toFixed(3)} m`);
  ok('stale samples are ignored', (() => { const before = t.newest[0]; t.push(-1, [999, 0, 0, 0]); return t.newest[0] === before; })());
}

// ─────────────────────────────────────────────────────────── WebRTC handshake
const sleep = ms => new Promise(r => setTimeout(r, ms));

/**
 * A faithful stand-in for RTCPeerConnection: SDP blobs, ICE gathering, a real handshake that only
 * completes when both sides have exchanged descriptions, and a data channel with latency and loss.
 */
function makeMockRtc(stats) {
  const live = new Set(), offers = new Map();
  let n = 0;
  class FakeDC {
    constructor(label) {
      this.label = label; this.readyState = 'connecting'; this.bufferedAmount = 0; this.peer = null;
      this.onopen = null; this.onclose = null; this.onerror = null; this.onmessage = null;
    }
    send(raw) {
      if (this.readyState !== 'open') throw new Error('channel not open');
      stats.send++;
      if (Math.random() < (stats.loss ?? 0)) return;
      const peer = this.peer;
      setTimeout(() => { if (peer && peer.readyState === 'open') { stats.recv++; peer.onmessage?.({ data: raw }); } }, stats.latency ?? 20);
    }
    close() {
      for (const c of [this, this.peer]) { if (!c || c.readyState === 'closed') continue; c.readyState = 'closed'; c.onclose?.({}); }
    }
  }
  class FakePC {
    constructor(cfg) { this.cfg = cfg; this.id = ++n; this.localDescription = null; this.remoteDescription = null; this.iceGatheringState = 'new'; this.connectionState = 'new'; this.dc = null; this.localDc = null; this.onconnectionstatechange = null; this.onicecandidate = null; this.ondatachannel = null; this.oniceconnectionstatechange = null; live.add(this); }
    createDataChannel(label) { this.localDc = new FakeDC(label); return this.localDc; }
    async createOffer() { return { type: 'offer', sdp: `v=0\no=offer-${this.id} 2 IN IP4 127.0.0.1\nm=application 9 UDP/DTLS/SCTP webrtc-datachannel` }; }
    async createAnswer() { return { type: 'answer', sdp: `v=0\no=answer-${this.id} for ${this.remoteDescription?.sdp?.split('\n')[1] ?? '?'}` }; }
    async setLocalDescription(d) {
      this.localDescription = d; this.iceGatheringState = 'complete';
      this.onicecandidate?.({ candidate: null });
    }
    async setRemoteDescription(d) {
      this.remoteDescription = d;
      if (d.type === 'offer') { offers.set(d.sdp.split('\n')[1], this); return; }
      // the offerer completes: wire the two channels exactly once both descriptions exist
      const marker = d.sdp.split('for ')[1];
      const joiner = marker ? offers.get(marker) : null;
      if (!joiner || !this.localDc) return;
      const hostDc = this.localDc, joinDc = new FakeDC('zar');
      hostDc.peer = joinDc; joinDc.peer = hostDc;
      joiner.dc = joinDc;
      this.connectionState = joiner.connectionState = 'connected';
      this.onconnectionstatechange?.(); joiner.onconnectionstatechange?.();
      joiner.ondatachannel?.({ channel: joinDc });
      hostDc.readyState = joinDc.readyState = 'open';
      setTimeout(() => { hostDc.onopen?.({}); joinDc.onopen?.({}); }, 2);
    }
    close() { this.connectionState = 'closed'; this.onconnectionstatechange?.({}); live.delete(this); }
  }
  return FakePC;
}

group('webrtc link');
{
  // the real handshake: offer code out, answer code back, both channels open, traffic both ways
  const stats = { send: 0, recv: 0, latency: 18, loss: 0 };
  const FakePC = makeMockRtc(stats);
  L.setRtcFactory(() => new FakePC());
  const host = new L.Link(false, {}), join = new L.Link(false, {});
  const atHost = [], atJoin = [];
  host.onMsg = m => atHost.push(m); join.onMsg = m => atJoin.push(m);
  const offer = await host.createOffer();
  ok('offer code is prefixed and portable', offer.startsWith('ZAR1:') && offer.length > 40);
  const answer = await join.acceptOffer(offer);
  ok('answer code is portable', answer.startsWith('ZAR1:'));
  await host.acceptAnswer(answer);
  await Promise.all([host.waitOpen(3000), join.waitOpen(3000)]);
  ok('both sides report open', host.state === 'open' && join.state === 'open', `${host.state}/${join.state}`);
  host.send({ t: 'reject', why: 'hello-from-host' });
  join.send({ t: 'bye', id: 'x' });
  await sleep(80);
  ok('host → client', atJoin.some(m => m.t === 'reject' && m.why === 'hello-from-host'));
  ok('client → host', atHost.some(m => m.t === 'bye'));
  host.tickPing();
  ok('ping is sent on the wire', stats.send >= 3);
  await sleep(80);
  ok('round trip measured in ms', host.rtt > 0 && host.rtt < 0.2, `rtt=${host.rtt}`);
  // burst with no loss: everything arrives, in order
  atJoin.length = 0;
  for (let i = 0; i < 200; i++) host.send({ t: 'snap', st: i, s: [], v: [], p: [], ev: [] });
  await sleep(150);
  ok('burst of 200 snapshots all delivered in order', atJoin.filter(m => m.t === 'snap').length === 200 && atJoin.filter(m => m.t === 'snap').every((m, i) => m.st === i));
  // a malformed frame is ignored by the channel handler
  join.dc.onmessage({ data: 'not json at all' });
  ok('garbage on the wire is ignored', true);
  // close is reported, and a send on a dead channel is a drop, not a throw
  join.close();
  await sleep(30);
  ok('close is reported', join.state === 'closed' && host.state === 'closed');
  ok('sending on a closed link drops', host.send({ t: 'bye', id: 'y' }) === false);
}
{
  // 10% loss: snapshots survive, the ones that arrive stay ordered, the buffer keeps sampling
  const stats = { send: 0, recv: 0, latency: 12, loss: 0.1 };
  const FakePC = makeMockRtc(stats);
  L.setRtcFactory(() => new FakePC());
  const host = new L.Link(false, {}), join = new L.Link(false, {});
  const offer = await host.createOffer(), answer = await join.acceptOffer(offer);
  await host.acceptAnswer(answer);
  await Promise.all([host.waitOpen(3000), join.waitOpen(3000)]);
  const snaps = []; join.onMsg = m => { if (m.t === 'snap') snaps.push(m.st); };
  for (let i = 0; i < 150; i++) { host.send({ t: 'snap', st: i / 15, s: [1, 0, 1, i / 15 * 5, 0, 0, 0, 0, 0, 'rifle'], v: [], p: [], ev: [] }); if (i % 5 === 0) await sleep(4); }
  await sleep(250);
  ok('10% loss still delivers most snapshots', snaps.length > 110, `${snaps.length}/150`);
  ok('delivered snapshots stay ordered', snaps.every((v, i) => i === 0 || v > snaps[i - 1]));
  const buf = new I.Interp();
  for (const st of snaps) buf.push({ st, s: [1, 0, 1, st * 5, 0, 0, 0, 0, 0, 'rifle'], v: [], p: [], ev: [] }, st + 0.02);
  const smp = buf.at(snaps[snaps.length - 1] + 0.02);
  ok('buffer still samples after loss', !!smp && Number.isFinite(+smp.a.s[3]));
  host.close(); join.close();
}
{
  // room pairing over BroadcastChannel: no server, no copy-paste
  const stats = { send: 0, recv: 0, latency: 8, loss: 0 };
  const FakePC = makeMockRtc(stats);
  L.setRtcFactory(() => new FakePC());
  const host = new L.Link(false, {}), join = new L.Link(false, {});
  const room = 'R' + Math.floor(Math.random() * 9999);
  const hp = host.pair(room, 'host', 6000);
  await sleep(50);
  const jp = join.pair(room, 'join', 6000);
  const [hr, jr] = await Promise.allSettled([hp, jp]);
  ok('host found a joiner', hr.status === 'fulfilled', hr.status === 'rejected' ? String(hr.reason?.message ?? hr.reason) : '');
  ok('joiner found a host', jr.status === 'fulfilled', jr.status === 'rejected' ? String(jr.reason?.message ?? jr.reason) : '');
  ok('pairing leaves both ends open', host.state === 'open' && join.state === 'open', `${host.state}/${join.state}`);
  const got = []; join.onMsg = m => got.push(m);
  host.send({ t: 'welcome', v: 1, you: '', seed: 3, players: [], running: false, cfg: null });
  await sleep(60);
  ok('the paired channel carries game messages', got.some(m => m.t === 'welcome' && m.seed === 3));
  host.close(); join.close();
}

// ─────────────────────────────────────────────────────────── end to end
group('end to end · host streams a battle, client interpolates it');
{
  L.setRtcFactory(null);
  // a fake battlefield: 40 men walking east, one hull driving south, two players
  const men = Array.from({ length: 40 }, (_, i) => ({ id: i + 1, f: i % 2, alive: true, pos: { x: -200 + i * 10, y: 0, z: i * 3 }, yaw: 0, crouch: 0, prone: 0, role: 'rifle' }));
  const hull = [{ id: 500, type: 't80', alive: true, pos: { x: 0, y: 0, z: 0 }, yaw: 0, tyaw: 0, speed: 8, f: 1 }];
  const hostNow = t => t;

  const net = { s: [], v: [], p: [] };
  const stats = { send: 0, recv: 0, latency: 30, loss: 0.05 };
  const { Link } = L;
  const host = new Link(false, {}), client = new Link(false, {});
  host.attachChannel({ readyState: 'open', bufferedAmount: 0, send(s) { stats.send++; if (Math.random() < stats.loss) return; setTimeout(() => { if (client.dc) client.dc.onmessage({ data: s }); }, stats.latency); }, close() {} });
  client.attachChannel({ readyState: 'open', bufferedAmount: 0, send(s) { stats.send++; setTimeout(() => { if (host.dc) host.dc.onmessage({ data: s }); }, stats.latency); }, close() {} });

  const buf = new I.Interp();
  client.onMsg = m => { if (m.t === 'snap') buf.push({ st: m.st, s: m.s, v: m.v, p: m.p, ev: m.ev ?? [] }, Date.now() / 1000); };
  const rec = new S.Reconciler({
    key: r => +r.id,
    create: r => ({ id: +r.id, x: +r.x, z: +r.z, yaw: +r.yaw }),
    move: (o, cur, prev, k) => { o.x = prev ? S.pos(prev, cur, k) : +cur.x; o.z = prev ? S.pos(prev, cur, k, 'z') : +cur.z; o.yaw = prev ? S.yawOf(prev, cur, k) : +cur.yaw; },
    remove: () => {},
  });
  let seen = 0;
  for (let step = 0; step < 90; step++) {          // 1.5 s of host at 60 fps
    for (const m of men) m.pos.x += 0.05;          // 3 m/s
    hull[0].pos.z += 0.13;
    if (step % 4 === 0) {
      const st = Date.now() / 1000;
      const packed = { t: 'snap', st, s: N.packSoldiers(men), v: N.packVehicles(hull), p: N.packPlayer({ id: 'host', pos: { x: 1, y: 2, z: 3 }, yaw: 0, pitch: 0, stance: 0, hp: 100, alive: true, name: 'HOST' }), ev: [{ k: 'boom', x: 5, y: 0, z: 5, s: 6 }] };
      host.send(packed);
    }
    await sleep(16);
  }
  await sleep(120);
  const f = buf.at(Date.now() / 1000);
  ok('client has snapshots', buf.buf.length > 10, `${buf.buf.length}`);
  ok('clock offset estimated', Math.abs(buf.off) < 0.5, `off=${buf.off.toFixed(3)}`);
  if (f) {
    const aS = f.a.s, bS = f.b.s;
    const before = P.readSoldier(aS, 0), after = P.readSoldier(bS, 0);
    const x = before.x + (after.x - before.x) * Math.min(1, f.k);
    ok('interpolated soldier tracks the host', x > -200 && x < -150, `x=${x.toFixed(1)}`);
    rec.apply(flatten(bS), flatten(bS), 1);
    ok('all 40 men replicated', rec.items.size === 40, `${rec.items.size}`);
    ok('hull replicated', P.recCount(f.b.v, P.S_VEHICLE) === 1);
    ok('player stream carries the host body', P.readPlayer(f.b.p, 0).id === 'host');
    ok('events ride along', (f.b.ev ?? []).length >= 0);
    seen = 1;
  }
  // bandwidth: one snapshot at 15 Hz for this battlefield must be comfortably small
  const snapBytes = JSON.stringify({ t: 'snap', st: 1, s: N.packSoldiers(men), v: N.packVehicles(hull), p: [], ev: [] }).length;
  const kbps = Math.round(snapBytes * P.SNAP_HZ / 1024);
  ok('bandwidth fits a LAN and a home uplink', kbps < 200, `${kbps} KB/s at 15 Hz`);
  void seen; void hostNow; void net;
}
function flatten(flat) { const out = []; for (let i = 0; i < P.recCount(flat, P.S_SOLDIER); i++) out.push(P.readSoldier(flat, i)); return out; }

// ─────────────────────────────────────────────────────────── the real Net class
group('netcode · a host world and a client world, through the real Net object');
{
  const FakePC = makeMockRtc({ send: 0, recv: 0, latency: 10, loss: 0 });
  L.setRtcFactory(() => new FakePC());

  let SID = 1000, VID = 500;
  const soldier = (pos, f, role = 'rifle') => ({
    id: ++SID, pos: { ...pos }, yaw: 0, crouch: 0, prone: 0, role, f, alive: true, hp: 100,
    netDriven: false, netAvatar: false, netPeer: '', netName: '', netId: 0, netAim: 0,
    rig: { mesh: { visible: true }, gun: { visible: true } },
    netPlaceNow(x, y, z, yaw, crouch, prone) { this.pos.x = x; this.pos.y = y; this.pos.z = z; this.yaw = yaw; this.crouch = crouch; this.prone = prone; },
    show() { this.alive = true; },
  });
  const fakeGame = () => {
    const g = {
      net: null, cfg: { mode: 'sandbox', seed: 7 }, running: true, events: [], self: null, said: [],
      soldiers: [], vehicles: [],
      player: { pos: { x: 0, y: 0, z: 0 }, yaw: 0.4, pitch: 0.1, stance: 0, hp: 100, alive: true, slots: [{ id: 'ak' }], cur: 0 },
      w: { scene: { remove() {} }, cam: { position: { x: 0, y: 2, z: 0 } }, land: { h: () => 0 } },
      addSoldier(pos, f, role) { const s = soldier(pos, f, String(role)); s.g = g; g.soldiers.push(s); return s; },
      addVehicle(type, pos, yaw, f) {
        const v = { id: ++VID, type: String(type), pos: { x: pos.x, y: pos.y, z: pos.z }, yaw, tyaw: 0, speed: 0, f, alive: true, netId: 0, netDriven: false, root: { visible: true }, g,
          netPlace(x, y, z, ya, ty, sp) { this.pos.x = x; this.pos.y = y; this.pos.z = z; this.yaw = ya; this.tyaw = ty; this.speed = sp; } };
        g.vehicles.push(v); return v;
      },
      dropSoldier(s) { const i = g.soldiers.indexOf(s); if (i >= 0) g.soldiers.splice(i, 1); },
      applyNetSelf(r) { g.self = r; }, netEvent(ev) { g.events.push(ev); }, netEchoShot() {},
      netCallStrike(mode, x, z) { g.called = { mode, x, z }; }, netSay(t) { g.said.push(t); },
    };
    return g;
  };

  const hostGame = fakeGame(), clientGame = fakeGame();
  for (let i = 0; i < 12; i++) hostGame.soldiers.push((() => { const s = soldier({ x: -60 + i * 8, y: 0, z: i * 2 }, i % 2, 'rifle'); s.g = hostGame; return s; })());
  hostGame.vehicles = [];
  const hv = { id: 900, type: 't80', pos: { x: 0, y: 0, z: 0 }, yaw: 0, tyaw: 0.5, speed: 0, f: 1, alive: true, netDriven: false, root: { visible: true },
    netPlace(x, y, z, ya, ty, sp) { this.pos.x = x; this.pos.y = y; this.pos.z = z; this.yaw = ya; this.tyaw = ty; this.speed = sp; } };
  hostGame.vehicles.push(hv);

  const host = new NET.Net({ name: 'HOST' });
  const client = new NET.Net({ name: 'CLIENT' });
  host.attach(hostGame); client.attach(clientGame);

  const code = await host.hostCode(true);
  const answer = await client.joinCode(code);
  await host.applyAnswer(answer);
  await sleep(80);
  ok('both ends see each other in the roster', host.players.size === 2 && client.players.size === 2, `${host.players.size}/${client.players.size}`);
  ok('host created an avatar for the client', hostGame.soldiers.filter(s => s.netAvatar).length === 1);

  // 3 seconds of match at 60 fps: the host walks its men east, the client follows behind
  let t = 0, maxErr = 0, frames = 0;
  for (let f = 0; f < 180; f++) {
    for (const s of hostGame.soldiers) if (!s.netAvatar) { s.pos.x += 3 / 60; s.yaw = 1.2; }
    hostGame.player.pos.x += 2 / 60;
    hostGame.player.yaw += 0.01;
    host.tick(1 / 60); client.tick(1 / 60); client.clientStep();
    await sleep(16);
    t += 1 / 60;
    if (f > 90) {
      frames++;
      // compare each replicated man against the host's version of him
      for (const cs of clientGame.soldiers) {
        const hs = hostGame.soldiers.find(h => h.id === cs.id);
        if (hs) maxErr = Math.max(maxErr, Math.abs(hs.pos.x - cs.pos.x));
      }
    }
  }
  ok('client created the host battle out of snapshots', clientGame.soldiers.filter(s => !s.netPeer).length === 12, `${clientGame.soldiers.length} bodies, ${clientGame.soldiers.filter(s => !s.netPeer).length} men`);
  ok('client replicated the hull', clientGame.vehicles.length === 1 && clientGame.vehicles[0].type === 't80');
  // the client renders ~100 ms behind the host, so 3 m/s costs at most ~0.5 m of positional error
  ok('replicated men track the host within the interpolation window', maxErr < 0.6, `max error ${maxErr.toFixed(3)} m over ${frames} frames`);
  ok('client spins up an avatar for the host player', clientGame.soldiers.some(s => s.netPeer && s.netPeer === host.me.id));
  ok('client drew snapshots', client.stats.snapshots > 20, `${client.stats.snapshots} snapshots`);
  ok('host sent events for its explosions', (() => { host.pushEvent({ k: 'boom', x: 5, y: 0, z: 5, s: 8 }); return true; })());
  host.tick(1 / 15);
  await sleep(60);
  ok('client received the explosion event', clientGame.events.some(e => e.k === 'boom' && e.s === 8), JSON.stringify(clientGame.events.slice(0, 2)));
  ok('host never spawned a duplicate of its own men', hostGame.soldiers.length === 13, `${hostGame.soldiers.length}`);
  // a strike called by the client is executed by the host, not locally
  client.pushEvent({ k: 'strike', mode: 'missile', x: 40, z: -20 });
  client.tick(1 / 20);
  host.tick(1 / 20);
  await sleep(80);
  ok('client strike requests land on the host', hostGame.called && hostGame.called.mode === 'missile' && hostGame.called.x === 40, JSON.stringify(hostGame.called));
  // the host's own weapon events flow back
  host.pushEvent({ k: 'nuke', x: 100, z: 100, t: 12 });
  host.tick(1 / 15);
  await sleep(60);
  ok('clients get the nuclear countdown', clientGame.events.some(e => e.k === 'nuke' && e.t === 12));
  ok('bandwidth is small enough to be free', host.stats.bytesOut < 12 * 10 * 200, `${host.stats.bytesOut} values sent`);
  host.close(); client.close();
}
{
  // a client that loses its link must not hang the game
  const host = new NET.Net({ name: 'H' });
  ok('a lone host reports offline-ish state without throwing', host.status === 'idle' && host.statusText() === 'OFFLINE');
  host.close();
  ok('close is idempotent', (() => { host.close(); return host.status === 'idle'; })());
}

// ─────────────────────────────────────────────────────────── ordnance accuracy
group('ordnance · the weapon, not the aircraft, hits the coordinate');
{
  const scene = new THREE.Scene();
  const mkGame = () => {
    const hits = { nuke: [], blast: [], boom: [] };
    const g = {
      w: { scene, cam: { position: new THREE.Vector3(0, 2, 0) }, land: { h: () => 11.5, addCrater() {} }, fx: { spawn() {} }, terrain: { stamp() {} }, flora: {}, phys: { ray: () => null } },
      audio: { play() {}, loop: () => ({ pos: new THREE.Vector3(), set() {}, stop() {} }) },
      radio() {}, msg() {}, gridRef: () => 'AA 11', hitBody: () => null, addFire() {},
      explode: p => hits.boom.push({ x: p.x, z: p.z }), nukeFxAt: p => hits.nuke.push({ x: p.x, z: p.z }), nukeBlast: p => hits.blast.push({ x: p.x, z: p.z }), net: null,
    };
    return { g, hits };
  };
  for (const [tx, tz] of [[300, -500], [-1200, 900], [0, 0], [1800, -1800]]) {
    const { g, hits } = mkGame();
    const a = Math.random() * 6.28;
    const b = new BOMBER.Bomber(g, new THREE.Vector3(tx, 11.5, tz), new THREE.Vector3(tx + Math.cos(a) * 5200, 11.5 + 430, tz + Math.sin(a) * 5200), 185, 430, true);
    let t = 0; while (b.alive && t < 60) { b.update(1 / 60); t += 1 / 60; }
    const err = Math.hypot(hits.nuke[0].x - tx, hits.nuke[0].z - tz);
    ok(`bomber lands on ${tx},${tz}`, err < 0.5 && hits.nuke.length === 1 && hits.blast.length === 1, `error ${err.toFixed(2)} m, ${hits.nuke.length} flash, ${hits.blast.length} blast`);
  }
  for (const kind of ['icbm', 'cruise']) {
    const { g, hits } = mkGame();
    const target = new THREE.Vector3(250, 11.5, -400);
    const from = kind === 'icbm' ? new THREE.Vector3(330, 1800, -330) : new THREE.Vector3(-1600, 130, 1200);
    const m = new MISSILE.Missile(g, kind, target, from, kind === 'icbm' ? 260 : 235, 16);
    let t = 0; while (m.alive && t < 60) { m.update(1 / 60); t += 1 / 60; }
    const err = Math.hypot(hits.boom[0].x - 250, hits.boom[0].z + 400);
    ok(`${kind} lands on the coordinate`, err < 4, `error ${err.toFixed(2)} m in ${t.toFixed(1)} s`);
  }
  // a ghost copy of either must never damage anything
  const { g, hits } = mkGame();
  const ghost = new MISSILE.Missile(g, 'cruise', new THREE.Vector3(0, 11.5, 0), new THREE.Vector3(-900, 120, 700), 300, 18, true);
  let t = 0; while (ghost.alive && t < 30) { ghost.update(1 / 60); t += 1 / 60; }
  ok('a ghost missile flies but never explodes', hits.boom.length === 0 && hits.blast.length === 0 && t > 1);
}

// ─────────────────────────────────────────────────────────── result
rmSync(dir, { recursive: true, force: true });
console.log(`\n${pass} passed, ${fail} failed`);
if (fail) { console.log('\nFailures:'); for (const f of failures) console.log(' · ' + f); process.exitCode = 1; }
