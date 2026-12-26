import type * as THREE from 'three';
import type { Game } from '../game/game';
import type { Soldier } from '../game/ai';
import type { Vehicle } from '../game/vehicles';
import type { VehKind } from '../game/vehicles';
import type { MissileKind } from '../game/missile';
import { Link, type LinkState } from './link';
import { Interp } from './interp';
import { PoseTrack, Reconciler } from './sync';
import { packPlayer, packSoldiers, packVehicles } from './snap';
import {
  INPUT_HZ, PROTO, SNAP_HZ, S_PLAYER, S_SOLDIER, S_VEHICLE, lerpN, newPeerId, readPlayer, readSoldier,
  readVehicle, recCount, yawDelta, type Ev, type Msg, type PlayerInfo,
} from './proto';
import { V } from '../game/util';

export type NetRole = '' | 'host' | 'client';
export type NetStatus = 'idle' | 'hosting' | 'joining' | 'connected' | 'error';

export interface NetSettings { name: string; room: string; stun: boolean }

/**
 * Host-authoritative peer-to-peer session.
 *
 * The host owns the simulation. It streams compact snapshots of every man, hull and player; the clients
 * throw their own AI away, adopt those positions and interpolate between snapshots so the world moves
 * continuously at their own frame rate. Only the client's own body is simulated locally — that is the
 * one thing nobody can afford to wait a round trip for — and it reports its state back at 20 Hz, which
 * the host renders as a full soldier in the world (so the AI sees, shoots and kills it like anybody
 * else's).
 *
 * No server, no relay, no NAT traversal service: WebRTC data channels, direct between browsers.
 */
export class Net {
  role: NetRole = '';
  status: NetStatus = 'idle';
  detail = '';
  room = '';
  me: PlayerInfo;
  players = new Map<string, PlayerInfo>();
  links = new Map<string, Link>();
  game: Game | null = null;
  interp = new Interp();
  onState?: () => void;
  onChat?: (who: string, text: string) => void;
  /** A client fires this when the host launches a battle. */
  onStart?: (cfg: unknown) => void;
  /** Diagnostics the harness and the UI both read. */
  stats = { snapshots: 0, bytesOut: 0, bytesIn: 0, lastSnapAt: 0, snapGap: 0, entities: 0, dropped: 0 };

  /**
   * Every timestamp in the session comes from the wall clock, never from accumulated frame deltas.
   * That matters: `dt` is clamped per frame, so any hitch makes an accumulated clock fall behind real
   * time — and the host's snapshots keep coming at real time, so the client's render window slides
   * further and further back for the rest of the match. Wall time cannot drift.
   */
  private clock() { return (typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now()) / 1000; }
  private snapT = 0;
  private inpT = 0;
  private evq: Ev[] = [];
  private applyingRemote = false;
  private avatars = new Map<string, Soldier>();
  private poses = new Map<string, PoseTrack>();
  private hostId = '';
  private linkPeers = new Map<string, string>();
  private soldiers = new Reconciler<Soldier>({
    key: r => +r.id,
    create: r => {
      const s = this.newAvatar(+r.f as 0 | 1, String(r.role ?? 'rifle'), +r.x, +r.y, +r.z);
      return s;
    },
    move: (s, cur, prev, k) => {
      if (+cur.alive === 0) { this.hideAvatar(s); return; }
      s.show();
      const x = prev ? lerpN(+prev.x, +cur.x, k) : +cur.x, y = prev ? lerpN(+prev.y, +cur.y, k) : +cur.y, z = prev ? lerpN(+prev.z, +cur.z, k) : +cur.z;
      const yaw = prev ? +prev.yaw + yawDelta(+prev.yaw, +cur.yaw) * k : +cur.yaw;
      s.netPlaceNow(x, y, z, yaw, +cur.crouch || 0, +cur.prone || 0);
    },
    remove: s => this.dropAvatar(s),
  });
  private vehicles = new Reconciler<Vehicle>({
    key: r => +r.id,
    create: r => {
      const g = this.game!, v = g.addVehicle(String(r.type) as VehKind, V(+r.x, +r.y, +r.z), +r.yaw || 0, (+r.f ? 1 : 0) as 0 | 1);
      v.netId = +r.id; v.netDriven = true; return v;
    },
    move: (v, cur, prev, k) => {
      if (+cur.alive === 0) { v.alive = false; v.root.visible = false; return; }
      v.alive = true; v.root.visible = true;
      const x = prev ? lerpN(+prev.x, +cur.x, k) : +cur.x, y = prev ? lerpN(+prev.y, +cur.y, k) : +cur.y, z = prev ? lerpN(+prev.z, +cur.z, k) : +cur.z;
      const yaw = prev ? +prev.yaw + yawDelta(+prev.yaw, +cur.yaw) * k : +cur.yaw;
      const tyaw = prev ? +prev.tyaw + yawDelta(+prev.tyaw, +cur.tyaw) * k : +cur.tyaw;
      v.netPlace(x, y, z, yaw, tyaw, prev ? lerpN(+prev.speed, +cur.speed, k) : +cur.speed);
    },
    remove: v => { this.game?.w.scene.remove(v.root); const i = this.game?.vehicles.indexOf(v) ?? -1; if (this.game && i >= 0) this.game.vehicles.splice(i, 1); },
  });
  private bodies = new Reconciler<Soldier>({
    key: r => hash(String(r.id)),
    create: r => {
      const s = this.newAvatar(0, 'rifle', +r.x, +r.y, +r.z);
      s.netPeer = String(r.id); s.netName = String(r.name ?? 'PLAYER'); return s;
    },
    move: (s, cur, prev, k) => {
      if (+cur.alive === 0) { this.hideAvatar(s); return; }
      s.show();
      const x = prev ? lerpN(+prev.x, +cur.x, k) : +cur.x, y = prev ? lerpN(+prev.y, +cur.y, k) : +cur.y, z = prev ? lerpN(+prev.z, +cur.z, k) : +cur.z;
      const yaw = prev ? +prev.yaw + yawDelta(+prev.yaw, +cur.yaw) * k : +cur.yaw;
      s.netPlaceNow(x, y, z, yaw, +cur.stance === 1 ? 1 : 0, +cur.stance === 2 ? 1 : 0);
      s.netAim = +cur.pitch || 0;
    },
    remove: s => this.dropAvatar(s),
  });

