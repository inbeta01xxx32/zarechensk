import type { GameConfig } from './game';

/**
 * Sandbox scenarios.
 *
 * Each one is a battle configuration plus a handful of sandbox spawns applied at start, so a scenario is
 * a real situation — a tank duel is two hostile tanks and an empty field, a night raid is thirty hostiles
 * in the dark — rather than a different sky. They can be reconstructed from a link, which is the point:
 * send someone the URL and they get the same battle.
 */
export interface Scenario {
  id: string; name: string; tag: string; blurb: string;
  cfg: Omit<GameConfig, 'mode'>;
  /** `sandbox()` commands run once the battle has started. */
  spawns: string[];
}

const base = { infinite: true, bottomless: true, difficulty: 1, allies: 16, enemies: 20, seed: 7, mission: undefined };

export const SCENARIOS: Scenario[] = [
  {
    id: 'trench-defence', name: 'Trench defence', tag: 'RAIN · 04:40',
    blurb: 'Twelve of yours, forty of theirs, and the parapet. Hold the line with what is in your hands.',
    cfg: { ...base, sky: 'overcast', weather: 'rain', winter: false, difficulty: 1.15, allies: 12, enemies: 40, seed: 21 },
    spawns: ['enemies', 'enemies'],
  },
  {
    id: 'tank-duel', name: 'Tank duel', tag: 'CLEAR · NO INFANTRY',
    blurb: 'Two T-72s and a BMP against you and one friendly tank. Nothing to hide behind but the ground.',
    cfg: { ...base, sky: 'day', weather: 'clear', winter: false, difficulty: 1.2, allies: 0, enemies: 0, seed: 33 },
    spawns: ['friendlytank', 'hostiletank', 'hostiletank', 'hostilebmp'],
  },
  {
    id: 'drone-hunt', name: 'Drone hunt', tag: 'MIST · EW ACTIVE',
    blurb: 'Their FPV teams are hunting in the fog. Recon first, then take the operators out.',
    cfg: { ...base, sky: 'mist', weather: 'fog', winter: false, difficulty: 1.1, allies: 8, enemies: 14, seed: 44 },
    spawns: ['hostilefpv', 'hostilefpv', 'hostilefpv'],
  },
  {
    id: 'night-raid', name: 'Night raid', tag: '23:50 · THERMAL',
    blurb: 'Thirty hostiles in the dark, and you have goggles and a thermal recon drone. No artillery.',
    cfg: { ...base, sky: 'night', weather: 'clear', winter: false, difficulty: 1.3, allies: 10, enemies: 30, seed: 55 },
    spawns: ['enemies'],
  },
  {
    id: 'winter-crossing', name: 'Winter crossing', tag: 'SNOW · −14 °C',
    blurb: 'Deep snow, exposed ground, and armour coming across the fields. Tracks are slow, you are not.',
    cfg: { ...base, sky: 'overcast', weather: 'snow', winter: true, difficulty: 1.1, allies: 20, enemies: 36, seed: 66 },
    spawns: ['friendlytank', 'enemies'],
  },
  {
    id: 'fire-mission', name: 'Fire mission', tag: 'DUSK · ARTILLERY',
    blurb: 'A company of armour and infantry in the open at dusk, and a battery that never runs dry.',
    cfg: { ...base, sky: 'dusk', weather: 'clear', winter: false, difficulty: 1.05, allies: 18, enemies: 44, seed: 77 },
    spawns: ['enemies', 'hostiletank', 'hostilebmp'],
  },
];

export const scenarioById = (id: string | undefined) => SCENARIOS.find(s => s.id === id);

/** Compact, URL-safe encoding of a battle configuration. */
export function encodeConfig(c: GameConfig): string {
  const short = {
    s: c.sky, w: c.weather, wi: c.winter ? 1 : 0, i: c.infinite ? 1 : 0, b: c.bottomless ? 1 : 0,
    d: Math.round(c.difficulty * 100) / 100, a: c.allies, e: c.enemies, sd: c.seed, sc: c.scenario, dc: c.dayCycle ? 1 : 0,
  };
  return btoa(JSON.stringify(short)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function decodeConfig(hash: string): GameConfig | null {
  const m = /[#&]s=([A-Za-z0-9\-_]+)/.exec(hash);
  if (!m) return null;
  try {
    const raw = m[1].replace(/-/g, '+').replace(/_/g, '/');
    const o = JSON.parse(atob(raw + '='.repeat((4 - raw.length % 4) % 4))) as Record<string, unknown>;
    const sky = String(o.s ?? 'overcast'), weather = String(o.w ?? 'clear');
    if (!['overcast', 'day', 'dusk', 'night', 'mist'].includes(sky)) return null;
    if (!['clear', 'rain', 'snow', 'fog'].includes(weather)) return null;
    const num = (v: unknown, d: number, lo: number, hi: number) => { const n = Number(v); return isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };
    return {
      mode: 'sandbox',
      sky: sky as GameConfig['sky'], weather: weather as GameConfig['weather'],
      winter: !!o.wi, infinite: o.i !== 0, bottomless: !!o.b,
      difficulty: num(o.d, 1, 0.5, 2), allies: num(o.a, 16, 0, 40) | 0, enemies: num(o.e, 20, 0, 48) | 0,
      seed: num(o.sd, 7, 1, 99999) | 0, scenario: typeof o.sc === 'string' ? o.sc : undefined, dayCycle: !!o.dc,
    };
  } catch { return null; }
}
