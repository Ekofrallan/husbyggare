// Sektioner: huset uppskuret längs en lodrät linje i planen, sett från ena sidan.
// Två sektioner tas fram automatiskt genom husets mitt: A–A (snittet går vänster–höger i planen,
// man tittar uppåt i planen) och B–B (snittet går upp–ner, man tittar åt vänster).
// Koordinater i ritningen: x = längs snittet (mm), y = -höjd (mm), så att marken ligger på y = 0.
import { dot, sub } from '../model/geometry';
import { wallDir } from '../model/ops';
import type { House, Point } from '../model/types';
import { floorAbove, floorBelow, floorElevations, floorHeight, sortedFloors } from '../model/levels';
import { buildingFootprint, detectRooms } from '../model/rooms';
import { wallPolygons } from '../model/wallgeom';
import { roofModel } from '../model/roof';
import { ceilingAt, wallInfills } from '../model/ceiling';
import { JOIST } from '../model/defaults';
import { bboxOf, LW, type Drawing, type Prim } from './primitives';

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
function houseBox(house: House) {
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
    const ridges = (roof?.wings ?? []).filter((w) => w.alongX === alongX && !w.lean).map((w) => (alongX ? (w.rect.minY + w.rect.maxY) / 2 : (w.rect.minX + w.rect.maxX) / 2) + (w.shift ?? 0));
    const walls = house.floors.flatMap((f) => f.walls.filter((w) => (alongX ? Math.abs(w.a.y - w.b.y) < 1 : Math.abs(w.a.x - w.b.x) < 1)).map((w) => (alongX ? w.a.y : w.a.x)));
    for (let k = 0; k < 40; k++) {
      const v = mid + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 200;
      if (v <= lo + 300 || v >= hi - 300) continue;
      if (ridges.every((r) => Math.abs(r - v) > 500) && walls.every((y) => Math.abs(y - v) > 300)) return Math.round(v);
    }
    return Math.round(mid);
  };
  const ay = pick(true, b.minY, b.maxY);
  const bx = pick(false, b.minX, b.maxX);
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

const fmtLevel = (mm: number) => (Math.abs(mm) < 1 ? '±0,00' : `${mm < 0 ? '−' : '+'}${(Math.abs(mm) / 1000).toFixed(2).replace('.', ',')}`);

export function buildSection(house: House, S: SectionLine, scale: number): Drawing {
  const P = (n: number) => n * scale;
  const prims: Prim[] = [];
  const cutFills: Prim[] = [];
  const elev = floorElevations(house);
  const floors = sortedFloors(house).filter((f) => f.walls.length > 0);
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
    for (const [x0, x1] of slabs) {
      minX = Math.min(minX, x0);
      maxX = Math.max(maxX, x1);
    }
    // Golvbjälklag eller grundplatta under våningen
    const below = floorBelow(house, f);
    if (fi === 0 || !below)
      for (const [x0, x1] of slabs) cutFills.push(rect(x0, base - 300, x1, base, '#bdbdbd', 'MARK'));
    else for (const [x0, x1] of slabs) cutFills.push(rect(x0, base - JOIST, x1, base, '#e2e2e2', 'TAK'));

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
        const s0 = base + o.sill;
        const s1 = Math.min(wTop, base + o.sill + o.height);
        if (s0 > base + 1) cutFills.push(rect(x0, base, x1, s0, '#000', 'VAGG_YTTER'));
        if (wTop > s1 + 1) cutFills.push(rect(x0, s1, x1, wTop, '#000', 'VAGG_YTTER'));
        if (o.kind === 'fonster' || o.kind === 'skjutdorr') {
          // Fönster i snitt: karm och glas som tunna linjer
          cutFills.push(rect(x0, s0, x1, s1, '#eef3f7', 'OPPNING', LW.thin));
          const xm = (x0 + x1) / 2;
          cutFills.push({ t: 'line', a: pt(xm, s0), b: pt(xm, s1), width: LW.thin, layer: 'OPPNING' });
        }
      }
    }

    // Rumsnamn och rumshöjd mitt i varje rum som snittet går genom
    for (const r of detectRooms(f)) {
      if (r.type === 'ute' || r.type === 'luftrum') continue;
      for (const [x0, x1] of cutIntervals(r.inner, S)) {
        // Bara om namnet får plats i rummets bredd
        if (x1 - x0 < Math.max(900, P(Math.max(r.name.length * 2.6, 7 * 2.2) * 0.62 + 3))) continue;
        const xm = (x0 + x1) / 2;
        // Rumshöjd: till innertaket mitt i rummet (snett tak räknas där)
        const pm = { x: S.at.x + S.right.x * xm, y: S.at.y + S.right.y * xm };
        const ceil = !floorAbove(house, f) && roof ? (ceilingAt(roof, f, base, pm) ?? top) : top;
        texts.push({ t: 'text', p: pt(xm, base + Math.min(1300, (ceil - base) / 2)), text: r.name, size: 2.6, bold: true, anchor: 'middle', layer: 'TEXT' });
        texts.push({ t: 'text', p: { x: xm, y: -(base + Math.min(1300, (ceil - base) / 2)) + P(4) }, text: `RH ${Math.round(ceil - base)}`, size: 2.2, anchor: 'middle', layer: 'TEXT' });
      }
    }

    // Lutande innertak (sax, nockbalk): följer taket under takytan
    if (roof && !floorAbove(house, f))
      for (const [x0, x1] of slabs) {
        const pts: Point[] = [];
        let sloped = false;
        const n = Math.max(2, Math.ceil((x1 - x0) / 150));
        for (let i = 0; i <= n; i++) {
          const x = x0 + ((x1 - x0) * i) / n;
          const p = { x: S.at.x + S.right.x * x, y: S.at.y + S.right.y * x };
          const c = ceilingAt(roof, f, base, p);
          const z = c === null ? top : Math.max(top, c);
          if (z > top + 50) sloped = true;
          pts.push(pt(x, z));
        }
        if (sloped) prims.push({ t: 'poly', pts, closed: false, stroke: '#000', width: LW.medium, layer: 'TAK' });
        else prims.push({ t: 'line', a: pt(x0, top), b: pt(x1, top), width: LW.medium, layer: 'TAK' });
      }
  });
  if (!Number.isFinite(minX)) return { prims: [], bbox: { minX: 0, minY: -1000, maxX: 1000, maxY: 0 } };

  // Tak: där snittet skär takytorna (takfall med takpaketet ovanpå, gavlar som väggar)
  if (roof) {
    const T = 300; // ungefärlig tjocklek på takpaketet
    for (const poly of roof.polys) {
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

  prims.push(...cutFills, ...texts);
  // Mark
  prims.push({ t: 'line', a: { x: minX - P(12), y: 0 }, b: { x: maxX + P(12), y: 0 }, width: LW.wall, layer: 'MARK' });
  // Höjdmarkeringar till höger
  const lx = maxX + P(14);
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