  constructor(settings: Partial<NetSettings> = {}) {
    this.me = { id: newPeerId(), name: settings.name?.trim() || 'OPERATOR', host: true, ping: 0, pinged: 0, color: Math.floor(Math.random() * 6) };
    this.room = (settings.room ?? '').toUpperCase();
  }

  // ─────────────────────────────── session setup
  private fire() { this.onState?.(); }
  get peers(): PlayerInfo[] { return [...this.players.values()]; }
  get ping() { let best = 0; for (const l of this.links.values()) if (l.state === 'open' && (best === 0 || l.rtt < best)) best = l.rtt; return best; }
  /** Seconds between the host acting and this client showing it: buffer delay plus half the round trip. */
  get lag() { return this.role === 'client' ? this.interp.delay + this.interp.rtt / 2 : 0; }

  /**
   * Start a host session. `lan` rooms pair automatically through a BroadcastChannel; without it the
   * host is handed a copy-paste code instead.
   */
  async host(room: string, name: string, opts: { lan?: boolean; stun?: boolean } = {}) {
    this.role = 'host'; this.status = 'hosting'; this.detail = opts.lan === false ? 'waiting for a code' : 'waiting for players';
    this.room = room.toUpperCase(); this.me.name = name.trim() || 'OPERATOR'; this.me.host = true;
    this.players.set(this.me.id, this.me); this.fire();
    if (opts.lan !== false) void this.acceptLoop(opts.stun ?? false);
  }

  /** Accept joiners one at a time, forever, in the background. */
  private async acceptLoop(stun: boolean) {
    for (;;) {
      if (this.role !== 'host' || this.status === 'idle') return;
      const link = new Link(stun, { onstate: s => this.linkState('', link, s) });
      try {
        await link.pair(this.room, 'host', 20000);
        await link.waitOpen(12000);
        this.adopt('', link);
      } catch (e) {
        if (this.role !== 'host') return;
        if (this.links.size === 0) { this.detail = e instanceof Error ? e.message : 'pairing failed'; this.fire(); }
        await new Promise(r => setTimeout(r, 1200));
      }
    }
  }

