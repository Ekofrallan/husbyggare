import { openSidePosts, solidSpans, STAIR_PASS_PREFIX } from '../model/stairpass';
// Stomme: regelväggar med syll, hammarband, reglar c/c 600 och avväxlingar kring öppningar.
// Plus väggarnas skikt (panel, vindskydd, isolering, ångspärr, gips) som mängder.
import { add, dist, leftNormal, mul } from '../model/geometry';
import { floorAbove, floorBelow, floorElevations, sortedFloors, stairBuild } from '../model/levels';
import { floatFix, floatInfo } from '../model/floatstair';
import { wallDir, wallLength } from '../model/ops';
import { wallShift } from '../model/wallshift';
import type { Floor, House, Opening, Point, Stair, Wall } from '../model/types';
import { isConcrete } from '../model/types';
import { COLORS, r1, sv, type CPart, type LayerResult, type QtyLine } from './types';

const CC = 600;
const T = 45; // regelbredd

/** Regeldimension (djup) för en vägg */
export function studDepth(w: Wall) {
  if (w.kind === 'yttervagg') return w.thickness >= 280 ? 195 : 145;
  if (w.kind === 'kallvagg') return 95;
  return w.bearing ? 95 : 70;
}

export function buildFraming(house: House): LayerResult {
  const res: LayerResult = { id: 'stomme', title: 'Stomme (väggar)', summary: '', parts: [], qty: [], notes: [], steps: [] };
  const elev = floorElevations(house);
  const lengths = new Map<number, number>(); // regeldjup → total längd mm
  const addLen = (d: number, mm: number) => lengths.set(d, (lengths.get(d) ?? 0) + mm);
  let outerArea = 0;
  let innerArea = 0;
  let lintels = 0;
  let glulam = 0;
  let studs = 0;
  let railLen = 0;
  let openPosts = 0;
  let openLen = 0;
  let coldArea = 0;
  let concreteVol = 0; // m³
  let concreteArea = 0; // m² (en sida)
  let concreteLen = 0; // m
  // Svävande trappor: förstärkning i väggen
  const fl = { studs: 0, ply: 0, steel: 0, consoles: 0, anchors: 0, massive: 0 };

  for (const floor of sortedFloors(house)) {
    const base = elev.get(floor.id) ?? 0;
    for (const w of floor.walls) {
      // Glapp (t.ex. där en trappa kommer upp genom räcket eller den öppna sidan)
      const gaps = floor.openings
        .filter((o) => o.wallId === w.id)
        .map((o) => [o.offset - o.width / 2, o.offset + o.width / 2] as [number, number])
        .sort((a, b) => a[0] - b[0]);
      if (w.kind === 'racke') {
        railLen += solidSpans(wallLength(w), gaps).reduce((s, [a, b]) => s + b - a, 0);
        continue;
      }
      if (w.kind === 'oppen') {
        // Stolpar med bärlina i stället för regelvägg
        const L = wallLength(w);
        const posts = openSidePosts(L, gaps);
        openPosts += posts.length;
        openLen += L;
        const u = wallDir(w);
        const nn = leftNormal(u);
        for (const s of posts) {
          const p = add(w.a, mul(u, s));
          res.parts.push({ layer: 'stomme', name: 'Stolpe limträ 115 × 115', color: COLORS.limtra, shape: { t: 'beam', a: { x: p.x, y: p.y, z: base }, b: { x: p.x, y: p.y, z: base + w.height - 225 }, across: 115, thick: 115, side: { x: nn.x, y: nn.y, z: 0 } } });
        }
        res.parts.push({ layer: 'stomme', name: 'Bärlina limträ 90 × 225', color: COLORS.limtra, shape: { t: 'beam', a: { x: w.a.x, y: w.a.y, z: base + w.height - 112 }, b: { x: w.b.x, y: w.b.y, z: base + w.height - 112 }, across: 90, thick: 225, side: { x: nn.x, y: nn.y, z: 0 } } });
        continue;
      }
      // Källarens ytterväggar är betong eller lättklinker – de byggs och räknas i grunden
      if (w.kind === 'yttervagg' && base < -100) continue;
      for (const t of pocketChecks(floor, w)) res.notes.push({ level: 'warn', text: t });
      if (isConcrete(w)) {
        // Betongvägg: ett gjutet block, med hål för dörrar och fönster
        const c = concreteParts(floor, w, base);
        res.parts.push(...c.parts);
        concreteVol += c.volume;
        concreteArea += c.area;
        concreteLen += wallLength(w) / 1000;
        continue;
      }
      const r = wallParts(floor, w, base);
      res.parts.push(...r.parts);
      for (const [d, mm] of r.lengths) addLen(d, mm);
      lintels += r.lintels;
      glulam += r.glulam;
      studs += r.studs;
      if (w.kind === 'yttervagg') outerArea += r.netArea;
      else if (w.kind === 'kallvagg') coldArea += r.netArea;
      else innerArea += r.netArea;
    }
    checkStacking(house, floor, res);
    if (floorAbove(house, floor))
      for (const st of floor.stairs ?? []) if (stairBuild(st) === 'svavande') floatStair(floor, st, base, res, fl);
  }

  const q = (group: string, item: string, unit: QtyLine['unit'], qty: number, note?: string) =>
    res.qty.push({ layer: 'stomme', group, item, unit, qty: r1(qty), note });
  for (const [d, mm] of [...lengths.entries()].sort((a, b) => b[0] - a[0]))
    q('Regelvirke (C24)', `Regel 45 × ${d}`, 'm', (mm / 1000) * 1.1, `ca ${Math.ceil((mm / 1000) * 1.1 / 5.4)} st à 5,4 m`);
  if (lintels) q('Regelvirke (C24)', 'Avväxlingsbalk 2 × 45 × 220 (över öppningar)', 'st', lintels);
  if (glulam) q('Regelvirke (C24)', 'Limträbalk 90 × 270 (breda öppningar i bärande vägg)', 'st', glulam, 'Dimensioneras av konstruktör');
  if (railLen > 0) {
    q('Räcken', 'Räcke 1,1 m (stolpar, handledare, glas eller spjälor)', 'm', railLen / 1000, 'Stolparna skruvas i bjälklagets kantbalk/avväxling');
    res.notes.push({
      level: 'info',
      text: 'Räcken mot luftrum eller trapphål: minst 1,1 m höga och utan öppningar större än 10 cm eller sådant som barn kan klättra på (BBR 8:23). Stolparna fästs i bjälklagets kant, som måste vara förstärkt där.',
    });
  }
  q('Regelvirke (C24)', 'Syllisolering (cellplastremsa)', 'm', house.floors.filter((f) => f.level >= 0).reduce((s, f) => s + f.walls.filter((w) => w.kind === 'yttervagg').reduce((a, w) => a + wallLength(w), 0), 0) / 1000);

  const A = outerArea / 1e6;
  const I = innerArea / 1e6;
  if (A > 0) {
    q('Yttervägg (utifrån och in)', 'Ytterpanel 22 × 145, stående', 'm²', A * 1.1);
    q('Yttervägg (utifrån och in)', 'Spikläkt 28 × 70 (luftspalt)', 'm', (A / 0.6) * 1.1);
    q('Yttervägg (utifrån och in)', 'Vindskydd (vindskyddsskiva 9 mm)', 'm²', A * 1.05);
    q('Yttervägg (utifrån och in)', 'Mineralull 195 mm mellan reglar', 'm²', A * 0.92);
    q('Yttervägg (utifrån och in)', 'Ångspärr PE-folie 0,2 mm', 'm²', A * 1.15, 'Omlott 200 mm, tejpade skarvar');
    q('Yttervägg (utifrån och in)', 'Installationsskikt regel 45 × 45', 'm', (A / 0.6) * 1.1);
    q('Yttervägg (utifrån och in)', 'Mineralull 45 mm i installationsskikt', 'm²', A * 0.92);
    q('Yttervägg (utifrån och in)', 'Gipsskiva 13 mm (insida)', 'm²', A * 1.08);
  }
  if (coldArea > 0) {
    const C = coldArea / 1e6;
    q('Oisolerad vägg (carport/förråd)', 'Ytterpanel 22 × 145, stående', 'm²', C * 1.1);
    q('Oisolerad vägg (carport/förråd)', 'Spikläkt 28 × 70', 'm', (C / 0.6) * 1.1);
    q('Oisolerad vägg (carport/förråd)', 'Vindskydd (väv) – frivilligt', 'm²', C * 1.05, 'Ingen isolering, ångspärr eller gips');
  }
  if (openPosts > 0) {
    q('Öppna sidor (carport)', 'Stolpe limträ 115 × 115', 'st', openPosts, 'På plint eller kantbalk, med stolpsko');
    q('Öppna sidor (carport)', 'Bärlina limträ 90 × 225 (115 × 360 över 4 m fritt spann)', 'm', (openLen / 1000) * 1.05, 'Dimensioneras efter takets spännvidd och snölast');
  }
  if (I > 0) {
    q('Innerväggar', 'Gipsskiva 13 mm (båda sidor)', 'm²', I * 2 * 1.08);
    q('Innerväggar', 'Mineralull 70 mm (ljudisolering)', 'm²', I * 0.92);
  }
  if (fl.anchors + fl.consoles > 0) {
    const G = 'Svävande trappa – förstärkt vägg';
    if (fl.studs) q(G, `Extra reglar och kortlingar vid varje steg (45 × 95–145)`, 'm', fl.studs * 1.1, 'En regel vid varje stegkant och en kortling under varje steg');
    if (fl.ply) q(G, 'Plywood 18 mm bakom gipset längs trappan', 'm²', fl.ply * 1.1, 'Sprider lasten från stegen i väggen');
    if (fl.steel) q(G, 'Stålprofil UPE 160 i väggen längs trappan', 'm', fl.steel, 'Bultas i bjälklag och golv – dimensioneras av konstruktör');
    if (fl.consoles) q(G, 'Stålkonsol för plansteg (svetsad till profilen)', 'st', fl.consoles);
    if (fl.massive) q(G, 'Massiv vägg vid trappan: KL-trä 100 mm eller betong', 'm²', fl.massive, 'Ersätter regelväggen där trappan sitter');
    if (fl.anchors) q(G, 'Dold infästning per plansteg (gängstänger/konsol, kemankare i betong)', 'st', fl.anchors);
  }
  if (concreteVol > 0) {
    const G = 'Betongväggar';
    q(G, 'Betong innervägg C25/30', 'm³', concreteVol * 1.05, 'Gjuten på plats – eller betongelement/lättklinkerblock i samma storlek');
    q(G, 'Armering (uppskattning 50 kg/m³ betong)', 'kg', concreteVol * 50);
    q(G, 'Formsättning (båda sidor)', 'm²', concreteArea * 2, 'Behövs inte med betongelement');
    q(G, 'Förstärkt platta under betongvägg', 'm', concreteLen, 'Källargolvet görs tjockare och armeras under väggen');
    res.notes.push({
      level: 'info',
      text: 'Betongväggar: el och rör kan inte dras i väggen i efterhand. Planera uttag, brytare och rör innan gjutning (ingjutna rör och dosor), eller dra dem utanpå. Bärande betongväggar dimensioneras av konstruktör.',
    });
  }
  q('Infästning', 'Spik, skruv, vinkelbeslag (uppskattning)', 'st', Math.ceil(studs / 10), 'förpackningar');

  res.summary = `${studs} reglar, ${sv(A)} m² yttervägg, ${sv(I)} m² innervägg`;
  res.steps = [
    'Syllisolering (cellplastremsa) läggs på plattan där ytterväggarna ska stå.',
    'Syllen förankras i plattan (expanderbult eller förankringsjärn).',
    'Väggarna byggs liggande på plattan som väggblock: syll, reglar c/c 600, hammarband, avväxlingar.',
    'Väggblocken reses, lodas och stagas tillfälligt. Hörn och anslutningar spikas ihop.',
    'Vindskydd sätts på utsidan, fönster och dörrar monteras och drevas/tätas.',
    'Spikläkt (luftspalt) och ytterpanel monteras.',
    'Efter tätt hus: isolering mellan reglarna, ångspärr med tejpade skarvar, installationsskikt.',
    'El och VVS dras i installationsskiktet, sedan gips på väggarna.',
  ];
  res.notes.push(
    { level: 'info', text: 'Yttervägg: panel 22 – luftspalt 28 – vindskydd 9 – regel/isolering 195 – ångspärr – installationsskikt 45 – gips 13 (ca 315 mm).' },
    { level: 'info', text: 'Ångspärren ska vara obruten. Installationsskiktet gör att el och rör inte behöver gå igenom den.' },
  );
  if (glulam) res.notes.push({ level: 'warn', text: `${glulam} öppning(ar) bredare än 1,8 m i bärande vägg – kräver limträbalk som konstruktören dimensionerar.` });
  return res;
}

