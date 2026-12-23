// Fas 6 – Resultat: samlad materiallista för hela huset.
// Bygglagrens mängder (grund, stomme, bjälklag, tak, VA, el, ventilation) kompletteras med det som
// lagren inte räknar: fönster, dörrar, ytskikt, kök, badrumsinredning, trappor och projektkostnader.
import { LAYER_ORDER } from '../construction';
import type { LayerId, LayerResult } from '../construction/types';
import { floorAbove, floorToFloor, isSpiral, OPEN_STAIR, sortedFloors, stairBuild, stairGeometry } from '../model/levels';
import { dist } from '../model/geometry';
import { detectRooms, isFloorRoom } from '../model/rooms';
import { isOuterKind } from '../model/types';
import { isShaped, windowArea, windowSashes } from '../model/windowstyle';
import type { House } from '../model/types';
import { chimneys } from '../model/chimney';
import { PANEL, solarCount, solarPeak } from '../model/solar';
import { builtRoofWindows } from '../model/roofwindow';
import { groundFloorOf, isHard, PAVING_MATS, pavingAmounts } from '../model/paving';

export type SectionId = LayerId | 'komplettering' | 'ovrigt';

export interface ResultLine {
  section: SectionId;
  sectionTitle: string;
  group: string;
  item: string;
  unit: string;
  qty: number;
  note?: string;
}

export const SECTION_TITLES: Record<'komplettering' | 'ovrigt', string> = {
  komplettering: 'Fönster, dörrar och invändigt',
  ovrigt: 'Projektering, avgifter och anslutningar',
};

const WET = new Set(['badrum', 'wc', 'tvatt']);

