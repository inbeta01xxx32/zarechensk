import { useState } from 'react';
import { MISSIONS } from '../game/missions';
import { clearCareer, loadCareer, careerAccuracy } from '../game/career';

const mmss = (s: number | null) => s == null ? '—' : `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;
const pct = (v: number) => v > 0 ? `${Math.round(v * 100)}%` : '—';

/** Service record: every attempt, win or loss, folded into per-operation bests and a running total. */
export function RecordsPanel() {
  const [career, setCareer] = useState(() => loadCareer());
  const [confirm, setConfirm] = useState(false);
  const t = career.totals;
  const played = Object.keys(career.missions).length;

  return <div className="records">
    <div className="section-head"><div><div className="title-kicker">SERVICE RECORD</div><h2>Career</h2></div>
      <span className="mono">{t.wins}/{t.runs} OPERATIONS</span></div>

    <div className="records-totals">
      <div><b>{t.kills}</b><span>INFANTRY</span></div>
      <div><b>{t.vehKills}</b><span>VEHICLES</span></div>
      <div><b>{t.droneKills}</b><span>DRONES</span></div>
      <div><b>{pct(careerAccuracy(career))}</b><span>ACCURACY</span></div>
      <div><b>{mmss(t.time)}</b><span>IN THE FIELD</span></div>
      <div><b>{t.score}</b><span>SCORE</span></div>
    </div>

    {played === 0 && <p className="section-intro">No operations yet. Everything you do — every attempt, not only the successful ones — is recorded here.</p>}

    <div className="records-table">
      <div className="records-row head mono"><span>OPERATION</span><span>RUNS</span><span>WINS</span><span>BEST TIME</span><span>BEST KILLS</span><span>ACCURACY</span><span>SCORE</span></div>
      {MISSIONS.map(m => {
        const r = career.missions[m.id];
        return <div className={'records-row' + (r ? '' : ' empty')} key={m.id}>
          <span className="records-name"><b>{m.name}</b><small>{m.sub}</small></span>
          <span>{r?.runs ?? 0}</span>
          <span>{r?.wins ?? 0}</span>
          <span>{mmss(r?.bestTime ?? null)}</span>
          <span>{r?.bestKills ? r.bestKills : '—'}</span>
          <span>{pct(r?.bestAccuracy ?? 0)}</span>
          <span>{r?.bestScore ? r.bestScore : '—'}</span>
        </div>;
      })}
      {career.missions.sandbox && <div className="records-row">
        <span className="records-name"><b>Free battle</b><small>Sandbox</small></span>
        <span>{career.missions.sandbox.runs}</span><span>—</span><span>—</span>
        <span>{career.missions.sandbox.bestKills || '—'}</span><span>—</span><span>{career.missions.sandbox.bestScore || '—'}</span>
      </div>}
    </div>

    <div className="records-foot">
      <button className={'btn' + (confirm ? ' primary' : '')} disabled={t.runs === 0}
        onClick={() => { if (!confirm) { setConfirm(true); setTimeout(() => setConfirm(false), 4000); return; } clearCareer(); setCareer(loadCareer()); setConfirm(false); }}>
        {confirm ? 'CLICK AGAIN TO ERASE EVERYTHING' : 'CLEAR CAREER'}
      </button>
      <span className="mono">STORED ON THIS MACHINE ONLY · NO ACCOUNT, NO SERVER</span>
    </div>
  </div>;
}