interface WallResult {
  parts: CPart[];
  lengths: Map<number, number>;
  lintels: number;
  glulam: number;
  studs: number;
  netArea: number;
}

/** Betongvägg: väggen delas i block runt öppningarna (bröstning under fönster, överstycke över) */
function concreteParts(floor: Floor, w: Wall, base: number) {
  const L = wallLength(w);
  const H = w.height;
  const u = wallDir(w);
  const n = leftNormal(u);
  const a0 = add(w.a, mul(n, wallShift(floor, w)));
  const side = { x: n.x, y: n.y, z: 0 };
  const parts: CPart[] = [];
  let area = 0;
  const block = (s0: number, s1: number, z0: number, z1: number) => {
    if (s1 - s0 < 5 || z1 - z0 < 5) return;
    const zm = base + (z0 + z1) / 2;
    const p0 = add(a0, mul(u, s0));
    const p1 = add(a0, mul(u, s1));
    parts.push({
      layer: 'stomme',
      name: `Betongvägg ${w.thickness} mm`,
      color: COLORS.betong,
      shape: { t: 'beam', a: { x: p0.x, y: p0.y, z: zm }, b: { x: p1.x, y: p1.y, z: zm }, across: w.thickness, thick: z1 - z0, side },
    });
    area += ((s1 - s0) * (z1 - z0)) / 1e6;
  };
  const ops = floor.openings.filter((o) => o.wallId === w.id).sort((a, b) => a.offset - b.offset);
  let s = 0;
  for (const o of ops) {
    const o0 = Math.max(0, o.offset - o.width / 2);
    const o1 = Math.min(L, o.offset + o.width / 2);
    block(s, o0, 0, H);
    block(o0, o1, 0, o.sill); // bröstning
    block(o0, o1, Math.min(H, o.sill + o.height), H); // överstycke
    s = Math.max(s, o1);
  }
  block(s, L, 0, H);
  return { parts, area, volume: area * (w.thickness / 1000) };
}

