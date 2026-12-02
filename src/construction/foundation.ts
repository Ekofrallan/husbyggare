// Grund: platta på mark (vanligast i Sverige) eller källargrund om huset har källare.
import { add, dist, leftNormal, mul, normalize, pointInPolygon, polygonArea, polygonPerimeter, sub } from '../model/geometry';
import { floorElevations, floorHeight, sortedFloors } from '../model/levels';
import { buildingFootprint, detectRooms } from '../model/rooms';
import { foundationInfo, foundationPoly, foundationSize, plintPoints } from '../model/foundations';
import type { House, Point } from '../model/types';
import { COLORS, r1, sv, type CPart, type LayerResult, type QtyLine } from './types';

/** Förskjut en moturs polygon utåt (positivt d) eller inåt (negativt d) */
export function offsetPolygon(poly: Point[], d: number): Point[] {
  const n = poly.length;
  return poly.map((p, i) => {
    const prev = poly[(i - 1 + n) % n];
    const next = poly[(i + 1) % n];
    const d1 = normalize(sub(p, prev));
    const d2 = normalize(sub(next, p));
    // Utåt = höger om färdriktningen för en moturs polygon (y uppåt-konvention i formlerna)
    const n1 = mul(leftNormal(d1), -1);
    const n2 = mul(leftNormal(d2), -1);
    const bis = normalize(add(n1, n2));
    const cos = bis.x * n1.x + bis.y * n1.y;
    return add(p, mul(bis, d / Math.max(0.3, cos)));
  });
}

function edgeBeams(poly: Point[], inset: number, z0: number, z1: number, width: number, color: string, name: string): CPart[] {
  const inner = offsetPolygon(poly, -inset);
  return inner.map((p, i) => {
    const q = inner[(i + 1) % inner.length];
    const u = normalize(sub(q, p));
    const n = leftNormal(u);
    return {
      layer: 'grund' as const,
      name,
      color,
      shape: { t: 'beam' as const, a: { x: p.x, y: p.y, z: (z0 + z1) / 2 }, b: { x: q.x, y: q.y, z: (z0 + z1) / 2 }, across: width, thick: z1 - z0, side: { x: n.x, y: n.y, z: 0 } },
    };
  });
}

