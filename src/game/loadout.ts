import { ARSENAL, GUN, type GunDef, type GunId } from './combat';

export type Finish = 'standard' | 'woodland' | 'desert' | 'black';
export type Optic = 'iron' | 'reflex' | '2x' | '4x' | '6x' | '10x';
export interface WeaponSetup { finish: Finish; optic: Optic; suppressor: boolean; extended: boolean; thermal: boolean }
export interface Loadout { slots: GunId[]; weapons: Partial<Record<GunId, WeaponSetup>>; name: string }
export const FINISHES: { id: Finish; name: string; color: number }[] = [
  { id: 'standard', name: 'Factory', color: 0xffffff }, { id: 'woodland', name: 'Woodland', color: 0x83906b }, { id: 'desert', name: 'Desert', color: 0xc49a68 }, { id: 'black', name: 'Black', color: 0x60666b },
];
export const OPTICS: { id: Optic; name: string; zoom: number }[] = [
  { id: 'iron', name: 'Iron sights', zoom: 1 }, { id: 'reflex', name: 'Reflex', zoom: 1.35 }, { id: '2x', name: '2× optic', zoom: 2 }, { id: '4x', name: '4× scope', zoom: 4.6 }, { id: '6x', name: '6× scope', zoom: 6 }, { id: '10x', name: '10× scope (SVD mod)', zoom: 10 },
];
export const PRESETS = ['Standard', 'Assault', 'Support', 'Marksman'] as const;
const KEY = 'zarechensk.loadout.v1';
export const opticsFor = (id: GunId): Optic[] => id === 'svd' ? ['4x', '6x', '10x'] : id === 'rpg' ? ['iron'] : id === 'pm' ? ['iron', 'reflex'] : ['iron', 'reflex', '2x'];
export const canSuppress = (id: GunId) => ['ak', 'ak74', 'svd', 'mosin', 'pm'].includes(id);
export const canExtend = (id: GunId) => ['ak', 'ak74', 'pkm', 'svd', 'pm'].includes(id);
/** Only the SVD can take a thermal scope: a clip-on LWIR module replaces the optic's normal view. */
export const canThermal = (id: GunId) => id === 'svd';
export const setupFor = (id: GunId, l: Loadout): WeaponSetup => ({ finish: 'standard', optic: id === 'svd' ? '4x' : 'iron', suppressor: false, extended: false, thermal: false, ...l.weapons[id] });
export function defaultLoadout(name = 'Standard'): Loadout { return { slots: [...ARSENAL], weapons: {}, name }; }
export function preset(name: string): Loadout {
  const l = defaultLoadout(name);
  if (name === 'Assault') { l.slots = ['ak74', 'pm', 'ak', 'pkm', 'svd', 'mosin', 'rpg']; l.weapons = { ak74: { finish: 'woodland', optic: 'reflex', suppressor: true, extended: true, thermal: false } }; }
  if (name === 'Support') { l.slots = ['pkm', 'ak', 'rpg', 'ak74', 'svd', 'mosin', 'pm']; l.weapons = { pkm: { finish: 'woodland', optic: 'iron', suppressor: false, extended: true, thermal: false } }; }
  if (name === 'Marksman') { l.slots = ['svd', 'ak74', 'pm', 'ak', 'pkm', 'mosin', 'rpg']; l.weapons = { svd: { finish: 'desert', optic: '6x', suppressor: true, extended: false, thermal: false } }; }
  return l;
}
export function readLoadout(): Loadout {
  try { const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Loadout | null; if (raw && Array.isArray(raw.slots)) { const slots = [...new Set(raw.slots.filter(id => ARSENAL.includes(id)))]; for (const id of ARSENAL) if (!slots.includes(id)) slots.push(id); const weapons: Loadout['weapons'] = {}; for (const id of ARSENAL) { const s = raw.weapons?.[id]; if (!s) continue; const defaults = setupFor(id, defaultLoadout()); weapons[id] = { finish: FINISHES.some(f => f.id === s.finish) ? s.finish : defaults.finish, optic: opticsFor(id).includes(s.optic) ? s.optic : defaults.optic, suppressor: canSuppress(id) && !!s.suppressor, extended: canExtend(id) && !!s.extended, thermal: canThermal(id) && !!s.thermal }; } return { slots, weapons, name: typeof raw.name === 'string' ? raw.name.slice(0, 24) : 'Custom' }; } } catch { /* storage is optional */ } return defaultLoadout();
}
export function saveLoadout(l: Loadout) { try { localStorage.setItem(KEY, JSON.stringify(l)); } catch { /* storage is optional */ } }
export function effectiveGun(id: GunId, l: Loadout): GunDef {
  const d = GUN[id], s = setupFor(id, l), out = { ...d }; const optic = OPTICS.find(o => o.id === s.optic)!;
  if (s.optic !== 'iron') { out.zoom = optic.zoom; out.scope = s.optic === '4x' || s.optic === '6x' || s.optic === '10x'; }
  if (s.extended) out.mag = id === 'pkm' ? 150 : id === 'svd' ? 20 : id === 'pm' ? 12 : 45;
  if (s.suppressor) { out.v0 *= 0.93; out.dmg *= 0.93; out.spread *= 0.92; }
  if (s.thermal) out.thermal = true;
  return out;
}
