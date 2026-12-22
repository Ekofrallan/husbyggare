// Bjälklag mellan våningar och takstolar/tak.
import { JOIST } from '../model/defaults';
import { floorAbove, floorElevations, sortedFloors } from '../model/levels';
import { buildingFootprint, detectRooms } from '../model/rooms';
import { stairGeometry, floorToFloor } from '../model/levels';
import { chimneyHolesAbove, FIRE_GAP } from '../model/chimney';
import { wallDir } from '../model/ops';
import type { Floor, House, Point } from '../model/types';
import { wingsFor, type Rect } from '../model/roof';
import { pointInPolygon, polygonArea } from '../model/geometry';
export { buildRoofLayer } from './roofLayer';
import { COLORS, r1, sv, sv2, type LayerResult, type QtyLine } from './types';
import { tallWindows } from '../model/tallwindow';

function bbox(pts: { x: number; y: number }[]) {
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  return { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) };
}

export function buildJoists(house: House): LayerResult {
  const res: LayerResult = { id: 'bjalklag', title: 'Bjälklag', summary: 'Inget bjälklag – huset har en våning', parts: [], qty: [], notes: [], steps: [] };
  const elev = floorElevations(house);
  const q = (group: string, item: string, unit: QtyLine['unit'], qty: number, note?: string) =>
    res.qty.push({ layer: 'bjalklag', group, item, unit, qty: r1(qty), note });
  const summaries: string[] = [];

  for (const floor of sortedFloors(house)) {
    const above = floorAbove(house, floor);
    if (!above) continue;
    // Bjälklaget bär våningen ovanför – det följer dess verkliga form (inte en rektangel runt huset)
    const upperFp = buildingFootprint(above);
    const upper = upperFp.outer;
    const lowerFp = buildingFootprint(floor);
    const lower = lowerFp.outer;
    const contours = upper.length ? upper : lower;
    // Hål i bjälklaget: gårdar i husets form, luftrum på våningen ovanför och trapphål
    const sign = Math.sign(polygonArea(contours[0] ?? []));
    const asHole = (p: Point[]) => (Math.sign(polygonArea(p)) === sign ? p.slice().reverse() : p);
    const voids = detectRooms(above).filter((r) => r.type === 'luftrum').map((r) => asHole(r.inner));
    // Trapphål (hela trappan; kantbalkarna nedan läggs bara där det finns bjälklag)
    const stairHoles = (floor.stairs ?? []).map((s) => asHole(stairGeometry(s, floorToFloor(floor)).outline));
    // Skorstenar som går upp genom bjälklaget: hål med brandavstånd, växlat som ett trapphål
    const chimneyHoles = chimneyHolesAbove(house, floor).map(asHole);
    stairHoles.push(...chimneyHoles);
    if (chimneyHoles.length) {
      res.notes.push({
        level: 'info',
        text: `Skorsten genom bjälklaget mellan ${floor.name} och ${above.name}: bjälkarna växlas runt skorstenen med dubbla bjälkar och minst ${FIRE_GAP / 10} cm luft till brännbart material. Genomföringen tätas med obrännbart material (följ skorstenstillverkarens anvisning).`,
      });
      q(`Bjälklag ${floor.name}/${above.name}`, 'Växling och brandskyddad genomföring för skorsten', 'st', chimneyHoles.length);
    }
    // Höga fönster som går upp genom bjälklaget: bjälklaget tas bort genom väggen (och ev. ett schakt innanför)
    const tall = tallWindows(house, floor).filter((t) => t.above);
    const strips = tall.map((t) => asHole(t.strip));
    const inStrip = (p: Point, skip?: Point[]) => strips.some((s) => s !== skip && pointInPolygon(p, s));
    const solid = [...contours, ...(upper.length ? upperFp.holes : lowerFp.holes)];
    const inSolid = (p: Point) => solid.filter((c) => pointInPolygon(p, c)).length % 2 === 1 && !voids.some((v) => pointInPolygon(p, v));
    const holes = [...(upper.length ? upperFp.holes : lowerFp.holes), ...voids, ...stairHoles];
    // Husets form med gårdar (jämn/udda-regeln), därefter dras luftrum och trapphål bort var för sig
    const clipPolys = { solid: [...contours, ...(upper.length ? upperFp.holes : lowerFp.holes)], cut: [...voids, ...stairHoles, ...strips] };
    for (const t of tall) {
      for (const w of t.warnings) res.notes.push({ level: 'warn', text: `Högt fönster på ${floor.name}: ${w}` });
      res.notes.push({
        level: 'info',
        text:
          t.cut === 'schakt' && t.depth > 0
            ? `Högt fönster på ${floor.name}: golvet på ${above.name} hålls borta ${sv2(t.depth / 1000)} m från fönstret (öppet schakt). Kanten får dubbla bjälkar och en växel, och mot schaktet behövs räcke minst 1,1 m.`
            : `Högt fönster på ${floor.name}: kantbalken bryts där fönstret går upp genom bjälklaget. Bjälkarna vid fönstret hängs i en växel med balkskor, och dubbla bjälkar på var sida för lasten till väggen bredvid fönstret. Golvkanten syns genom glaset – klä den med en mörk skiva eller ett emaljerat glas.`,
      });
    }
    if (voids.length)
      res.notes.push({
        level: 'info',
        text: `Luftrum på ${above.name}: bjälklaget avväxlas runt öppningen med dubbla bjälkar, och kanten får räcke. Låt konstruktör kontrollera bjälkarna som bär avväxlingen.`,
      });
    if (!contours.length) continue;
    const outerT = Math.max(...floor.walls.filter((w) => w.kind === 'yttervagg').map((w) => w.thickness), 300);
    // Var bjälkarna ligger: en riktning i hela huset, eller (L-, T- och U-hus) egen riktning i varje flygel
    const layout = chooseJoistLayout(floor, contours, upper.length ? upperFp.holes : lowerFp.holes, clipPolys, outerT);
    const maxSpan = layout.maxSpan;

    let dim = 220;
    let cc = 600;
    let kind = '45 × 220 C24';
    if (maxSpan > 4000 && maxSpan <= 5000) {
      dim = 300;
      kind = 'I-balk 300';
    } else if (maxSpan > 5000) {
      dim = 400;
      cc = 400;
      kind = 'I-balk 400 (eller limträ)';
      res.notes.push({ level: 'warn', text: `Bjälklaget under ${above.name} spänner ${sv2(maxSpan / 1000)} m utan stöd. Det kräver kraftiga balkar eller en bärande innervägg – låt konstruktör dimensionera.` });
    }
    // Bjälkens överkant ligger under golvskivan (22 mm) på våningen ovanför
    const zTop = (elev.get(above.id) ?? 0) - 22;
    const zc = zTop - dim / 2;
    if (dim + 22 + 45 > JOIST)
      res.notes.push({ level: 'info', text: `Med ${kind} blir bjälklaget ca ${dim + 22 + 45} mm tjockt – mer än appens standard ${JOIST} mm, så våningshöjden ökar något.` });
    let count = 0;
    let total = 0;
    const color = dim > 220 ? COLORS.limtra : COLORS.tra;
    const seamEnds: { p: Point; alongX: boolean; e: number; r: number }[] = [];
    for (const reg of layout.regions) {
      const alongX = reg.alongX;
      const side = alongX ? { x: 1, y: 0, z: 0 } : { x: 0, y: 1, z: 0 };
      for (const { r, a0: s0, a1: s1, inner } of joistLines(reg, clipPolys, cc)) {
        // Mot en flygelskarv slutar bjälken mot en balk (halva balkbredden), annars mot kantbalken
        const a0 = s0 + (inner[0] ? 57 : 45);
        const a1 = s1 - (inner[1] ? 57 : 45);
        if (a1 - a0 < 300) continue;
        const a = alongX ? { x: r, y: a0, z: zc } : { x: a0, y: r, z: zc };
        const b = alongX ? { x: r, y: a1, z: zc } : { x: a1, y: r, z: zc };
        res.parts.push({ layer: 'bjalklag', name: `Golvbjälke ${kind}`, color, shape: { t: 'beam', a, b, across: 45, thick: dim, side } });
        count++;
        total += a1 - a0;
        if (inner[0]) seamEnds.push({ p: alongX ? { x: r, y: s0 } : { x: s0, y: r }, alongX, e: s0, r });
        if (inner[1]) seamEnds.push({ p: alongX ? { x: r, y: s1 } : { x: s1, y: r }, alongX, e: s1, r });
      }
    }
    // Skarvar där bjälkarna byter riktning: vilar de på en bärande vägg, eller behövs en limträbalk?
    if (layout.regions.length > 1) {
      const onWall = seamEnds.filter((x) => supportedBy(floor, x.p)?.kind === 'innervagg');
      const loose = seamEnds.filter((x) => !supportedBy(floor, x.p));
      let beamLen = 0;
      for (const beam of seamBeams(loose, cc)) {
        const { alongX, e, r0, r1 } = beam;
        const a = alongX ? { x: r0, y: e, z: zc } : { x: e, y: r0, z: zc };
        const b = alongX ? { x: r1, y: e, z: zc } : { x: e, y: r1, z: zc };
        res.parts.push({ layer: 'bjalklag', name: `Limträbalk 115 × ${Math.max(315, dim + 45)} (bjälkarna byter riktning)`, color: COLORS.limtra, shape: { t: 'beam', a, b, across: 115, thick: dim, side: alongX ? { x: 0, y: 1, z: 0 } : { x: 1, y: 0, z: 0 } } });
        beamLen += r1 - r0;
      }
      const G = `Bjälklag ${floor.name}/${above.name}`;
      if (beamLen > 0) {
        q(G, `Limträbalk 115 × ${Math.max(315, dim + 45)} i bjälklaget (där bjälkarna byter riktning)`, 'm', (beamLen / 1000) * 1.05, 'Bjälkarna hängs i balkskor – dimensioneras av konstruktör');
        q(G, 'Balksko för golvbjälke', 'st', loose.length);
        res.notes.push({
          level: 'warn',
          text: `Bjälkarna under ${above.name} byter riktning mellan husets flyglar. Där de möts bärs de av en limträbalk (${sv2(beamLen / 1000)} m) som behöver stöd i båda ändar – en bärande vägg eller pelare på ${floor.name}. Låt konstruktör dimensionera.`,
        });
      }
      if (onWall.length)
        res.notes.push({ level: 'info', text: `Bjälkarna under ${above.name} byter riktning mellan flyglarna. Där de möts vilar de på en bärande vägg på ${floor.name} – den väggen ska stå kvar.` });
    }

    // Kantbalk runt hela bjälklaget, i liv med ytterväggens utsida
    let rim = 0;
    const stairEdges = new Set<Point[]>();
    const stripEdges = new Map<Point[], Point[]>();
    const rimPolys = [
      ...contours,
      ...holes.map((h) => {
        const r = h.slice().reverse();
        if (stairHoles.includes(h)) stairEdges.add(r);
        return r;
      }),
      ...strips.map((s) => {
        const r = s.slice().reverse();
        stripEdges.set(r, s);
        return r;
      }),
    ];
    let trim = 0;
    for (const c of rimPolys) {
      const isHole = !contours.includes(c);
      const strip = stripEdges.get(c);
      c.forEach((p, i) => {
        const nx = c[(i + 1) % c.length];
        const d = Math.hypot(nx.x - p.x, nx.y - p.y);
        if (d < 1) return;
        // Trapphål och höga fönster: kantbalk bara på de delar av kanten som ligger i bjälklaget.
        // Ytterkanten bryts där ett högt fönster eller en trappa går igenom (t.ex. där bjälklaget slutar mitt i trapphålet).
        if ((isHole && stairEdges.has(c)) || strip || (!isHole && (strips.length || stairHoles.length))) {
          const inStair = (q: Point) => stairHoles.some((h) => pointInPolygon(q, h));
          const keep = (q: Point) => (strip ? inSolid(q) && !inStrip(q, strip) : isHole ? inSolid(q) && !inStrip(q) : !inStrip(q) && !inStair(q));
          const name = strip ? 'Växel och dubbla bjälkar vid högt fönster' : 'Kantbalk';
          const n = Math.max(1, Math.ceil(d / 50));
          const pt = (f: number) => ({ x: p.x + (nx.x - p.x) * f, y: p.y + (nx.y - p.y) * f });
          const u = { x: (nx.x - p.x) / d, y: (nx.y - p.y) / d };
          const inw = { x: -u.y, y: u.x };
          const off = (q: { x: number; y: number }) => ({ x: q.x + inw.x * 22.5, y: q.y + inw.y * 22.5, z: zc });
          let s0 = -1;
          for (let k = 0; k <= n; k++) {
            const inside = k < n && keep(pt((k + 0.5) / n));
            if (inside && s0 < 0) s0 = k / n;
            if (!inside && s0 >= 0) {
              res.parts.push({ layer: 'bjalklag', name, color: strip ? COLORS.limtra : color, shape: { t: 'beam', a: off(pt(s0)), b: off(pt(k / n)), across: strip ? 90 : 45, thick: dim, side: { x: inw.x, y: inw.y, z: 0 } } });
              if (strip) trim += d * (k / n - s0);
              else rim += d * (k / n - s0);
              s0 = -1;
            }
          }
          return;
        }
        const u = { x: (nx.x - p.x) / d, y: (nx.y - p.y) / d };
        const inw = { x: -u.y, y: u.x }; // inåt för moturs polygon
        const off = (pt: { x: number; y: number }) => ({ x: pt.x + inw.x * 22.5, y: pt.y + inw.y * 22.5, z: zc });
        res.parts.push({ layer: 'bjalklag', name: 'Kantbalk', color, shape: { t: 'beam', a: off(p), b: off(nx), across: 45, thick: dim, side: { x: inw.x, y: inw.y, z: 0 } } });
        rim += d;
      });
    }
    checkOverhang(upper, lower, above.name, floor.name, res);
    const len = count ? total / count / 1000 : 0;
    const area = ((contours.reduce((s, c) => s + polygonArea(c), 0) - [...holes, ...tall.flatMap((t) => (t.void ? [t.void] : []))].reduce((s, h) => s + Math.abs(polygonArea(h)), 0)) / 1e6) * 0.92;
    if (trim > 0) {
      const G = `Bjälklag ${floor.name}/${above.name}`;
      q(G, 'Växel och dubbla bjälkar vid högt fönster (limträ 90 mm)', 'm', (trim / 1000) * 1.1, 'Där bjälklaget avbryts för fönster som går över två våningar');
      q(G, 'Balksko för golvbjälke', 'st', tall.reduce((s, t) => s + Math.ceil(t.o.width / cc) + 3, 0));
    }
    const railM = tall.reduce((s, t) => s + (t.void ? t.o.width + 2 * t.depth : 0), 0);
    if (railM > 0) q('Räcken', 'Räcke 1,1 m (stolpar, handledare, glas eller spjälor)', 'm', railM / 1000, 'Runt schaktet längs det höga fönstret');
    q(`Bjälklag ${floor.name}/${above.name}`, `Golvbjälke ${kind}, c/c ${cc}`, 'st', count, `i snitt ${sv2(len)} m, totalt ${sv(total / 1000)} m`);
    q(`Bjälklag ${floor.name}/${above.name}`, 'Kantbalk', 'm', rim / 1000);
    q(`Bjälklag ${floor.name}/${above.name}`, 'Golvspånskiva 22 mm (limmad och skruvad)', 'm²', area * 1.05);
    q(`Bjälklag ${floor.name}/${above.name}`, 'Mineralull 170 mm (ljud)', 'm²', area);
    q(`Bjälklag ${floor.name}/${above.name}`, 'Glespanel/akustikprofil + gips 13 mm i tak', 'm²', area * 1.08);
    summaries.push(`${count} bjälkar ${kind}, spännvidd ${sv2(maxSpan / 1000)} m${layout.regions.length > 1 ? `, ${layout.regions.length} riktningsdelar` : ''}`);
  }
  if (summaries.length) {
    res.summary = summaries.join(' · ');
    res.steps = [
      'Bjälklaget läggs på hammarbandet när väggarna på våningen under står.',
      'Golvbjälkar c/c 600 (eller 400) med kantbalk runt om, avväxling runt trapphålet.',
      'Golvskivor limmas och skruvas – ger ett styvt och tyst golv.',
      'Ljudisolering mellan bjälkarna och glespanel/akustikprofil + gips i taket under.',
    ];
    res.notes.push({ level: 'info', text: 'Trapphålet kräver avväxling: dubbla bjälkar runt hålet som tar lasten från de avkortade bjälkarna.' });
  }
  return res;
}

