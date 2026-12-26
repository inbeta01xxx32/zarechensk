/**
 * Client-side netcode benchmark: how much of a 16.6 ms frame does the replication path cost?
 *
 *   npm run bench:net
 *
 * Drives the real `Net` client path (jitter buffer + reconcilers) with a synthetic battlefield and
 * reports milliseconds per frame and garbage created per frame. Anything above ~1 ms with a few hundred
 * entities is a problem: it is pure overhead on top of the renderer.
 */
import { build } from 'esbuild';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const dir = mkdtempSync(join(tmpdir(), 'zarbench-'));
await build({ entryPoints: ['src/net/index.ts'], outdir: dir, outExtension: { '.js': '.mjs' }, bundle: true, format: 'esm', platform: 'neutral', logLevel: 'error' });
const M = await import(pathToFileURL(join(dir, 'index.mjs')).href);

let SID = 0, VID = 0;
function fakeWorld(count, hulls) {
  const g = {
    net: null, cfg: { seed: 7 }, running: true,
    soldiers: [], vehicles: [],
    player: { pos: { x: 0, y: 0, z: 0 }, yaw: 0, pitch: 0, stance: 0, hp: 100, alive: true, slots: [{ id: 'ak' }], cur: 0 },
    w: { scene: { remove() {} }, cam: { position: { x: 0, y: 2, z: 0 } }, land: { h: () => 0 } },
    addSoldier(p, f) {
      const s = { id: ++SID, pos: { x: p.x, y: p.y, z: p.z }, yaw: 0, crouch: 0, prone: 0, role: 'rifle', f, alive: true, hp: 100,
        netDriven: true, netAvatar: false, netPeer: '', netName: '', netId: 0, netAim: 0, g,
        rig: { mesh: { visible: true }, gun: { visible: true } },
        netPlaceNow(x, y, z, yaw) { this.pos.x = x; this.pos.y = y; this.pos.z = z; this.yaw = yaw; },
        show() { this.alive = true; } };
      g.soldiers.push(s); return s;
    },
    addVehicle(type, p, yaw, f) {
      const v = { id: ++VID, type, pos: { x: p.x, y: p.y, z: p.z }, yaw, tyaw: 0, speed: 0, f, alive: true, netId: 0, netDriven: true, root: { visible: true }, g,
        netPlace(x, y, z, ya, ty, sp) { this.pos.x = x; this.pos.y = y; this.pos.z = z; this.yaw = ya; this.tyaw = ty; this.speed = sp; } };
      g.vehicles.push(v); return v;
    },
    dropSoldier(s) { const i = g.soldiers.indexOf(s); if (i >= 0) g.soldiers.splice(i, 1); },
    applyNetSelf() {}, netEvent() {}, netEchoShot() {}, netCallStrike() {}, netSay() {},
  };
  for (let i = 0; i < count; i++) g.soldiers.push(g.addSoldier({ x: i * 4, y: 0, z: i * 2 }, i % 2));
  for (let i = 0; i < hulls; i++) g.addVehicle('t80', { x: i * 20, y: 0, z: 0 }, 0, 1);
  return g;
}

function bench(count, hulls, label) {
  const g = fakeWorld(count, hulls);
  const net = new M.Net({ name: 'BENCH' });
  net.role = 'client';
  net.me.id = 'me';
  net.game = g;
  const men = g.soldiers.map(s => ({ id: s.id, f: s.f, alive: true, pos: s.pos, yaw: 0, crouch: 0, prone: 0, role: 'rifle' }));
  const hullList = g.vehicles.map(v => ({ id: v.id, type: v.type, alive: true, pos: v.pos, yaw: 0, tyaw: 0, speed: 0, f: 1 }));
  const snap = (st) => {
    for (const m of men) m.pos.x += 0.05;
    return { t: 'snap', st, s: M.packSoldiers(men), v: M.packVehicles(hullList), p: M.packPlayer({ id: 'host', pos: { x: 1, y: 2, z: 3 }, yaw: 0, pitch: 0, stance: 0, hp: 100, alive: true, name: 'HOST' }), ev: [] };
  };
  // warm up: two seconds so the reconcilers have created everything and the JIT has settled
  let now = 0;
  for (let f = 0; f < 120; f++) {
    if (f % 4 === 0) net.interp.push(snap(now), now);
    now += 1 / 60; net.now = now; net.clientStep();
  }
  const frames = 600;
  const heap0 = process.memoryUsage().heapUsed;
  const t0 = process.hrtime.bigint();
  for (let f = 0; f < frames; f++) {
    if (f % 4 === 0) net.interp.push(snap(now), now);
    now += 1 / 60; net.now = now; net.clientStep();
  }
  const t1 = process.hrtime.bigint();
  if (global.gc) global.gc();
  const heap1 = process.memoryUsage().heapUsed;
  const ms = Number(t1 - t0) / 1e6 / frames;
  const kb = (heap1 - heap0) / 1024 / frames;
  console.log(`${label.padEnd(22)} ${count + hulls} entities   ${ms.toFixed(3)} ms/frame   ${kb >= 0 ? '+' : ''}${kb.toFixed(1)} KB net heap/frame`);
  return ms;
}

bench(44, 4, 'sandbox battle');
bench(150, 12, 'heavy battle');
bench(300, 30, 'worst case');

rmSync(dir, { recursive: true, force: true });