export function buildFoundation(house: House): LayerResult {
  const fl = sortedFloors(house);
  const lowest = fl[0];
  const base = floorElevations(house).get(lowest.id) ?? 0;
  const fp = buildingFootprint(lowest);
  const contours = fp.outer;
  // Carportar ingår inte i husets isolerade platta – de får en egen grund (Grund-verktyget)
  const carports = detectRooms(lowest).filter((r) => r.type === 'carport');
  const holes = [...fp.holes, ...carports.map((r) => r.inner)];
  const holesIn = (c: Point[]) => holes.filter((h) => h.every((p) => pointInPolygon(p, c)));
  const res: LayerResult = { id: 'grund', title: 'Grund', summary: 'Rita ytterväggar för att få en grund', parts: [], qty: [], notes: [], steps: [] };
  const own = lowest.foundations ?? [];
  if (!contours.length) {
    if (own.length) buildOwnFoundations(res, own, base);
    return res;
  }

  const A = (contours.reduce((s, c) => s + polygonArea(c), 0) - holes.reduce((s, h) => s + Math.abs(polygonArea(h)), 0)) / 1e6; // m²
  const P = [...contours, ...holes].reduce((s, c) => s + polygonPerimeter(c), 0) / 1000; // m
  const q = (group: string, item: string, unit: QtyLine['unit'], qty: number, note?: string) =>
    res.qty.push({ layer: 'grund', group, item, unit, qty: r1(qty), note });

  const bearing = lowest.walls.filter((w) => w.kind === 'innervagg' && w.bearing);
  const bearingLen = bearing.reduce((s, w) => s + dist(w.a, w.b), 0) / 1000;

  if (lowest.level >= 0) {
    // ---------- Platta på mark ----------
    const slab = 100;
    const eps = 300;
    const mak = 150;
    for (const c of contours) {
      const out1 = offsetPolygon(c, 100);
      const out5 = offsetPolygon(c, 500);
      res.parts.push(
        { layer: 'grund', name: 'Dränerande makadam 150 mm', color: COLORS.makadam, shape: { t: 'prism', pts: offsetPolygon(c, 300), z0: base - slab - eps - mak, z1: base - slab - eps, holes: holesIn(c).map((h) => offsetPolygon(h, -300)) } },
        { layer: 'grund', name: 'Cellplast (EPS) 300 mm', color: COLORS.eps, shape: { t: 'prism', pts: c, z0: base - slab - eps, z1: base - slab, holes: holesIn(c) } },
        { layer: 'grund', name: 'Betongplatta 100 mm', color: COLORS.betong, shape: { t: 'prism', pts: c, z0: base - slab, z1: base, holes: holesIn(c) } },
        ...edgeBeams(c, 150, base - 300, base - slab, 300, COLORS.betong, 'Förstärkt kantbalk (betong)'),
        ...edgeBeams(out1, 50, base - slab - eps, base, 100, COLORS.kantelement, 'Kantelement (L-element av cellplast)'),
      );
      // Innergård: kantbalk och kantelement även runt gården
      for (const h of holesIn(c)) {
        res.parts.push(
          ...edgeBeams(h, -150, base - 300, base - slab, 300, COLORS.betong, 'Förstärkt kantbalk (betong)'),
          ...edgeBeams(h, 50, base - slab - eps, base, 100, COLORS.kantelement, 'Kantelement (L-element av cellplast)'),
        );
      }
      // Dränrör runt huset
      out5.forEach((p, i) => {
        const r = out5[(i + 1) % out5.length];
        res.parts.push({
          layer: 'grund',
          name: 'Dränrör Ø110',
          color: COLORS.dran,
          shape: { t: 'beam', a: { x: p.x, y: p.y, z: base - slab - eps - mak + 55 }, b: { x: r.x, y: r.y, z: base - slab - eps - mak + 55 }, across: 110, thick: 110, side: { x: 0, y: 0, z: 1 } },
        });
      });
    }
    // Förstärkning under bärande innerväggar
    for (const w of bearing) {
      const u = normalize(sub(w.b, w.a));
      const n = leftNormal(u);
      res.parts.push({
        layer: 'grund',
        name: 'Förstärkning under bärande vägg',
        color: COLORS.betong,
        shape: { t: 'beam', a: { x: w.a.x, y: w.a.y, z: base - 200 }, b: { x: w.b.x, y: w.b.y, z: base - 200 }, across: 400, thick: 200, side: { x: n.x, y: n.y, z: 0 } },
      });
    }

    const concrete = (A * 0.1 + P * 0.3 * 0.2 + bearingLen * 0.4 * 0.1) * 1.05;
    q('Mark', 'Schakt och avtorvning (ca 0,6 m djupt)', 'm³', (A + P * 1 + 4) * 0.6, 'Ytan utökad 1 m runt huset');
    q('Mark', 'Markduk/geotextil', 'm²', A + P * 1 + 4);
    q('Mark', 'Dränerande makadam 16–32, 150 mm', 'm³', (A + P * 0.3) * 0.15 * 1.1, 'Packas i lager');
    q('Mark', 'Dränrör Ø110 med strumpa', 'm', P + 8 * 0.5 + 5, 'Inkl. anslutning till dagvatten/stenkista');
    q('Mark', 'Dränerande fyllning runt dränrör', 'm³', P * 0.3);
    q('Grund', 'Kantelement (L-element cellplast)', 'm', P * 1.05);
    q('Grund', 'Cellplast EPS S100, 100 mm skivor (3 lager)', 'm²', A * 3 * 1.05, `${sv(A * 0.3)} m³`);
    q('Grund', 'Betong C25/30', 'm³', concrete, 'Inkl. kantbalk och 5 % spill');
    q('Grund', 'Armeringsnät K131 (Ø5 s150), 2,35 × 5 m', 'st', Math.ceil((A * 1.15) / 11.75), 'Inkl. omlott');
    q('Grund', 'Kantarmering Ø12 B500B (3+3 st)', 'm', P * 6 * 1.1, `ca ${sv(P * 6 * 1.1 * 0.888)} kg`);
    q('Grund', 'Distanser/stolar för armering', 'st', Math.ceil(A * 4));
    if (bearingLen > 0) q('Grund', 'Extra armering under bärande innerväggar', 'm', bearingLen * 4);

    res.summary = `Platta på mark, ${sv(A)} m², ca ${sv(concrete)} m³ betong`;
    res.steps = [
      'Markundersökning (geoteknik) och radonmätning av tomten.',
      'Utsättning: huset mäts ut och markeras med profiler och snören.',
      'Avtorvning och schakt ner till fast mark; matjorden läggs åt sidan för senare.',
      'Markduk läggs ut, sedan dränerande makadam som packas i lager.',
      'Kantelement ställs upp runt plattan och cellplast läggs i tre lager med förskjutna skarvar.',
      'Avloppsrör, tomrör för el/vatten och ev. golvvärmeslingor läggs innan armering (se VA/el).',
      'Armeringsnät läggs på distanser, kantarmering binds in i kantbalken.',
      'Gjutning, avjämning och glättning. Plattan vattnas och täcks – härdar ca 4 veckor innan full last.',
      'Dränrör läggs runt huset med fall mot utlopp, återfyllning med dränerande material.',
      'Marken utanför ska luta bort från huset (ca 1:20 de första 3 metrarna).',
    ];
    res.notes.push(
      { level: 'info', text: 'Plattan dimensioneras av konstruktör utifrån markförhållanden, laster och tjäldjup.' },
      { level: 'info', text: 'Radon: vid normal- eller högradonmark behövs radonskydd (t.ex. radonduk och tätade genomföringar).' },
      { level: 'info', text: 'Markisolering utanför hörnen minskar tjälrisken – särskilt i norra Sverige.' },
    );
    if (bearing.length === 0 && lowest.walls.some((w) => w.kind === 'innervagg'))
      res.notes.push({ level: 'info', text: 'Inga innerväggar är markerade som bärande. Kontrollera med konstruktör om bjälklag/tak behöver stöd.' });
  } else {
    // ---------- Källargrund ----------
    const h = floorHeight(lowest);
    const wallZ0 = base;
    for (const c of contours) {
      res.parts.push(
        { layer: 'grund', name: 'Makadam', color: COLORS.makadam, shape: { t: 'prism', pts: offsetPolygon(c, 400), z0: base - 500, z1: base - 300 } },
        { layer: 'grund', name: 'Cellplast under källargolv 200 mm', color: COLORS.eps, shape: { t: 'prism', pts: c, z0: base - 300, z1: base - 100 } },
        { layer: 'grund', name: 'Källargolv betong 100 mm', color: COLORS.betong, shape: { t: 'prism', pts: c, z0: base - 100, z1: base } },
        ...edgeBeams(offsetPolygon(c, 150), 250, base - 500, base - 100, 600, COLORS.betong, 'Grundsula (betong)'),
        ...edgeBeams(c, 100, wallZ0, base + h + 300, 200, COLORS.betong, 'Källarvägg betong 200 mm'),
        ...edgeBeams(offsetPolygon(c, 100), 50, wallZ0 - 100, -300, 100, COLORS.kantelement, 'Utvändig isolering/dränerande skiva'),
      );
    }
    const wallH = (h + 300) / 1000;
    q('Mark', 'Schakt för källare', 'm³', (A + P * 1.5 + 9) * (Math.abs(base) / 1000 + 0.6), 'Släntlutning tillkommer');
    q('Mark', 'Dränrör Ø110 vid grundsulan', 'm', P + 6);
    q('Mark', 'Dränerande återfyllning (makadam)', 'm³', P * 1 * Math.abs(base) / 1000);
    q('Grund', 'Betong grundsula 600 × 400', 'm³', P * 0.6 * 0.4 * 1.05);
    q('Grund', 'Betong källarväggar 200 mm', 'm³', P * wallH * 0.2 * 1.05);
    q('Grund', 'Betong källargolv 100 mm', 'm³', A * 0.1 * 1.05);
    q('Grund', 'Cellplast under golv 200 mm', 'm²', A * 2);
    q('Grund', 'Utvändig isolering/dränerande skiva', 'm²', P * wallH);
    q('Grund', 'Fuktskydd på utsida (bitumen/membran)', 'm²', P * wallH);
    q('Grund', 'Armering (uppskattning 60 kg/m³ betong)', 'kg', (P * 0.6 * 0.4 + P * wallH * 0.2 + A * 0.1) * 60);
    res.summary = `Källargrund, ${sv(A)} m², väggar ${sv(wallH)} m höga`;
    res.steps = [
      'Markundersökning (geoteknik) – grundvattennivån är avgörande för en källare.',
      'Schakt med slänter eller spont, länshållning om grundvatten tränger in.',
      'Makadam och grundsula gjuts runt hela källaren.',
      'Källarväggar gjuts (eller muras) och får fuktskydd på utsidan.',
      'Utvändig isolering och dränerande skiva, dränrör vid grundsulan.',
      'Källargolv: makadam, cellplast och betong.',
      'Återfyllning med dränerande material, marken lutar bort från huset.',
    ];
    res.notes.push(
      { level: 'warn', text: 'En källare är fuktkänslig – fuktsäkerhetsprojektering och noggrann dränering är avgörande.' },
      { level: 'info', text: 'Vid högt grundvatten kan pumpbrunn eller tätare konstruktion behövas.' },
      { level: 'info', text: 'Källarväggar dimensioneras av konstruktör för jordtryck.' },
    );
  }
  if (own.length) buildOwnFoundations(res, own, base);
  const uncovered = carports.filter((r) => !own.some((f) => pointInPolygon(r.label, foundationPoly(f))));
  if (uncovered.length)
    res.notes.push({
      level: 'warn',
      text: `${uncovered.map((r) => r.name).join(', ')} har ingen grund. Lägg ut en med Grund-verktyget – oisolerad betongplatta eller plintar under stolparna.`,
    });
  return res;
}

