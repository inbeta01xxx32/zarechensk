/**
 * Career records.
 *
 * Every attempt — won or lost — is folded into a small record per mission and a running total. The
 * debrief reads the flags this returns so it can say "personal best" next to the number it belongs to,
 * and the records screen reads the same store.
 */
export interface RunStats {
  mission: string; name: string; win: boolean; time: number;
  kills: number; vehKills: number; droneKills: number; dronesLost: number;
  shots: number; hits: number; accuracy: number; taken: number;
  score: number; phases: number; phasesTotal: number; cause?: string; at: number;
}

export interface MissionRecord {
  runs: number; wins: number;
  bestTime: number | null; bestScore: number; bestKills: number; bestAccuracy: number;
}

export interface Career {
  v: 1;
  missions: Record<string, MissionRecord>;
  totals: { runs: number; wins: number; kills: number; vehKills: number; droneKills: number; shots: number; hits: number; score: number; time: number };
  last?: RunStats;
}

const KEY = 'zarechensk.career';

const blankMission = (): MissionRecord => ({ runs: 0, wins: 0, bestTime: null, bestScore: 0, bestKills: 0, bestAccuracy: 0 });

export function loadCareer(): Career {
  const empty: Career = { v: 1, missions: {}, totals: { runs: 0, wins: 0, kills: 0, vehKills: 0, droneKills: 0, shots: 0, hits: 0, score: 0, time: 0 } };
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Career | null;
    if (!raw || raw.v !== 1) return empty;
    return { ...empty, ...raw, totals: { ...empty.totals, ...raw.totals }, missions: raw.missions ?? {} };
  } catch { return empty; }
}

export function saveCareer(c: Career) { try { localStorage.setItem(KEY, JSON.stringify(c)); } catch { /* storage is optional */ } }

export function clearCareer() { try { localStorage.removeItem(KEY); } catch { /* ignore */ } }

/** Fold one run into the career, returning the store and the list of records this run beat. */
export function recordRun(run: RunStats): { career: Career; beats: string[] } {
  const career = loadCareer();
  const m = career.missions[run.mission] ?? (career.missions[run.mission] = blankMission());
  const beats: string[] = [];
  m.runs++;
  const first = m.bestTime === null && m.bestScore === 0;
  if (run.win) {
    m.wins++;
    if (m.bestTime === null || run.time < m.bestTime) { if (!first) beats.push('TIME'); m.bestTime = run.time; }
    if (run.score > m.bestScore) { if (!first) beats.push('SCORE'); m.bestScore = run.score; }
    if (run.kills > m.bestKills) { if (!first) beats.push('KILLS'); m.bestKills = run.kills; }
    if (run.accuracy > m.bestAccuracy) { if (!first) beats.push('ACCURACY'); m.bestAccuracy = run.accuracy; }
  }
  const t = career.totals;
  t.runs++; if (run.win) t.wins++;
  t.kills += run.kills; t.vehKills += run.vehKills; t.droneKills += run.droneKills;
  t.shots += run.shots; t.hits += run.hits; t.score += run.score; t.time += run.time;
  career.last = run;
  saveCareer(career);
  return { career, beats };
}

export function careerAccuracy(c: Career) { return c.totals.shots > 0 ? c.totals.hits / c.totals.shots : 0; }
