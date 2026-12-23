// Jämför två varianter av ett hus: yta, pris, budget, energi och planlösning sida vid sida, och vilka
// rum som har ändrats. Allt räknas fram på samma sätt som i Resultat, för varje hus för sig.
import { computeConstruction } from '../construction';
import type { LayerId, LayerResult } from '../construction/types';
import { sortedFloors } from '../model/levels';
import { builtArea } from '../model/plot';
import { planCheck } from '../model/plancheck';
import { detectRooms, isFloorRoom } from '../model/rooms';
import type { House, RoomType } from '../model/types';
import { budget, type Budget } from './budget';
import { allWarnings } from './checks';
import { livingArea, resultLines } from './lines';
import { costSummary, type CostSummary } from './prices';
import { buildSchedule } from './schedule';

export interface HouseFacts {
  house: House;
  layers: Record<LayerId, LayerResult>;
  cost: CostSummary;
  bud: Budget;
  area: number;
  built: number;
  buildWeeks: number;
  rooms: { floor: string; level: number; name: string; type: RoomType; area: number }[];
  windows: number;
  doors: number;
  ep?: number;
  epLimit?: number;
  planWarn: number;
  planInfo: number;
  warnings: number;
}

const cache = new WeakMap<House, HouseFacts>();

/** Allt som jämförs för ett hus (sparas per hus, så att samma hus inte räknas två gånger) */
export function houseFacts(house: House): HouseFacts {
  const hit = cache.get(house);
  if (hit) return hit;
  const layers = computeConstruction(house);
  const lines = resultLines(house, layers);
  const cost = costSummary(house, lines);
  const schedule = buildSchedule(house, layers, lines);
  const area = livingArea(house);
  const bud = budget({ house, cost, energy: layers.vent.energy, buildWeeks: schedule.buildWeeks, area });
  const rooms = sortedFloors(house).flatMap((f) =>
    detectRooms(f)
      .filter(isFloorRoom)
      .map((r) => ({ floor: f.name, level: f.level, name: r.name, type: r.type, area: r.area })),
  );
  const issues = planCheck(house);
  const outer = house.floors.flatMap((f) => f.openings);
  const res: HouseFacts = {
    house,
    layers,
    cost,
    bud,
    area,
    built: builtArea(house) / 1e6,
    buildWeeks: schedule.buildWeeks,
    rooms,
    windows: outer.filter((o) => o.kind === 'fonster').length + house.floors.reduce((n, f) => n + (f.roofWindows?.length ?? 0), 0),
    doors: outer.filter((o) => o.kind !== 'fonster').length,
    ep: layers.vent.energy?.ep,
    epLimit: layers.vent.energy?.epLimit,
    planWarn: issues.filter((i) => i.level === 'warn').length,
    planInfo: issues.filter((i) => i.level === 'info').length,
    warnings: allWarnings(house, layers).filter((w) => w.level === 'warn').length,
  };
  cache.set(house, res);
  return res;
}

/** Är ett högre värde bättre, sämre eller bara annorlunda? */
export type Better = 'lower' | 'higher' | null;

export interface CompareRow {
  label: string;
  hint?: string;
  a: number;
  b: number;
  unit: 'kr' | 'm2' | 'st' | 'v' | 'kwh' | 'ep' | 'pct';
  better: Better;
  /** Rubrikrad i tabellen */
  group?: string;
}