/** Infälld skjutdörr (pocket): var dörrbladet går in i väggen [från, till] längs väggen, mm från a */
export function pocketRange(o: Opening): [number, number] | null {
  if (o.kind !== 'skjutdorr' || o.model !== 'pocket') return null;
  const o0 = o.offset - o.width / 2;
  const o1 = o.offset + o.width / 2;
  // hingeAtStart: dörren skjuts upp mot väggens startpunkt
  return o.hingeAtStart ? [o0 - o.width, o0] : [o1, o1 + o.width];
}

/** Kontroller för infällda skjutdörrar i väggen */
function pocketChecks(floor: Floor, w: Wall): string[] {
  const L = wallLength(w);
  const u = wallDir(w);
  const out: string[] = [];
  const ops = floor.openings.filter((o) => o.wallId === w.id);
  for (const o of ops) {
    const r = pocketRange(o);
    if (!r) continue;
    const [p0, p1] = r;
    if (w.thickness < 95)
      out.push(`En infälld skjutdörr sitter i en vägg som bara är ${w.thickness} mm. Kassetten behöver en vägg på minst ca 95 mm (regel 70 + gips).`);
    if (isConcrete(w)) out.push('En infälld skjutdörr kan inte sitta i en betongvägg – kassetten behöver en regelvägg.');
    if (p0 < 0 || p1 > L) {
      const have = Math.max(0, p0 < 0 ? p0 + o.width : L - p0);
      out.push(
        `En infälld skjutdörr på ${floor.name} får inte plats att gå in i väggen: dörrbladet behöver ${Math.round(o.width)} mm hel vägg bredvid öppningen, men väggen räcker bara ${Math.round(have)} mm innan den tar slut eller en annan vägg ansluter. Vänd dörren åt andra hållet, flytta den eller välj en vägghängd skjutdörr.`,
      );
      continue;
    }
    if (ops.some((x) => x !== o && x.offset + x.width / 2 > p0 && x.offset - x.width / 2 < p1))
      out.push('En annan dörr eller ett fönster ligger där den infällda skjutdörren ska gå in i väggen.');
    // En annan vägg som ansluter mitt på den del där dörrbladet går in
    const joins = floor.walls.some((x) => {
      if (x === w) return false;
      return [x.a, x.b].some((p) => {
        const s = (p.x - w.a.x) * u.x + (p.y - w.a.y) * u.y;
        const d = Math.abs((p.x - w.a.x) * u.y - (p.y - w.a.y) * u.x);
        return d < 5 && s > p0 + 20 && s < p1 - 20;
      });
    });
    if (joins) out.push(`En vägg ansluter där en infälld skjutdörr på ${floor.name} ska gå in i väggen – där måste väggen vara fri.`);
  }
  return out;
}