/**
 * Var en linje (x = r om alongX, annars y = r) ligger inuti polygonerna.
 * Returnerar intervall längs den andra axeln.
 */
function clipLine(polys: { solid: Point[][]; cut: Point[][] }, r: number, alongX: boolean): [number, number][] {
  let out = evenOdd(polys.solid, r, alongX);
  for (const c of polys.cut)
    for (const [c0, c1] of evenOdd([c], r, alongX))
      out = out.flatMap(([a, b]): [number, number][] => {
        if (c1 <= a || c0 >= b) return [[a, b]];
        const keep: [number, number][] = [];
        if (c0 > a) keep.push([a, c0]);
        if (c1 < b) keep.push([c1, b]);
        return keep;
      });
  return out;
}

function evenOdd(polys: Point[][], r: number, alongX: boolean): [number, number][] {
  const hits: number[] = [];
  for (const poly of polys)
    poly.forEach((p, i) => {
      const q = poly[(i + 1) % poly.length];
      const pr = alongX ? p.x : p.y;
      const qr = alongX ? q.x : q.y;
      if (pr > r === qr > r) return;
      const t = (r - pr) / (qr - pr);
      hits.push(alongX ? p.y + t * (q.y - p.y) : p.x + t * (q.x - p.x));
    });
  hits.sort((a, b) => a - b);
  const out: [number, number][] = [];
  for (let i = 0; i + 1 < hits.length; i += 2) out.push([hits[i], hits[i + 1]]);
  return out;
}

