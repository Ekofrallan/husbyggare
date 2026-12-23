// Fönster- och dörrförteckning: alla fönster, dörrar och portar i huset, där likadana får samma
// beteckning (littera): F1, F2 … för fönster, D1 … för dörrar och P1 … för garageportar.
// Räknas fram ur modellen varje gång – inget sparas i huset.
import { defaultSlideModel } from './defaults';
import { add, leftNormal, mul } from './geometry';
import { sortedFloors } from './levels';
import { wallDir } from './ops';
import { detectRooms, roomAt, type Room } from './rooms';
import { isOuterKind, type Floor, type House, type Opening, type Wall } from './types';
import { builtRoofWindows, ROOF_WINDOW_OPENINGS } from './roofwindow';
import { barGrid, windowArea, windowSashes } from './windowstyle';

export type ListGroup = 'fonster' | 'tak' | 'dorr' | 'port';

export interface OpeningRow {
  /** Beteckningen, t.ex. F1 */
  mark: string;
  group: ListGroup;
  count: number;
  type: string;
  width: number;
  height: number;
  /** Bröstningshöjd (bara fönster) */
  sill: number | null;
  /** Hängning och öppningshåll, eller fönstrets indelning */
  detail: string;
  /** Var de sitter: "Plan 1: Kök (2), Vardagsrum" per våning */
  places: string[];
  /** Sammanlagd fönsteryta (m²), 0 för dörrar */
  area: number;
}

export interface OpeningList {
  rows: OpeningRow[];
  /** Öppningens id → beteckning (för planritningen) */
  marks: Map<string, string>;
}

/**
 * Högerhängd dörr: gångjärnen sitter till höger när man står på den sida dörren öppnas mot (man drar den mot sig).
 * Planens y går nedåt, så vänster om a→b (swing = 1) är nedåt för en vägg som går åt höger.
 */
export const isRightHung = (o: Opening) => (o.swing === 1) !== o.hingeAtStart;

/** Rummen på båda sidor om öppningen (null = ute). [sidan swing = 1, sidan swing = −1] */
export function openingSides(o: Opening, w: Wall, rooms: Room[]): [Room | null, Room | null] {
  const u = wallDir(w);
  const n = leftNormal(u);
  const c = add(w.a, mul(u, o.offset));
  const d = w.thickness / 2 + 100;
  return [roomAt(rooms, add(c, mul(n, d))), roomAt(rooms, add(c, mul(n, -d)))];
}

const isOutside = (r: Room | null) => !r || r.type === 'ute' || r.type === 'carport';
const BARS: Record<string, string> = { '1x2': 'en tvärspröjs', '1x3': 'två tvärspröjs', '2x2': 'korsspröjs' };

function describe(o: Opening, w: Wall, s: [Room | null, Room | null]): { group: ListGroup; type: string; detail: string; order: number } {
  const outer = isOuterKind(w.kind);
  if (o.kind === 'fonster') {
    const n = windowSashes(o);
    const shape = o.shape === 'rund' ? (o.width === o.height ? 'Runt fönster' : 'Ovalt fönster') : o.shape === 'halvcirkel' ? 'Halvcirkelfönster' : o.shape === 'triangel' ? 'Trekantigt fönster' : 'Fönster';
    const [bc, br] = barGrid(o);
    const bars = o.bars ? `, ${BARS[o.bars] ?? `spröjs, ${bc * br} rutor`} per båge` : '';
    return { group: 'fonster', type: outer ? shape : `${shape} i innervägg`, detail: (n === 1 ? 'Hel ruta' : `${n} bågar i bredd`) + bars, order: outer ? 0 : 1 };
  }
  if (o.kind === 'garageport') return { group: 'port', type: 'Garageport', detail: '', order: 0 };
  if (o.kind === 'skjutdorr') {
    const m = o.model ?? defaultSlideModel(w.kind);
    if (m === 'glas') return { group: 'dorr', type: outer ? 'Skjutbart glasparti' : 'Skjutbart glasparti, inne', detail: 'Fast glas och skjutbart glas', order: outer ? 1 : 3 };
    return { group: 'dorr', type: m === 'pocket' ? 'Skjutdörr i väggen (pocket)' : 'Vägghängd skjutdörr', detail: m === 'pocket' ? 'Kassett i väggen' : 'Skena utanpå väggen', order: outer ? 1 : 3 };
  }
  const dir = o.swing === 1 ? 0 : 1;
  const [to, from] = [s[dir], s[1 - dir]];
  const way = outer && isOutside(to) !== isOutside(from) ? (isOutside(to) ? ', öppnas utåt' : ', öppnas inåt') : '';
  const pair = o.leaves === 2;
  const hang = pair ? 'Två blad' : isRightHung(o) ? 'Högerhängd' : 'Vänsterhängd';
  return { group: 'dorr', type: `${outer ? 'Ytterdörr' : 'Innerdörr'}${pair ? ', pardörr' : ''}`, detail: hang + way, order: outer ? 0 : 2 };
}