function wallParts(floor: Floor, w: Wall, base: number): WallResult {
  const L = wallLength(w);
  const H = w.height;
  const D = studDepth(w);
  const u = wallDir(w);
  const n = leftNormal(u);
  const side = { x: n.x, y: n.y, z: 0 };
  const a0 = add(w.a, mul(n, wallShift(floor, w)));
  const along = (s: number, z: number) => {
    const p = add(a0, mul(u, s));
    return { x: p.x, y: p.y, z: base + z };
  };
  const out: WallResult = { parts: [], lengths: new Map(), lintels: 0, glulam: 0, studs: 0, netArea: L * H };
  const add1 = (d: number, mm: number) => out.lengths.set(d, (out.lengths.get(d) ?? 0) + mm);
  const color = w.kind === 'yttervagg' ? COLORS.tra : COLORS.traMork;
  const beam = (name: string, a: ReturnType<typeof along>, b: ReturnType<typeof along>, across: number, thick: number, c = color) =>
    out.parts.push({ layer: 'stomme', name, color: c, shape: { t: 'beam', a, b, across, thick, side } });

  // Syll och hammarband
  // Där en trappa kommer upp genom väggen kapas syllen, så att trappan går fritt
  const sillSpans = solidSpans(
    L,
    floor.openings
      .filter((o) => o.wallId === w.id && o.id.startsWith(STAIR_PASS_PREFIX))
      .map((o) => [o.offset - o.width / 2, o.offset + o.width / 2] as [number, number])
      .sort((a, b) => a[0] - b[0]),
  );
  for (const [p0, p1] of sillSpans) if (p1 - p0 > 20) beam(`Syll 45×${D}`, along(p0, T / 2), along(p1, T / 2), D, T);
  // Höga fönster som går upp genom bjälklaget: hammarbandet bryts där fönstret går igenom
  const through = (o: Opening) => o.kind === 'fonster' && o.sill + o.height > H + 1;
  const plateSpans = solidSpans(
    L,
    floor.openings
      .filter((o) => o.wallId === w.id && through(o))
      .map((o) => [o.offset - o.width / 2, o.offset + o.width / 2] as [number, number])
      .sort((a, b) => a[0] - b[0]),
  );
  add1(D, L);
  for (const [p0, p1] of plateSpans) {
    beam(`Hammarband 45×${D}`, along(p0, H - T / 2), along(p1, H - T / 2), D, T);
    add1(D, p1 - p0);
    if (w.bearing) {
      beam(`Hammarband (dubbelt) 45×${D}`, along(p0, H - 1.5 * T), along(p1, H - 1.5 * T), D, T);
      add1(D, p1 - p0);
    }
  }
  const top = H - T * (w.bearing ? 2 : 1);

  const ops = floor.openings.filter((o) => o.wallId === w.id).sort((a, b) => a.offset - b.offset);
  // Öppningar som ligger dikt an varandra (kopplade fönster, dörr + fönster) blir en gemensam
  // öppning i stommen: en avväxling över alltihop och inga reglar emellan
  const groups: { o0: number; o1: number; top: number; items: typeof ops; through: boolean }[] = [];
  for (const o of ops) {
    // En infälld skjutdörr tar dubbla bredden i stommen: öppningen plus kassetten bredvid
    const pr = pocketRange(o);
    const o0 = Math.max(0, Math.min(o.offset - o.width / 2, pr?.[0] ?? Infinity));
    const o1 = Math.min(L, Math.max(o.offset + o.width / 2, pr?.[1] ?? -Infinity));
    const oTop = Math.min(o.sill + o.height, H - T * (w.bearing ? 2 : 1) - 50);
    const g = groups.at(-1);
    if (g && o0 - g.o1 < 4 * T && !through(o) && !g.through) {
      g.o1 = Math.max(g.o1, o1);
      g.top = Math.max(g.top, oTop);
      g.items.push(o);
    } else groups.push({ o0, o1, top: oTop, items: [o], through: through(o) });
  }
  const blocked = (s: number) => groups.some((g) => s > g.o0 - T && s < g.o1 + T);
  const stud = (s: number, z0 = T, z1 = top, name = `Regel 45×${D}`) => {
    if (z1 - z0 < 20) return;
    beam(name, along(s, z0), along(s, z1), D, T);
    add1(D, z1 - z0);
    out.studs++;
  };

  // Reglar c/c 600 (plus en i varje ände)
  const pos = new Set<number>([T / 2, L - T / 2]);
  for (let s = CC; s < L - T; s += CC) pos.add(s);
  for (const s of pos) if (!blocked(s)) stud(s);

  for (const g of groups) {
    const { o0, o1 } = g;
    const oTop = g.top;
    if (g.through) {
      // Fönstret går upp genom bjälklaget: ingen avväxling, i stället förstärkta reglar i hela höjden på
      // var sida (de bär växeln i bjälklaget och väggen ovanför)
      for (const s of [o0 - T / 2, o1 + T / 2]) stud(s, T, H, 'Förstärkt regel vid högt fönster (limträ)');
      for (const s of [o0 - 1.5 * T, o1 + 1.5 * T]) stud(s, T, H, 'Förstärkt regel vid högt fönster (limträ)');
      for (const o of g.items) {
        out.netArea -= o.width * (H - o.sill);
        if (o.sill > 100) {
          const a0 = o.offset - o.width / 2;
          const a1 = o.offset + o.width / 2;
          for (let s = Math.ceil(a0 / CC) * CC; s < a1; s += CC) stud(s, T, o.sill - T, 'Kortling');
          beam('Bröstningsregel', along(a0, o.sill - T / 2), along(a1, o.sill - T / 2), D, T);
          add1(D, o.width);
        }
      }
      continue;
    }
    // Dubbla reglar på var sida (bärande: hel regel + avväxlingsregel)
    stud(o0 - T / 2);
    stud(o1 + T / 2);
    stud(o0 - 1.5 * T, T, oTop, 'Avväxlingsregel');
    stud(o1 + 1.5 * T, T, oTop, 'Avväxlingsregel');
    // Avväxling över hela öppningen
    const width = o1 - o0;
    const lh = w.bearing || w.kind === 'yttervagg' ? 220 : 95;
    const wide = w.bearing && width > 1800;
    beam(wide ? 'Limträbalk 90×270' : `Avväxlingsbalk 2×45×${lh}`, along(o0 - 2 * T, oTop + lh / 2), along(o1 + 2 * T, oTop + lh / 2), D, wide ? 270 : lh, wide ? COLORS.limtra : color);
    if (wide) out.glulam++;
    else out.lintels++;
    // Kortlingar ovanför avväxlingen
    for (let s = Math.ceil(o0 / CC) * CC; s < o1; s += CC) stud(s, oTop + lh, top, 'Kortling');
    for (const o of g.items) {
      const a0 = o.offset - o.width / 2;
      const a1 = o.offset + o.width / 2;
      out.netArea -= o.width * o.height;
      // Skjutdörrskassett: stålprofiler med trä som dörrbladet glider in mellan
      const pr = pocketRange(o);
      if (pr) {
        const [p0, p1] = [Math.max(0, pr[0]), Math.min(L, pr[1])];
        const h = Math.min(o.height + 40, oTop);
        if (p1 - p0 > 50) {
          out.parts.push({ layer: 'stomme', name: 'Skjutdörrskassett (stål)', color: COLORS.stal, shape: { t: 'beam', a: along(p0, h / 2), b: along(p1, h / 2), across: Math.min(D, 70), thick: h, side } });
        }
      }
      // Under fönster: kortlingar och bröstningsregel
      if (o.kind === 'fonster' && o.sill > 100) {
        for (let s = Math.ceil(a0 / CC) * CC; s < a1; s += CC) stud(s, T, o.sill - T, 'Kortling');
        beam('Bröstningsregel', along(a0, o.sill - T / 2), along(a1, o.sill - T / 2), D, T);
        add1(D, o.width);
      }
      // Lägre öppning än grannen: fyll ut ovanför med en egen regel upp till avväxlingen
      const ownTop = Math.min(o.sill + o.height, oTop);
      if (oTop - ownTop > 150) {
        beam('Överstycke', along(a0, ownTop + T / 2), along(a1, ownTop + T / 2), D, T);
        add1(D, o.width);
      }
    }
  }
  return out;
}