function distToPoly(p: Point, poly: Point[]) {
  let best = Infinity;
  poly.forEach((a, i) => {
    const b = poly[(i + 1) % poly.length];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const l2 = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2));
    best = Math.min(best, Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy)));
  });
  return best;
}

/** Varnar om våningen ovanför sticker ut utanför våningen under (utkragning) */
function checkOverhang(upper: Point[][], lower: Point[][], upperName: string, lowerName: string, res: LayerResult) {
  if (!upper.length || !lower.length) return;
  let max = 0;
  for (const c of upper)
    c.forEach((p, i) => {
      const q = c[(i + 1) % c.length];
      const n = Math.max(1, Math.ceil(Math.hypot(q.x - p.x, q.y - p.y) / 200));
      for (let k = 0; k <= n; k++) {
        const s = { x: p.x + ((q.x - p.x) * k) / n, y: p.y + ((q.y - p.y) * k) / n };
        if (lower.some((l) => pointInPolygon(s, l))) continue;
        max = Math.max(max, Math.min(...lower.map((l) => distToPoly(s, l))));
      }
    });
  if (max <= 50) return;
  const m = sv2(max / 1000);
  res.notes.push(
    max <= 600
      ? { level: 'warn', text: `${upperName} kragar ut upp till ${m} m utanför ${lowerName}. Det går om bjälkarna löper vinkelrätt ut över väggen under och fortsätter minst dubbelt så långt in i huset – konstruktören bestämmer. Undersidan kläs med panel.` }
      : { level: 'warn', text: `${upperName} sticker ut upp till ${m} m utanför ${lowerName}. Så stora utkragningar kräver bärande balk och pelare (eller att väggarna flyttas så att de står ovanpå varandra).` },
  );
}