/** Raderna i jämförelsetabellen */
export function compareRows(A: HouseFacts, B: HouseFacts): CompareRow[] {
  const count = (F: HouseFacts, t: RoomType[]) => F.rooms.filter((r) => t.includes(r.type)).length;
  const kwh = (F: HouseFacts) => F.bud.kwh;
  const rows: CompareRow[] = [
    { group: 'Yta och rum', label: 'Boyta', hint: 'Golv i alla rum utom garage och uterum', a: A.area, b: B.area, unit: 'm2', better: null },
    { label: 'Byggd yta på marken', hint: 'Byggnadsarea, det huset tar av tomten', a: A.built, b: B.built, unit: 'm2', better: null },
    { label: 'Våningar', a: A.house.floors.length, b: B.house.floors.length, unit: 'st', better: null },
    { label: 'Rum', a: A.rooms.length, b: B.rooms.length, unit: 'st', better: null },
    { label: 'Sovrum', a: count(A, ['sovrum']), b: count(B, ['sovrum']), unit: 'st', better: null },
    { label: 'Badrum och wc', a: count(A, ['badrum', 'wc']), b: count(B, ['badrum', 'wc']), unit: 'st', better: null },
    { label: 'Fönster', a: A.windows, b: B.windows, unit: 'st', better: null },
    { label: 'Dörrar och öppningar', a: A.doors, b: B.doors, unit: 'st', better: null },

    { group: 'Pris', label: 'Huset enligt kalkylen', a: A.cost.total, b: B.cost.total, unit: 'kr', better: 'lower' },
    { label: 'Per m² boyta', a: A.area > 0 ? (A.cost.total - A.cost.own) / A.area : 0, b: B.area > 0 ? (B.cost.total - B.cost.own) / B.area : 0, unit: 'kr', better: 'lower' },
    { label: 'Hela budgeten', hint: 'Med tomt, avgifter, anslutningar och reserv', a: A.bud.total, b: B.bud.total, unit: 'kr', better: 'lower' },
    { label: 'Lån', a: A.bud.loan, b: B.bud.loan, unit: 'kr', better: 'lower' },
    { label: 'Per månad, allt inräknat', a: A.bud.month, b: B.bud.month, unit: 'kr', better: 'lower' },
    { label: 'Per månad utan amortering', a: A.bud.monthNoAmort, b: B.bud.monthNoAmort, unit: 'kr', better: 'lower' },
    { label: 'Byggtid', a: A.buildWeeks, b: B.buildWeeks, unit: 'v', better: 'lower' },

    { group: 'Energi', label: 'Köpt energi per år', hint: 'Värme, varmvatten, fläktar, pumpar och hushållsel, minus solel som används i huset', a: kwh(A), b: kwh(B), unit: 'kwh', better: 'lower' },
    ...(A.bud.solar || B.bud.solar ? [{ label: 'Egen solel per år', a: A.bud.solar?.made ?? 0, b: B.bud.solar?.made ?? 0, unit: 'kwh' as const, better: 'higher' as const }] : []),
    { label: 'Primärenergital', hint: 'Det tal som BBR ställer krav på', a: A.ep ?? 0, b: B.ep ?? 0, unit: 'ep', better: 'lower' },

    { group: 'Planlösningen', label: 'Saker att se över', a: A.planWarn, b: B.planWarn, unit: 'st', better: 'lower' },
    { label: 'Tips', a: A.planInfo, b: B.planInfo, unit: 'st', better: 'lower' },
    { label: 'Varningar i Resultat', hint: 'Allt under Att kontrollera som är markerat som varning', a: A.warnings, b: B.warnings, unit: 'st', better: 'lower' },
  ];
  return rows;
}

export interface RoomDiff {
  floor: string;
  level: number;
  name: string;
  a: number | null;
  b: number | null;
}

/**
 * Rum som finns i bara den ena varianten eller har ändrat storlek. Rummen paras ihop på våning och
 * namn (två rum med samma namn paras i storleksordning).
 */
export function roomDiffs(A: HouseFacts, B: HouseFacts, all = false): RoomDiff[] {
  const group = (F: HouseFacts) => {
    const m = new Map<string, { floor: string; level: number; name: string; areas: number[] }>();
    for (const r of F.rooms) {
      const k = `${r.level}|${r.name.trim().toLowerCase()}`;
      const g = m.get(k) ?? { floor: r.floor, level: r.level, name: r.name, areas: [] };
      g.areas.push(r.area);
      m.set(k, g);
    }
    for (const g of m.values()) g.areas.sort((x, y) => y - x);
    return m;
  };
  const ga = group(A);
  const gb = group(B);
  const out: RoomDiff[] = [];
  for (const k of new Set([...ga.keys(), ...gb.keys()])) {
    const x = ga.get(k);
    const y = gb.get(k);
    const g = (x ?? y)!;
    const n = Math.max(x?.areas.length ?? 0, y?.areas.length ?? 0);
    for (let i = 0; i < n; i++) {
      const a = x?.areas[i] ?? null;
      const b = y?.areas[i] ?? null;
      if (!all && a !== null && b !== null && Math.abs(a - b) < 0.1) continue;
      out.push({ floor: (y ?? x)!.floor, level: g.level, name: g.name, a, b });
    }
  }
  return out.sort((p, q) => p.level - q.level || p.name.localeCompare(q.name, 'sv'));
}

/** Kostnad per del av bygget (grund, stomme, tak …) där varianterna skiljer sig */
export function costDiffs(A: HouseFacts, B: HouseFacts): { title: string; a: number; b: number }[] {
  const m = new Map<string, { title: string; a: number; b: number }>();
  for (const s of A.cost.bySection) m.set(s.section, { title: s.title, a: s.sum, b: 0 });
  for (const s of B.cost.bySection) {
    const e = m.get(s.section) ?? { title: s.title, a: 0, b: 0 };
    e.b = s.sum;
    m.set(s.section, e);
  }
  return [...m.values()].filter((e) => Math.abs(e.a - e.b) >= 500);
}