  /** Manual path: returns the blob to paste to the friend. */
  async hostCode(stun = true) {
    this.role = 'host'; this.status = 'hosting'; this.detail = 'paste this code to your friend'; this.me.host = true;
    this.players.set(this.me.id, this.me); this.fire();
    const link = new Link(stun, { onstate: s => this.linkState('', link, s) });
    this.links.set('pending', link);
    return link.createOffer();
  }
  /** Host side: the friend's answer blob completes the handshake. */
  async applyAnswer(code: string) {
    const link = this.links.get('pending') ?? [...this.links.values()].find(l => l.state !== 'open');
    if (!link) throw new Error('no offer waiting; create a code first');
    await link.acceptAnswer(code);
    this.links.delete('pending');
    await link.waitOpen(15000);
    this.adopt('', link);
  }
  /**
   * Joiner side: consume the host's blob, hand back the answer blob. The channel finishes opening when
   * the host pastes that answer, so this returns immediately and the status flips to connected later.
   */
  async joinCode(code: string) {
    const link = new Link(true, {});
    this.role = 'client'; this.status = 'joining'; this.detail = 'waiting for the host to accept'; this.fire();
    const answer = await link.acceptOffer(code);
    this.adopt(this.hostId || 'host', link);
    return answer;
  }

  async join(room: string, name: string) {
    this.role = 'client'; this.status = 'joining'; this.detail = 'finding the host'; this.room = room.toUpperCase();
    this.me.name = name.trim() || 'OPERATOR'; this.me.host = false; this.fire();
    const link = new Link(true, { onstate: s => this.linkState('', link, s) });
    await link.pair(this.room, 'join');
    await link.waitOpen(12000);
    this.adopt('host', link);
  }

  private adopt(id: string, link: Link) {
    const pid = id || 'host';
    this.links.set(pid, link);
    link.onMsg = m => this.onMsg(pid, m);
    link.onState = st => this.linkState(pid, link, st);
    this.fire();
    if (link.state === 'open') this.greet(pid, link);
    if (this.game) this.attach(this.game);
  }

  /** First words on an open channel: the client says hello, the host sends the roster and the config. */
  private greet(pid: string, link: Link) {
    this.status = 'connected';
    if (this.role === 'client') {
      this.hostId = pid; this.detail = 'connected';
      this.sayHello();
    } else {
      this.detail = `${this.links.size} connected`;
      link.send({ t: 'welcome', v: PROTO, you: '', seed: this.game?.cfg?.seed ?? 1, players: this.peers, running: !!this.game?.running, cfg: this.game?.cfg ?? null });
      this.peersOf(pid);
    }
    this.fire();
  }

  private linkState(pid: string, link: Link, s: LinkState) {
    if (s === 'open') { if (this.links.get(pid) === link) this.greet(pid, link); return; }
    if (s === 'failed' || s === 'closed') {
      if (this.links.get(pid) === link) this.links.delete(pid);
      if (this.links.size === 0) { this.detail = s === 'failed' ? 'connection failed' : 'peer left'; this.status = this.role === 'client' ? 'error' : 'hosting'; }
      else this.detail = `${this.links.size} connected`;
      this.fire();
    }
  }

  /** Called once the battle exists (or a late join arrives). */
  attach(g: Game) {
    this.game = g;
    g.net = this;
    this.interp.reset();
    if (this.role === 'client') {
      // a client renders the host's world on top of its own: give the frame budget some room back
      const q = (g.w as { quality?: string }).quality;
      if (q === 'ultra' || q === 'high') { g.w.setQuality('medium'); g.w.dynRes = true; g.msg('Client session · quality set to medium, dynamic resolution on (change it in SETTINGS)', 'info', 6); }
      // whatever this client spawned locally is replaced by the host's world
      for (const s of [...g.soldiers]) g.dropSoldier(s);
      for (const v of [...g.vehicles]) { g.w.scene.remove(v.root); const i = g.vehicles.indexOf(v); if (i >= 0) g.vehicles.splice(i, 1); }
    }
    this.soldiers.clear(); this.vehicles.clear(); this.bodies.clear();
    for (const [id, s] of this.avatars) { this.dropAvatar(s); void id; }
    this.avatars.clear();
    if (this.role === 'host') {
      // a battle restart must not orphan the clients: rebuild their bodies and re-greet every link
      for (const p of this.players.values()) if (!p.host) this.spawnAvatar(p);
      for (const [pid, l] of this.links) if (l.state === 'open') this.greet(pid, l);
    }
  }

  unbind() { if (this.game?.net === this) this.game.net = null; this.game = null; }

