import { memo } from 'react';
import { STRIKE, type Game } from '../game/game';
import { MapCanvas } from './Map';
const Key = ({ children }: { children: React.ReactNode }) => <kbd>{children}</kbd>;
const I = ({ n, s = 18 }: { n: string; s?: number }) => <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">{n === 'health' ? <path d="M12 3v18M3 12h18" /> : n === 'nade' ? <><path d="M9 7h6l2 5v6a4 4 0 0 1-4 4h-2a4 4 0 0 1-4-4v-6z" /><path d="M10 7V4h5v3M15 4h4v4" /></> : n === 'ew' ? <><path d="M4 12a8 8 0 0 1 16 0M7 12a5 5 0 0 1 10 0M10 12a2 2 0 0 1 4 0M12 14v7" /></> : n === 'link' ? <><path d="M3 9a14 14 0 0 1 18 0M6 13a9 9 0 0 1 12 0M9 17a5 5 0 0 1 6 0M12 21h.01" /></> : n === 'batt' ? <><rect x="3" y="7" width="17" height="10" rx="1" /><path d="M20 10h2v4h-2M6 10v4M9 10v4" /></> : n === 'drop' ? <path d="M12 3C9 8 6 11 6 15a6 6 0 0 0 12 0c0-4-3-7-6-12z" /> : null}</svg>;
function Compass({ h }: { h: any }) { const b = h.bearing, pts = []; for (let d = -75; d <= 75; d += 15) { const a = ((Math.round(b / 15) * 15 + d) % 360 + 360) % 360; pts.push({ a, x: 50 + d / 150 * 100, card: a % 90 === 0 ? ['N', 'E', 'S', 'W'][a / 90] : a % 45 === 0 ? ['NE', 'SE', 'SW', 'NW'][(a - 45) / 90] : String(a).padStart(3, '0') }); } return <div className="compass"><div className="compass-rule" />{pts.map((p, i) => <span key={i} style={{ left: p.x + '%' }} className={p.card.length > 2 ? 'deg' : 'card'}>{p.card}</span>)}<i /></div>; }
const Mark = ({ m, cls = '', children }: any) => <div className={'worldmark ' + cls} style={{ left: m.x + '%', top: m.y + '%' }}><div className="wm-diamond" />{children}<small>{m.d > 0 ? `${m.d | 0} m` : ''}</small></div>;
export const Hud = memo(function Hud({ game, h }: { game: Game; h: any }) {
  if (!h?.gun) return null; const d = h.drone, m = h.missile;
  return <div className={'hud ' + (d ? 'drone-hud' + (d.fixed ? ' fixed-wing' : '') : m ? 'missile-hud' : '')}>
    <div className={'fps-tag mono' + (h.perf.fps < 40 ? ' low' : '')}>{h.perf.fps} FPS · {h.perf.ms} MS</div>
    {h.clip?.active && <div className="clip-status recording"><i />REC {h.clip.remaining.toFixed(1)}s · F4 STOP</div>}
    {h.clip?.saving && <div className="clip-status saving">SAVING CLIP…</div>}
    {!d && !m && <>
      {h.cutscene && <div className="cutscene-banner panel-cut"><div className="eyebrow">TRANSPORT CUTSCENE</div><b>{h.cutscene.name}</b><span>TO THE BATTLEFIELD</span><div className="cutscene-progress"><i style={{ width: `${h.cutscene.progress * 100}%` }} /></div></div>}
      <div className="top-left panel-cut">{h.objective ? <><div className="eyebrow">{h.mission}<span>PHASE {h.phase}/{h.phases}</span></div><div className="obj-title">{h.objective.title}</div><div className="obj-text">{h.objective.text}</div>{h.objective.progress > 0 && <div className="progress"><i style={{ width: Math.min(100, h.objective.progress * 100) + '%' }} /></div>}</> : <><div className="eyebrow">FREE BATTLE · ZARECHENSK DISTRICT</div><div className="obj-title">No fixed objectives</div><div className="obj-text">Fight, capture ground, test equipment. <Key>F6</Key> opens sandbox tools.</div></>}</div>
      <Compass h={h} />{h.thermal && <div className="thermal-tag">THERMAL · SVD</div>}<div className="top-right mono"><span>{h.fps} FPS</span><span>{h.stats.kills} KILLS</span><span>{Math.floor(h.time / 60)}:{String(Math.floor(h.time % 60)).padStart(2, '0')}</span></div>
      <div className="map-wrap"><MapCanvas game={game} /><div className="map-label mono">GRID {Math.floor((h.pos[0] + 2048) / 100)} {Math.floor((h.pos[2] + 2048) / 100)} · HDG {Math.round(h.bearing)}° <Key>M</Key></div></div>
      <div className="bottom-left"><div className="hp-row"><I n="health" s={15} /><b>{h.hp}</b><div className="hpbar"><i style={{ width: h.hp + '%' }} /></div></div>{h.bleed && <div className="bleed"><I n="drop" s={12} /> BLEEDING · <Key>H</Key> BANDAGE</div>}<div className="stance-row mono"><span>{h.stance === 2 ? 'PRONE' : h.stance === 1 ? 'CROUCHED' : h.veh ? 'MOUNTED' : 'STANDING'}</span><div className="stam"><i style={{ width: h.stamina * 100 + '%' }} /></div></div><div className="consumables"><span><I n="nade" s={14} /> {h.infinite ? '∞' : h.nades}</span><span>SMK {h.infinite ? '∞' : h.smokes}</span><span className={h.ewOn ? 'ew active' : 'ew'}><I n="ew" s={14} /> {h.ewOn ? 'JAMMING' : Math.round(h.ew * 100) + '%'}</span><span>MED {h.infinite ? '∞' : h.kits}</span></div></div>
      {<div className="bottom-right"><div className="ammo-label"><span>{h.gun}</span><small>{h.cal}</small></div><div className="ammo"><b>{h.mag}</b><span>/ {h.infinite ? '∞' : h.slots[h.cur]?.spare}</span></div><div className="firemode mono">{h.reload > 0 ? 'RELOADING ' + Math.round(h.reload * 100) + '%' : h.gun === 'RPG-7V2' ? 'HEAT · SINGLE' : h.gun === 'PM Makarov' || h.gun === 'Mosin M91/30' ? 'SINGLE' : h.auto ? 'AUTO' : 'SEMI'}{h.infinite && <em> · UNLIMITED ORDNANCE</em>}</div><div className="slots">{h.slots.map((s: any, i: number) => <div key={i} className={i === h.cur ? 'slot active' : 'slot'}><Key>{i + 1}</Key><span>{s.name}</span></div>)}</div></div>}
      <div className="drone-quick"><span><Key>8</Key>LAUNCH {h.droneCfg?.airframe?.toUpperCase()}</span><span><Key>9</Key>CYCLE</span><span><Key>U</Key>HANGAR</span></div>
      {!h.scoped && !h.veh && <div className="reticle"><i /><i /><i /><i /><b /></div>}{h.scoped && <Scope zoom={h.zoom} />}{h.veh && !h.cutscene && <Vehicle h={h} />}
    </>}
    {h.objectiveMark && !d && !m && <Mark m={h.objectiveMark} cls="objective"><strong>OBJECTIVE</strong></Mark>}
    {!m && h.marks?.map((m: any) => <Mark key={m.id} m={m} cls={m.selected ? 'marked selected' : 'marked'}><strong>{m.tag || 'MARK'} · {m.id}</strong></Mark>)}
    {!m && h.contacts?.map((m: any, i: number) => <div key={i} className={'contact ' + (m.f ? 'hostile' : 'friendly')} style={{ left: m.x + '%', top: m.y + '%' }}><i />{m.d < 120 && <small>{m.name}</small>}</div>)}
    {!m && h.dirs?.map((q: any, i: number) => <div key={i} className="damage-arc" style={{ transform: `translate(-50%,-50%) rotate(${-q.a}rad)`, opacity: q.k }} />)}
    {!m && h.hit > 0 && <div className={'hitmark ' + (h.hitKill ? 'kill' : '')}><i /><i /><i /><i /></div>}
    {h.nukeT > 0 && <div className="nuke-count"><b>NUCLEAR RELEASE</b><span>{Math.max(0, h.nukeT).toFixed(1)}</span><small>SECONDS · ALL UNITS INSIDE THE RING ARE BREAKING CONTACT</small></div>}
    {!(h.nukeT > 0) && h.inbound > 0 && <div className="nuke-count"><b>{h.inboundKind === 'icbm' ? 'BALLISTIC IMPACT' : 'CRUISE IMPACT'}</b><span>{Math.max(0, Math.ceil(h.inboundEta))}</span><small>SECONDS · {h.inbound} INBOUND</small></div>}
    {!(h.nukeT > 0) && h.bombers > 0 && <div className="nuke-count"><b>BOMBER RUN</b><span>{h.bombers}</span><small>AIRCRAFT INBOUND · WEAPON RELEASE ON TARGET</small></div>}
    {h.nukeMark && !m && <Mark m={h.nukeMark} cls="marked nuke-mark"><strong>NUCLEAR AIM POINT</strong></Mark>}
    {h.nukeArm && !m && !(h.nukeT > 0) && <div className="nuke-armed"><b>{STRIKE[h.strikeMode as keyof typeof STRIKE].short} ARMED</b><span><Key>M</Key> MAP · PLACE AIM POINT</span></div>}
    {!m && <div className="radio-log">{(h.radioLog ?? []).map((m: any, i: number, a: any[]) => <div key={i} className={'log-line ' + m.kind + (i === a.length - 1 ? ' last' : '')}><span className="log-t">T+{Math.floor(m.at / 60)}:{String(Math.floor(m.at % 60)).padStart(2, '0')}</span>{m.text}</div>)}</div>}
    <div className="messages">{(m ? h.messages.slice(-2) : h.messages).map((m: any, i: number) => <div key={i} className={'msg ' + m.kind} style={{ opacity: Math.min(1, m.t) }}>{m.text}</div>)}</div>
    {h.interact && !h.cutscene && !d && !m && <div className="interact"><Key>F</Key> {h.interact}</div>}
    {h.time < 35 && !h.cutscene && !d && !m && <div className="hint-strip">SHIFT sprint · C crouch · Z prone · Q/E lean · R reload · 1-7 weapons · 8/9 drone · F enter · M map & special weapon · F2 screenshot · F4 clip</div>}
    {d && <DroneHud h={h} />}{m && <MissileHud h={m} />}{h.impact && d && <Mark m={h.impact} cls="impact"><strong>IMPACT</strong></Mark>}
  </div>;
});
function MissileHud({ h }: any) {
  return <div className="vehicle-hud panel-cut missile-readout">
    <div className="eyebrow">MANUAL CRUISE MISSILE · LIVE CONTROL</div>
    <div className="veh-speed"><b>{h.speed.toFixed(0)}</b><span>m/s</span></div>
    <div className="veh-bottom"><span>ALT {h.alt.toFixed(0)} M</span><span>THROTTLE {Math.round(h.throttle * 100)}%</span><span>TGT {h.range.toFixed(0)} M</span></div>
    <div className="veh-controls"><Key>MOUSE</Key> steer <Key>W/S</Key> throttle <Key>SPACE/CTRL</Key> climb/dive <Key>X</Key> detonate <Key>F</Key> return</div>
  </div>;
}
function Vehicle({ h }: any) { return <div className="vehicle-hud panel-cut"><div className="eyebrow">{h.veh.type.toUpperCase()} · {h.veh.gunner ? 'GUNNER OPTIC' : h.veh.third ? 'EXTERNAL CAMERA' : 'DRIVER'}</div><div className="veh-speed"><b>{Math.abs(h.veh.speed) | 0}</b><span>km/h</span></div><div className="veh-bottom"><span>HULL {Math.ceil(h.veh.hp)}%</span><span>{h.veh.reload > 0 ? `LOADING ${h.veh.reload.toFixed(1)}s` : 'MAIN ARMAMENT READY'}</span></div><div className="veh-controls"><Key>W/S</Key> throttle <Key>A/D</Key> steer <Key>RMB</Key> gunner <Key>LMB</Key> main gun <Key>SPACE</Key> coax <Key>V</Key> camera <Key>F</Key> dismount</div>{h.bore && <Mark m={h.bore} cls="bore"><strong>{h.bore.d | 0} m</strong></Mark>}</div>; }
function Scope({ zoom = 4.6 }: { zoom?: number }) { return <div className="scope"><svg viewBox="0 0 1000 1000" preserveAspectRatio="xMidYMid slice"><defs><mask id="sm"><rect width="1000" height="1000" fill="white" /><circle cx="500" cy="500" r="490" fill="black" /></mask></defs><rect width="1000" height="1000" fill="#020303" mask="url(#sm)" /><g stroke="rgba(20,24,20,.85)" strokeWidth="2.2" fill="none"><path d="M500 60V820M60 500H940" /><path d="M500 480l-10 20 10 20 10-20zM500 540l-10 20 10 20 10-20zM500 600l-10 20 10 20 10-20zM500 660l-10 20 10 20 10-20z" fill="rgba(20,24,20,.85)" /><path d="M120 700h90M120 700v-30M210 700v-30M150 700v-15M180 700v-15M120 760h90M120 760v-30M210 760v-30M120 820h90M120 820v-30M210 820v-30" /><path d="M450 500h-20M550 500h20M500 450v-20" /></g><g fill="rgba(20,24,20,.85)" fontSize="22" fontFamily="monospace"><text x="225" y="708">2</text><text x="225" y="768">4</text><text x="225" y="828">6</text><text x="515" y="850">{zoom >= 8 ? '10× SVD MOD' : zoom >= 5 ? '6× OPTIC' : 'PSO-1 · 4×24'}</text></g>{zoom >= 8 && <g fill="rgba(190,255,190,.85)">{[1, 2, 3, 4, 5, 6, 7, 8].flatMap(k => [
  <circle key={'h' + k} cx={500 + k * 30} cy={500} r="2.6" />, <circle key={'hl' + k} cx={500 - k * 30} cy={500} r="2.6" />,
  <circle key={'v' + k} cx={500} cy={500 + k * 30} r="2.6" />, <circle key={'vl' + k} cx={500} cy={500 - k * 30} r="2.6" />])}</g>}</svg></div>; }