/** Alla rader i materiallistan för hela huset */
export function resultLines(house: House, layers: Record<LayerId, LayerResult>): ResultLine[] {
  const out: ResultLine[] = [];
  for (const id of LAYER_ORDER)
    for (const q of layers[id].qty) out.push({ section: id, sectionTitle: layers[id].title, group: q.group, item: q.item, unit: q.unit, qty: q.qty, note: q.note });

  // Komplettering ur ritningen
  const K = SECTION_TITLES.komplettering;
  const add = (group: string, item: string, unit: string, qty: number, note?: string) => {
    if (qty > 0) out.push({ section: 'komplettering', sectionTitle: K, group, item, unit, qty: Math.round(qty * 10) / 10, note });
  };
  let winArea = 0;
  let winCount = 0;
  let barSashes = 0;
  let shaped = 0;
  let outerDoors = 0;
  let innerDoors = 0;
  let outerDouble = 0;
  let innerDouble = 0;
  let glassSlides = 0;
  let innerSlides = 0;
  let pockets = 0;
  let garage = 0;
  let floorDry = 0;
  let floorWet = 0;
  let floorGarage = 0;
  let wallWet = 0;
  let kitchens = 0;
  let baths = 0;
  let wcs = 0;
  let stairs = 0;
  // Öppna trappor: vangstycken/mittbalk (m), plansteg, sättsteg och infästningar
  const spiral: number[] = []; // diametrar (mm)
  const open = { float: 0, floatTreads: 0, count: 0, vangLimtra: 0, vangStal: 0, beamLimtra: 0, beamStal: 0, treads: 0, risers: 0, posts: 0 };
  for (const f of sortedFloors(house)) {
    for (const o of f.openings) {
      const w = f.walls.find((x) => x.id === o.wallId);
      if (!w) continue;
      const outer = isOuterKind(w.kind);
      if (o.kind === 'fonster') {
        winCount++;
        winArea += windowArea(o);
        if (isShaped(o)) shaped++;
        if (o.bars) barSashes += windowSashes(o);
      } else if (o.kind === 'dorr' && o.leaves === 2) outer ? outerDouble++ : innerDouble++;
      else if (o.kind === 'dorr') outer ? outerDoors++ : innerDoors++;
      else if (o.kind === 'skjutdorr') {
        if ((o.model ?? (outer ? 'glas' : 'vagghangd')) === 'glas') glassSlides++;
        else if (o.model === 'pocket') pockets++;
        else innerSlides++;
      } else if (o.kind === 'garageport') garage++;
    }
    for (const r of detectRooms(f)) {
      if (!isFloorRoom(r)) continue;
      if (r.type === 'garage') floorGarage += r.area;
      else if (WET.has(r.type)) {
        floorWet += r.area;
        wallWet += (r.perimeter / 1000) * 2.4;
      } else floorDry += r.area;
      if (r.type === 'kok') kitchens++;
      if (r.type === 'badrum') baths++;
      if (r.type === 'wc') wcs++;
    }
    if (floorAbove(house, f))
      for (const st of f.stairs ?? []) {
        if (isSpiral(st)) {
          spiral.push(st.width);
          continue;
        }
        const b = stairBuild(st);
        if (b === 'massiv') {
          stairs++;
          continue;
        }
        const g = stairGeometry(st, floorToFloor(f));
        if (b === 'svavande') {
          // Förstärkningen i väggen räknas i stommen
          open.float++;
          open.floatTreads += g.steps.length;
          continue;
        }
        const stal = (st.beamMat ?? 'limtra') === 'stal';
        open.count++;
        open.treads += g.steps.length;
        if (st.risers) open.risers += g.steps.filter((s) => s.front).length;
        // Längden längs lutningen: varje stegs kant med sin steghöjd, plus en bit upp till bjälklaget
        if (b === 'vang') {
          const L = g.steps.reduce((sum, s) => sum + s.sides.reduce((a, [p, q]) => a + Math.hypot(dist(p, q), s.kind === 'vilplan' ? 0 : g.rise), 0), 0) + 2 * g.going;
          if (stal) open.vangStal += L / 1000;
          else open.vangLimtra += L / 1000;
          open.posts += g.posts.length;
        } else {
          const L = g.steps.reduce((sum, s) => sum + (s.mid ? Math.hypot(dist(s.mid[0], s.mid[1]), g.rise) : 0), 0) + g.going;
          if (stal) open.beamStal += L / 1000;
          else open.beamLimtra += L / 1000;
        }
      }
  }
  add('Fönster och dörrar', 'Fönster (3-glas, U ≤ 0,9) inkl. bleck och foder', 'm²', winArea, `${winCount} fönster`);
  const sky = builtRoofWindows(house);
  add('Fönster och dörrar', 'Takfönster med intäckningsplåt och invändig smyg', 'st', sky.length, [...new Set(sky.map((w) => `${w.rw.width} × ${w.rw.length} mm`))].join(', '));
  add('Fönster och dörrar', 'Spröjs (tillägg per fönsterbåge)', 'st', barSashes);
  add('Fönster och dörrar', 'Formfönster – runt, halvcirkel eller trekant (tillägg per fönster)', 'st', shaped);
  add('Fönster och dörrar', 'Ytterdörr (isolerad, med karm och lås)', 'st', outerDoors);
  add('Fönster och dörrar', 'Ytterdörr, pardörr (två dörrblad, isolerad, med karm och lås)', 'st', outerDouble);
  add('Fönster och dörrar', 'Skjutdörr/glasparti mot altan', 'st', glassSlides);
  add('Fönster och dörrar', 'Innerdörr med karm, foder och trycke', 'st', innerDoors);
  add('Fönster och dörrar', 'Innerdörr, pardörr med karm, foder och trycken', 'st', innerDouble);
  add('Fönster och dörrar', 'Skjutdörr inomhus (vägghängd)', 'st', innerSlides);
  add('Fönster och dörrar', 'Skjutdörr i vägg (pocket) med kassett', 'st', pockets);
  add('Fönster och dörrar', 'Garageport (takskjutport)', 'st', garage);
  // Solceller
  const solar = solarCount(house);
  if (solar) {
    add('Solceller', `Solpaneler ${PANEL.watt} W med skenor, takfästen och montage`, 'st', solar, `${solarPeak(house).toFixed(1).replace('.', ',')} kW. Före skatteavdrag för grön teknik`);
    add('Solceller', 'Växelriktare, kablar och elarbete för solceller', 'st', 1);
  }
  // Tomt: uppfart och trädgård
  const TOMT = 'Tomt: uppfart och trädgård';
  const pav = groundFloorOf(house)?.paving ?? [];
  for (const m of PAVING_MATS) {
    const list = pav.filter((p) => p.mat === m.id);
    add(TOMT, m.item, 'm²', list.reduce((s, p) => s + pavingAmounts(p).area, 0), list.length && isHard(m.id) ? 'bärlager ca 30 cm' : undefined);
  }
  add(TOMT, 'Kantsten i betong eller granit, satt i betong', 'm', pav.reduce((s, p) => s + pavingAmounts(p).edge, 0));
  add(TOMT, 'Plantering i rondellens ö (matjord, gräs eller buskar)', 'm²', pav.reduce((s, p) => s + pavingAmounts(p).island, 0));
  const plants = house.floors.flatMap((f) => f.furniture ?? []);
  const nPlant = (t: string) => plants.filter((f) => f.type === t).length;
  add(TOMT, 'Lövträd, ca 2,5–3 m vid plantering', 'st', nPlant('lovtrad'));
  add(TOMT, 'Fruktträd', 'st', nPlant('frukttrad'));
  add(TOMT, 'Barrträd/gran, ca 1,5 m vid plantering', 'st', nPlant('barrtrad'));
  add(TOMT, 'Buske (stor)', 'st', nPlant('buske'));
  add(TOMT, 'Buske (liten)', 'st', nPlant('litenbuske'));
  add(TOMT, 'Häckplantor, ca 4 per meter', 'm', plants.filter((f) => f.type === 'hack').reduce((s, f) => s + f.w / 1000, 0));
  add(TOMT, 'Staket av trä med spjälor, ca 1,1 m', 'm', plants.filter((f) => f.type === 'staket').reduce((s, f) => s + f.w / 1000, 0));
  add(TOMT, 'Perenner/blommor (grupp om ca 5 plantor)', 'st', nPlant('blommor'));
  // Eldstäder och skorstenar
  const chs = chimneys(house);
  const count = (t: string) => chs.filter((c) => c.f.type === t).length;
  add('Eldstad och skorsten', 'Braskamin inkl. golvskydd och väggskydd', 'st', count('braskamin'));
  add('Eldstad och skorsten', 'Kakelugn (nytillverkad) inkl. montering och golvskydd', 'st', count('kakelugn'));
  add('Eldstad och skorsten', 'Öppen spis, murad (eldstad, härd och eldstadsplan)', 'st', count('oppenspis'));
  add('Eldstad och skorsten', 'Isolerad stålskorsten (Ø 150 inv.) inkl. genomföringar', 'm', chs.filter((c) => c.kind === 'stal').reduce((s, c) => s + c.length / 1000, 0));
  add('Eldstad och skorsten', 'Murad skorsten (skorstensblock med rökkanal), putsad', 'm', chs.filter((c) => c.kind === 'murad').reduce((s, c) => s + c.length / 1000, 0));
  add('Eldstad och skorsten', 'Takgenomföring för skorsten med plåtbeslag', 'st', chs.filter((c) => c.roofZ !== null).length);
  add('Eldstad och skorsten', 'Taksäkerhet vid skorsten: takstege, glidskydd och plattform', 'st', chs.filter((c) => c.roofZ !== null).length);
  add('Eldstad och skorsten', 'Bygganmälan och besiktning av eldstad (skorstensfejare)', 'st', chs.length);
  add('Golv och ytskikt', 'Golv i torra rum (parkett/laminat inkl. underlag och lister)', 'm²', floorDry * 1.05, '5 % spill');
  add('Golv och ytskikt', 'Garagegolv: slipad och målad betong (epoxi), med fall mot brunn', 'm²', floorGarage, 'Uppvärmt garage');
  add('Golv och ytskikt', 'Klinker på golv i våtrum', 'm²', floorWet * 1.1, '10 % spill');
  add('Golv och ytskikt', 'Kakel på väggar i våtrum', 'm²', wallWet * 1.1, 'Väggar upp till ca 2,4 m, 10 % spill');
  add('Golv och ytskikt', 'Spackling och målning av väggar och tak', 'm²', floorDry * 3.6, 'Ungefär 3,6 m² väggar och tak per m² golv');
  add('Inredning', 'Kök (skåp, bänkskiva, vitvaror)', 'st', kitchens);
  add('Inredning', 'Badrum: WC, tvättställ med kommod, duschvägg och spegel', 'st', baths);
  add('Inredning', 'WC: toalett och tvättställ', 'st', wcs);
  add('Inredning', 'Trappa mellan våningarna (inkl. räcke)', 'st', stairs);
  if (spiral.length) {
    add('Spiraltrappa', 'Spiraltrappa: mittstolpe av stål, plansteg av trä, räcke och handledare', 'st', spiral.length, `Diameter ${spiral.map((d) => (d / 1000).toFixed(1).replace('.', ',')).join(', ')} m – leverantören måttanpassar efter våningshöjden`);
    add('Spiraltrappa', 'Fotplatta och infästning av mittstolpe (golv och bjälklag)', 'st', spiral.length, 'Stolpen bultas i golvet och i bjälklagets kant vid hålet');
  }
  if (open.float) {
    add('Svävande trappa', 'Trappa, svävande: räcke/ledstång på fria sidan och montage', 'st', open.float, 'Förstärkningen i väggen finns under Stomme');
    add('Svävande trappa', `Plansteg massivt trä ${OPEN_STAIR.floatTread} mm (bär ut från väggen)`, 'st', open.floatTreads);
  }
  if (open.count) {
    const O = OPEN_STAIR;
    add('Öppen trappa', 'Trappa, öppen: räcke, ledstång och montage', 'st', open.count, 'Stegen och vangstyckena räknas på raderna nedan');
    add('Öppen trappa', `Vangstycken limträ ${O.vangT.limtra}×${O.vangD}`, 'm', Math.ceil(open.vangLimtra * 10) / 10, 'Snedställda, ett på var sida, urfrästa för stegen');
    add('Öppen trappa', `Vangstycken stål, plattstål ${O.vangT.stal}×${O.vangD}`, 'm', Math.ceil(open.vangStal * 10) / 10, 'Med svetsade konsoler för stegen');
    add('Öppen trappa', `Mittbalk limträ ${O.beamW.limtra}×${O.beamD}`, 'm', Math.ceil(open.beamLimtra * 10) / 10, 'Med konsoler för stegen');
    add('Öppen trappa', 'Mittbalk stål (VKR-rör 100×300)', 'm', Math.ceil(open.beamStal * 10) / 10, 'Med svetsade konsoler för stegen');
    add('Öppen trappa', `Plansteg massivt trä ${O.tread} mm`, 'st', open.treads);
    add('Öppen trappa', 'Sättsteg 20 mm', 'st', open.risers);
    add('Öppen trappa', 'Stolpe under vilplan/sväng 90×90', 'st', open.posts);
    add('Öppen trappa', 'Infästning av vangstycke/mittbalk i golv och bjälklag (beslag och bult)', 'st', open.count * 2, 'Upptill i bjälklagets kant (avväxlingen), nertill i golvet');
  }
  add('Inredning', 'Garderober och förvaring', 'st', Math.max(1, Math.round(floorDry / 30)), 'Ungefär en garderobsvägg per 30 m²');

  // Projekt- och anslutningskostnader (en post var, priset ändras i kostnadskalkylen)
  const O = SECTION_TITLES.ovrigt;
  const lump = (group: string, item: string, note?: string) => out.push({ section: 'ovrigt', sectionTitle: O, group, item, unit: 'st', qty: 1, note });
  lump('Projektering', 'Bygglovsritningar och nybyggnadskarta');
  lump('Projektering', 'Konstruktör: konstruktionsritningar och beräkningar');
  lump('Projektering', 'Energiberäkning, fuktsäkerhetsprojektering och lufttäthetsprovning');
  lump('Kommunen', 'Bygglov, startbesked och kommunens avgifter', 'Varierar mycket mellan kommuner');
  lump('Kommunen', 'Kontrollansvarig (KA)');
  lump('Anslutningar', 'Anslutningsavgift kommunalt vatten och avlopp', 'Kolla kommunens VA-taxa – kan vara betydligt högre');
  lump('Anslutningar', 'Elanslutning (nätägaren)');
  lump('Bygget', 'Etablering: bygg-el, byggställning, container och bod');
  lump('Bygget', 'Markplanering, uppfart och trädgård (grovt)');
  return out;
}

/** Bostadsarea (golv i rum man kan gå i) för hela huset, m² */
export function livingArea(house: House): number {
  return sortedFloors(house)
    .flatMap((f) => detectRooms(f))
    .filter((r) => isFloorRoom(r) && r.type !== 'uterum' && r.type !== 'garage')
    .reduce((s, r) => s + r.area, 0);
}