  /** Host: tell everybody which battle to build, then let the caller launch it locally. */
  broadcastStart(cfg: unknown) {
    for (const [id, l] of this.links) { void id; l.send({ t: 'start', cfg }); }
  }
  /** Host: name on the wire is the roster name. */
  set name(v: string) { this.me.name = v.trim().slice(0, 18) || 'OPERATOR'; }

  close() {
    for (const l of this.links.values()) l.close();
    this.links.clear();
    this.soldiers.clear(); this.vehicles.clear(); this.bodies.clear();
    for (const s of this.avatars.values()) this.dropAvatar(s);
    this.avatars.clear();
    this.status = 'idle'; this.role = ''; this.detail = ''; this.players.clear(); this.interp.reset(); this.unbind(); this.fire();
  }

  // ─────────────────────────────── messages
  private onMsg(pid: string, m: Msg) {
    switch (m.t) {
      case 'hello': {
        const p: PlayerInfo = { id: m.id, name: (m.name || 'OPERATOR').slice(0, 18), host: false, ping: 0, pinged: 0, color: Math.floor(Math.random() * 6) };
        this.players.set(p.id, p); this.linkPeers.set(pid, p.id); this.peersOf(pid);
        this.spawnAvatar(p);
        this.links.get(pid)?.send({ t: 'players', list: this.peers });
        this.game?.netSay(`${p.name} joined`);
        this.fire();
        break;
      }
      case 'welcome': {
        this.players.clear();
        for (const p of m.players ?? []) this.players.set(p.id, p);
        if (this.me.id && !this.players.has(this.me.id)) this.players.set(this.me.id, { ...this.me, host: false });
        this.sayHello();
        this.fire();
        break;
      }
      case 'players': {
        this.players.clear();
        for (const p of m.list ?? []) this.players.set(p.id, p);
        if (!this.players.has(this.me.id)) this.players.set(this.me.id, { ...this.me, host: this.role === 'host' });
        for (const p of this.players.values()) if (!p.host) this.spawnAvatar(p);
        this.fire();
        break;
      }
      case 'snap': if (this.role === 'client') this.applySnap(m); break;
      case 'in': if (this.role === 'host') this.applyInput(pid, m); break;
      case 'bye': {
        const p = this.players.get(m.id); if (p) { this.players.delete(m.id); const av = this.avatars.get(m.id); if (av) { this.dropAvatar(av); this.avatars.delete(m.id); } this.game?.netSay(`${p.name} left`); }
        this.fire(); break;
      }
      case 'start': this.onStart?.(m.cfg); break;
      case 'reject': this.status = 'error'; this.detail = m.why; this.fire(); break;
      default: break;
    }
  }

  /** Announce this client to the host. Sent on connect and again on welcome, so ordering cannot bite. */
  sayHello() {
    if (this.role !== 'client') return;
    for (const l of this.links.values()) l.send({ t: 'hello', v: PROTO, id: this.me.id, name: this.me.name, tok: this.room });
  }
  /** Host: keep every peer's player list in sync, with its own name/ping in place. */
  private peersOf(_pid: string) {
    this.me.ping = this.ping; this.me.pinged = Date.now();
    for (const [id, p] of this.players) if (id !== this.me.id) { const l = this.links.get(id) ?? [...this.links.values()][0]; if (l) { p.ping = l.rtt; p.pinged = Date.now(); } }
    const list = this.peers;
    for (const l of this.links.values()) l.send({ t: 'players', list });
  }

  // ─────────────────────────────── host: snapshot out
  pushEvent(ev: Ev) {
    if (this.applyingRemote || !this.role) return;
    if (this.evq.length > 96) this.evq.shift();
    this.evq.push(ev);
  }

  tick(dt: number) {
    const now = this.clock();
    if (!this.links.size && this.role !== 'host') return;
    for (const l of this.links.values()) l.tickPing();
    if (this.role === 'host') {
      this.stepAvatars(dt);
      this.snapT += dt;
      if (this.snapT >= 1 / SNAP_HZ) { this.snapT = 0; this.sendSnap(); }
    } else if (this.role === 'client') {
      this.inpT += dt;
      if (this.inpT >= 1 / INPUT_HZ) { this.inpT = 0; this.sendInput(); }
      this.interp.prune(now);
    }
  }

