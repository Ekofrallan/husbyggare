// Sektioner: huset uppskuret längs en lodrät linje i planen, sett från ena sidan.
// Två sektioner tas fram automatiskt genom husets mitt: A–A (snittet går vänster–höger i planen,
// man tittar uppåt i planen) och B–B (snittet går upp–ner, man tittar åt vänster).
// Koordinater i ritningen: x = längs snittet (mm), y = -höjd (mm), så att marken ligger på y = 0.
import { dot, pointInPolygon, sub } from '../model/geometry';
import { wallDir } from '../model/ops';
import type { House, Point } from '../model/types';
import { floorAbove, floorBelow, floorElevations, floorHeight, floorToFloor, sortedFloors, stairBuild, stairGeometry, treadT } from '../model/levels';
import { buildingFootprint, detectRooms } from '../model/rooms';
import { wallPolygons } from '../model/wallgeom';
import { roofModel, topRoofs } from '../model/roof';
import { ceilingAt, wallInfills } from '../model/ceiling';
import { JOIST } from '../model/defaults';
import { bboxOf, LW, type Drawing, type Prim } from './primitives';
import { clipOutside, groundProfile, levelLabel } from './ground';
import { withStairOpenings } from '../model/stairpass';
import { isWindowPass, tallWindows } from '../model/tallwindow';
import { solarGroups } from '../model/solar';
import { BALC, builtBalconies } from '../model/balcony';
import { builtRoofWindows, roofWinCorners, shaftBottom } from '../model/roofwindow';
import { isShaped, shapeSpan } from '../model/windowstyle';

export interface SectionLine {
  id: 'A' | 'B';
  /** En punkt på snittlinjen */
  at: Point;
  /** Riktningen åt höger i sektionsritningen (längs snittet) */
  right: Point;
  /** Riktningen man tittar åt (vinkelrätt mot snittet) */
  look: Point;
}

/** Husets utbredning i planen (alla våningar) */
export function houseBox(house: House) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const f of house.floors)
    for (const w of f.walls)
      for (const p of [w.a, w.b]) {
        minX = Math.min(minX, p.x);
        minY = Math.min(minY, p.y);
        maxX = Math.max(maxX, p.x);
        maxY = Math.max(maxY, p.y);
      }
  return Number.isFinite(minX) ? { minX, minY, maxX, maxY } : null;
}

/**
 * Var sektionerna går: nära husets mitt, en i varje riktning. Snittet flyttas en bit om det skulle
 * gå precis längs en nock eller en vägg (då blir ritningen missvisande).
 */
export function sectionLines(house: House): SectionLine[] {
  const b = houseBox(house);
  if (!b) return [];
  const roof = roofModel(house);
  const pick = (alongX: boolean, lo: number, hi: number) => {
    const mid = (lo + hi) / 2;
    // Nockar och väggar som går parallellt med snittet: deras läge tvärs snittet
    const ridges = (roof?.wings ?? []).filter((w) => w.alongX === alongX && !w.lean && !w.rot).map((w) => (alongX ? (w.rect.minY + w.rect.maxY) / 2 : (w.rect.minX + w.rect.maxX) / 2) + (w.shift ?? 0));
    const walls = house.floors.flatMap((f) => f.walls.filter((w) => (alongX ? Math.abs(w.a.y - w.b.y) < 1 : Math.abs(w.a.x - w.b.x) < 1)).map((w) => (alongX ? w.a.y : w.a.x)));
    for (let k = 0; k < 40; k++) {
      const v = mid + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 200;
      if (v <= lo + 300 || v >= hi - 300) continue;
      if (ridges.every((r) => Math.abs(r - v) > 500) && walls.every((y) => Math.abs(y - v) > 300)) return Math.round(v);
    }
    return Math.round(mid);
  };
  // Eget läge (hålls inom huset), annars automatiskt
  const own = (v: number | undefined, lo: number, hi: number) => (v === undefined ? null : Math.round(Math.max(lo + 100, Math.min(hi - 100, v))));
  const ay = own(house.sections?.a, b.minY, b.maxY) ?? pick(true, b.minY, b.maxY);
  const bx = own(house.sections?.b, b.minX, b.maxX) ?? pick(false, b.minX, b.maxX);
  return [
    { id: 'A', at: { x: Math.round((b.minX + b.maxX) / 2), y: ay }, right: { x: 1, y: 0 }, look: { x: 0, y: -1 } },
    { id: 'B', at: { x: bx, y: Math.round((b.minY + b.maxY) / 2) }, right: { x: 0, y: -1 }, look: { x: -1, y: 0 } },
  ];
}

