// Rumsbeskrivning: vad varje rum ska ha – golv, väggar, tak, el, värme, ventilation, fast inredning,
// fönster och dörrar – samlat ur husmodellen och byggdelslagren. Räknas fram varje gång. Det enda som
// sparas är det användaren själv skriver (taket och övrigt) i rummets RoomTag.
import { equipmentOf } from '../construction';
import { buildElectrical, electricPoints } from '../construction/electrical';
import { floorHeating, roomFlows } from '../construction/ventilation';
import { ceilingAt } from './ceiling';
import { add, mul, pointInPolygon } from './geometry';
import { furnDef } from './furniture';
import { floorAbove, floorElevations, floorHeight, sortedFloors } from './levels';
import { getMaterial, isWetRoom, roomDefaultMats } from './materials';
import { openingSides } from './openinglist';
import { roofModel } from './roof';
import { houseWithStairOpenings } from './stairpass';
import { buildingFootprint, detectRooms, roomAt, type Room } from './rooms';
import type { Floor, House, Point } from './types';

export interface RoomDesc {
  floorId: string;
  floor: string;
  key: string;
  /** Rumsnummer: 101, 102 … på entréplanet, 201 … på plan 2 och 001 … i källaren */
  no: string;
  name: string;
  area: number;
  /** Takhöjden, t.ex. "2,50 m" eller "1,20–2,50 m, snedtak" */
  height: string;
  golv: string;
  vagg: string;
  tak: string;
  el: string[];
  /** Värme och ventilation */
  klimat: string[];
  inredning: string[];
  /** Beteckningar i fönster- och dörrförteckningen, med antal */
  marks: string[];
  ovrigt: string;
}

/** Möbler i köks-, bad- och eldstadsgrupperna som inte är fast inredning */
const LOOSE = new Set(['matbord', 'matbordrunt', 'stol']);
/** Inredning som räknas i meter */
const BY_METER = new Set(['kokbank', 'overskap', 'garderob', 'stankskydd']);
const FIXED_CATS = new Set(['kok', 'bad', 'eld']);

const m = (mm: number) => (mm / 1000).toFixed(2).replace('.', ',');
const low = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** "a", "a", "b" → ["2 a", "b"] */
function counted(list: string[], fmt: (t: string, n: number) => string): string[] {
  const n = new Map<string, number>();
  for (const t of list) n.set(t, (n.get(t) ?? 0) + 1);
  return [...n].map(([t, c]) => fmt(t, c));
}

/** Punkter i rummet i ett rutnät (alltid minst etikettens punkt) */
function samples(r: Room, step = 300): Point[] {
  const xs = r.inner.map((p) => p.x);
  const ys = r.inner.map((p) => p.y);
  const out: Point[] = [r.label];
  for (let x = Math.min(...xs) + 20; x < Math.max(...xs); x += step)
    for (let y = Math.min(...ys) + 20; y < Math.max(...ys); y += step) if (pointInPolygon({ x, y }, r.inner)) out.push({ x, y });
  return out;
}

const cache = new WeakMap<House, RoomDesc[]>();

