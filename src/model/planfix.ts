// Knappen "Åtgärda" i kontrollen av planlösningen: provar att flytta möbeln eller vända dörren som en
// anmärkning gäller, och väljer den minsta ändringen som tar bort anmärkningen utan att något annat blir
// sämre. Varje förslag kontrolleras med hela kontrollen (bara våningen och de närmaste), så det tar en
// liten stund – sökningen lämnar över till webbläsaren mellan försöken.
import { furnCorners, furnDef, toPlan } from './furniture';
import { dist, pointInPolygon, segmentIntersection } from './geometry';
import { stairGeometry, floorToFloor } from './levels';
import { planCheck, type PlanIssue } from './plancheck';
import { detectRooms, roomAt } from './rooms';
import type { Floor, Furniture, House, Opening, Point } from './types';
import { isOuterKind } from './types';

export interface PlanFixResult {
  house: House;
  text: string;
}

/** Möbler som får överlappa andra (mattor) */
const SOFT = new Set(['matta']);
const STEPS = [100, 150, 200, 250, 300, 400, 500, 600, 800];
/** "Kostnad" för att vända en dörr, jämfört med att flytta en möbel så många mm */
const DOOR_COST = 450;

const sub = (a: Point, b: Point) => ({ x: a.x - b.x, y: a.y - b.y });
const dot = (a: Point, b: Point) => a.x * b.x + a.y * b.y;

/** Överlappar två konvexa polygoner (separerande axel)? Kanter som bara nuddar räknas inte. */
function overlap(A: Point[], B: Point[]): boolean {
  for (const P of [A, B])
    for (let i = 0; i < P.length; i++) {
      const e = sub(P[(i + 1) % P.length], P[i]);
      const n = { x: -e.y, y: e.x };
      const pa = A.map((p) => dot(p, n)), pb = B.map((p) => dot(p, n));
      const l = Math.hypot(n.x, n.y) || 1;
      if (Math.min(...pa) >= Math.max(...pb) - 5 * l || Math.min(...pb) >= Math.max(...pa) - 5 * l) return false;
    }
  return true;
}

function fitsInRoom(poly0: Point[], inner: Point[]): boolean {
  // Krymp lite, så att en möbel som står precis mot väggen räknas som inne i rummet
  const cx = poly0.reduce((s, p) => s + p.x, 0) / poly0.length, cy = poly0.reduce((s, p) => s + p.y, 0) / poly0.length;
  const poly = poly0.map((p) => {
    const l = Math.hypot(p.x - cx, p.y - cy) || 1;
    return { x: p.x - ((p.x - cx) / l) * 15, y: p.y - ((p.y - cy) / l) * 15 };
  });
  if (!poly.every((p) => pointInPolygon(p, inner))) return false;
  for (let i = 0; i < poly.length; i++)
    for (let j = 0; j < inner.length; j++) {
      const x = segmentIntersection(poly[i], poly[(i + 1) % poly.length], inner[j], inner[(j + 1) % inner.length]);
      if (x && x.t > 1e-6 && x.t < 1 - 1e-6 && x.u > 1e-6 && x.u < 1 - 1e-6) return false;
    }
  return true;
}

const dirWord = (d: Point) =>
  Math.abs(d.x) > Math.abs(d.y) ? (d.x > 0 ? 'åt höger' : 'åt vänster') : d.y > 0 ? 'nedåt' : 'uppåt';

interface Candidate {
  cost: number;
  apply: (f: Floor) => Floor;
  text: string;
  valid?: () => boolean;
}

const score = (list: PlanIssue[]) => list.reduce((s, i) => s + (i.level === 'warn' ? 1000 : 1), 0);

/** Har anmärkningen försvunnit? Samma text, eller samma sorts anmärkning nära samma ställe, räknas som kvar. */
function stillThere(issue: PlanIssue, list: PlanIssue[]) {
  return list.some(
    (x) => x.key === issue.key || (x.cat === issue.cat && x.floorId === issue.floorId && issue.at && x.at && dist(x.at, issue.at) < 400),
  );
}