/** Var snittlinjen skär en polygon: sträckor längs snittet (läge i `right`-led) */
function cutIntervals(pts: Point[], S: SectionLine): [number, number][] {
  const xs: number[] = [];
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const q = pts[(i + 1) % pts.length];
    const dp = dot(sub(p, S.at), S.look);
    const dq = dot(sub(q, S.at), S.look);
    if ((dp < 0 && dq >= 0) || (dq < 0 && dp >= 0)) {
      const t = dp / (dp - dq);
      xs.push(dot(sub({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t }, S.at), S.right));
    }
  }
  xs.sort((a, b) => a - b);
  const out: [number, number][] = [];
  for (let i = 0; i + 1 < xs.length; i += 2) if (xs[i + 1] - xs[i] > 1) out.push([xs[i], xs[i + 1]]);
  return out;
}


export function buildSection(house: House, S: SectionLine, scale: number): Drawing {
  const P = (n: number) => n * scale;
  const prims: Prim[] = [];
  const cutFills: Prim[] = [];
  const elev = floorElevations(house);
  const fmtLevel = (mm: number) => levelLabel(house, mm);
  // Där huset står på marken (snittet genom de lägsta våningarnas golv), för att marken inte ska ritas genom huset
  const houseIv: [number, number][] = [];
  // Med automatiska öppningar (trappor och höga fönster som fortsätter från våningen under)
  const floors = sortedFloors(house)
    .filter((f) => f.walls.length > 0)
    .map((f) => withStairOpenings(house, f));
  const roof = roofModel(house);
  const at = (p: Point) => dot(sub(p, S.at), S.right);
  const pt = (x: number, z: number) => ({ x, y: -z });
  const rect = (x0: number, z0: number, x1: number, z1: number, fill: string, layer: Prim['layer'], width = LW.medium): Prim => ({
    t: 'poly',
    pts: [pt(x0, z0), pt(x1, z0), pt(x1, z1), pt(x0, z1)],
    closed: true,
    fill,
    stroke: '#000',
    width,
    layer,
  });
  let minX = Infinity;
  let maxX = -Infinity;
  const levels: { z: number; label: string }[] = [];
  const texts: Prim[] = [];
  // Väggar som byggs upp till ett snett innertak: överkantens höjd längs väggen
  const infills = new Map(wallInfills(house, roof).map((x) => [x.wall.id, x]));
  const infillTop = (wallId: string, p: Point): number | null => {
    const inf = infills.get(wallId);
    if (!inf) return null;
    const s = dot(sub(p, inf.a), inf.dir);
    const pr = inf.profile;
    for (let i = 0; i + 1 < pr.length; i++)
      if (s >= pr[i].s - 1 && s <= pr[i + 1].s + 1) {
        const t = pr[i + 1].s > pr[i].s ? Math.max(0, Math.min(1, (s - pr[i].s) / (pr[i + 1].s - pr[i].s))) : 0;
        return pr[i].z + (pr[i + 1].z - pr[i].z) * t;
      }
    return null;
  };

  floors.forEach((f, fi) => {
    const base = elev.get(f.id) ?? 0;
    const top = base + floorHeight(f);
    levels.push({ z: base, label: `${fmtLevel(base)} ${f.name}` });
    const foot = buildingFootprint(f);
    const slabs = foot.outer.flatMap((poly) => cutIntervals(poly, S));
    if (base <= 0) houseIv.push(...slabs);
    for (const [x0, x1] of slabs) {
      minX = Math.min(minX, x0);
      maxX = Math.max(maxX, x1);
    }
    // Golvbjälklag eller grundplatta under våningen
    const below = floorBelow(house, f);
    if (fi === 0 || !below)
      for (const [x0, x1] of slabs) cutFills.push(rect(x0, base - 300, x1, base, '#bdbdbd', 'MARK'));
    else {
      // Där ett högt fönster går upp genom bjälklaget (och ev. schaktet innanför) finns inget bjälklag
      const cuts = tallWindows(house, below).flatMap((t) => cutIntervals(t.strip, S));
      let iv = slabs;
      for (const [c0, c1] of cuts)
        iv = iv.flatMap(([a, b]): [number, number][] => (c1 <= a || c0 >= b ? [[a, b]] : ([[a, Math.min(b, c0)], [Math.max(a, c1), b]] as [number, number][]).filter(([p, q]) => q - p > 1)));
      for (const [x0, x1] of iv) cutFills.push(rect(x0, base - JOIST, x1, base, '#e2e2e2', 'TAK'));
    }

    // Balkonger som snittet går igenom: golvet och räcket
    for (const b of builtBalconies(house)) {
      if (b.floor.id !== f.id) continue;
      for (const [x0, x1] of cutIntervals(b.poly, S)) {
        minX = Math.min(minX, x0);
        maxX = Math.max(maxX, x1);
        cutFills.push(rect(x0, b.under, x1, b.z, '#e2e2e2', 'TAK'));
        for (const r of b.rails) {
          const [p, q] = [dot(sub(r.a, S.at), S.look), dot(sub(r.b, S.at), S.look)];
          if (p < 0 === q < 0) continue;
          const t = p / (p - q);
          const xr = at({ x: r.a.x + (r.b.x - r.a.x) * t, y: r.a.y + (r.b.y - r.a.y) * t });
          cutFills.push(rect(xr - 25, b.z, xr + 25, b.z + BALC.rail, '#fff', 'VAGG_INNER', LW.thin));
        }
      }
    }

    // Väggar som snittet går igenom (svarta), med öppningar där snittet går genom en dörr eller ett fönster
    const polys = wallPolygons(f);
    for (const w of f.walls) {
      if (w.kind === 'oppen') continue;
      const poly = polys.get(w.id);
      if (!poly) continue;
      const iv = cutIntervals(poly, S);
      if (!iv.length) continue;
      const u = wallDir(w);
      // Var på väggen snittet går (avstånd från a)
      const den = dot(u, S.look);
      if (Math.abs(den) < 1e-6) continue; // väggen går längs snittet – syns inte som snittad
      const s = -dot(sub(w.a, S.at), S.look) / den;
      const cutP = { x: w.a.x + u.x * s, y: w.a.y + u.y * s };
      const wTop = Math.max(base + w.height, infillTop(w.id, cutP) ?? 0);
      const ops = f.openings.filter((o) => o.wallId === w.id && Math.abs(s - o.offset) < o.width / 2);
      for (const [x0, x1] of iv) {
        minX = Math.min(minX, x0);
        maxX = Math.max(maxX, x1);
        if (w.kind === 'racke') {
          cutFills.push(rect(x0, base, x1, base + 1000, '#fff', 'VAGG_INNER', LW.thin));
          continue;
        }
        if (!ops.length) {
          cutFills.push(rect(x0, base, x1, wTop, '#000', 'VAGG_YTTER'));
          continue;
        }
        const o = ops[0];
        // Formfönster: hur högt formen når just där snittet går
        const span = isShaped(o) ? shapeSpan(o, s - o.offset + o.width / 2) : null;
        if (isShaped(o) && !span) {
          cutFills.push(rect(x0, base, x1, wTop, '#000', 'VAGG_YTTER'));
          continue;
        }
        const s0 = base + o.sill + (span ? span[0] : 0);
        // Ett högt fönster fortsätter upp genom bjälklaget
        const cont = o.kind === 'fonster' && o.sill + o.height > w.height + 1 && !!floorAbove(house, f);
        const tw = cont ? tallWindows(house, f).find((t) => t.o.id === o.id) : undefined;
        const s1 = Math.min(cont ? base + floorToFloor(f) + (tw?.upperHeight ?? 0) : wTop, base + o.sill + (span ? span[1] : o.height));
        if (s0 > base + 1) cutFills.push(rect(x0, base, x1, s0, '#000', 'VAGG_YTTER'));
        if (wTop > s1 + 1) cutFills.push(rect(x0, s1, x1, wTop, '#000', 'VAGG_YTTER'));
        // Fortsättningen av ett högt fönster: glaset ritas redan av fönstret på våningen under
        if ((o.kind === 'fonster' || o.kind === 'skjutdorr') && !isWindowPass(o)) {
          // Fönster i snitt: karm och glas som tunna linjer
          cutFills.push(rect(x0, s0, x1, s1, '#eef3f7', 'OPPNING', LW.thin));
          const xm = (x0 + x1) / 2;
          cutFills.push({ t: 'line', a: pt(xm, s0), b: pt(xm, s1), width: LW.thin, layer: 'OPPNING' });
        }
      }
    }

    // Var våningen ovanför täcker (där är taket bjälklaget, annars är det yttertaket)
    const above = floorAbove(house, f);
    const upper = above ? buildingFootprint(above).outer : [];
    const covered = (p: Point) => upper.some((u) => pointInPolygon(p, u));
    const onCut = (x: number) => ({ x: S.at.x + S.right.x * x, y: S.at.y + S.right.y * x });
    const ceilAt = (x: number) => {
      const p = onCut(x);
      if (covered(p) || !roof) return top;
      const c = ceilingAt(roof, f, base, p);
      return c === null ? top : c;
    };

    // Trappor: steg som snittet går igenom ritas fyllda (som massiva block, som i 3D-vyn),
    // steg bakom snittet (åt det håll man tittar) som tunna konturer
    const stairCuts: [number, number][] = [];
    const stairBack: Prim[] = [];
    const stairFront: Prim[] = [];
    for (const st of f.stairs ?? []) {
      const g = stairGeometry(st, floorToFloor(f));
      // Öppen trappa (vangstycken/mittbalk): bara planstegen är snittade, under är det öppet
      const open = stairBuild(st) !== 'massiv';
      for (const step of g.steps) {
        const zTop = base + step.n * g.rise;
        const iv = cutIntervals(step.poly, S);
        if (iv.length) {
          for (const [x0, x1] of iv) {
            stairFront.push(rect(x0, open ? zTop - treadT(st) : base, x1, zTop, open ? '#000' : '#cfcfcf', 'OPPNING', LW.thin));
            if (!open) stairCuts.push([x0, x1]);
          }
        } else if (step.poly.every((p) => dot(sub(p, S.at), S.look) > 0)) {
          const xs = step.poly.map(at);
          const x0 = Math.min(...xs);
          const x1 = Math.max(...xs);
          stairBack.push({ t: 'poly', pts: [pt(x0, zTop - g.rise), pt(x1, zTop - g.rise), pt(x1, zTop), pt(x0, zTop)], closed: true, stroke: '#000', width: LW.hair, layer: 'OPPNING' });
        }
      }
    }
    cutFills.push(...stairBack, ...stairFront);

    // Rumsnamn och rumshöjd mitt i varje rum som snittet går genom
    for (const r of detectRooms(f)) {
      if (r.type === 'ute' || r.type === 'luftrum') continue;
      for (const [r0, r1] of cutIntervals(r.inner, S)) {
        // Texten placeras i den största delen av rummet som inte har en trappa
        let free: [number, number][] = [[r0, r1]];
        for (const [s0, s1] of stairCuts)
          free = free.flatMap(([a, b]): [number, number][] => (s1 <= a || s0 >= b ? [[a, b]] : ([[a, Math.max(a, s0)], [Math.min(b, s1), b]] as [number, number][]).filter(([p, q]) => q - p > 1)));
        const [x0, x1] = free.sort((p, q) => q[1] - q[0] - (p[1] - p[0]))[0] ?? [0, 0];
        // Bara om namnet får plats
        if (x1 - x0 < Math.max(900, P(Math.max(r.name.length * 2.6, 7 * 2.2) * 0.62 + 3))) continue;
        const xm = (x0 + x1) / 2;
        // Rumshöjd: till innertaket mitt i rummet (snett tak räknas där)
        const ceil = ceilAt(xm);
        texts.push({ t: 'text', p: pt(xm, base + Math.min(1300, (ceil - base) / 2)), text: r.name, size: 2.6, bold: true, anchor: 'middle', layer: 'TEXT' });
        texts.push({ t: 'text', p: { x: xm, y: -(base + Math.min(1300, (ceil - base) / 2)) + P(4) }, text: `RH ${Math.round(ceil - base)}`, size: 2.2, anchor: 'middle', layer: 'TEXT' });
      }
    }

    // Innertak där våningen ovanför inte täcker: platt i väggarnas överkant eller lutande under taket
    // Ritas rum för rum, så att linjen slutar vid väggarna
    if (roof)
      for (const [x0, x1] of detectRooms(f).filter((r) => r.type !== 'ute').flatMap((r) => cutIntervals(r.inner, S))) {
        const n = Math.max(2, Math.ceil((x1 - x0) / 150));
        // Precis vid våningens kant når taket ibland inte ända fram: hoppa över den punkten i stället för att rita ett streck ner
        const roofed = (x: number) => ceilingAt(roof, f, base, onCut(x)) !== null;
        const anyRoof = Array.from({ length: n + 1 }, (_, i) => x0 + ((x1 - x0) * i) / n).some((x) => !covered(onCut(x)) && roofed(x));
        let run: Point[] = [];
        const flush = () => {
          if (run.length > 1) prims.push({ t: 'poly', pts: run, closed: false, stroke: '#000', width: LW.medium, layer: 'TAK' });
          run = [];
        };
        for (let i = 0; i <= n; i++) {
          const x = x0 + ((x1 - x0) * i) / n;
          if (covered(onCut(x))) {
            flush();
            continue;
          }
          if (anyRoof && !roofed(x)) continue;
          run.push(pt(x, ceilAt(x)));
        }
        flush();
      }
  });
  if (!Number.isFinite(minX)) return { prims: [], bbox: { minX: 0, minY: -1000, maxX: 1000, maxY: 0 } };

  // Tak: där snittet skär takytorna (takfall med takpaketet ovanpå, gavlar som väggar)
  if (roof) {
    const T = 300; // ungefärlig tjocklek på takpaketet
    for (const poly of topRoofs(roof)) {
      const hits: { x: number; z: number }[] = [];
      const pts = poly.pts;
      for (let i = 0; i < pts.length; i++) {
        const p = pts[i];
        const q = pts[(i + 1) % pts.length];
        const dp = dot(sub(p, S.at), S.look);
        const dq = dot(sub(q, S.at), S.look);
        if ((dp < 0 && dq >= 0) || (dq < 0 && dp >= 0)) {
          const t = dp / (dp - dq);
          const xy = { x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t };
          hits.push({ x: at(xy), z: p.z + (q.z - p.z) * t });
        }
      }
      if (hits.length < 2) continue;
      hits.sort((a, b) => a.x - b.x || a.z - b.z);
      const a = hits[0];
      const b = hits[hits.length - 1];
      minX = Math.min(minX, a.x, b.x);
      maxX = Math.max(maxX, a.x, b.x);
      if (poly.kind === 'roof') {
        cutFills.push({
          t: 'poly',
          pts: [pt(a.x, a.z), pt(b.x, b.z), pt(b.x, b.z + T), pt(a.x, a.z + T)],
          closed: true,
          fill: '#d9d9d9',
          stroke: '#000',
          width: LW.medium,
          layer: 'TAK',
        });
        cutFills.push({ t: 'line', a: pt(a.x, a.z + T), b: pt(b.x, b.z + T), width: LW.wall, layer: 'TAK' });
      } else if (Math.abs(a.x - b.x) < 50) {
        // Gavel som snittet går igenom: väggen fortsätter upp till taket
        const z0 = Math.min(a.z, b.z);
        const z1 = Math.max(a.z, b.z);
        cutFills.push(rect(a.x - 100, z0, a.x + 100, z1, '#000', 'VAGG_YTTER'));
      }
    }
    const t = roof.settings.type;
    levels.push({ z: roof.eave, label: `${fmtLevel(roof.eave)} ${t === 'platt' ? 'Vägg ök' : 'Takfot'}` });
    if (roof.ridge - roof.eave > 200) levels.push({ z: roof.ridge, label: `${fmtLevel(roof.ridge)} ${t === 'pulpet' ? 'Högsta punkt' : t === 'platt' ? 'Takkant' : 'Nock'}` });
  }

  // Takfönster som snittet går igenom: öppningen ner till innertaket, och glaset i takets överkant
  if (roof)
    for (const w of builtRoofWindows(house)) {
      const cs = roofWinCorners(w);
      const hits = cs.flatMap((p, i) => {
        const q = cs[(i + 1) % 4];
        const dp = dot(sub(p, S.at), S.look);
        const dq = dot(sub(q, S.at), S.look);
        if (dp >= 0 === dq >= 0) return [];
        const k = dp / (dp - dq);
        const xy = { x: p.x + (q.x - p.x) * k, y: p.y + (q.y - p.y) * k };
        return [{ x: at(xy), z: p.z + (q.z - p.z) * k, low: shaftBottom(roof, w, xy) }];
      });
      if (hits.length < 2 || Math.abs(hits[0].x - hits[1].x) < 20) continue;
      const [a, b] = hits;
      cutFills.push(
        { t: 'poly', pts: [pt(a.x, a.low - 15), pt(b.x, b.low - 15), pt(b.x, b.z + 310), pt(a.x, a.z + 310)], closed: true, fill: '#fff', layer: 'TAK' },
        { t: 'line', a: pt(a.x, a.low), b: pt(a.x, a.z + 340), width: LW.medium, layer: 'TAK' },
        { t: 'line', a: pt(b.x, b.low), b: pt(b.x, b.z + 340), width: LW.medium, layer: 'TAK' },
        { t: 'line', a: pt(a.x, a.z + 340), b: pt(b.x, b.z + 340), width: LW.medium, layer: 'TAK' },
        { t: 'line', a: pt(a.x, a.z + 290), b: pt(b.x, b.z + 290), width: LW.thin, layer: 'TAK' },
      );
    }
  // Solpaneler som snittet går igenom. Taket ritas med sin tjocklek ovanför takytan, så panelerna lyfts lika mycket.
  for (const g of solarGroups(house))
    for (const p of g.on) {
      const hits = p.corners.flatMap((q, i) => {
        const r = p.corners[(i + 1) % 4];
        const dq = dot(sub(q, S.at), S.look), dr = dot(sub(r, S.at), S.look);
        if (dq >= 0 === dr >= 0) return [];
        const k = dq / (dq - dr);
        return [pt(at({ x: q.x + (r.x - q.x) * k, y: q.y + (r.y - q.y) * k }), q.z + (r.z - q.z) * k + 310)];
      });
      if (hits.length === 2) cutFills.push({ t: 'line', a: hits[0], b: hits[1], width: LW.wall, layer: 'TAK' });
    }
  prims.push(...cutFills, ...texts);
  // Mark: följer lutningen utanför huset; den befintliga marken streckad
  const prof = groundProfile(house, S.at, S.right, minX - Math.max(P(12), 4000), maxX + Math.max(P(12), 4000), houseIv);
  if (prof) {
    for (const part of clipOutside(prof.line, houseIv)) prims.push({ t: 'poly', pts: part, closed: false, stroke: '#000', width: LW.wall, layer: 'MARK' });
    if (prof.natural) {
      prims.push({ t: 'poly', pts: prof.natural, closed: false, stroke: '#000', width: LW.thin, dash: true, layer: 'MARK' });
      const lb = prof.label;
      if (lb) prims.push({ t: 'text', p: { x: lb.p.x, y: lb.p.y + (lb.below ? P(3) : -P(1)) }, text: 'befintlig mark', size: 2, anchor: 'middle', layer: 'MARK' });
    }
  } else prims.push({ t: 'line', a: { x: minX - P(12), y: 0 }, b: { x: maxX + P(12), y: 0 }, width: LW.wall, layer: 'MARK' });
  // Höjdmarkeringar till höger
  const lx = prof ? Math.max(maxX + P(14), prof.line[prof.line.length - 1].x + P(3)) : maxX + P(14);
  const seen = new Set<number>();
  for (const l of levels) {
    const k = Math.round(l.z / 10);
    if (seen.has(k)) continue;
    seen.add(k);
    const y = -l.z;
    const s = P(1.6);
    prims.push({ t: 'poly', pts: [{ x: lx, y }, { x: lx - s, y: y - s * 1.4 }, { x: lx + s, y: y - s * 1.4 }], closed: true, fill: '#000', layer: 'MATT' });
    prims.push({ t: 'line', a: { x: lx - P(4), y }, b: { x: lx + P(4), y }, width: LW.hair, layer: 'MATT' });
    prims.push({ t: 'text', p: { x: lx + P(5), y: y - P(0.6) }, text: l.label, size: 2.2, layer: 'MATT' });
  }
  return { prims, bbox: bboxOf(prims, scale) };
}

