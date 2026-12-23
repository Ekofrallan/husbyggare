// Spegelvänd hela huset: alla våningar, uppfarten och tomtytorna, taket, tekniken, gå-lägets start,
// uteplatsen, måtten, anteckningarna och underläggen – kring husets mitt, så att våningarna fortsätter
// passa ihop. Tomtgränsen, norr och markens lutning är verkligheten och ligger kvar.
import { allItems, transformItems } from './multisel';
import { roofModel, roofZAt } from './roof';
import { solarGroups } from './solar';
import type { EquipPlace, House, Point } from './types';

export type MirrorAxis = 'x' | 'y';

/** Husets mitt (väggarna på alla våningar), avrundad till 10 mm */
export function houseCenter(house: House): Point | null {
  const pts = house.floors.flatMap((f) => f.walls.flatMap((w) => [w.a, w.b]));
  if (!pts.length) return null;
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  const r10 = (v: number) => Math.round(v / 10) * 10;
  return { x: r10((Math.min(...xs) + Math.max(...xs)) / 2), y: r10((Math.min(...ys) + Math.max(...ys)) / 2) };
}

const norm360 = (a: number) => Math.round(((a % 360) + 360) % 360 * 1000) / 1000;
/** Vinkel i grader till intervallet −180…180 */
const norm180 = (a: number) => {
  const v = norm360(a);
  return v >= 180 ? v - 360 : v;
};

export function mirrorHouse(house: House, axis: MirrorAxis): House {
  const c = houseCenter(house);
  if (!c) return house;
  const P = (p: Point): Point => (axis === 'x' ? { x: 2 * c.x - p.x, y: p.y } : { x: p.x, y: 2 * c.y - p.y });
  // Riktningar i grader (0 = +x, medurs i planen)
  const dirDeg = (r: number) => norm360(axis === 'x' ? 180 - r : -r);

  const floors = house.floors.map((f0) => {
    let f = transformItems(f0, allItems(f0), { kind: 'mirror', c, axis }, true, true).floor;
    if (f.measures) f = { ...f, measures: f.measures.map((m) => ({ ...m, a: P(m.a), b: P(m.b) })) };
    if (f.notes) f = { ...f, notes: f.notes.map((n) => ({ ...n, at: P(n.at) })) };
    if (f.texts) f = { ...f, texts: f.texts.map((t) => ({ ...t, at: P(t.at), ...(t.arrow ? { arrow: P(t.arrow) } : {}) })) };
    if (f.roofWindows) f = { ...f, roofWindows: f.roofWindows.map((w) => ({ ...w, at: P(w.at) })) };
    if (f.underlay) {
      // En spegelvänd bild: vänd den och vrid åt andra hållet (upp–ner = vänd + ett halvt varv)
      const u = f.underlay;
      const rot = u.rot ?? 0;
      f = { ...f, underlay: { ...u, c: P(u.c), rot: norm180(axis === 'x' ? -rot : 180 - rot), flipX: !u.flipX } };
    }
    return f;
  });

  const out: House = { ...house, floors };
  if (house.walkStart) {
    const y = house.walkStart.yaw;
    out.walkStart = { ...house.walkStart, p: P(house.walkStart.p), yaw: axis === 'x' ? Math.PI - y : -y };
  }
  if (house.equipment) {
    out.equipment = Object.fromEntries(
      Object.entries(house.equipment).map(([k, e]): [string, EquipPlace] => [k, { ...e, p: P(e.p), rot: dirDeg(e.rot) }]),
    );
  }
  if (house.solar)
    // Kolumnerna räknas åt andra hållet i ett spegelvänt hus. På ett platt tak vetter panelerna fortfarande
    // mot söder, så där är det raderna som vänds om speglingen går längs dem.
    out.solar = {
      ...house.solar,
      fields: solarGroups(house).map(({ f, a, rack }) => {
        const alongA = axis === 'x' ? Math.abs(a.x) > Math.abs(a.y) : Math.abs(a.y) > Math.abs(a.x);
        const flip = (c: number, r: number): [number, number] => (rack && !alongA ? [c, f.rows - 1 - r] : [f.cols - 1 - c, r]);
        return {
          ...f,
          at: P(f.at),
          anchor: flip(...f.anchor),
          ...(f.off ? { off: f.off.map((k) => { const [c, r] = k.split(':').map(Number); return flip(c, r).join(':'); }) } : {}),
        };
      }),
    };
  if (house.sunSpot) out.sunSpot = P(house.sunSpot);
  if (house.sections) {
    const s = { ...house.sections };
    if (axis === 'x' && s.b !== undefined) s.b = 2 * c.x - s.b;
    if (axis === 'y' && s.a !== undefined) s.a = 2 * c.y - s.a;
    out.sections = s;
  }
  if (house.roof) {
    out.roof = {
      ...house.roof,
      ridges: house.roof.ridges?.map((r) => ({ ...r, at: P(r.at) })),
      ridgeShift: house.roof.ridgeShift?.map((r) => ({ ...r, at: P(r.at) })),
    };
    return fixRoof(house, out, P);
  }
  return out;
}

/**
 * Pulpettakets höga sida och nockar som flyttats i sidled anges åt ett håll som kanske vänds av speglingen.
 * Prova att vända dem en i taget och behåll det som gör att det speglade taket blir likt det gamla.
 */
function fixRoof(before: House, after: House, P: (p: Point) => Point): House {
  const old = roofModel(before);
  if (!old || !after.roof) return after;
  const pts = before.floors.flatMap((f) => f.walls.flatMap((w) => [w.a, w.b]));
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const samples: { p: Point; z: number }[] = [];
  const N = 9;
  for (let i = 0; i < N; i++)
    for (let j = 0; j < N; j++) {
      const p = { x: x0 + ((x1 - x0) * (i + 0.5)) / N, y: y0 + ((y1 - y0) * (j + 0.5)) / N };
      const z = roofZAt(old, p);
      if (z !== null) samples.push({ p, z });
    }
  if (!samples.length) return after;
  const score = (h: House) => {
    const m = roofModel(h);
    let s = 0;
    for (const q of samples) {
      const z = roofZAt(m, P(q.p));
      s += z === null ? 1e6 : Math.abs(z - q.z);
    }
    return s;
  };
  let best = after;
  let bestScore = score(best);
  const tryHouse = (h: House) => {
    const s = score(h);
    if (s < bestScore - 1) {
      best = h;
      bestScore = s;
    }
  };
  if (after.roof.type === 'pulpet') tryHouse({ ...best, roof: { ...best.roof!, flip: !best.roof!.flip } });
  const shifts = after.roof.ridgeShift ?? [];
  for (let i = 0; i < shifts.length; i++) {
    const rs = best.roof!.ridgeShift!.map((r, k) => (k === i ? { ...r, mm: -r.mm } : r));
    tryHouse({ ...best, roof: { ...best.roof!, ridgeShift: rs } });
  }
  return best;
}