/** Grunder som användaren lagt ut själv */
function buildOwnFoundations(res: LayerResult, own: NonNullable<House['floors'][number]['foundations']>, base: number) {
  const q = (item: string, unit: QtyLine['unit'], qty: number, note?: string) =>
    res.qty.push({ layer: 'grund', group: 'Egen grund', item, unit, qty: r1(qty), note });
  let insA = 0;
  let insP = 0;
  let coldA = 0;
  let coldP = 0;
  let plints = 0;
  for (const f of own) {
    const c = foundationPoly(f);
    const { w, d } = foundationSize(f);
    const A = (w * d) / 1e6;
    const P = (2 * (w + d)) / 1000;
    if (f.kind === 'platta') {
      insA += A;
      insP += P;
      res.parts.push(
        { layer: 'grund', name: 'Dränerande makadam 150 mm', color: COLORS.makadam, shape: { t: 'prism', pts: offsetPolygon(c, 300), z0: base - 550, z1: base - 400 } },
        { layer: 'grund', name: 'Cellplast (EPS) 300 mm', color: COLORS.eps, shape: { t: 'prism', pts: c, z0: base - 400, z1: base - 100 } },
        { layer: 'grund', name: 'Betongplatta 100 mm', color: COLORS.betong, shape: { t: 'prism', pts: c, z0: base - 100, z1: base } },
        ...edgeBeams(c, 150, base - 300, base - 100, 300, COLORS.betong, 'Förstärkt kantbalk (betong)'),
      );
    } else if (f.kind === 'kallplatta') {
      coldA += A;
      coldP += P;
      // Oisolerad platta ligger lite lägre än husets golv
      res.parts.push(
        { layer: 'grund', name: 'Makadam 200 mm', color: COLORS.makadam, shape: { t: 'prism', pts: offsetPolygon(c, 200), z0: base - 400, z1: base - 200 } },
        { layer: 'grund', name: 'Betongplatta 100 mm (oisolerad)', color: COLORS.betong, shape: { t: 'prism', pts: c, z0: base - 200, z1: base - 100 } },
        ...edgeBeams(c, 125, base - 450, base - 200, 250, COLORS.betong, 'Kantförstärkning (betong)'),
      );
    } else {
      for (const p of plintPoints(f)) {
        plints++;
        res.parts.push({
          layer: 'grund',
          name: 'Betongplint Ø300',
          color: COLORS.betong,
          shape: { t: 'prism', pts: [{ x: p.x - 150, y: p.y - 150 }, { x: p.x + 150, y: p.y - 150 }, { x: p.x + 150, y: p.y + 150 }, { x: p.x - 150, y: p.y + 150 }], z0: base - 1000, z1: base - 100 },
        });
      }
    }
  }
  if (insA > 0) {
    q('Isolerad platta: cellplast EPS S100, 300 mm', 'm²', insA * 3 * 1.05, '3 lager à 100 mm');
    q('Isolerad platta: betong C25/30', 'm³', (insA * 0.1 + insP * 0.3 * 0.2) * 1.05);
    q('Isolerad platta: armeringsnät K131', 'st', Math.ceil((insA * 1.15) / 11.75));
    q('Isolerad platta: kantelement', 'm', insP * 1.05);
  }
  if (coldA > 0) {
    q('Oisolerad platta: makadam 200 mm', 'm³', coldA * 0.2 * 1.1);
    q('Oisolerad platta: betong C25/30, 100 mm', 'm³', (coldA * 0.1 + coldP * 0.25 * 0.25) * 1.05);
    q('Oisolerad platta: armeringsnät K131', 'st', Math.ceil((coldA * 1.15) / 11.75));
    res.notes.push({ level: 'info', text: 'Oisolerad platta (carport/förråd): ge den fall ut mot öppningen och isolera kanten mot huset så att tjälen inte lyfter husets platta.' });
  }
  if (plints > 0) {
    q('Betongplint Ø300 (frostfritt djup)', 'st', plints, 'Med stolpsko/stolpfäste');
    res.notes.push({ level: 'info', text: 'Plintar grundläggs frostfritt (ca 1–1,6 m beroende på ort) eller på isolerad platta – låt konstruktör bestämma.' });
  }
  const sum = own.map((f) => foundationInfo(f.kind).label.toLowerCase()).filter((v, i, a) => a.indexOf(v) === i).join(', ');
  res.summary = res.summary.startsWith('Rita') ? `Egen grund: ${sum}` : `${res.summary} · egen grund: ${sum}`;
}