const GROUPS: { id: ListGroup; letter: string }[] = [
  { id: 'fonster', letter: 'F' },
  { id: 'tak', letter: 'T' },
  { id: 'dorr', letter: 'D' },
  { id: 'port', letter: 'P' },
];

export function openingList(house: House): OpeningList {
  interface Item {
    o: Opening;
    floor: Floor;
    place: string;
    d: ReturnType<typeof describe>;
  }
  const byKey = new Map<string, Item[]>();
  const floors = sortedFloors(house);
  for (const floor of floors) {
    if (!floor.openings.length) continue;
    const rooms = detectRooms(floor);
    for (const o of floor.openings) {
      if (o.kind === 'oppning') continue; // ett hål utan dörr – inget att beställa
      const w = floor.walls.find((x) => x.id === o.wallId);
      if (!w) continue;
      const s = openingSides(o, w, rooms);
      const d = describe(o, w, s);
      const name = (r: Room | null) => (r ? r.name || 'Rum' : 'ute');
      const inside = s.filter((r) => !isOutside(r));
      // Mot det fria räcker rummets namn, annars båda rummen
      const place = inside.length === 1 && isOuterKind(w.kind) ? name(inside[0]) : s.map(name).sort((a, b) => a.localeCompare(b, 'sv')).join('–');
      const size = [Math.round(o.width), Math.round(o.height), o.kind === 'fonster' ? Math.round(o.sill) : 0];
      const key = JSON.stringify([d.group, d.type, d.detail, size]);
      const list = byKey.get(key);
      if (list) list.push({ o, floor, place, d });
      else byKey.set(key, [{ o, floor, place, d }]);
    }
  }
  const marks = new Map<string, string>();
  const rows: OpeningRow[] = [];
  for (const g of GROUPS) {
    if (g.id === 'tak') {
      const by = new Map<string, ReturnType<typeof builtRoofWindows>>();
      for (const w of builtRoofWindows(house)) {
        const k = [String(w.rw.width).padStart(5, '0'), String(w.rw.length).padStart(5, '0'), w.rw.opens ?? 'vrid', Math.round(w.pitch)].join('|');
        by.set(k, [...(by.get(k) ?? []), w]);
      }
      [...by].sort(([a], [b]) => b.localeCompare(a)).forEach(([, list], i) => {
        const mark = `T${i + 1}`;
        const { rw, pitch } = list[0];
        for (const x of list) marks.set(x.rw.id, mark);
        const places = floors.flatMap((f) => {
          const n = new Map<string, number>();
          for (const x of list) if (x.floor.id === f.id) n.set(x.room?.name || 'Rum', (n.get(x.room?.name || 'Rum') ?? 0) + 1);
          return n.size ? [`${f.name}: ${[...n].map(([p, c]) => (c > 1 ? `${p} (${c})` : p)).join(', ')}`] : [];
        });
        rows.push({
          mark, group: 'tak', count: list.length, type: 'Takfönster', width: rw.width, height: rw.length, sill: null,
          detail: `${ROOF_WINDOW_OPENINGS.find((o) => o.id === (rw.opens ?? 'vrid'))!.label}, taklutning ${Math.round(pitch)}°`,
          places, area: (list.length * rw.width * rw.length) / 1e6,
        });
      });
      continue;
    }
    const sets = [...byKey.values()].filter((l) => l[0].d.group === g.id);
    // Ytterdörrar före innerdörrar, sedan störst först
    sets.sort(
      ([a], [b]) =>
        a.d.order - b.d.order ||
        b.o.width - a.o.width ||
        b.o.height - a.o.height ||
        a.o.sill - b.o.sill ||
        a.d.type.localeCompare(b.d.type, 'sv') ||
        a.d.detail.localeCompare(b.d.detail, 'sv'),
    );
    sets.forEach((list, i) => {
      const mark = `${g.letter}${i + 1}`;
      const { o, d } = list[0];
      for (const x of list) marks.set(x.o.id, mark);
      const places = floors.flatMap((f) => {
        const n = new Map<string, number>();
        for (const x of list) if (x.floor.id === f.id) n.set(x.place, (n.get(x.place) ?? 0) + 1);
        if (!n.size) return [];
        return [`${f.name}: ${[...n].map(([p, c]) => (c > 1 ? `${p} (${c})` : p)).join(', ')}`];
      });
      rows.push({
        mark,
        group: g.id,
        count: list.length,
        type: d.type,
        width: Math.round(o.width),
        height: Math.round(o.height),
        sill: o.kind === 'fonster' ? Math.round(o.sill) : null,
        detail: d.detail,
        places,
        area: o.kind === 'fonster' ? list.reduce((a, x) => a + windowArea(x.o), 0) : 0,
      });
    });
  }
  return { rows, marks };
}