/** En del av bjälklaget där alla bjälkar ligger åt samma håll. cells = rektanglar som tillsammans är delen. */
interface JoistRegion {
  /** Bjälkarna ligger i y-led (positionerna r går längs x) */
  alongX: boolean;
  cells: Rect[];
}

interface JoistLayout {
  regions: JoistRegion[];
  maxSpan: number;
  /** Längd skarv utan stöd (mm, ungefär) */
  loose: number;
}

/** Delens utsträckning längs bjälkarna på linjen r (sammanslagna intervall) */
function regionIntervals(reg: JoistRegion, r: number): [number, number][] {
  const iv = reg.cells
    .filter((c) => (reg.alongX ? c.minX <= r && r < c.maxX : c.minY <= r && r < c.maxY))
    .map((c): [number, number] => (reg.alongX ? [c.minY, c.maxY] : [c.minX, c.maxX]))
    .sort((a, b) => a[0] - b[0]);
  const out: [number, number][] = [];
  for (const [a, b] of iv) {
    const last = out.at(-1);
    if (last && a <= last[1] + 1) last[1] = Math.max(last[1], b);
    else out.push([a, b]);
  }
  return out;
}

/** Bjälklinjer i en del: läge r, ändarna a0–a1 och om ändarna slutar inne i huset (mot en annan del) */
function joistLines(reg: JoistRegion, clip: { solid: Point[][]; cut: Point[][] }, step: number, offset = 22) {
  const lo = Math.min(...reg.cells.map((c) => (reg.alongX ? c.minX : c.minY)));
  const hi = Math.max(...reg.cells.map((c) => (reg.alongX ? c.maxX : c.maxY)));
  const out: { r: number; a0: number; a1: number; inner: [boolean, boolean] }[] = [];
  for (let r = lo + offset; r <= hi; r += step) {
    const own = regionIntervals(reg, r);
    for (const [s0, s1] of clipLine(clip, r, reg.alongX))
      for (const [c0, c1] of own) {
        const a0 = Math.max(s0, c0);
        const a1 = Math.min(s1, c1);
        if (a1 - a0 < 1) continue;
        out.push({ r, a0, a1, inner: [c0 > s0 + 5, c1 < s1 - 5] });
      }
  }
  return out;
}

