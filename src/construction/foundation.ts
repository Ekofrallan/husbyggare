// Grund: platta på mark (vanligast i Sverige) eller källargrund om huset har källare.
import { add, dist, leftNormal, mul, normalize, pointInPolygon, polygonArea, polygonPerimeter, sub } from '../model/geometry';
import { floorElevations, floorHeight, sortedFloors } from '../model/levels';
import { buildingFootprint, detectRooms } from '../model/rooms';
import { foundationInfo, foundationPoly, foundationSize, plintPoints } from '../model/foundations';
import type { BasementSettings, House, Point } from '../model/types';
import { earthworks, SLANT, terrain } from '../model/terrain';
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
    buildBasement(res, house, contours, A, P, base, floorHeight(lowest));
  }
  if (own.length) buildOwnFoundations(res, own, base);
  addEarthworks(res, house, lowest.level < 0);
  const uncovered = carports.filter((r) => !own.some((f) => pointInPolygon(r.label, foundationPoly(f))));
  if (uncovered.length)
    res.notes.push({
      level: 'warn',
      text: `${uncovered.map((r) => r.name).join(', ')} har ingen grund. Lägg ut en med Grund-verktyget – oisolerad betongplatta eller plintar under stolparna.`,
    });
  return res;
}

/**
 * Lutande tomt: schakt uppför och fyllning nedför för den plana ytan runt huset, slänter ut mot den
 * befintliga marken, och vad det betyder för grunden.
 */