export async function findPlanFix(house: House, issue: PlanIssue, signal?: { cancel: boolean }): Promise<PlanFixResult | null> {
  const fix = issue.fix;
  if (!fix) return null;
  const floor = house.floors.find((f) => f.id === fix.floorId);
  if (!floor) return null;
  // Bara våningen och grannvåningarna (trappor) kontrolleras – det räcker och går fortare
  const part = (h: House): House => ({ ...h, floors: h.floors.filter((f) => Math.abs(f.level - floor.level) <= 1) });
  const before = planCheck(part(house));
  const base = score(before);

  const cands: Candidate[] = [];
  const phys = detectRooms({ ...floor, zones: [] });
  const below = house.floors.find((f) => f.level === floor.level - 1);
  const stairPolys = [
    ...(floor.stairs ?? []).map((s) => stairGeometry(s, floorToFloor(floor)).outline),
    ...(below?.stairs ?? []).map((s) => stairGeometry(s, floorToFloor(below!)).outline),
  ];
  for (const id of fix.furn ?? []) {
    const f = (floor.furniture ?? []).find((x) => x.id === id);
    if (!f) continue;
    const room = roomAt(phys, f.center);
    if (!room) continue;
    const name = (furnDef(f.type)?.name ?? 'möbeln').toLowerCase();
    const others = (floor.furniture ?? []).filter((x) => x.id !== f.id && !SOFT.has(x.type) && !furnDef(x.type)?.outdoor);
    // Mindre möbler som står tätt intill (nattduksbord vid sängen, stolar vid bordet) följer med
    const near = furnCorners({ ...f, w: f.w + 80, d: f.d + 80 });
    const comp = others.filter((x) => x.w * x.d < f.w * f.d && overlap(near, furnCorners(x)));
    const rest = others.filter((x) => !comp.includes(x));
    const otherPolys = rest.map((x) => furnCorners(x));
    const dirs = [
      { x: 1, y: 0 },
      { x: -1, y: 0 },
      { x: 0, y: 1 },
      { x: 0, y: -1 },
    ].map((v) => {
      const o = toPlan({ center: { x: 0, y: 0 }, rotation: f.rotation }, v);
      const l = Math.hypot(o.x, o.y) || 1;
      return { x: o.x / l, y: o.y / l };
    });
    for (const d of dirs)
      for (const t of STEPS) {
        const shift = (x: Furniture): Furniture => ({ ...x, center: { x: Math.round(x.center.x + d.x * t), y: Math.round(x.center.y + d.y * t) } });
        const movedAll = new Map([f, ...comp].map((x) => [x.id, shift(x)]));
        const polys = [...movedAll.values()].map((x) => furnCorners(x));
        const also = comp.length ? ` (och ${comp.length === 1 ? (furnDef(comp[0].type)?.name ?? 'möbeln').toLowerCase() : `${comp.length} möbler`} intill)` : '';
        cands.push({
          cost: t,
          text: `Flyttade ${name}${also} ${Math.round(t / 10)} cm ${dirWord(d)}.`,
          valid: () =>
            polys.every((poly) => fitsInRoom(poly, room.inner) && !otherPolys.some((p) => overlap(poly, p)) && !stairPolys.some((p) => overlap(poly, p))),
          apply: (fl) => ({ ...fl, furniture: (fl.furniture ?? []).map((x) => movedAll.get(x.id) ?? x) }),
        });
      }
  }
  for (const id of fix.door ?? []) {
    const o = floor.openings.find((x) => x.id === id);
    if (!o) continue;
    // Ytterdörrar ska fortsätta slå utåt – där provas bara att flytta gångjärnen
    const outer = isOuterKind(floor.walls.find((w) => w.id === o.wallId)?.kind ?? 'innervagg');
    const variants: [Partial<Opening>, string, number][] = [
      [{ hingeAtStart: !o.hingeAtStart }, 'Flyttade dörrens gångjärn till andra sidan.', DOOR_COST],
      ...(outer
        ? []
        : ([
            [{ swing: -o.swing as 1 | -1 }, 'Vände dörren så att den slår upp åt andra hållet.', DOOR_COST + 10],
            [{ swing: -o.swing as 1 | -1, hingeAtStart: !o.hingeAtStart }, 'Vände dörren och flyttade gångjärnen till andra sidan.', DOOR_COST + 50],
          ] as [Partial<Opening>, string, number][])),
    ];
    for (const [patch, text, cost] of variants)
      cands.push({ cost, text, apply: (fl) => ({ ...fl, openings: fl.openings.map((x) => (x.id === o.id ? { ...x, ...patch } : x)) }) });
  }
  cands.sort((a, b) => a.cost - b.cost);

  let tries = 0;
  for (const c of cands) {
    if (signal?.cancel) return null;
    if (c.valid && !c.valid()) continue;
    if (++tries > 40) break;
    const next: House = { ...house, floors: house.floors.map((f) => (f.id === floor.id ? c.apply(f) : f)) };
    const after = planCheck(part(next));
    if (!stillThere(issue, after) && score(after) < base) return { house: next, text: c.text };
    // Låt webbläsaren rita och svara mellan försöken
    await new Promise((r) => setTimeout(r, 0));
  }
  return null;
}