/** Den bärande vägg (eller yttervägg) som står under punkten, om någon */
function supportedBy(floor: Floor, p: Point) {
  return floor.walls.find((w) => {
    if (!(w.bearing || w.kind === 'yttervagg') || w.kind === 'racke' || w.kind === 'oppen') return false;
    const dx = w.b.x - w.a.x;
    const dy = w.b.y - w.a.y;
    const l2 = dx * dx + dy * dy || 1;
    const t = ((p.x - w.a.x) * dx + (p.y - w.a.y) * dy) / l2;
    if (t < -0.02 || t > 1.02) return false;
    return Math.hypot(p.x - (w.a.x + t * dx), p.y - (w.a.y + t * dy)) <= w.thickness / 2 + 120;
  });
}

/** Bjälkändar utan stöd samlas till balkar längs skarven */
function seamBeams(ends: { alongX: boolean; e: number; r: number }[], cc: number) {
  const groups = new Map<string, { alongX: boolean; e: number; rs: number[] }>();
  for (const x of ends) {
    const k = `${x.alongX}|${Math.round(x.e / 60)}`;
    const g = groups.get(k) ?? { alongX: x.alongX, e: x.e, rs: [] };
    g.rs.push(x.r);
    groups.set(k, g);
  }
  const out: { alongX: boolean; e: number; r0: number; r1: number }[] = [];
  for (const g of groups.values()) {
    const rs = [...new Set(g.rs)].sort((a, b) => a - b);
    let start = rs[0];
    for (let i = 1; i <= rs.length; i++)
      if (i === rs.length || rs[i] - rs[i - 1] > cc * 1.6) {
        out.push({ alongX: g.alongX, e: g.e, r0: start - cc / 2, r1: rs[i - 1] + cc / 2 });
        start = rs[i];
      }
  }
  return out;
}

