import { useState } from 'react';
import type { Game } from '../game/game';
import { ARSENAL, GUN, type GunId } from '../game/combat';
import { canExtend, canSuppress, canThermal, effectiveGun, FINISHES, OPTICS, opticsFor, PRESETS, preset, readLoadout, saveLoadout, setupFor, type Loadout } from '../game/loadout';

export function LoadoutPanel({ game, onClose }: { game?: Game | null; onClose?: () => void }) {
  const [loadout, setLoadout] = useState<Loadout>(() => game?.loadout ?? readLoadout());
  const [selected, setSelected] = useState<GunId>(() => loadout.slots[0]);
  const [saved, setSaved] = useState('');
  const setup = setupFor(selected, loadout), def = effectiveGun(selected, loadout);
  const change = (next: Loadout) => { setLoadout(next); setSaved(''); };
  const option = (value: Partial<typeof setup>) => change({ ...loadout, name: 'Custom', weapons: { ...loadout.weapons, [selected]: { ...setup, ...value } } });
  const reorder = (index: number, direction: number) => { const slots = [...loadout.slots], to = index + direction; if (to < 0 || to >= slots.length) return; [slots[index], slots[to]] = [slots[to], slots[index]]; change({ ...loadout, slots, name: 'Custom' }); };
  const apply = () => { if (game) game.setLoadout(loadout); else saveLoadout(loadout); setSaved('LOADOUT SAVED'); setTimeout(() => { setSaved(''); onClose?.(); }, 800); };
  return <div className="loadout-panel"><div className="section-head"><div><div className="title-kicker">ARMOURY / PERSONAL EQUIPMENT</div><h2>Weapon loadout</h2></div><span className="mono">7 WEAPONS · 4 PRESETS</span></div>
    <p className="section-intro">Build your inventory and configure each weapon. Changes apply immediately after saving; your selection is kept between deployments.</p>
    <div className="loadout-presets"><span className="mono">PRESET</span>{PRESETS.map(name => <button key={name} className={'opt ' + (loadout.name === name ? 'active' : '')} onClick={() => { const l = preset(name); change(l); setSelected(l.slots[0]); }}>{name.toUpperCase()}</button>)}</div>
    <div className="loadout-layout"><div className="loadout-inventory"><h3>INVENTORY / QUICK SLOTS</h3><div className="loadout-slots">{loadout.slots.map((id, i) => <div key={id} className={'loadout-slot ' + (selected === id ? 'on' : '')}><button className="loadout-select" onClick={() => setSelected(id)}><kbd>{i + 1}</kbd><span><b>{GUN[id].name}</b><small>{GUN[id].cal}</small></span></button><div className="slot-arrows"><button aria-label={'Move ' + GUN[id].name + ' up'} disabled={i === 0} onClick={() => reorder(i, -1)}>↑</button><button aria-label={'Move ' + GUN[id].name + ' down'} disabled={i === ARSENAL.length - 1} onClick={() => reorder(i, 1)}>↓</button></div></div>)}</div></div>
    <div className="loadout-config"><h3>{GUN[selected].name} / CONFIGURATION</h3><div className="loadout-spec mono"><span>{def.cal}</span><span>{def.mag} ROUNDS</span><span>{def.rpm} RPM</span><span>{def.zoom}× AIM</span></div>
      <div className="config-block"><label>FINISH</label><div className="opts">{FINISHES.map(f => <button key={f.id} className={'opt ' + (setup.finish === f.id ? 'active' : '')} onClick={() => option({ finish: f.id })}>{f.name.toUpperCase()}</button>)}</div></div>
      <div className="config-block"><label>OPTIC</label><div className="opts">{opticsFor(selected).map(id => <button key={id} className={'opt ' + (setup.optic === id ? 'active' : '')} onClick={() => option({ optic: id })}>{OPTICS.find(o => o.id === id)!.name.toUpperCase()}</button>)}</div></div>
      <div className="loadout-toggles"><button disabled={!canSuppress(selected)} className={'rule ' + (setup.suppressor ? 'on' : '')} onClick={() => option({ suppressor: !setup.suppressor })}><i /><div><b>SUPPRESSOR</b><small>{canSuppress(selected) ? 'Quieter report; slightly reduced velocity and damage.' : 'Not compatible with this weapon.'}</small></div></button><button disabled={!canExtend(selected)} className={'rule ' + (setup.extended ? 'on' : '')} onClick={() => option({ extended: !setup.extended })}><i /><div><b>EXTENDED MAGAZINE</b><small>{canExtend(selected) ? 'More rounds before reloading.' : 'Not compatible with this weapon.'}</small></div></button><button disabled={!canThermal(selected)} className={'rule ' + (setup.thermal ? 'on' : '')} onClick={() => option({ thermal: !setup.thermal })}><i /><div><b>THERMAL SCOPE</b><small>{canThermal(selected) ? 'Clip-on LWIR: see heat through dark, foliage and smoke. Toggle with Z while ADS-scoped.' : 'Not compatible with this weapon.'}</small></div></button></div>
    </div></div><div className="loadout-bottom"><button className="btn" onClick={() => onClose?.()}>BACK</button><span className="mono" aria-live="polite">{saved || 'CHANGES APPLY WHEN SAVED'}</span><button className="btn primary" onClick={apply}>SAVE LOADOUT <span>→</span></button></div>
  </div>;
}