/** Bärande innerväggar bör ha något som bär dem på våningen under */
function checkStacking(house: House, floor: Floor, res: LayerResult) {
  const below = floorBelow(house, floor);
  if (!below) return;
  for (const w of floor.walls.filter((x) => x.bearing && x.kind === 'innervagg')) {
    const mid = mul(add(w.a, w.b), 0.5);
    // Ett räcke eller en öppen sida på våningen under bär inte en vägg
    const supported = below.walls.some((b) => {
      if (b.kind === 'racke') return false;
      const ab = dist(b.a, b.b);
      const d = Math.abs((b.b.x - b.a.x) * (b.a.y - mid.y) - (b.a.x - mid.x) * (b.b.y - b.a.y)) / Math.max(1, ab);
      return d < 200;
    });
    if (!supported)
      res.notes.push({ level: 'warn', text: `En bärande innervägg på ${floor.name} saknar vägg under sig på ${below.name} – lasten måste tas upp av en balk.` });
  }
}

/** Svävande trappa: förstärkningen i väggen som stegen sitter i (3D-delar, mängder och varningar) */
function floatStair(floor: Floor, st: Stair, base: number, res: LayerResult, acc: { studs: number; ply: number; steel: number; consoles: number; anchors: number; massive: number }) {
  const info = floatInfo(floor, st);
  const fix = floatFix(st);
  for (const t of info.warnings) res.notes.push({ level: t.startsWith('Den fria sidan') ? 'info' : 'warn', text: `Svävande trappa: ${t}` });
  const g = info.g;
  const onWall = (w: Wall, p: Point) => {
    const u = wallDir(w);
    return add(w.a, mul(u, (p.x - w.a.x) * u.x + (p.y - w.a.y) * u.y));
  };
  for (const w of info.walls) {
    const hs = info.holds.filter((h) => h.wall.id === w.id);
    const concrete = isConcrete(w);
    const u = wallDir(w);
    const nn = leftNormal(u);
    const side = { x: u.x, y: u.y, z: 0 };
    const along = hs.reduce((s, h) => s + dist(h.edge[0], h.edge[1]), 0);
    if (concrete || fix === 'massiv') {
      if (!concrete) acc.massive += (along * w.height) / 1e6;
      acc.anchors += hs.length;
      continue;
    }
    if (fix === 'stal') {
      // En profil längs trappans lutning, strax under stegen
      const pts = hs.map((h) => {
        const m = onWall(w, { x: (h.edge[0].x + h.edge[1].x) / 2, y: (h.edge[0].y + h.edge[1].y) / 2 });
        return { p: m, z: base + g.steps[h.step].n * g.rise - 70 - 80 };
      });
      pts.sort((a, b) => a.z - b.z);
      if (pts.length) {
        const a = pts[0];
        const b = pts[pts.length - 1];
        res.parts.push({ layer: 'stomme', name: 'Stålprofil UPE 160 (svävande trappa)', color: COLORS.stal, shape: { t: 'beam', a: { x: a.p.x, y: a.p.y, z: a.z }, b: { x: b.p.x, y: b.p.y, z: b.z }, across: 70, thick: 160, side: { x: nn.x, y: nn.y, z: 0 } } });
        acc.steel += Math.ceil(Math.hypot(dist(a.p, b.p), b.z - a.z) / 100 + 6) / 10;
      }
      acc.consoles += hs.length;
      continue;
    }
    // Förstärkt regelvägg: en extra regel vid varje stegkant, kortling under steget och plywood bakom
    const d = studDepth(w);
    // Steg bredvid varandra delar regel: en regel per ställe, så hög som det högsta steget där
    const studAt = new Map<string, { p: Point; top: number }>();
    for (const h of hs) {
      const top = base + g.steps[h.step].n * g.rise;
      for (const e of h.edge) {
        const p = onWall(w, e);
        const k = `${Math.round(p.x / 50)},${Math.round(p.y / 50)}`;
        const was = studAt.get(k);
        if (!was || was.top < top) studAt.set(k, { p, top });
      }
    }
    for (const { p, top } of studAt.values()) {
      res.parts.push({ layer: 'stomme', name: `Extra regel 45 × ${d} (svävande trappa)`, color: COLORS.traMork, shape: { t: 'beam', a: { x: p.x, y: p.y, z: base }, b: { x: p.x, y: p.y, z: Math.min(top + 300, base + w.height) }, across: 45, thick: d, side } });
      acc.studs += Math.min(top + 300 - base, w.height) / 1000;
    }
    for (const h of hs) {
      const top = base + g.steps[h.step].n * g.rise;
      const m = onWall(w, { x: (h.edge[0].x + h.edge[1].x) / 2, y: (h.edge[0].y + h.edge[1].y) / 2 });
      const L = dist(h.edge[0], h.edge[1]);
      const z = top - 70 - 23;
      // Översta stegen fästs i bjälklaget ovanför, inte i väggen
      if (z > base + w.height - 45) continue;
      res.parts.push({ layer: 'stomme', name: 'Kortling 45 × ' + d + ' under steget', color: COLORS.traMork, shape: { t: 'beam', a: { x: m.x - (u.x * L) / 2, y: m.y - (u.y * L) / 2, z }, b: { x: m.x + (u.x * L) / 2, y: m.y + (u.y * L) / 2, z }, across: d, thick: 45, side: { x: nn.x, y: nn.y, z: 0 } } });
      acc.studs += L / 1000;
    }
    acc.ply += (along * Math.min(w.height, g.rise * g.steps.length)) / 1e6;
    acc.anchors += hs.length;
  }
}
