import { useState } from 'react';
import { MISSIONS } from '../game/missions';
import { SCENARIOS, decodeConfig, encodeConfig, type Scenario } from '../game/scenarios';
import { useEffect } from 'react';
import { BIND_LABELS, DEFAULT_BINDS, bindName, loadBinds, saveBinds, type Binds } from '../game/game';
import type { Game, GameConfig } from '../game/game';
import { LoadoutPanel } from './Loadout';
import { RecordsPanel } from './Records';
import type { Quality } from '../game/world';
import { CLIP_MAX_SECONDS, CLIP_MIN_SECONDS, DEFAULT_CLIP_SECONDS } from '../game/recorder';
import { CAMERAS, DRONE, PAYLOADS, type CameraId, type DroneKind, type PayloadId } from '../game/drones';

export type Screen = 'main' | 'campaign' | 'sandbox' | 'controls' | 'credits' | 'loadout' | 'records';
const Btn = ({ children, onClick, primary = false, disabled = false, className = '' }: any) => <button disabled={disabled} onClick={onClick} className={(primary ? 'btn primary ' : 'btn ') + className}>{children}</button>;
const Chevron = () => <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="m9 5 7 7-7 7" /></svg>;
const unlocked = () => { try { return (JSON.parse(localStorage.getItem('zarechensk.progress') ?? '{}') as any).unlocked ?? 0; } catch { return 0; } };