/** Snittlinjen på planritningen: streckprickad linje med bokstav och pil (åt det håll man tittar) i båda ändar */
export function sectionMarkPrims(house: House, S: SectionLine, scale: number): Prim[] {
  const b = houseBox(house);
  if (!b) return [];
  const P = (n: number) => n * scale;
  const ext = P(26); // utanför måttkedjorna
  const corners = [
    { x: b.minX, y: b.minY },
    { x: b.maxX, y: b.minY },
    { x: b.maxX, y: b.maxY },
    { x: b.minX, y: b.maxY },
    // Måttkedjorna ligger utanför balkongerna
    ...builtBalconies(house).flatMap((x) => x.poly),
  ].map((p) => dot(sub(p, S.at), S.right));
  const lo = Math.min(...corners) - ext;
  const hi = Math.max(...corners) + ext;
  const along = (d: number) => ({ x: S.at.x + S.right.x * d, y: S.at.y + S.right.y * d });
  const out: Prim[] = [{ t: 'line', a: along(lo), b: along(hi), width: LW.thin, dash: true, layer: 'MATT' }];
  for (const d of [lo, hi]) {
    const e = along(d);
    // Tjock ändbit och pil åt det håll man tittar
    const e2 = along(d + (d === lo ? P(5) : -P(5)));
    out.push({ t: 'line', a: e, b: e2, width: LW.wall, layer: 'MATT' });
    const tip = { x: e.x + S.look.x * P(4), y: e.y + S.look.y * P(4) };
    const side = { x: S.right.x * P(1.3), y: S.right.y * P(1.3) };
    const mid = { x: e.x + S.look.x * P(1.5), y: e.y + S.look.y * P(1.5) };
    out.push({ t: 'line', a: e, b: mid, width: LW.medium, layer: 'MATT' });
    out.push({ t: 'poly', pts: [tip, { x: mid.x + side.x, y: mid.y + side.y }, { x: mid.x - side.x, y: mid.y - side.y }], closed: true, fill: '#000', layer: 'MATT' });
    const tp = { x: e.x - S.look.x * P(3) + (d === lo ? -1 : 1) * S.right.x * P(2), y: e.y - S.look.y * P(3) + (d === lo ? -1 : 1) * S.right.y * P(2) + P(1.4) };
    out.push({ t: 'text', p: tp, text: S.id, size: 4, bold: true, anchor: 'middle', layer: 'MATT' });
  }
  return out;
}
