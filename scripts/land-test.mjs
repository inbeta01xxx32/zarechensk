/**
 * Terrain hand-off test.
 *
 * The heightmap is generated in a worker and adopted by the main thread, so the thing that can silently
 * break is the rebuild of the lookup tables that `generate()` fills in passing — the trench cells and the
 * crater cells. This generates the terrain, pushes it through a structured clone (the same copy the
 * worker boundary makes), adopts it into a second `Land`, and compares the two over a grid.
 */
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

let pass = 0, fail = 0;
const ok = (name, cond, detail = '') => { if (cond) { pass++; } else { fail++; console.log(' ✗', name, detail); } };

const dir = mkdtempSync(join(tmpdir(), 'zarechensk-land-'));
const out = join(dir, 'land.mjs');
await build({ entryPoints: ['src/game/land.ts'], bundle: true, format: 'esm', outfile: out, platform: 'neutral', logLevel: 'error' });
const { Land } = await import(pathToFileURL(out).href);

const a = new Land();
const tGen = performance.now(); a.generate(); const genMs = performance.now() - tGen;

// what the worker would post: typed arrays copied by the structured clone, plain data kept
const d = a.data();
const wire = {
  base: Float32Array.from(d.base), ctrl: Uint8Array.from(d.ctrl),
  trenches: JSON.parse(JSON.stringify(d.trenches)), trenchLines: JSON.parse(JSON.stringify(d.trenchLines)), craters: d.craters.slice(),
};
const b = new Land();
const tAdopt = performance.now(); b.adopt(wire); const adoptMs = performance.now() - tAdopt;

ok('generation produced a heightmap', a.base.length === 2049 * 2049 && a.base.some(v => v > 1));
ok('adopt is fast', adoptMs < 100, `${adoptMs.toFixed(1)} ms`);
ok('counts survive the transfer', a.trenches.length === b.trenches.length && a.trenchLines.length === b.trenchLines.length && a.craters.length === b.craters.length,
  `${a.trenches.length}/${b.trenches.length} trenches, ${a.craters.length / 4}/${b.craters.length / 4} craters`);

let pts = 0, badH = 0, badT = 0, badC = 0, maxDh = 0;
for (let z = -2040; z <= 2040; z += 37) for (let x = -2040; x <= 2040; x += 37) {
  pts++;
  const dh = Math.abs(a.h(x, z) - b.h(x, z)); maxDh = Math.max(maxDh, dh); if (dh > 0) badH++;
  if (a.trenchDist(x, z) !== b.trenchDist(x, z)) badT++;
  for (let c = 0; c < 4; c++) if (a.ctrlAt(x, z, c) !== b.ctrlAt(x, z, c)) { badC++; break; }
}
ok('heights identical', badH === 0, `${badH} of ${pts} differ, max ${maxDh}`);
ok('trench distances identical', badT === 0, `${badT} of ${pts} differ`);
ok('ground weights identical', badC === 0, `${badC} of ${pts} differ`);

let badCells = 0;
for (let i = 0; i < a.craters.length; i += 4) {
  const ka = a.cCells[a.cell(a.craters[i + 1]) * 256 + a.cell(a.craters[i])];
  const kb = b.cCells[b.cell(b.craters[i + 1]) * 256 + b.cell(b.craters[i])];
  if (!ka || !kb || ka.length !== kb.length) badCells++;
}

let badTrenchCells = 0;
for (let id = 0; id < a.trenches.length; id++) {
  const t = a.trenches[id];
  const ka = a.tCells[a.cell(t[1]) * 256 + a.cell(t[0])], kb = b.tCells[b.cell(t[1]) * 256 + b.cell(t[0])];
  if (!ka || !kb || ka.length !== kb.length) badTrenchCells++;
}
ok('crater cells rebuilt', badCells === 0, `${badCells} craters unreachable`);
ok('trench cells rebuilt', badTrenchCells === 0, `${badTrenchCells} segments unreachable`);

// a crater dug after the hand-off must land on the same ground on both copies
a.addCrater(120, -80, 4, 1.2); b.addCrater(120, -80, 4, 1.2);
ok('new craters agree after adoption', Math.abs(a.h(124, -80) - b.h(124, -80)) === 0 && a.ctrlAt(120, -78, 1) === b.ctrlAt(120, -78, 1));

console.log(`\nland · generation ${genMs.toFixed(0)} ms, adoption ${adoptMs.toFixed(1)} ms`);
if (fail) { console.log(`\n${pass} passed, ${fail} failed`); process.exit(1); }
console.log(`\n${pass} passed, 0 failed`);