export function MainMenu({ onLaunch, onScreen, screen, setScreen, loading, ready, initAudio, audioProgress, audioOn, game }: { onLaunch: (c: GameConfig) => void; onScreen: () => void; screen: Screen; setScreen: (s: Screen) => void; loading: string; ready: boolean; initAudio: () => void; audioProgress: number; audioOn: boolean; game?: Game | null }) {
  const [sel, setSel] = useState(0), [un] = useState(unlocked());
  if (!ready || audioProgress > 0 || !audioOn) return <div className="loading"><div className="title-kicker">FRONTLINE SIMULATION PROTOTYPE</div><h1>ZARECHENSK</h1><div className="loadbar"><i style={{ width: (audioProgress > 0 ? audioProgress * 100 : ready ? 100 : 0) + '%' }} /></div><div className="mono">{loading}</div>{ready && !audioOn && audioProgress === 0 && <Btn primary onClick={initAudio}>INITIALISE AUDIO & ENTER</Btn>}{ready && audioOn && audioProgress === 0 && <div className="mono audio-ok">AUDIO READY · RECORDED FIREARMS LOADED</div>}</div>;
  return <div className="menu">
    <header className="menu-head"><div className="brand"><span className="brand-mark">Z</span><div><b>ZARECHENSK</b><small>FRONTLINE · FIELD PROTOTYPE 0.9</small></div></div><div className="menu-meta mono">RUSSIA · FICTIONAL VOLKHOVKA DISTRICT<br />16.78 km² · 4096 × 4096 m</div></header>
    <div className="menu-body"><nav className="menu-nav"><div className="nav-label">OPERATIONS</div><Btn className={screen === 'campaign' ? 'selected' : ''} onClick={() => setScreen('campaign')}>CAMPAIGN <Chevron /></Btn><Btn className={screen === 'sandbox' ? 'selected' : ''} onClick={() => setScreen('sandbox')}>SANDBOX / OPEN WORLD <Chevron /></Btn><div className="nav-label second">FIELD MANUAL</div><Btn className={screen === 'loadout' ? 'selected' : ''} onClick={() => setScreen('loadout')}>WEAPON LOADOUT <Chevron /></Btn><Btn className={screen === 'records' ? 'selected' : ''} onClick={() => setScreen('records')}>SERVICE RECORD <Chevron /></Btn><Btn className={screen === 'controls' ? 'selected' : ''} onClick={() => setScreen('controls')}>CONTROLS & SYSTEMS <Chevron /></Btn><Btn className={screen === 'credits' ? 'selected' : ''} onClick={() => setScreen('credits')}>RECORDED AUDIO & ASSETS <Chevron /></Btn><div className="menu-foot mono">AUDIO: {audioOn ? 'RECORDED SOUND LOADED' : 'CLICK INITIALISE AUDIO'}<br />REAL-TIME BALLISTICS · PHYSICAL RAGDOLLS<br />RECORDED FIREARMS · 343 m/s SOUND PROPAGATION</div></nav>
      <section className="menu-content">
        {screen === 'main' && <div className="main-card"><div className="title-kicker">A FRONTLINE COMBAT PROTOTYPE</div><h1>ZARECHENSK<span>FRONTLINE</span></h1><p>Fight across a fictional Russian border district of muddy trenches, birch shelterbelts, ruined villages and factory halls. Infantry, armour, artillery and five classes of deployable drone share the same simulated battlefield.</p><div className="main-actions"><Btn primary onClick={() => setScreen('campaign')}>BEGIN CAMPAIGN <Chevron /></Btn><Btn onClick={() => setScreen('sandbox')}>ENTER OPEN WORLD <Chevron /></Btn></div><div className="feature-line"><span>5 OPERATIONS</span><span>5 DRONE TYPES</span><span>DRIVABLE ARMOUR</span><span>NO SCRIPTED OUTCOMES</span></div></div>}
        {screen === 'campaign' && <div><div className="section-head"><div><div className="title-kicker">CAMPAIGN</div><h2>Operation Volkhovka</h2></div><span className="mono">{un + 1}/5 UNLOCKED</span></div><div className="mission-grid">{MISSIONS.map((m, i) => <button key={m.id} className={'mission-card ' + (sel === i ? 'active ' : '') + (i > un ? 'locked' : '')} onClick={() => i <= un && setSel(i)}><div className="mission-num">{m.name.split('·')[0]}</div><div className="mission-info"><b>{m.name.split('·')[1]}</b><small>{m.sub}</small><p>{m.brief}</p><div className="mission-tags"><span>{m.phases.length} PHASES</span><span>{m.drones.length} DRONE TYPES</span>{m.arty && <span>ARTILLERY</span>}{i > un && <span>COMPLETE PREVIOUS OPERATION</span>}</div></div></button>)}</div><div className="launch-row"><div><b>{MISSIONS[sel].name}</b><small>{MISSIONS[sel].brief}</small></div><Btn primary disabled={sel > un} onClick={() => onLaunch({ mode: 'campaign', mission: MISSIONS[sel].id, sky: MISSIONS[sel].sky, weather: MISSIONS[sel].weather, winter: !!MISSIONS[sel].winter, infinite: false, bottomless: false, difficulty: MISSIONS[sel].difficulty, allies: MISSIONS[sel].allies, enemies: 20, seed: 1 })}>DEPLOY <Chevron /></Btn></div></div>}
        {screen === 'sandbox' && <Sandbox onLaunch={onLaunch} />}{screen === 'loadout' && <LoadoutPanel game={game} onClose={() => setScreen('main')} />}{screen === 'records' && <RecordsPanel />}{screen === 'controls' && <Controls />}{screen === 'credits' && <Credits />}
      </section></div><footer className="menu-footer"><span>PROTOTYPE · LOCAL SIMULATION OR DIRECT PEER-TO-PEER, NO SERVERS</span><button onClick={onScreen}>16.78 km² · ONE CONTINUOUS MAP</button></footer>
  </div>;
}
function Sandbox({ onLaunch }: { onLaunch: (c: GameConfig) => void }) {
  const shared = decodeConfig(typeof location !== 'undefined' ? location.hash : '');
  const [sky, setSky] = useState<any>(shared?.sky ?? 'overcast'), [weather, setWeather] = useState<any>(shared?.weather ?? 'clear');
  const [winter, setWinter] = useState(!!shared?.winter), [infinite, setInfinite] = useState(shared?.infinite ?? true), [bottomless, setBottomless] = useState(!!shared?.bottomless);
  const [difficulty, setDifficulty] = useState(shared?.difficulty ?? 1), [allies, setAllies] = useState(shared?.allies ?? 20), [enemies, setEnemies] = useState(shared?.enemies ?? 24), [seed, setSeed] = useState(shared?.seed ?? 7);
  const [scenario, setScenario] = useState<string | undefined>(shared?.scenario), [dayCycle, setDayCycle] = useState(!!shared?.dayCycle), [copied, setCopied] = useState(false);
  const Opt = ({ v, cur, set, children }: any) => <button className={cur === v ? 'opt active' : 'opt'} onClick={() => set(v)}>{children}</button>;
  const cfg = (): GameConfig => ({ mode: 'sandbox', sky, weather, winter: winter || weather === 'snow', infinite, bottomless, difficulty, allies, enemies, seed, scenario, dayCycle });
  const pick = (s: Scenario) => {
    setSky(s.cfg.sky); setWeather(s.cfg.weather); setWinter(!!s.cfg.winter); setInfinite(!!s.cfg.infinite); setBottomless(!!s.cfg.bottomless);
    setDifficulty(s.cfg.difficulty); setAllies(s.cfg.allies); setEnemies(s.cfg.enemies); setSeed(s.cfg.seed); setScenario(s.id);
  };
  const share = async () => {
    const url = `${location.origin}${location.pathname}#s=${encodeConfig(cfg())}`;
    try { await navigator.clipboard.writeText(url); setCopied(true); setTimeout(() => setCopied(false), 2000); }
    catch { location.hash = encodeConfig(cfg()); }
  };
  return <div className="sandbox"><div className="section-head"><div><div className="title-kicker">OPEN WORLD SANDBOX</div><h2>The entire district, no script</h2></div><span className="mono">4096 × 4096 m</span></div>
    <p className="section-intro">A continuous battle around the trench line, with every settlement, road and weapon available. Use the tactical map to redeploy anywhere; F6 opens live spawning and environment tools.</p>
    {shared && <p className="mono shared-note">SHARED SCENARIO LOADED FROM A LINK · every slider below is exactly what the sender used</p>}

    <label className="block-label">SCENARIO</label>
    <div className="scenario-grid">
      {SCENARIOS.map(s => <button key={s.id} className={'scenario-card' + (scenario === s.id ? ' active' : '')} onClick={() => pick(s)}>
        <div className="scenario-tag mono">{s.tag}</div>
        <b>{s.name}</b>
        <p>{s.blurb}</p>
        <span className="mono">{s.cfg.allies} FRIENDLY · {s.cfg.enemies} HOSTILE{s.spawns.length ? ' · ' + s.spawns.length + ' OPENING SPAWNS' : ''}</span>
      </button>)}
      <button className={'scenario-card' + (scenario ? '' : ' active')} onClick={() => setScenario(undefined)}>
        <div className="scenario-tag mono">CUSTOM</div><b>Free battle</b>
        <p>No scenario rules: your configuration, applied as-is.</p>
        <span className="mono">THE CONFIGURATION BELOW IS WHAT RUNS</span>
      </button>
    </div>

    <div className="config-grid"><div className="config-block"><label>TIME OF DAY</label><div className="opts">{['overcast', 'day', 'dusk', 'night', 'mist'].map(x => <Opt key={x} v={x} cur={sky} set={setSky}>{x.toUpperCase()}</Opt>)}</div></div><div className="config-block"><label>WEATHER</label><div className="opts">{['clear', 'rain', 'snow', 'fog'].map(x => <Opt key={x} v={x} cur={weather} set={setWeather}>{x.toUpperCase()}</Opt>)}</div></div><div className="config-block"><label>SEASON</label><div className="opts"><Opt v={false} cur={winter} set={setWinter}>LATE AUTUMN</Opt><Opt v={true} cur={winter} set={setWinter}>WINTER</Opt></div></div><div className="config-block"><label>ENEMY SKILL {difficulty.toFixed(2)}×</label><input type="range" min="0.65" max="1.7" step="0.05" value={difficulty} onChange={e => setDifficulty(+e.target.value)} /></div><div className="config-block"><label>FRIENDLY INFANTRY {allies}</label><input type="range" min="0" max="40" value={allies} onChange={e => setAllies(+e.target.value)} /></div><div className="config-block"><label>HOSTILE INFANTRY {enemies}</label><input type="range" min="0" max="48" value={enemies} onChange={e => setEnemies(+e.target.value)} /></div></div>
    <div className="rules"><button className={infinite ? 'rule on' : 'rule'} onClick={() => setInfinite(!infinite)}><i /><div><b>INFINITE AMMUNITION & ORDNANCE</b><small>Unlimited magazines and reserves, grenades, rockets, tank shells, artillery, batteries, EW, and unlimited FPV / fibre / recon / bomber drones and bombs.</small></div></button><button className={bottomless ? 'rule on' : 'rule'} onClick={() => setBottomless(!bottomless)}><i /><div><b>BOTTOMLESS MAGAZINES</b><small>Keep the current magazine topped up while firing. Reload animations remain available.</small></div></button>
      <button className={dayCycle ? 'rule on' : 'rule'} onClick={() => setDayCycle(!dayCycle)}><i /><div><b>LIVING SKY</b><small>The sun crosses the district and the weather turns while you fight: light, fog and rain move, and the ground you crossed an hour ago is not lit the same way on the way back.</small></div></button></div>
    <div className="sandbox-bottom"><div className="seed mono">BATTLE SEED <input value={seed} onChange={e => setSeed(+e.target.value || 1)} type="number" /> <button className="btn" onClick={share}>{copied ? 'LINK COPIED' : 'COPY SHARE LINK'}</button></div><Btn primary onClick={() => onLaunch(cfg())}>START FREE BATTLE <Chevron /></Btn></div></div>;
}
const R = ({ k, c, children }: any) => <div className="control-row"><span><kbd>{k}</kbd>{c && <kbd>{c}</kbd>}</span><div>{children}</div></div>;
function KeyBinds() {
  const [binds, setBinds] = useState<Binds>(() => loadBinds());
  const [arm, setArm] = useState<string | null>(null);
  const eff = (k: string) => binds[k] ?? DEFAULT_BINDS[k] ?? k;
  const apply = (b: Binds) => { setBinds(b); saveBinds(b); window.dispatchEvent(new Event('zarechensk.binds')); };
  useEffect(() => {
    if (!arm) return;
    const grab = (e: KeyboardEvent) => {
      e.preventDefault(); e.stopPropagation();
      if (e.code === 'Escape') { setArm(null); return; }
      const next: Binds = { ...binds, [arm]: e.code };
      for (const k of Object.keys(next)) if (k !== arm && next[k] === e.code) delete next[k];
      apply(next); setArm(null);
    };
    addEventListener('keydown', grab, true);
    return () => removeEventListener('keydown', grab, true);
  }, [arm, binds]);
  return <div className="binds">
    <div className="binds-head"><h3>KEY BINDINGS</h3><span className="mono">{arm ? 'PRESS A KEY · ESC CANCELS' : 'CLICK AN ACTION, THEN PRESS THE KEY YOU WANT'}</span></div>
    <div className="binds-grid">
      {Object.keys(DEFAULT_BINDS).map(k => <button key={k} className={'bind-row' + (arm === k ? ' arming' : '')} onClick={() => setArm(arm === k ? null : k)}>
        <span>{BIND_LABELS[k] ?? k}</span><b>{arm === k ? '···' : bindName(eff(k))}</b>
      </button>)}
    </div>
    <div className="binds-foot"><button className="btn" onClick={() => apply({})}>RESTORE DEFAULTS</button><span className="mono">MOUSE, WHEEL AND THE MAP ARE FIXED</span></div>
  </div>;
}