/** Längsta fria spännvidd och skarvlängd utan stöd för en uppdelning */
function scoreLayout(floor: Floor, regions: JoistRegion[], clip: { solid: Point[][]; cut: Point[][] }, outerT: number): JoistLayout {
  let maxSpan = 0;
  let loose = 0;
  for (const reg of regions) {
    const supportWalls = floor.walls.filter((x) => x.bearing && x.kind === 'innervagg' && Math.abs(reg.alongX ? wallDir(x).x : wallDir(x).y) > 0.9);
    for (const { r, a0, a1, inner } of joistLines(reg, clip, 300)) {
      const cuts = supportWalls
        .filter((w) => {
          const lo = Math.min(reg.alongX ? w.a.x : w.a.y, reg.alongX ? w.b.x : w.b.y);
          const hi = Math.max(reg.alongX ? w.a.x : w.a.y, reg.alongX ? w.b.x : w.b.y);
          // Den yttersta bjälken ligger ovanpå ytterväggen, strax utanför den bärande väggens ände
          return r >= lo - 200 && r <= hi + 200;
        })
        .map((w) => (reg.alongX ? (w.a.y + w.b.y) / 2 : (w.a.x + w.b.x) / 2))
        .filter((c) => c > a0 && c < a1);
      const pts = [a0 + (inner[0] ? 57 : outerT), ...cuts.sort((a, b) => a - b), a1 - (inner[1] ? 57 : outerT)];
      for (let i = 0; i + 1 < pts.length; i++) maxSpan = Math.max(maxSpan, pts[i + 1] - pts[i]);
      for (const [k, e] of [[0, a0], [1, a1]] as const)
        if (inner[k] && !supportedBy(floor, reg.alongX ? { x: r, y: e } : { x: e, y: r })) loose += 300;
    }
  }
  return { regions, maxSpan, loose };
}