function addEarthworks(res: LayerResult, house: House, cellar: boolean) {
  const T = terrain(house);
  if (!T) return;
  const E = earthworks(T);
  const G = 'Mark och schakt';
  const q = (item: string, unit: QtyLine['unit'], qty: number, note?: string) => res.qty.push({ layer: 'grund', group: G, item, unit, qty: r1(qty), note });
  const m = (mm: number) => sv(mm / 1000);
  const reuse = Math.min(E.cut, E.fill * 1.1);
  if (E.cut > 0.5) q('Schakt av befintlig mark för den plana ytan och slänterna', 'm³', E.cut, `Upp till ${m(E.maxCut)} m djupt vid kanten uppför`);
  if (E.fill > 0.5) {
    q('Fyllning med egna schaktmassor, packas i lager', 'm³', reuse / 1.1, 'Den bortgrävda jorden används där det går');
    if (E.fill * 1.1 > reuse + 0.5) q('Inköpt fyllnadsmaterial (krossmaterial), packat i lager', 'm³', E.fill * 1.1 - reuse, `Upp till ${m(E.maxFill)} m fyllning vid kanten nedför`);
  }
  if (E.cut - reuse > 0.5) q('Bortforsling av schaktmassor (lutande tomt)', 'm³', (E.cut - reuse) * 1.2, 'Massorna sväller ca 20 % när de grävs upp');
  if (E.slopeArea > 1) q('Slänter 1:2: matjord och gräsådd', 'm²', E.slopeArea);
  res.steps.unshift(
    T.suterrang
      ? 'Marken formas för suterrängen: schakt in i backen för källaren, och marken på dalsidan planas ut i höjd med källarens golv.'
      : `Den plana ytan för huset görs i ordning: schakt uppför (upp till ${m(E.maxCut)} m) och packad fyllning nedför (upp till ${m(E.maxFill)} m), med slänter 1:2 ut mot den befintliga marken.`,
  );
  const slantM = (d: number) => sv(d / 1000);
  if (E.maxFill > 500 && !cellar)
    res.notes.push({
      level: 'warn',
      text: `På dalsidan står plattan på upp till ${m(E.maxFill)} m fyllning. Fyllningen ska vara krossmaterial som packas i lager om 30 cm, och konstruktören bedömer om grunden behöver nå ner till fast mark (t.ex. en djupare kantbalk eller plintar).`,
    });
  if (Math.max(E.slantUp, E.slantDown) > 4000)
    res.notes.push({
      level: 'info',
      text: `Slänterna blir långa (${slantM(E.slantUp)} m uppför och ${slantM(E.slantDown)} m nedför med lutning 1:${1 / SLANT}). En stödmur tar mindre plats men kostar mer.`,
    });
  if (!T.suterrang && T.k >= 0.08 && !cellar)
    res.notes.push({ level: 'info', text: `Tomten lutar ${sv(T.k * 100)} %. Ett suterränghus, med en våning in i backen, kan ge mindre schakt och fyllning än en plan yta.` });
  if (T.suterrang)
    res.notes.push({
      level: 'info',
      text: 'Suterräng: källarväggen mot dalsidan står ovan mark och byggs som en vanlig yttervägg med fönster och dörr ut. Fuktskydd, isolering och dränering behövs där marken ligger an mot väggen, alltså uppför och längs gavlarna.',
    });
  res.notes.push({ level: 'info', text: 'Marken ska luta bort från huset (ca 1:20 de första 3 metrarna), också uppför, så att vatten inte rinner mot grunden. Lägg ett avskärande dike eller dränering vid släntens fot uppför.' });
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

/** Källarens val med standardvärden */
export function basementSettings(h: House): Required<BasementSettings> {
  const b = h.basement ?? {};
  return { wall: b.wall ?? 'gjuten', insulation: b.insulation ?? 150, water: b.water ?? 'lagt', dig: b.dig ?? 'slant' };
}

/** Källarväggens betong-/blocktjocklek */
export const BASEMENT_WALL_T: Record<BasementSettings['wall'] & string, number> = { gjuten: 200, element: 200, leca: 250 };

/**
 * Källargrund i detalj: grundsula, källarväggar (gjutna, element eller lättklinker), fuktskydd, utvändig isolering,
 * dränerande skiva, dränrör med spolbrunnar, ev. pumpbrunn, källargolv och schakt (slänter eller spont).
 * Konturen är ritningens yttervägg (utsida) – betongen ligger innanför den, isoleringen utanför.
 */
function buildBasement(res: LayerResult, house: House, contours: Point[][], A: number, P: number, base: number, h: number) {
  const q = (group: string, item: string, unit: QtyLine['unit'], qty: number, note?: string) => res.qty.push({ layer: 'grund', group, item, unit, qty: r1(qty), note });
  const set = basementSettings(house);
  const T = BASEMENT_WALL_T[set.wall];
  const ins = set.insulation;
  const wallTop = base + h + 300;
  // Markens medelhöjd runt källaren (lägre än 0 på dalsidan vid lutande mark och suterräng)
  const land = terrain(house);
  const ring0 = contours.flatMap((c) => offsetPolygon(c, 1000));
  const MARK = land && ring0.length ? ring0.reduce((s, p) => s + land.at(p), 0) / ring0.length : 0;
  const sulaTop = base - 100;
  const sulaBot = base - 400;
  const depth = (MARK - sulaBot) / 1000; // m, schaktdjup till grundsulans underkant
  const wallH = (wallTop - sulaTop) / 1000;
  const belowH = (MARK - sulaTop) / 1000; // del av väggen under mark
  const out = { moist: 8, board: 20 };
  const drainOff = out.moist + ins + out.board + 250;
  const wallName = set.wall === 'gjuten' ? `Källarvägg platsgjuten betong ${T} mm` : set.wall === 'element' ? `Källarväggselement betong ${T} mm` : `Källarvägg lättklinkerblock ${T} mm`;
  const wallColor = set.wall === 'leca' ? '#a39b8b' : COLORS.betong;
  let corners = 0;
  for (const c of contours) {
    res.parts.push(
      { layer: 'grund', name: 'Makadam (kapillärbrytande) 200 mm', color: COLORS.makadam, shape: { t: 'prism', pts: offsetPolygon(c, -T), z0: base - 500, z1: base - 300 } },
      { layer: 'grund', name: 'Cellplast under källargolv 200 mm', color: COLORS.eps, shape: { t: 'prism', pts: offsetPolygon(c, -T), z0: base - 300, z1: base - 100 } },
      { layer: 'grund', name: 'Källargolv betong 100 mm', color: COLORS.betong, shape: { t: 'prism', pts: offsetPolygon(c, -T), z0: base - 100, z1: base } },
      ...edgeBeams(c, T / 2, sulaBot, sulaTop, 600, COLORS.betong, 'Grundsula betong 600 × 300'),
      ...edgeBeams(c, T / 2, sulaTop, wallTop, T, wallColor, wallName),
      ...edgeBeams(offsetPolygon(c, out.moist), out.moist / 2, sulaTop, MARK + 100, out.moist, '#2a2a2a', 'Fuktskydd (bitumenmembran)'),
      ...edgeBeams(offsetPolygon(c, out.moist + ins), ins / 2, sulaTop, MARK - 50, ins, COLORS.eps, `Isolering källarvägg XPS ${ins} mm`),
      ...edgeBeams(offsetPolygon(c, out.moist + ins + out.board), out.board / 2, sulaTop, MARK - 150, out.board, '#3a3d42', 'Dränerande skiva (gropmatta)'),
      ...edgeBeams(offsetPolygon(c, drainOff + 250), 300, sulaBot - 100, sulaTop + 150, 600, COLORS.makadam, 'Dränerande makadam runt dränröret'),
    );
    // Dränrör runt källaren i höjd med grundsulans underkant, spolbrunn i varje hörn
    const ring = offsetPolygon(c, drainOff);
    ring.forEach((p, i) => {
      const r = ring[(i + 1) % ring.length];
      const z = sulaBot + 55;
      res.parts.push({ layer: 'grund', name: 'Dränrör Ø110', color: COLORS.dran, shape: { t: 'beam', a: { x: p.x, y: p.y, z }, b: { x: r.x, y: r.y, z }, across: 110, thick: 110, side: { x: 0, y: 0, z: 1 } } });
      res.parts.push({ layer: 'grund', name: 'Spolbrunn Ø200', color: '#4a5560', shape: { t: 'pipe', a: { x: p.x, y: p.y, z: sulaBot - 100 }, b: { x: p.x, y: p.y, z: MARK + 20 }, d: 200 } });
      corners++;
    });
    // Spont: stålväggar runt schaktet
    if (set.dig === 'spont')
      res.parts.push(...edgeBeams(offsetPolygon(c, drainOff + 900), 6, sulaBot - 1500, MARK + 300, 12, COLORS.stal, 'Spont (stål)'));
    // Pumpbrunn vid högt grundvatten
    if (set.water === 'hogt' && contours[0] === c) {
      const p = ring[0];
      const d = add(p, mul(normalize(sub(p, ring[2] ?? p)), 700));
      res.parts.push({ layer: 'grund', name: 'Pumpbrunn Ø600 med dränkbar pump', color: '#2f5f8a', shape: { t: 'pipe', a: { x: d.x, y: d.y, z: sulaBot - 900 }, b: { x: d.x, y: d.y, z: MARK + 30 }, d: 600 } });
    }
  }

  // ----- Mängder -----
  const Pdrain = contours.reduce((s, c) => s + polygonPerimeter(offsetPolygon(c, drainOff)), 0) / 1000;
  const Pwall = P - (T / 1000) * 4; // väggens mittlinje ungefär
  const Aout = contours.reduce((s, c) => s + polygonArea(offsetPolygon(c, drainOff + 600)), 0) / 1e6; // schaktbotten med arbetsutrymme
  const Pout = contours.reduce((s, c) => s + polygonPerimeter(offsetPolygon(c, drainOff + 600)), 0) / 1000;
  const D = depth + 0.2;
  const excav = set.dig === 'slant' ? Aout * D + (Pout * D * D) / 2 + (4 * D * D * D) / 3 : Aout * D;
  const houseVol = (A + (P * (T + ins + 30)) / 1000) * D;
  const backfill = Math.max(0, excav - houseVol);
  const G1 = 'Mark och schakt';
  q(G1, set.dig === 'slant' ? 'Schakt för källare med slänter 1:1' : 'Schakt för källare inom spont', 'm³', excav, `Ca ${sv(D)} m djupt, 0,6 m arbetsutrymme runt väggarna`);
  if (set.dig === 'spont') q(G1, 'Spont (stålspont, hyrs, slås och dras)', 'm²', (Pout + 1.2 * 4) * (D + 1.5), 'Raka schaktväggar – när det inte finns plats för slänter');
  q(G1, 'Bortforsling av schaktmassor', 'm³', (excav - backfill * 0.7) * 1.2, 'Massorna sväller ca 20 % när de grävs upp');
  q(G1, 'Återfyllning med dränerande krossmaterial', 'm³', backfill, 'Packas i lager runt källaren');
  q(G1, 'Markduk/geotextil mot schaktväggen', 'm²', Pout * D);
  q(G1, 'Dränrör Ø110 med strumpa, i nivå med grundsulan', 'm', Pdrain + 6, 'Fall mot utlopp (dagvatten, stenkista eller pumpbrunn)');
  q(G1, 'Dränerande makadam runt dränröret', 'm³', Pdrain * 0.6 * 0.45);
  q(G1, 'Spolbrunn Ø200 för dränering', 'st', corners, 'En i varje hörn, så att dräneringen kan spolas ren');
  if (set.water === 'hogt') q(G1, 'Pumpbrunn med dränkbar pump och larm', 'st', 1, 'Dräneringen leds hit och pumpas upp till dagvatten');

  const G2 = 'Källare';
  q(G2, 'Grundsula betong 600 × 300', 'm³', Pwall * 0.6 * 0.3 * 1.05);
  if (set.wall === 'gjuten') {
    q(G2, `Betong källarväggar ${T} mm (C30/37)`, 'm³', Pwall * wallH * (T / 1000) * 1.05);
    q(G2, 'Formsättning källarväggar (båda sidor)', 'm²', Pwall * wallH * 2);
    q(G2, 'Armering (uppskattning 60 kg/m³ betong)', 'kg', (Pwall * wallH * (T / 1000) + Pwall * 0.18) * 60);
  } else if (set.wall === 'element') {
    q(G2, `Källarväggselement betong ${T} mm`, 'm²', Pwall * wallH, `ca ${Math.ceil(Pwall / 2.4)} element à 2,4 m`);
    q(G2, 'Kranhyra för montage av element (1 dag)', 'st', 1);
    q(G2, 'Fogband i elementskarvar', 'm', Math.ceil(Pwall / 2.4) * wallH);
    q(G2, 'Armering (uppskattning 60 kg/m³ betong)', 'kg', Pwall * 0.18 * 60, 'Grundsulan');
  } else {
    const blocks = (Pwall * wallH) / (0.59 * 0.19);
    q(G2, `Lättklinkerblock ${T} mm`, 'st', blocks * 1.05, 'Block 590 × 190 mm');
    q(G2, 'Murbruk (torrbruk, säck 25 kg)', 'st', Math.ceil((Pwall * wallH) / 0.9));
    q(G2, 'Murfor (armering i var annan liggfog)', 'm', (Pwall * wallH) / 0.4);
    q(G2, 'Grundputs på utsidan (före fuktskyddet)', 'm²', Pwall * belowH);
    q(G2, 'Armering (uppskattning 60 kg/m³ betong)', 'kg', Pwall * 0.18 * 60, 'Grundsulan');
  }
  q(G2, 'Fuktskydd på utsida (bitumenmembran, svetsas)', 'm²', Pwall * (belowH + 0.1) * 1.1);
  q(G2, `Isolering källarvägg XPS ${ins} mm (utvändig)`, 'm²', Pwall * belowH * 1.05, 'Fuktsäker cellplast som tål jordtryck');
  q(G2, 'Dränerande skiva (gropmatta) utanpå isoleringen', 'm²', Pwall * belowH * 1.05);
  if (set.water === 'hogt') q(G2, 'Fogband/injekteringsslang i gjutfogar (vattentät källare)', 'm', Pwall * 2);
  q(G2, 'Makadam under källargolv 200 mm (kapillärbrytande)', 'm³', A * 0.2 * 1.1);
  q(G2, 'Cellplast under källargolv 200 mm', 'm²', A * 2 * 1.05, '2 lager à 100 mm');
  q(G2, 'Betong källargolv 100 mm', 'm³', A * 0.1 * 1.05);
  q(G2, 'Armeringsnät K131 i källargolvet', 'st', Math.ceil((A * 1.15) / 11.75));
  q(G2, 'Radonduk och tätade genomföringar', 'm²', A * 1.1, 'Behövs på normal- och högradonmark');

  const wallText = set.wall === 'gjuten' ? 'platsgjutna betongväggar' : set.wall === 'element' ? 'betongelement' : 'lättklinkerblock';
  res.summary = `Källargrund, ${sv(A)} m², ${wallText}, ${ins} mm utvändig isolering, schakt ${sv(D)} m djupt`;
  res.steps = [
    'Markundersökning (geoteknik): jordart och grundvattennivå avgör hur källaren byggs.',
    set.dig === 'slant'
      ? 'Schakt med slänter (ca 1:1) och 0,6 m arbetsutrymme runt väggarna. Länshåll om vatten tränger in.'
      : 'Spont slås ner runt schaktet, sedan schaktas det inom sponten. Länshåll om vatten tränger in.',
    'Makadam och grundsula gjuts runt hela källaren.',
    set.wall === 'gjuten'
      ? 'Formar ställs, armering binds och väggarna gjuts. Formarna rivs efter några dagar.'
      : set.wall === 'element'
        ? 'Betongelementen lyfts på plats med kran och fogas.'
        : 'Lättklinkerblocken muras med murfor i fogarna och får grundputs på utsidan.',
    'Fuktskydd (bitumenmembran) svetsas på utsidan, ända upp över marknivån.',
    `Utvändig isolering (${ins} mm XPS) och dränerande skiva (gropmatta) monteras.`,
    'Dränrör läggs i makadam vid grundsulan med spolbrunnar i hörnen, och leds till utlopp' + (set.water === 'hogt' ? ' eller pumpbrunn.' : '.'),
    'Källargolv: kapillärbrytande makadam, cellplast, radonduk och betong.',
    'Återfyllning med dränerande krossmaterial i lager. Marken lutar bort från huset (1:20 de första 3 m).',
  ];
  res.notes.push(
    { level: 'warn', text: 'En källare är fuktkänslig – fuktsäkerhetsprojektering och noggrann dränering är avgörande.' },
    { level: 'info', text: 'Källarväggar dimensioneras av konstruktör för jordtryck.' },
  );
  if (set.water === 'hogt')
    res.notes.push({
      level: 'warn',
      text: 'Högt grundvatten: källaren måste vara vattentät (tät betong och fogband i gjutfogarna, eller en "vit tank") och dräneringen pumpas bort. Konstruktören kontrollerar också att källaren inte flyter upp av vattentrycket.',
    });
  if (set.wall === 'leca')
    res.notes.push({ level: 'info', text: 'Lättklinkerblock är lätta att mura själv men tål mindre jordtryck än betong – passar för grunda källare med låg fyllning.' });
  if (set.dig === 'slant')
    res.notes.push({ level: 'info', text: `Med slänter blir schaktgropen ca ${sv(D + 1)} m större än huset åt varje håll (slänt 1:1 plus arbetsutrymme) – kontrollera att det finns plats till tomtgräns och grannhus. Annars: spont.` });
  const drawn = Math.max(...(house.floors.find((f) => f.level < 0)?.walls.filter((w) => w.kind === 'yttervagg').map((w) => w.thickness) ?? [0]));
  const real = T + ins + out.moist + out.board;
  if (drawn > 0 && Math.abs(drawn - real) > 60)
    res.notes.push({ level: 'info', text: `Källarens ytterväggar är ritade ${drawn} mm tjocka, men betong, fuktskydd, isolering och dränerande skiva blir ca ${real} mm. Ändra väggtjockleken i källaren om du vill att ritningen ska stämma.` });
}