export function Controls() { return <div className="controls"><div className="title-kicker">FIELD MANUAL</div><h2>Controls & simulated systems</h2><div className="control-cols"><div><h3>INFANTRY</h3><R k="W A S D">Move · <b>Shift</b> sprint / hold breath · <b>Space</b> jump / stand</R><R k="MOUSE" c="LMB">Look · fire. <b>RMB</b> aim; SVD uses a true scoped view</R><R k="C" c="Z">Crouch · prone. <b>Q / E</b> lean</R><R k="R" c="V">Reload · semi / automatic</R><R k="1–7">AKM · AK-74M · PKM · SVD · Mosin M91/30 · PM Makarov · RPG-7V2</R><R k="WHEEL" c="Y">Cycle through all seven weapons</R><R k="G" c="T">Fragmentation grenade · smoke grenade</R><R k="H" c="J">Bandage · 60 m trench EW jammer</R><R k="N" c="F">Night vision · interact / vehicle / resupply</R><R k="B">Order fireteam to assault the point under your reticle</R><R k="K" c="N">Smoke on that point · suppress the area</R><R k="J" c="H">Flank the position · hold in place</R><h3>VEHICLES</h3><R k="F" c="W/S">Enter / dismount · throttle and reverse</R><R k="A/D" c="RMB">Steer · gunner optic</R><R k="LMB" c="SPACE">Main armament · coaxial machine gun</R><R k="V">Driver / external camera</R></div><div><h3>DRONES</h3><R k="8" c="9">Launch fitted drone · cycle airframe</R><R k="U">Drone hangar (airframe + payload)</R><R k="MOUSE" c="W/S">Steer · forward thrust / fixed-wing throttle. <b>Space / Ctrl</b> altitude</R><R k="RMB" c="X">Fixed-wing bomb release · manual missile detonate</R><R k="A/D" c="V">Strafe · stabilised / acro mode on FPV</R><R k="LMB" c="X">Detonate FPV · fire mission on recon</R><R k="RMB" c="G">Drop grenade / bomb · mark target</R><R k="Z" c="Q/E">Thermal on recon / bomber / fixed wing · yaw</R><R k="WHEEL" c="F">Optical zoom · return to your body</R><h3>STRATEGIC STRIKES</h3><R k="M" c="MAP">Choose a strike and place its aim point</R><R k="MISSILE">Launch &amp; pilot: mouse steer · W/S throttle · Space/Ctrl altitude · X detonate · F return</R><h3>INTERFACE</h3><R k="M / TAB" c="ESC">Tactical map · pause and settings</R><R k="F6">Live sandbox tools</R><R k="F4">Record a GoPro-style clip · press again to stop and download</R><R k="F2">Screenshot · downloads a PNG</R><R k="U">Drone hangar · weapon loadout is in the field menu</R><h3>SYSTEMS</h3><p>Every round has velocity, drag and gravity. Timber, glass and thin metal can be penetrated. Sound reaches you at 343 m/s with distance filtering and outdoor reflections. Drones use a real link budget: terrain, range and jammers degrade video. AI infantry shares contacts, uses cover, suppresses, relocates and operates FPV drones.</p></div></div><div className="drone-specs">{(Object.keys(DRONE) as DroneKind[]).map(k => <div key={k}><b>{DRONE[k].name}</b><span>{DRONE[k].info}</span><small>{DRONE[k].max} m/s · {(DRONE[k].range / 1000).toFixed(1)} km link · {Math.round(DRONE[k].batt / 60)} min battery</small></div>)}</div><KeyBinds /></div>; }
function Credits() { return <div className="credits"><div className="title-kicker">PROVENANCE</div><h2>Recorded sound & real materials</h2><p>No gunshot is a beep or a generic synthesised “boom”. The firearm reports are field recordings, trimmed at their onsets and mixed for close, medium and distant ranges. They are packaged locally, so the game does not depend on a streaming service.</p><h3>THE FREE FIREARM SOUND LIBRARY · CC0</h3><p>Ben Jaszczak, Brian Nelson, Kevin Heras and Matthew Nanney. Sidekick Sounds' lossless Free Firearm Sound Library takes provide the AKM/AK-74M, PKM, SVD, Mosin, PM and distant battle layers. Stand-ins are identified in <code>src/assets/CREDITS.md</code>; the RPG uses a separately credited CC0 processed launch recording. Explosions come from the CC0 USC Cinema / Sunset Editorial archives; the separately supplied `explosionsounds/grenade.mp3` is bundled unchanged and its README states no additional licence.</p><h3>FREESOUND · CC0 PREVIEWS</h3><p>Field-recorded FPV and quadcopter motors, tank and diesel engines, distant battle and artillery, authentic TNT explosions, bullet cracks, ricochets, shell casings, body falls, rain and wind. Individual source IDs and authors are listed in <code>src/assets/CREDITS.md</code>.</p><h3>OPENGAMEART</h3><p>AKM model and PBR texture set (CC0). Small-arms Dragunov by its credited author (CC0 / CC-BY 3.0). Elite equipped soldier by hackcraft.de and LeeZH (CC-BY 3.0), re-rigged for this prototype. First-person arms: Mixamo-derived Soldier mesh, recoloured and processed. Reloads and handling: SpringySpringo (CC0). Footsteps: Fantozzi and Corsica_S (CC0).</p><h3>POLY HAVEN · CC0</h3><p>Scanned ground, timber, brick, concrete, foliage and metal PBR textures; tree-twig and grass photographs used to build the vegetation atlas; photographed pure-sky panoramas; military crates, ammo boxes, barriers, cement bags and stumps.</p><h3>REAL WEAPON MODELS</h3><p>PKM by TastyTony; AK-74M by FJH; SVD infantry model by WillyG99; Distributed via <a href="https://github.com/Langspan/aegis-protocol" target="_blank" rel="noreferrer">Aegis Protocol</a> under <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">CC BY 4.0</a>. RPG-7 and PG-7V by TheParaziT; PM Makarov by Sir Erdees; scoped SVD by binh6675, via <a href="https://github.com/edgarMeinart/kalkune-16" target="_blank" rel="noreferrer">Kalkune 16</a> (CC BY 4.0). Mosin M91/30: The Blender 3D Modeling Workshop contributors, MIT. HMMWV M998 chassis and tyre meshes: Project Chrono contributors, BSD-3-Clause (<a href="https://github.com/projectchrono/chrono" target="_blank" rel="noreferrer">projectchrono/chrono</a>).</p><p>Meshes were reoriented and adapted for the game; some textures were reduced or embedded. Full sources, original model links and the MIT notice are in <code>src/assets/CREDITS.md</code>.</p><h3>REALISTIC AIRCRAFT · CC0</h3><p>Four-engine bomber mesh by dom111 / civ.one, AI-generated in Meshy and dedicated to the public domain by the source repository. The Shahed-like fixed-wing drone is an original procedural approximation, not an exact military CAD model; no real-unit endorsement is implied.</p><h3>PROCEDURAL SYSTEMS</h3><p>Terrain, settlements, ground vehicles, drones, camouflage, ballistics, ragdolls, AI, weather, atmospheric scattering and HDR post-processing are implemented in the prototype. This is a fictional setting, not a recreation of a real engagement.</p></div>; }
export function Pause({ game, onResume, onAbort, onMap, settings, setSettings, initialTab = 'pause' }: any) {
  const [tab, setTab] = useState<'pause' | 'settings' | 'sandbox' | 'controls' | 'hangar' | 'loadout'>(initialTab); const s = settings;
  return <div className="overlay"><div className="pause-card"><div className="title-kicker">SIMULATION PAUSED</div><h2>{tab === 'sandbox' ? 'SANDBOX TOOLS' : tab === 'settings' ? 'SETTINGS' : tab === 'controls' ? 'FIELD MANUAL' : tab === 'hangar' ? 'DRONE HANGAR' : tab === 'loadout' ? 'WEAPON LOADOUT' : 'FIELD MENU'}</h2><div className="pause-tabs">{['pause', 'settings', 'loadout', 'hangar', ...(game.cfg.mode === 'sandbox' ? ['sandbox'] : []), 'controls'].map(t => <button key={t} className={tab === t ? 'active' : ''} onClick={() => setTab(t as any)}>{t === 'hangar' ? 'DRONE HANGAR' : t.toUpperCase()}</button>)}</div>
    {tab === 'pause' && <div className="pause-actions"><Btn primary onClick={onResume}>RESUME</Btn><Btn onClick={() => setTab('loadout')}>WEAPON LOADOUT</Btn><Btn onClick={() => setTab('hangar')}>DRONE HANGAR</Btn><Btn onClick={onMap}>TACTICAL MAP</Btn><div className="pause-note">Current position {game.gridRef(game.player.pos)}<br />{game.mission?.phase.title ?? 'Free battle in progress'}</div><Btn onClick={onAbort}>ABORT TO MAIN MENU</Btn></div>}
    {tab === 'settings' && <div className="settings">
      <label>QUALITY <select value={s.quality} onChange={e => setSettings({ ...s, quality: e.target.value as Quality })}>{['low', 'medium', 'high', 'ultra'].map(q => <option key={q} value={q}>{q.toUpperCase()}</option>)}</select></label>
      <label>FIELD OF VIEW {s.fov}°<input type="range" min="60" max="100" value={s.fov} onChange={e => setSettings({ ...s, fov: +e.target.value })} /></label>
      <label>MOUSE SENSITIVITY {s.sens.toFixed(2)}<input type="range" min="0.2" max="2.5" step="0.05" value={s.sens} onChange={e => setSettings({ ...s, sens: +e.target.value })} /></label>
      <label>MASTER VOLUME {Math.round(s.volume * 100)}%<input type="range" min="0" max="1" step="0.05" value={s.volume} onChange={e => setSettings({ ...s, volume: +e.target.value })} /></label>
      <label>CLIP RECORDING LENGTH {s.clipSeconds ?? DEFAULT_CLIP_SECONDS} SECONDS · F4<input type="range" min={CLIP_MIN_SECONDS} max={CLIP_MAX_SECONDS} step="1" value={s.clipSeconds ?? DEFAULT_CLIP_SECONDS} onChange={e => setSettings({ ...s, clipSeconds: +e.target.value })} /></label>
      <label>BRIGHTNESS {Math.round((s.bright ?? 1) * 100)}%<input type="range" min="0.5" max="1.6" step="0.05" value={s.bright ?? 1} onChange={e => setSettings({ ...s, bright: +e.target.value })} /></label>
      <label>CAMERA BOB {Math.round(s.bob * 100)}%<input type="range" min="0" max="1" step="0.1" value={s.bob} onChange={e => setSettings({ ...s, bob: +e.target.value })} /></label>
      <label>RENDER RESOLUTION {Math.round((s.res ?? 0.8) * 100)}% <span className="res-now">{game.hud.res ? `· rendering at ${game.hud.res[0]}×${game.hud.res[1]}` : ''}</span><input type="range" min="0.5" max="1.5" step="0.05" value={s.res ?? 0.8} onChange={e => setSettings({ ...s, res: +e.target.value })} /></label>
      <div className="opts res-presets">{[['50%', 0.5], ['75%', 0.75], ['80%', 0.8], ['100%', 1], ['125%', 1.25], ['150%', 1.5]].map(([l, v]) => <button key={l} className={(s.res ?? 0.8) === v ? 'opt active' : 'opt'} onClick={() => setSettings({ ...s, res: v as number })}>{l}</button>)}</div>
    </div>}
    {tab === 'hangar' && <Hangar game={game} />}{tab === 'loadout' && <LoadoutPanel game={game} onClose={() => setTab('pause')} />}
    {tab === 'sandbox' && <SandboxTools game={game} />}{tab === 'controls' && <div className="pause-controls"><Controls /></div>}
  </div></div>;
}
export function Hangar({ game }: { game: any }) {
  const cfg = game.droneCfg as { airframe: DroneKind; payload: PayloadId; camera: CameraId };
  const set = (c: Partial<{ airframe: DroneKind; payload: PayloadId; camera: CameraId }>) => {
    game.setDroneCfg(c);
    const a = DRONE[c.airframe ?? cfg.airframe], p = PAYLOADS[c.payload ?? cfg.payload];
    game.msg(`Drone configured: ${a.short} · ${p.name}${p.mass > a.lift ? ' · OVERWEIGHT' : ''}`, p.mass > a.lift ? 'warn' : 'info', 3);
  };
  const frames = Object.keys(DRONE) as DroneKind[], pays = Object.keys(PAYLOADS) as PayloadId[], cams = Object.keys(CAMERAS) as CameraId[];
  const frame = DRONE[cfg.airframe], pay = PAYLOADS[cfg.payload], cam = CAMERAS[cfg.camera];
  const massK = 1 / (1 + pay.mass * 0.021), over = pay.mass > frame.lift;
  const vmax = Math.round(frame.max * massK), vlink = (frame.range * cam.range / 1000).toFixed(1);
  return <div className="hangar">
    <p className="hangar-intro">Fit the airframe, the store and the camera head before launch. A loaded quad wallows: every kilo costs top speed and acceleration. The heavy hexacopter and Shahed-like fixed wing carry the larger ATGM and 50 kg bomb loads; the fixed wing keeps flying forward instead of hovering. Missile warheads turn the drone itself into a guided round.</p>
    <div className="hangar-readout">
      <span><i>CONFIG</i>{frame.short} · {pay.short} · {cam.short}</span>
      <span><i>TOP SPEED</i><b>{vmax}</b> m/s <em>({frame.max} empty)</em></span>
      <span><i>VIDEO</i><b>{vlink}</b> km</span>
      <span className={over ? 'bad' : 'ok'}><i>LIFT</i>{pay.mass} / {frame.lift} kg {over ? '· OVERWEIGHT' : ''}</span>
    </div>
    <h3>AIRFRAME</h3><div className="hangar-grid">{frames.map(k => { const d = DRONE[k], on = cfg.airframe === k; const bad = pay.mass > d.lift; return <button key={k} className={'hangar-card ' + (on ? 'on ' : '') + (bad ? 'over' : '')} onClick={() => set({ airframe: k })}><div className="hc-head"><b>{d.name}</b>{on && <span className="hc-fit">FITTED</span>}</div><p>{d.info}</p><div className="hc-stats"><span>{d.max} m/s</span><span>{(d.range / 1000).toFixed(1)} km link</span><span>{Math.round(d.batt / 60)} min</span><span>LIFT {d.lift} kg</span></div>{bad && <div className="hc-warn">CANNOT LIFT {pay.short}</div>}</button>; })}</div>
    <h3>PAYLOAD</h3><div className="hangar-grid">{pays.map(k => { const p = PAYLOADS[k], on = cfg.payload === k; const heavy = p.mass > frame.lift; return <button key={k} className={'hangar-card ' + (on ? 'on ' : '') + (heavy ? 'over' : '')} onClick={() => set({ payload: k })}><div className="hc-head"><b>{p.name}</b>{on && <span className="hc-fit">FITTED</span>}{heavy && <span className="hc-warn-tag">TOO HEAVY</span>}</div><p>{p.desc}</p><div className="hc-stats">{p.kind === 'missile' && <span>MISSILE {p.speed} m/s</span>}{p.blast > 0 && <span>BLAST {p.blast}</span>}{p.direct > 0 && <span>DIRECT {p.direct}</span>}{p.count > 0 && <span>×{p.count}</span>}{p.mass > 0 && <span>+{p.mass} kg</span>}</div></button>; })}</div>
    <h3>CAMERA</h3><div className="hangar-grid">{cams.map(k => { const c = CAMERAS[k], on = cfg.camera === k; return <button key={k} className={'hangar-card ' + (on ? 'on ' : '')} onClick={() => set({ camera: k })}><div className="hc-head"><b>{c.name}</b>{on && <span className="hc-fit">FITTED</span>}</div><p>{c.desc}</p><div className="hc-stats">{c.thermal && <span>WHITE HOT · Z</span>}{<span>VIDEO ×{c.range.toFixed(2)}</span>}</div></button>; })}</div>
    <div className="hangar-note mono">KEY 8 LAUNCHES THE FITTED DRONE · KEY 9 CYCLES AIRFRAMES · Z TOGGLES A FITTED THERMAL HEAD · F RETURNS TO YOUR BODY</div>
  </div>;
}
function SandboxTools({ game }: { game: any }) { const call = (c: string) => { game.sandbox(c);  }; return <div className="sandbox-tools"><div className="tool-grid"><Btn onClick={() => call('allies')}>SPAWN FRIENDLY FIRETEAM</Btn><Btn onClick={() => call('enemies')}>SPAWN HOSTILE FIRETEAM</Btn><Btn onClick={() => call('hostiletank')}>SPAWN HOSTILE T-72</Btn><Btn onClick={() => call('hostilebmp')}>SPAWN HOSTILE BMP-2</Btn><Btn onClick={() => call('humvee')}>DELIVER HUMVEE</Btn><Btn onClick={() => call('uaz')}>DELIVER UAZ</Btn><Btn onClick={() => call('truck')}>DELIVER URAL</Btn><Btn onClick={() => call('hostilehumvee')}>SPAWN HOSTILE HUMVEE</Btn><Btn onClick={() => call('hostilefpv')}>HOSTILE FPV ATTACK</Btn><Btn onClick={() => call('arty')}>ARTILLERY AT RETICLE</Btn></div><div className="tool-grid"><Btn onClick={() => call('god')}>{game.god ? 'DISABLE' : 'ENABLE'} INVULNERABILITY</Btn><Btn onClick={() => call('ammo')}>TOGGLE INFINITE ORDNANCE</Btn><Btn onClick={() => call('heal')}>RESTORE HEALTH</Btn><Btn onClick={() => call('clear')}>ELIMINATE ALL AI</Btn></div><div className="tool-grid"><Btn onClick={() => { game.cfg.sky = 'day'; game.w.env('day', 'clear', game.cfg.winter); game.night = false; }}>DAY</Btn><Btn onClick={() => { game.cfg.sky = 'dusk'; game.w.env('dusk', 'clear', game.cfg.winter); game.night = false; }}>DUSK</Btn><Btn onClick={() => { game.cfg.sky = 'night'; game.w.env('night', 'clear', game.cfg.winter); game.night = true; }}>NIGHT</Btn><Btn onClick={() => { game.w.env(game.cfg.sky, 'rain', game.cfg.winter); }}>RAIN</Btn><Btn onClick={() => { game.w.env(game.cfg.sky, 'snow', true); }}>SNOW</Btn><Btn onClick={() => { game.w.env(game.cfg.sky, 'fog', game.cfg.winter); }}>FOG</Btn></div><p>Vehicles are delivered just in front of you, empty and unlocked — walk up and press F to drive. Troops deploy into generated trenches; fire missions land 22 m ahead. Every deployment includes the Ural ride, and Shift-click on the tactical map chooses a redeployment destination.</p></div>; }
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;
const pct = (v: number) => `${Math.round(v * 100)}%`;

/**
 * After-action debrief.
 *
 * The numbers come from the run that just ended (`game.debrief`), and any record it beat is marked on the
 * stat it belongs to, so a good attempt is visible without reading a table.
 */
export function EndScreen({ win, game, onRestart, onMenu, onNext }: any) {
  const d = game.debrief, run = d?.run, beats: string[] = d?.beats ?? [], career = d?.career;
  const cell = (label: string, value: string | number, beat?: string) => (
    <div key={label} className={'debrief-cell' + (beat && beats.includes(beat) ? ' best' : '')}>
      <b>{value}</b><span>{label}</span>{beat && beats.includes(beat) && <em>PERSONAL BEST</em>}
    </div>
  );
  return <div className="overlay end"><div className="end-card debrief">
    <div className="title-kicker">{win ? 'OPERATION COMPLETE' : 'KILLED IN ACTION'} · AFTER-ACTION REPORT</div>
    <h1>{win ? 'SECTOR SECURED' : 'YOU DIED'}</h1>
    {!win && <p>{game.deathWhy || 'Small-arms fire'}</p>}
    <div className="debrief-grid">
      {cell('TIME', run ? mmss(run.time) : '—', 'TIME')}
      {cell('INFANTRY', run?.kills ?? 0, 'KILLS')}
      {cell('VEHICLES', run?.vehKills ?? 0)}
      {cell('DRONES', run?.droneKills ?? 0)}
      {cell('ACCURACY', run ? pct(run.accuracy) : '—', 'ACCURACY')}
      {cell('DAMAGE TAKEN', run?.taken ?? 0)}
      {cell('SCORE', run?.score ?? 0, 'SCORE')}
    </div>
    {!!beats.length && <div className="debrief-best">NEW PERSONAL BEST · {beats.join(' · ')}</div>}
    {career && <div className="debrief-career mono">
      CAREER · {career.totals.wins}/{career.totals.runs} OPERATIONS · {career.totals.kills} INFANTRY · {career.totals.vehKills} VEHICLES · {career.totals.droneKills} DRONES
    </div>}
    <div className="end-actions">
      <Btn primary onClick={onRestart}>{game.mission ? 'RESTART FROM CHECKPOINT' : 'REDEPLOY'}</Btn>
      {win && onNext && <Btn onClick={onNext}>NEXT OPERATION</Btn>}
      <Btn onClick={onMenu}>MAIN MENU</Btn>
    </div>
  </div></div>;
}