export function roomDescriptions(house: House): RoomDesc[] {
  const hit = cache.get(house);
  if (hit) return hit;
  const out: RoomDesc[] = [];
  const elevs = floorElevations(house);
  const roof = roofModel(house);
  // Samma hus som byggdelslagren räknar på (med öppningarna där trappor går genom väggar)
  const built = houseWithStairOpenings(house);
  const el = electricPoints(built).filter((p) => !p.out);
  const smoke = buildElectrical(built).parts.flatMap((p) => (p.name === 'Brandvarnare' && p.shape.t === 'pipe' ? [p.shape.a] : []));
  const equip = equipmentOf(house);
  const flows = roomFlows(built);

  for (const f of sortedFloors(house)) {
    const all = detectRooms(f);
    const elev = elevs.get(f.id) ?? 0;
    const H = floorHeight(f);
    const above = floorAbove(house, f);
    const upper = above ? buildingFootprint(above).outer : [];
    const voids = above ? detectRooms(above).filter((r) => r.type === 'luftrum') : [];
    const inRoom = (r: Room, p: Point) => roomAt(all, p) === r;
    // Numren går uppifrån och ner i rader om en meter, från vänster till höger
    const rooms = all
      .filter((r) => r.type !== 'luftrum' && r.type !== 'ute')
      .sort((a, b) => Math.round(a.label.y / 1000) - Math.round(b.label.y / 1000) || a.label.x - b.label.x);
    rooms.forEach((r, i) => {
      const cold = r.type === 'carport' || r.type === 'uterum';

      // Takhöjd
      let lo = Infinity;
      let hi = 0;
      let open = false;
      for (const p of samples(r)) {
        if (voids.some((v) => pointInPolygon(p, v.outline))) {
          open = true;
          continue;
        }
        const z = upper.some((u) => pointInPolygon(p, u)) || !roof ? null : ceilingAt(roof, f, elev, p);
        const h = z === null ? H : z - elev;
        lo = Math.min(lo, h);
        hi = Math.max(hi, h);
      }
      const height =
        (lo === Infinity ? '' : hi - lo > 100 ? `${m(lo)}–${m(hi)} m, snedtak` : `${m(hi)} m`) + (open ? `${lo === Infinity ? 'Öppet' : ', delvis öppet'} upp till våningen ovanför` : '');

      // Ytskikt: det valda materialet, annars appens förslag
      const def = roomDefaultMats(r.type);
      const surface = (chosen: string | undefined, fallback: string | null) => {
        const own = chosen ? getMaterial(house, chosen) : null;
        if (own) return own.name;
        const d = fallback && !cold ? getMaterial(house, fallback) : null;
        return d ? `${d.name} (förslag)` : 'Ej valt';
      };

      // El: allmänna punkter räknas, resten står med namn
      const mine = el.filter((p) => p.floorId === f.id && inRoom(r, add(p.at, mul(p.n, 60))));
      const plain = (p: (typeof mine)[number]) => low(p.name.split(': ').pop() ?? p.name);
      const n = (t: string) => mine.filter((p) => plain(p) === t).length;
      const lamps = mine.filter((p) => p.kind === 'lampa').length;
      const switches = mine.filter((p) => p.kind === 'brytare').length;
      const elList: string[] = [];
      if (lamps) elList.push(`${lamps} takuttag för lampa`);
      if (switches) elList.push(`${switches} strömbrytare`);
      if (n('vägguttag')) elList.push(`${n('vägguttag')} vägguttag`);
      elList.push(...counted(mine.filter((p) => p.kind === 'uttag' && plain(p) !== 'vägguttag').map(plain), (t, c) => (c > 1 ? `${c} ${t}` : cap(t))));
      const alarms = smoke.filter((p) => p.z > elev && p.z <= elev + H + 1 && inRoom(r, p)).length;
      if (alarms) elList.push(alarms > 1 ? `${alarms} brandvarnare` : 'Brandvarnare');

      // Värme och ventilation
      const klimat: string[] = [cold ? 'Ouppvärmt' : floorHeating(f) === 'element' ? 'Element' : 'Golvvärme'];
      const flow = (list: { r: Room; floorId: string; q: number }[]) => list.filter((x) => x.floorId === f.id && x.r.key === r.key).reduce((s, x) => s + x.q, 0);
      const ex = flow(flows.exhaust);
      const sup = flow(flows.supply);
      if (ex) klimat.push(`Frånluft ${Math.round(ex)} l/s`);
      if (sup) klimat.push(flows.ftx ? `Tilluft ${Math.round(sup)} l/s` : 'Uteluftsventil i ytterväggen');

      // Fast inredning och teknik
      const fixed = (f.furniture ?? []).filter((x) => {
        const d = furnDef(x.type);
        return d && (FIXED_CATS.has(d.cat) || x.type === 'garderob') && !LOOSE.has(x.type) && inRoom(r, x.center);
      });
      const byType = new Map<string, typeof fixed>();
      for (const x of fixed) byType.set(x.type, [...(byType.get(x.type) ?? []), x]);
      const inredning = [...byType].map(([t, xs]) => {
        const base = furnDef(t)!.name;
        const name = t !== 'hallflakt' ? base : `${base} (${[...new Set(xs.map((x) => (x.hobVent === 'ut' ? 'kanal ut' : 'kolfilter')))].join(' och ')})`;
        if (BY_METER.has(t)) return `${name}, ${(xs.reduce((s, x) => s + x.w, 0) / 1000).toFixed(1).replace('.', ',')} m`;
        return xs.length > 1 ? `${name} (${xs.length})` : name;
      });
      inredning.push(...equip.filter((e) => e.floorId === f.id && inRoom(r, e.c)).map((e) => e.label));

      out.push({
        floorId: f.id,
        floor: f.name,
        key: r.key,
        no: `${f.level + 1 < 0 ? `K${-f.level}` : f.level + 1}${String(i + 1).padStart(2, '0')}`,
        name: r.name,
        area: r.area,
        height,
        golv: surface(r.tag?.floorMat, isWetRoom(r.type) ? def.golv : null),
        vagg: surface(r.tag?.wallMat, def.vagg),
        tak: r.tag?.ceilingText?.trim() || 'Ej valt',
        el: elList,
        klimat,
        inredning,
        marks: [],
        ovrigt: r.tag?.descText?.trim() ?? '',
      });
    });
  }
  cache.set(house, out);
  return out;
}

/** Rummens beteckningar ur fönster- och dörrförteckningen: rummets key → ["F1 (2)", "D3"] */
export function roomMarks(f: Floor, marks: Map<string, string>): Map<string, string[]> {
  const rooms = detectRooms(f);
  const by = new Map<string, string[]>();
  for (const o of f.openings) {
    const w = f.walls.find((x) => x.id === o.wallId);
    const mark = marks.get(o.id);
    if (!w || !mark) continue;
    for (const r of new Set(openingSides(o, w, rooms))) if (r) by.set(r.key, [...(by.get(r.key) ?? []), mark]);
  }
  for (const rw of f.roofWindows ?? []) {
    const mark = marks.get(rw.id);
    const r = mark && roomAt(rooms, rw.at);
    if (mark && r) by.set(r.key, [...(by.get(r.key) ?? []), mark]);
  }
  const order = (a: string) => 'FTDP'.indexOf(a[0]) * 1000 + Number(a.slice(1));
  return new Map([...by].map(([k, list]) => [k, counted(list.sort((a, b) => order(a) - order(b)), (t, c) => (c > 1 ? `${t} (${c})` : t))]));
}