/**
 * Välj hur bjälkarna ska ligga. Standard: en riktning i hela huset, över den kortaste sidan.
 * Är huset L-, T- eller U-format delas det i flyglar (som taket) där varje flygel spänner över sin korta sida –
 * men bara om det ger klart kortare bjälkar. Där flyglarna överlappar provas varje fördelning, och den som
 * ger minst skarv utan bärande vägg under (och kortast spännvidd) vinner.
 */
function chooseJoistLayout(floor: Floor, contours: Point[][], holes: Point[][], clip: { solid: Point[][]; cut: Point[][] }, outerT: number): JoistLayout {
  const bb = bbox(contours.flat());
  const whole = scoreLayout(floor, [{ alongX: bb.maxX - bb.minX > bb.maxY - bb.minY, cells: [bb] }], clip, outerT);
  const { rects, simplified } = wingsFor(contours, holes);
  if (simplified || rects.length < 2) return whole;
  const dirOf = (w: Rect) => w.maxX - w.minX > w.maxY - w.minY;
  if (rects.every((w) => dirOf(w) === dirOf(rects[0]))) return whole;
  // Rutnät av celler; varje cell hör till en eller flera flyglar
  // (även husets egna hörn, så att smala remsor som flyglarna inte täcker får bjälkar från flygeln bredvid)
  const pts = contours.flat();
  const xs = [...new Set([...rects.flatMap((w) => [w.minX, w.maxX]), ...pts.map((p) => Math.round(p.x))])].sort((a, b) => a - b);
  const ys = [...new Set([...rects.flatMap((w) => [w.minY, w.maxY]), ...pts.map((p) => Math.round(p.y))])].sort((a, b) => a - b);
  const fixed: Rect[][] = rects.map(() => []);
  const shared = new Map<string, { owners: number[]; cells: Rect[] }>();
  const orphans: Rect[] = [];
  const inShape = (p: Point) => clip.solid.filter((c) => pointInPolygon(p, c)).length % 2 === 1;
  for (let i = 0; i + 1 < xs.length; i++)
    for (let j = 0; j + 1 < ys.length; j++) {
      const c = { minX: xs[i], maxX: xs[i + 1], minY: ys[j], maxY: ys[j + 1] };
      const cx = (c.minX + c.maxX) / 2;
      const cy = (c.minY + c.maxY) / 2;
      const owners = rects.map((w, k) => (cx > w.minX && cx < w.maxX && cy > w.minY && cy < w.maxY ? k : -1)).filter((k) => k >= 0);
      if (!owners.length) {
        if (inShape({ x: cx, y: cy })) orphans.push(c);
        continue;
      }
      if (owners.length === 1) fixed[owners[0]].push(c);
      else {
        const key = owners.join(',');
        const g = shared.get(key) ?? { owners, cells: [] };
        g.cells.push(c);
        shared.set(key, g);
      }
    }
  // Celler utan flygel går till flygeln de ligger an mot
  const touches = (a: Rect, b: Rect) =>
    (Math.abs(a.maxX - b.minX) < 1 || Math.abs(b.maxX - a.minX) < 1 ? Math.min(a.maxY, b.maxY) - Math.max(a.minY, b.minY) > 1 : false) ||
    (Math.abs(a.maxY - b.minY) < 1 || Math.abs(b.maxY - a.minY) < 1 ? Math.min(a.maxX, b.maxX) - Math.max(a.minX, b.minX) > 1 : false);
  for (let pass = 0; pass < 6 && orphans.length; pass++)
    for (let i = orphans.length - 1; i >= 0; i--) {
      const k = fixed.findIndex((cs) => cs.some((c) => touches(c, orphans[i])));
      if (k >= 0) fixed[k].push(...orphans.splice(i, 1));
    }
  if (orphans.length) return whole;
  const groups = [...shared.values()];
  let best: JoistLayout | null = null;
  const combos = groups.reduce((n, g) => n * g.owners.length, 1);
  for (let m = 0; m < Math.min(combos, 256); m++) {
    const cells = fixed.map((c) => c.slice());
    let rest = m;
    for (const g of groups) {
      cells[g.owners[rest % g.owners.length]].push(...g.cells);
      rest = Math.floor(rest / g.owners.length);
    }
    const regions = rects.map((w, k) => ({ alongX: dirOf(w), cells: cells[k] })).filter((r) => r.cells.length);
    const sc = scoreLayout(floor, regions, clip, outerT);
    if (!best || sc.loose < best.loose - 1 || (Math.abs(sc.loose - best.loose) <= 1 && sc.maxSpan < best.maxSpan)) best = sc;
  }
  // Byt bara riktning i delar om det ger minst en halvmeter kortare bjälkar
  return best && best.maxSpan < whole.maxSpan - 500 ? best : whole;
}
