// Bjälklag mellan våningar och takstolar/tak.
import { JOIST } from '../model/defaults';
import { floorAbove, floorElevations, sortedFloors } from '../model/levels';
import { buildingFootprint, detectRooms } from '../model/rooms';
import { stairGeometry, floorToFloor } from '../model/levels';
import { wallDir } from '../model/ops';
import type { House, Point } from '../model/types';
import { clipToConvex, isConvex, pointInPolygon, polygonArea } from '../model/geometry';
export { buildRoofLayer } from './roofLayer';
import { COLORS, r1, sv, sv2, type LayerResult, type QtyLine } from './types';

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
    // Trapphål: bara den del av trappan som ligger under bjälklaget (en L-trappa kan börja i ett luftrum)
    const stairHoles = (floor.stairs ?? []).flatMap((s) => {
      const o = stairGeometry(s, floorToFloor(floor)).outline;
      if (o.every((p) => contours.some((c) => pointInPolygon(p, c) || distToPoly(p, c) < 5))) return [asHole(o)];
      if (!contours.every(isConvex)) return [asHole(o)];
      return contours.map((c) => clipToConvex(o, c)).filter((p) => p.length).map(asHole);
    });
    const holes = [...(upper.length ? upperFp.holes : lowerFp.holes), ...voids, ...stairHoles];
    // Husets form med gårdar (jämn/udda-regeln), därefter dras luftrum och trapphål bort var för sig
    const clipPolys = { solid: [...contours, ...(upper.length ? upperFp.holes : lowerFp.holes)], cut: [...voids, ...stairHoles] };
    if (voids.length)
      res.notes.push({
        level: 'info',
        text: `Luftrum på ${above.name}: bjälklaget avväxlas runt öppningen med dubbla bjälkar, och kanten får räcke. Låt konstruktör kontrollera bjälkarna som bär avväxlingen.`,
      });
    if (!contours.length) continue;
    const bb = bbox(contours.flat());
    const outerT = Math.max(...floor.walls.filter((w) => w.kind === 'yttervagg').map((w) => w.thickness), 300);
    // Bjälkarna spänner över den kortaste riktningen
    const alongX = bb.maxX - bb.minX > bb.maxY - bb.minY; // bjälkarna ligger i y-led om huset är långt i x
    const runLo = alongX ? bb.minX : bb.minY;
    const runHi = alongX ? bb.maxX : bb.maxY;
    // Stöd: bärande innerväggar som går vinkelrätt mot bjälkarna (ytterväggarna är bjälkarnas ändar)
    const supportWalls = floor.walls.filter((x) => x.bearing && x.kind === 'innervagg' && Math.abs(alongX ? wallDir(x).x : wallDir(x).y) > 0.9);
    // Längsta fria spännvidd: varje bjälke klipps mot husets form och delas vid stöd som den korsar
    let maxSpan = 0;
    for (let r = runLo + 22; r <= runHi; r += 300) {
      for (const [s0, s1] of clipLine(clipPolys, r, alongX)) {
        const cuts = supportWalls
          .filter((w) => {
            const lo = Math.min(alongX ? w.a.x : w.a.y, alongX ? w.b.x : w.b.y);
            const hi = Math.max(alongX ? w.a.x : w.a.y, alongX ? w.b.x : w.b.y);
            return r >= lo && r <= hi;
          })
          .map((w) => (alongX ? (w.a.y + w.b.y) / 2 : (w.a.x + w.b.x) / 2))
          .filter((c) => c > s0 && c < s1);
        const pts = [s0 + outerT, ...cuts.sort((a, b) => a - b), s1 - outerT];
        for (let i = 0; i + 1 < pts.length; i++) maxSpan = Math.max(maxSpan, pts[i + 1] - pts[i]);
      }
    }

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
    const side = alongX ? { x: 1, y: 0, z: 0 } : { x: 0, y: 1, z: 0 };
    const color = dim > 220 ? COLORS.limtra : COLORS.tra;
    for (let r = runLo + 22; r <= runHi; r += cc) {
      // Klipp bjälken mot husets form (fungerar även för L- och U-formade hus)
      for (const [s0, s1] of clipLine(clipPolys, r, alongX)) {
        const a0 = s0 + 45;
        const a1 = s1 - 45;
        if (a1 - a0 < 300) continue;
        const a = alongX ? { x: r, y: a0, z: zc } : { x: a0, y: r, z: zc };
        const b = alongX ? { x: r, y: a1, z: zc } : { x: a1, y: r, z: zc };
        res.parts.push({ layer: 'bjalklag', name: `Golvbjälke ${kind}`, color, shape: { t: 'beam', a, b, across: 45, thick: dim, side } });
        count++;
        total += a1 - a0;
      }
    }
    // Kantbalk runt hela bjälklaget, i liv med ytterväggens utsida
    let rim = 0;
    for (const c of [...contours, ...holes.map((h) => h.slice().reverse())]) {
      const isHole = !contours.includes(c);
      c.forEach((p, i) => {
        const nx = c[(i + 1) % c.length];
        const d = Math.hypot(nx.x - p.x, nx.y - p.y);
        if (d < 1) return;
        // En hålkant som ligger på bjälklagets ytterkant har redan en kantbalk
        if (isHole && contours.some((k) => distToPoly({ x: (p.x + nx.x) / 2, y: (p.y + nx.y) / 2 }, k) < 5)) return;
        const u = { x: (nx.x - p.x) / d, y: (nx.y - p.y) / d };
        const inw = { x: -u.y, y: u.x }; // inåt för moturs polygon
        const off = (pt: { x: number; y: number }) => ({ x: pt.x + inw.x * 22.5, y: pt.y + inw.y * 22.5, z: zc });
        res.parts.push({ layer: 'bjalklag', name: 'Kantbalk', color, shape: { t: 'beam', a: off(p), b: off(nx), across: 45, thick: dim, side: { x: inw.x, y: inw.y, z: 0 } } });
        rim += d;
      });
    }
    checkOverhang(upper, lower, above.name, floor.name, res);
    const len = count ? total / count / 1000 : 0;
    const area = ((contours.reduce((s, c) => s + polygonArea(c), 0) - holes.reduce((s, h) => s + Math.abs(polygonArea(h)), 0)) / 1e6) * 0.92;
    q(`Bjälklag ${floor.name}/${above.name}`, `Golvbjälke ${kind}, c/c ${cc}`, 'st', count, `i snitt ${sv2(len)} m, totalt ${sv(total / 1000)} m`);
    q(`Bjälklag ${floor.name}/${above.name}`, 'Kantbalk', 'm', rim / 1000);
    q(`Bjälklag ${floor.name}/${above.name}`, 'Golvspånskiva 22 mm (limmad och skruvad)', 'm²', area * 1.05);
    q(`Bjälklag ${floor.name}/${above.name}`, 'Mineralull 170 mm (ljud)', 'm²', area);
    q(`Bjälklag ${floor.name}/${above.name}`, 'Glespanel/akustikprofil + gips 13 mm i tak', 'm²', area * 1.08);
    summaries.push(`${count} bjälkar ${kind}, spännvidd ${sv2(maxSpan / 1000)} m`);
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