function Bars({ v, n = 9, flip = false }: { v: number; n?: number; flip?: boolean }) {
  const lit = Math.round(Math.max(0, Math.min(1, v)) * n);
  return <span className="bars">{[...Array(n)].map((_, i) => <i key={i} className={(flip ? i >= n - lit : i < lit) ? 'on' : ''} />)}</span>;
}
/** Analogue goggle OSD: character-cell layout, corners only, centre kept clear. */
function DroneHud({ h }: any) {
  const d = h.drone;
  const fpv = d.type === 'fpv' || d.type === 'fiber', fixed = !!d.fixed;
  const mm = String(Math.floor(d.flightTime / 60)).padStart(2, '0'), ss = String(Math.floor(d.flightTime % 60)).padStart(2, '0');
  const sig = d.fiber ? 100 : Math.round(d.sig * 100);
  const noise = d.fiber ? 0 : Math.round((1 - d.sig) * 100);
  const homeDeg = Math.round(((-d.home * 180 / Math.PI) % 360 + 540) % 360);
  const warn = d.fall ? 'FAILSAFE · BATTERY' : d.lost || d.sig < 0.14 ? 'NO SIGNAL · RETURN' : d.jam > 0.4 ? 'EW JAM ' + Math.round(d.jam * 100) + '%' : d.lq < 45 ? 'LQ CRITICAL' : d.voltage < 14.2 ? 'BATTERY LOW' : '';
  return <div className={'gog' + (d.thermal ? ' therm' : '') + (fpv ? ' fpv' : '')}>
    <div className="gog-static" style={{ opacity: d.fiber ? 0.02 : 0.03 + noise * 0.008 }} />
    <div className="gog-scan" />
    {d.thermal && <div className="gog-therm" />}

    {/* attitude horizon */}
    <div className="gog-horizon" style={{ transform: `translate(-50%,-50%) rotate(${(-d.roll * 57.2958).toFixed(1)}deg) translateY(${Math.max(-120, Math.min(120, d.pitchDeg * 2.4)).toFixed(0)}px)` }}>
      <i /><i /><b /><b />
    </div>
    <div className="gog-cross"><i /><i /><b /></div>

    {/* top-left: pack */}
    <div className="c tl">
      <div className="row"><b className={d.voltage < 14.2 ? 'crit' : ''}>{d.voltage.toFixed(2)}V</b><span className="k">{d.cellV.toFixed(2)}/C</span></div>
      <div className="row"><span className="k">MAH</span><b className="sm">{d.mah}</b><span className="k">4S</span></div>
      <div className="row"><span className="k">CAM</span><span>{d.camBay}</span>{d.hasThermal && <span className="k">Z·THM</span>}</div>
    </div>

    {/* top-right: timer, recorder, mode */}
    <div className="c tr">
      <div className="row jend"><span className="k">T+</span><b>{mm}:{ss}</b><span className="rec"><i />REC</span></div>
      <div className="row jend"><span className="k">{fixed ? 'CHASE CAMERA · LOW-ALT ASSIST' : fpv ? (d.acro ? 'ACRO' : 'ANGLE') : 'GPS HOLD'}</span><span className="k">FPV-{String(Math.abs(d.name.length * 7) % 90 + 10)}</span></div>
    </div>

    {/* warnings, top centre */}
    {warn && <div className="c tc"><span className="crit lean">{warn}</span></div>}

    {/* bottom-left: link */}
    <div className="c bl">
      <div className="row"><span className="k">LQ</span><Bars v={d.lq / 100} /><b className="sm">{d.fiber ? '—' : d.lq + '%'}</b></div>
      <div className="row"><span className="k">RSSI</span><Bars v={sig / 100} flip /><b className="sm">{d.fiber ? '—' : -(30 + Math.round((100 - sig) * 0.9)) + 'dB'}</b></div>
      <div className="row"><span className="k">VTX</span><span>{d.fiber ? 'FIBRE' : '25mW'}</span><span className="k">R6</span></div>
    </div>

    {/* bottom-right: flight data */}
    <div className="c br">
      <div className="row jend"><span className="k">ALT</span><b>{d.alt.toFixed(1)}</b><span className="k">M</span></div>
      <div className="row jend"><span className="k">SPD</span><b>{d.speed.toFixed(1)}</b><span className="k">M/S</span></div>
      <div className="row jend"><span className="k">VSI</span><b>{d.vs >= 0 ? '+' : ''}{d.vs.toFixed(1)}</b></div>
      <div className="row jend"><span className="k">DST</span><b>{d.distOp.toFixed(0)}</b><span className="k">M</span><span className="home" style={{ transform: `rotate(${homeDeg}deg)` }}>▲</span></div>
    </div>

    {/* payload, lower left above link */}
    <div className="c ml">
      <div className="row"><span className="k">PAYLOAD</span><span className={d.payloadCount > 0 ? 'hot' : 'k'}>{d.payloadShort}</span></div>
      <div className="row"><span className="k">{d.payloadKind === 'missile' ? 'ARMED' : d.payloadCount > 0 ? '×' + d.payloadCount : 'EMPTY'}</span><span className="k">{d.payloadMass}KG</span></div>
    </div>

    {/* mode line, bottom centre */}
    <div className="c bc">
      <span className="keys"><Key>F</Key> RETURN {fixed ? <><Key>MOUSE</Key> STEER <Key>W/S</Key> THR <Key>SPACE/CTRL</Key> ALT <Key>RMB</Key> BOMB <Key>Q/E</Key> YAW</> : <><Key>W/S</Key> {d.acro ? 'THR' : 'FWD'} <Key>SPACE/CTRL</Key> ALT {fpv ? <><Key>V</Key> ACRO</> : <><Key>Q/E</Key> YAW <Key>WHEEL</Key> ZOOM</>}</>}{d.hasThermal && <><Key>Z</Key> THM</>}</span>
      <span className="live">● LIVE</span>
    </div>

    {(d.lost || d.fall) && <div className="gog-loss">{d.fall ? 'BATTERY DEPLETED' : 'NO SIGNAL'}<small>LINK BUDGET EXCEEDED · RETURN TO OPERATOR</small></div>}
    {d.thermal && <div className="c thermtag">WHITE HOT</div>}
  </div>;
}