  private sendSnap() {
    const g = this.game; if (!g) return;
    const s = packSoldiers(g.soldiers as never), v = packVehicles(g.vehicles as never);
    const pl = g.player;
    const p = packPlayer({ id: this.me.id, pos: pl.pos, yaw: pl.yaw, pitch: pl.pitch, stance: pl.stance, hp: pl.hp, alive: pl.alive, name: this.me.name });
    for (const [id, s2] of this.avatars) packPlayer({ id, pos: s2.pos, yaw: s2.yaw, pitch: 0, stance: 0, hp: s2.hp, alive: s2.alive, name: s2.netName ?? '' }, p);
    const ev = this.evq; this.evq = [];
    const msg: Msg = { t: 'snap', st: this.clock(), s, v, p, ev };
    for (const l of this.links.values()) l.send(msg);
    this.stats.snapshots++; this.stats.entities = s.length / S_SOLDIER + v.length / S_VEHICLE; this.stats.bytesOut += s.length + v.length + p.length;
    this.stats.snapGap = msg.st - this.stats.lastSnapAt; this.stats.lastSnapAt = msg.st;
  }

  /** Host: adopt a client's body and replay what it did. */
  private applyInput(pid: string, m: Extract<Msg, { t: 'in' }>) {
    const peerId = this.linkPeers.get(pid) ?? (!this.links.get(pid) ? [...this.linkPeers.values()][0] : undefined);
    const av = peerId ? this.avatars.get(peerId) : undefined;
    if (av && peerId) this.mkTrack(peerId).push(this.clock(), [+m.x, +m.y, +m.z, +m.yaw, +m.pitch, +m.stance, +m.hp, +m.alive]);
    for (const ev of m.ev ?? []) this.remoteEvent(pid, ev);
  }

  private mkTrack(id: string) { let t = this.poses.get(id); if (!t) this.poses.set(id, t = new PoseTrack()); return t; }

  private remoteEvent(pid: string, ev: Ev) {
    const g = this.game; if (!g) return;
    this.applyingRemote = true;
    try {
      if (ev.k === 'hit') {
        // a client's round lands: apply it to the entity the host owns
        const target = g.soldiers.find(s => s.id === ev.id) ?? g.vehicles.find(v => v.id === ev.id) ?? null;
        if (target && target.alive) {
          const t = target as unknown as { hurt(d: number, p: THREE.Vector3, dir: THREE.Vector3, by: unknown, part?: string): void };
          t.hurt(ev.dmg, V(ev.x, ev.y, ev.z), V(ev.dx, ev.dy, ev.dz).normalize(), g.player);
        }
      } else if (ev.k === 'shot') {
        g.netEchoShot(ev);
      } else if (ev.k === 'strike') {
        g.netCallStrike(ev.mode, ev.x, ev.z);
      } else if (ev.k === 'say') {
        this.onChat?.(ev.who, ev.text);
      }
    } finally { this.applyingRemote = false; }
    void pid;
  }

  // ─────────────────────────────── client: snapshots in
  private applySnap(m: Extract<Msg, { t: 'snap' }>) {
    const now = this.clock();
    this.stats.snapshots++; this.stats.bytesIn += (m.s?.length ?? 0) + (m.v?.length ?? 0) + (m.p?.length ?? 0);
    this.stats.snapGap = now - this.stats.lastSnapAt; this.stats.lastSnapAt = now;
    this.interp.push({ st: m.st, s: m.s, v: m.v, p: m.p, ev: m.ev ?? [] }, now);
    for (const ev of m.ev ?? []) this.clientEvent(ev);
    this.stats.entities = recCount(m.s, S_SOLDIER) + recCount(m.v, S_VEHICLE);
  }

  /** Client: run the interpolated world. Called every frame before the entities are drawn. */
  clientStep() {
    if (this.role !== 'client' || !this.game) return;
    const now = this.clock();
    const newest = this.interp.buf[this.interp.buf.length - 1];
    // safety net: if the render window has drifted far behind the host (a long stall, a suspended tab),
    // jump it forward instead of playing the rest of the match in slow motion
    if (newest && newest.st - this.interp.time(now) > 0.7) this.interp.resync(now, newest.st);
    const f = this.interp.at(now);
    if (!f) return;
    const aS = flattenSoldiers(f.a.s), bS = flattenSoldiers(f.b.s);
    this.soldiers.apply(aS, bS, f.k);
    this.vehicles.apply(flattenVehicles(f.a.v), flattenVehicles(f.b.v), f.k);
    const aP = flattenPlayers(f.a.p), bP = flattenPlayers(f.b.p);
    // my own body: the host owns my health, I own my feet
    const me = bP.find(r => r.id === this.me.id);
    if (me) this.game.applyNetSelf({ hp: +me.hp, alive: +me.alive });
    this.bodies.apply(aP.filter(r => r.id !== this.me.id), bP.filter(r => r.id !== this.me.id), f.k);
  }

  private sendInput() {
    const g = this.game; if (!g) return;
    const p = g.player, ev = this.evq; this.evq = [];
    const msg: Msg = { t: 'in', x: p.pos.x, y: p.pos.y, z: p.pos.z, yaw: p.yaw, pitch: p.pitch, stance: p.stance, hp: p.hp, alive: p.alive ? 1 : 0, gun: p.slots?.[p.cur]?.id ?? 'ak', ev };
    for (const l of this.links.values()) l.send(msg);
  }

  private clientEvent(ev: Ev) {
    const g = this.game; if (!g) return;
    this.applyingRemote = true;
    try { g.netEvent(ev); } finally { this.applyingRemote = false; }
  }

  // ─────────────────────────────── avatars
  private newAvatar(f: 0 | 1, role: string, x: number, y: number, z: number): Soldier {
    const g = this.game!;
    const s = g.addSoldier(V(x, y, z), f, role as never, 'hold');
    s.netDriven = true; s.netAvatar = true;
    return s;
  }
  private dropAvatar(s: Soldier) { s.g.dropSoldier(s); }
  private hideAvatar(s: Soldier) { if (s.alive) { s.alive = false; s.rig.mesh.visible = false; s.rig.gun.visible = false; } }

  /** Host: one avatar per connected client, re-parented as players join. */
  spawnAvatar(p: PlayerInfo) {
    if (this.role !== 'host' || !this.game) return;
    const existing = this.avatars.get(p.id);
    if (existing) { existing.netName = p.name; return; }
    const g = this.game;
    const p0 = g.player.pos;
    const s = g.addSoldier(V(p0.x, p0.y, p0.z), 0, 'rifle' as never, 'hold');
    s.netDriven = true; s.netAvatar = true; s.netPeer = p.id; s.netName = p.name; s.hp = 100;
    this.avatars.set(p.id, s);
    this.game.netSay(`${p.name} is on the ground`);
  }
  /** Host: step every remote body from its pose track. */
  private stepAvatars(dt: number) {
    const g = this.game; if (!g) return;
    for (const [id, s] of this.avatars) {
      const t = this.poses.get(id);
      const sample = t?.sample(this.clock(), 0.1) ?? t?.newest ?? null;
      if (!sample) continue;
      const [x, y, z, yaw, pitch, stance, hp, alive] = sample;
      s.hp = hp;
      if (!alive || !hp) { this.hideAvatar(s); continue; }
      s.show();
      s.netPlaceNow(x, y, z, yaw, stance === 1 ? 1 : 0, stance === 2 ? 1 : 0);
      s.netAim = pitch;
    }
    void dt;
  }

  statusText() {
    if (this.status === 'idle') return 'OFFLINE';
    if (this.status === 'error') return this.detail || 'ERROR';
    if (this.status === 'connected') return `${this.players.size} ONLINE · ${this.ping || 0} MS`;
    return this.detail || this.status.toUpperCase();
  }
}

/** Straighten the flat streams into record objects the reconcilers can reason about. */
function flattenSoldiers(flat: (number | string)[]): Record<string, number | string>[] {
  const out: Record<string, number | string>[] = [], n = recCount(flat, S_SOLDIER);
  for (let i = 0; i < n; i++) { const r = readSoldier(flat, i); out.push(r as unknown as Record<string, number | string>); }
  return out;
}
function flattenVehicles(flat: (number | string)[]): Record<string, number | string>[] {
  const out: Record<string, number | string>[] = [], n = recCount(flat, S_VEHICLE);
  for (let i = 0; i < n; i++) { const r = readVehicle(flat, i); out.push(r as unknown as Record<string, number | string>); }
  return out;
}
function flattenPlayers(flat: (number | string)[]): Record<string, number | string>[] {
  const out: Record<string, number | string>[] = [], n = recCount(flat, S_PLAYER);
  for (let i = 0; i < n; i++) { const r = readPlayer(flat, i); out.push(r as unknown as Record<string, number | string>); }
  return out;
}
/** Stable numeric key for a peer id, so the generic reconciler can map player records. */
function hash(s: string) { let h = 2166136261 >>> 0; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; } return h % 2147483647; }

export type { PlayerInfo };
export { MissileKind as NetMissileKind };
