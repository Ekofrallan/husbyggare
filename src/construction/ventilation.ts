// Ventilation och energi. Räknas fram ur husmodellen:
// – luftflöden enligt BBR (minst 0,35 l/s per m² Atemp), frånluft i kök/bad/wc/tvätt, tilluft i torra rum
// – ventilationsaggregat (FTX) eller frånluftsfläkt/-värmepump (F), kanaler och don, köksfläkt
// – uppvärmning: värmepump/fjärrvärme/el och golvvärme
// – energiberäkning: U-värden, Um, uppvärmningsbehov, köpt energi och primärenergital mot BBR
import { equipFloor, placeEquip, type Equip } from './equipment';
import { add, dist, leftNormal, mul, normalize, pointInPolygon, projectOnSegment, sub } from '../model/geometry';
import { floorElevations, floorHeight, sortedFloors } from '../model/levels';
import { JOIST } from '../model/defaults';
import { toPlan } from '../model/furniture';
import { wallLength } from '../model/ops';
import { buildingFootprint, detectRooms, type Room } from '../model/rooms';
import type { ClimateZone, Floor, FloorHeating, HeatSystem, House, Point, RoomType, VentSystem } from '../model/types';
import { hasFireplace, hobDuct, hobVent } from './hobduct';
import { area, buildElectrical, doorsOf, freeSpot, insideRoutes, nearestEdge, pickRoom, riserPoint } from './electrical';
import { buildPlumbing } from './plumbing';
import { roofModel, roofZAt } from '../model/roof';
import { builtRoofWindows } from '../model/roofwindow';
import { r1, sv, type CPart, type LayerResult, type QtyLine, type V3 } from './types';

const C = {
  ute: '#4f9a4f',
  till: '#3d8fd1',
  fran: '#e3c33a',
  av: '#8a5a3a',
  aggregat: '#d9dde2',
  don: '#f5f5f2',
  vp: '#c9d1d9',
};

export const VENT_SYSTEMS: { id: VentSystem; label: string; hint: string }[] = [
  { id: 'ftx', label: 'FTX (från- och tilluft med värmeåtervinning)', hint: 'Tilluft till torra rum, frånluft från våta. Värmeväxlaren återvinner ca 80 % av värmen.' },
  { id: 'f', label: 'Frånluft (F)', hint: 'Frånluft från våta rum, uteluft in via väggventiler i torra rum. Enklare, men värmen går ut – om den inte tas tillvara med frånluftsvärmepump.' },
];

export const HEAT_SYSTEMS: { id: HeatSystem; label: string; scop: number; scopHw: number; pef: number; hydronic: boolean }[] = [
  { id: 'luftvatten', label: 'Luft/vatten-värmepump', scop: 3.0, scopHw: 2.4, pef: 1.8, hydronic: true },
  { id: 'bergvarme', label: 'Bergvärme', scop: 3.8, scopHw: 3.0, pef: 1.8, hydronic: true },
  { id: 'fvp', label: 'Frånluftsvärmepump', scop: 2.6, scopHw: 2.2, pef: 1.8, hydronic: true },
  { id: 'fjarrvarme', label: 'Fjärrvärme', scop: 1, scopHw: 1, pef: 0.7, hydronic: true },
  { id: 'el', label: 'Direktverkande el', scop: 1, scopHw: 1, pef: 1.8, hydronic: false },
];

/** Klimatorter: gradtimmar (°Ch, ungefärligt) och geografisk justeringsfaktor Fgeo (ungefärlig) */
export const CLIMATE: { id: ClimateZone; label: string; gt: number; fgeo: number }[] = [
  { id: 'syd', label: 'Skåne (t.ex. Malmö)', gt: 85000, fgeo: 0.9 },
  { id: 'vast', label: 'Västkusten (t.ex. Göteborg)', gt: 90000, fgeo: 0.9 },
  { id: 'stockholm', label: 'Mälardalen (t.ex. Stockholm)', gt: 100000, fgeo: 1.0 },
  { id: 'mellan', label: 'Mellansverige (t.ex. Karlstad, Falun)', gt: 115000, fgeo: 1.1 },
  { id: 'norrkust', label: 'Norrlandskusten (t.ex. Umeå)', gt: 135000, fgeo: 1.2 },
  { id: 'inrenorr', label: 'Inre Norrland (t.ex. Östersund)', gt: 140000, fgeo: 1.3 },
  { id: 'fjall', label: 'Norra Norrland (t.ex. Kiruna)', gt: 170000, fgeo: 1.9 },
];

export const FLOOR_HEATING: { id: FloorHeating; label: string }[] = [
  { id: 'golvvarme', label: 'Golvvärme' },
  { id: 'element', label: 'Element (radiatorer)' },
];
export const floorHeating = (f: Floor): FloorHeating => f.heating ?? 'golvvarme';

export const energySettings = (h: House) => ({
  vent: h.energy?.vent ?? 'ftx',
  heat: h.energy?.heat ?? 'luftvatten',
  ort: h.energy?.ort ?? 'stockholm',
});

/** Minsta frånluft (l/s) per rumstyp */
const EXHAUST: Partial<Record<RoomType, number>> = { kok: 10, badrum: 15, wc: 10, tvatt: 10, kladkammare: 3, garage: 10 };
const DRY: RoomType[] = ['vardagsrum', 'sovrum', 'kontor', 'ovrigt'];

/** U-värden (W/m²K) för en modern villa – ungefärliga */
const U = { vagg: 0.17, tak: 0.09, golv: 0.12, fonster: 0.9, dorr: 1.0 };

const v3 = (p: Point, z: number): V3 => ({ x: p.x, y: p.y, z });
function lRoute(p: Point, q: Point, xFirst = true): Point[] {
  const c = xFirst ? { x: q.x, y: p.y } : { x: p.x, y: q.y };
  return [p, c, q].filter((pt, i, a) => i === 0 || dist(pt, a[i - 1]) > 1);
}
const ductSize = (ls: number) => (ls <= 12 ? 100 : ls <= 25 ? 125 : ls <= 45 ? 160 : 200);

interface FlowRoom {
  r: Room;
  fi: number;
  q: number;
  at?: Point;
  label?: string;
}

/** Luftflödet (l/s) i varje rum: frånluft i våta rum och kök, tilluft i torra. rooms = de ventilerade rummen per våning */
function flowsOf(floors: Floor[], rooms: Room[][]) {
  const atemp = rooms.flat().reduce((s, r) => s + r.area, 0);
  const exhaustRooms: FlowRoom[] = floors.flatMap((_, fi) =>
    rooms[fi].filter((r) => EXHAUST[r.type]).map((r) => ({ r, fi, q: EXHAUST[r.type]! })),
  );
  // Öppen planlösning: ett rum med spis eller diskbänk som inte är typat som kök får ändå frånluft vid köket
  floors.forEach((f, fi) => {
    for (const r of rooms[fi]) {
      if (r.type === 'kok') continue;
      const k = (f.furniture ?? []).find((fu) => (fu.type === 'spis' || fu.type === 'hallflakt' || fu.type === 'diskbank') && pointInPolygon(fu.center, r.outline));
      if (k) exhaustRooms.push({ r, fi, q: 10, at: toPlan(k, { x: 0, y: k.d / 2 + 400 }), label: `Kök i ${r.name.toLowerCase()}` });
    }
  });
  const supplyRooms: FlowRoom[] = floors.flatMap((_, fi) => rooms[fi].filter((r) => DRY.includes(r.type)).map((r) => ({ r, fi, q: 0 })));
  // Saknas våtrum: ta frånluften från det största rummet
  if (!exhaustRooms.length) {
    const big = floors.flatMap((_, fi) => rooms[fi].map((r) => ({ r, fi }))).sort((a, b) => b.r.area - a.r.area)[0];
    if (big) exhaustRooms.push({ ...big, q: 10 });
  }
  const minTotal = 0.35 * atemp;
  const exSum = exhaustRooms.reduce((s, x) => s + x.q, 0);
  const total = Math.max(minTotal, exSum);
  for (const x of exhaustRooms) x.q *= total / exSum;
  const dryArea = supplyRooms.reduce((s, x) => s + x.r.area, 0);
  for (const x of supplyRooms) x.q = Math.max(x.r.type === 'sovrum' ? 8 : 5, (total * x.r.area) / Math.max(1, dryArea));
  return { atemp, exhaustRooms, supplyRooms, minTotal, total };
}

const ventilated = (rs: Room[]) => rs.filter((r) => r.type !== 'ute' && r.type !== 'uterum' && r.type !== 'luftrum' && r.type !== 'carport');

/** Från- och tilluft per rum (för rumsbeskrivningen) */
export function roomFlows(house: House) {
  const floors = sortedFloors(house).filter((f) => f.walls.some((w) => w.kind === 'yttervagg'));
  const rooms = floors.map((f) => ventilated(detectRooms(f)));
  const ftx = energySettings(house).vent === 'ftx';
  if (!rooms.some((rs) => rs.length)) return { exhaust: [], supply: [], ftx };
  const { exhaustRooms, supplyRooms } = flowsOf(floors, rooms);
  const out = (list: FlowRoom[]) => list.map((x) => ({ r: x.r, floorId: floors[x.fi].id, q: x.q }));
  return { exhaust: out(exhaustRooms), supply: out(supplyRooms), ftx };
}

export function buildVentilation(house: House): LayerResult {
  const res: LayerResult = { id: 'vent', title: 'Ventilation och energi', summary: 'Rita rum så räknas ventilationen fram', parts: [], qty: [], notes: [], steps: [] };
  const floors = sortedFloors(house).filter((f) => f.walls.some((w) => w.kind === 'yttervagg'));
  if (!floors.length) return res;
  const set = energySettings(house);
  const heat = HEAT_SYSTEMS.find((h) => h.id === set.heat)!;
  const clim = CLIMATE.find((c) => c.id === set.ort)!;
  const ftx = set.vent === 'ftx';
  const elev = floorElevations(house);
  const E = (fi: number) => elev.get(floors[fi].id) ?? 0;
  const FH = (fi: number) => floorHeight(floors[fi]);
  // Uterum är ouppvärmda: ingen värme, ingen ventilation och de räknas inte i Atemp
  const allRooms = floors.map((f) => detectRooms(f));
  // Luftrum har inget golv – de räknas varken i Atemp eller får värme/don (luften ventileras via rummet under)
  const rooms = allRooms.map(ventilated);
  const carports = allRooms.flatMap((rs, fi) => rs.filter((r) => r.type === 'carport').map((r) => ({ r, fi })));
  const uterum = allRooms.flatMap((rs, fi) => rs.filter((r) => r.type === 'uterum').map((r) => ({ r, fi })));
  const L0 = floors[0];

  // ---------- Luftflöden ----------
  const { atemp, exhaustRooms, supplyRooms, minTotal, total } = flowsOf(floors, rooms);

  // ---------- Aggregat ----------
  const vaParts = buildPlumbing(house).parts;
  const elParts = buildElectrical(house).parts.filter((p) => p.name === 'Elcentral');
  const obstacles = [
    ...(L0.furniture ?? []).map((fu) => ({ c: fu.center, r: Math.max(fu.w, fu.d) / 2 })),
    ...[...vaParts.filter((p) => /^Fördelarskåp|^Varmvattenberedare \d/.test(p.name)), ...elParts].map((p) => ({
      c: p.shape.t === 'prism' ? p.shape.pts[0] : p.shape.t === 'pipe' ? { x: p.shape.a.x, y: p.shape.a.y } : { x: 0, y: 0 },
      r: 700,
    })),
  ];
  // Teknik som VA och el redan har ställt ut – flyttas något undan en dörr ska det inte hamna där
  const otherEquip = [...(buildPlumbing(house).equipment ?? []), ...(buildElectrical(house).equipment ?? [])];
  const othersOn = (fi: number) => otherEquip.filter((e) => e.floorId === floors[fi].id);
  // Aggregatet och värmepumpen kan stå på en annan våning (värmepumpen följer aggregatet om den inte är flyttad)
  const uf = equipFloor(house, floors, 'aggregat');
  const vf = equipFloor(house, floors, 'varmepump', uf);
  const uRoom = pickRoom(rooms[0], ['teknik', 'tvatt', 'kladkammare', 'forrad', 'hall', 'kok']) ?? rooms[0].slice().sort((a, b) => b.area - a.area)[0];
  if (!uRoom) return res;
  const spot0 = freeSpot(uRoom, obstacles, doorsOf(L0), 700);
  const pu = placeEquip(house, 'aggregat', add(spot0.p, mul(spot0.inward, 330)), spot0.along, spot0.inward, { floor: floors[uf], w: 600, d: 600, avoid: othersOn(uf) });
  const spot = { ...spot0, along: pu.along, inward: pu.front };
  const Up = pu.c;
  const eq: Equip[] = (res.equipment = []);
  const z0 = E(uf);
  const unitTop = z0 + 1900;
  const box = (name: string, c: Point, along: Point, w: number, d: number, za: number, zb: number, color: string) => {
    const u = normalize(along);
    const n = leftNormal(u);
    const pts = [
      add(add(c, mul(u, -w / 2)), mul(n, -d / 2)),
      add(add(c, mul(u, w / 2)), mul(n, -d / 2)),
      add(add(c, mul(u, w / 2)), mul(n, d / 2)),
      add(add(c, mul(u, -w / 2)), mul(n, d / 2)),
    ];
    res.parts.push({ layer: 'vent', name, color, shape: { t: 'prism', pts, z0: za, z1: zb } });
  };
  const unitName = ftx ? 'FTX-aggregat' : set.heat === 'fvp' ? 'Frånluftsvärmepump' : 'Frånluftsfläkt';
  box(unitName, Up, spot.along, 600, 600, z0 + (set.heat === 'fvp' && !ftx ? 0 : 900), unitTop, C.aggregat);
  eq.push({ key: 'aggregat', label: unitName, floorId: floors[uf].id, c: Up, along: spot.along, front: spot.inward, w: 600, d: 600, z0: z0 + (set.heat === 'fvp' && !ftx ? 0 : 900), z1: unitTop, color: C.aggregat, locked: pu.locked });

  // ---------- Kanaler ----------
  const len = new Map<number, number>();
  let bends = 0;
  let atticLen = 0;
  const duct = (name: string, pts: V3[], d: number, color: string) => {
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      const l = Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
      if (l < 1) continue;
      res.parts.push({ layer: 'vent', name, color, shape: { t: 'pipe', a, b, d } } as CPart);
      len.set(d, (len.get(d) ?? 0) + l);
    }
    bends += Math.max(0, pts.length - 2);
  };
  // Kanalerna går i sänkt innertak där det finns en våning ovanför, annars på vinden (isolerade)
  const aboveFp = floors.map((_, fi) => (floors[fi + 1] ? buildingFootprint(floors[fi + 1]).outer : []));
  const under = (fi: number, p: Point) => aboveFp[fi].some((poly) => pointInPolygon(p, poly));
  const zoneZ = (fi: number, route: Point[]) => (route.every((p) => under(fi, p)) ? E(fi) + FH(fi) - 130 : E(fi) + FH(fi) + 250);
  const inside = (r: Room, p: Point) => pointInPolygon(p, r.inner);
  const terminal = (r: Room, k: number) => {
    // Donet placeras en bit från rummets mitt (inte på lampan)
    for (const off of [{ x: 600, y: 600 }, { x: -600, y: 600 }, { x: 600, y: -600 }, { x: -600, y: -600 }, { x: 0, y: 0 }])
      if (inside(r, add(r.label, mul(off, k)))) return add(r.label, mul(off, k));
    return r.label;
  };

  const supplyList = ftx ? supplyRooms : [];
  const branch = (name: string, x: { r: Room; fi: number; q: number; at?: Point }, color: string, k: number, offset: Point) => {
    const T = x.at ?? terminal(x.r, k);
    let start = add(Up, offset);
    const pre: V3[] = [];
    if (x.fi !== uf) {
      // Till en annan våning: längs aggregatets våning till ett schakt, sedan upp (i taket) eller ner (i bjälklaget)
      const R = add(riserPoint(Up, buildingFootprint(floors[x.fi]).outer), offset);
      const r0 = lRoute(start, R);
      const z0r = x.fi > uf ? zoneZ(uf, r0) : E(uf) - 150;
      pre.push(v3(start, unitTop), ...r0.map((p) => v3(p, z0r)));
      start = R;
    }
    const cands = insideRoutes(start, T, buildingFootprint(floors[x.fi]).outer, rooms[x.fi].map((r) => r.label));
    const route = cands.find((rt) => rt.every((p) => under(x.fi, p))) ?? cands[0];
    const z = zoneZ(x.fi, route);
    if (z > E(x.fi) + FH(x.fi)) atticLen += route.reduce((s, p, i) => (i ? s + dist(p, route[i - 1]) : s), 0);
    const d = ductSize(x.q);
    duct(name, [...(pre.length ? pre : [v3(start, unitTop)]), ...route.map((p) => v3(p, z)), v3(T, E(x.fi) + FH(x.fi))], d, color);
    res.parts.push({ layer: 'vent', name: `${name} – don`, color: C.don, shape: { t: 'pipe', a: v3(T, E(x.fi) + FH(x.fi) - 40), b: v3(T, E(x.fi) + FH(x.fi)), d: d + 80 } } as CPart);
  };
  for (const x of supplyList) branch(`Tilluft ${x.r.name} (${Math.round(x.q)} l/s)`, x, C.till, 1, { x: 120, y: 0 });
  for (const x of exhaustRooms) branch(`Frånluft ${x.label ?? x.r.name} (${Math.round(x.q)} l/s)`, x, C.fran, -1, { x: -120, y: 0 });

  // Uteluft och avluft
  const contour = buildingFootprint(L0).outer.slice().sort((a, b) => Math.abs(area(b)) - Math.abs(area(a)))[0];
  // Kanaler genom taket slutar en bit ovanför takytan där de går upp, med en takhuv
  const rModel = roofModel(house);
  const fallbackTop = Math.max(...floors.map((f, fi) => E(fi) + FH(fi))) + 1800;
  const roofTopAt = (p: Point, from: number) => (roofZAt(rModel, p, from) ?? fallbackTop - 500) + 500;
  const hood = (name: string, p: Point, from: number) => {
    const zt = roofTopAt(p, from);
    res.parts.push({ layer: 'vent', name, color: '#3a3f45', shape: { t: 'prism', pts: [add(p, { x: -200, y: -200 }), add(p, { x: 200, y: -200 }), add(p, { x: 200, y: 200 }), add(p, { x: -200, y: 200 })], z0: zt, z1: zt + 150 } });
    return zt;
  };
  const dMain = ductSize(total);
  const uContour = buildingFootprint(floors[uf]).outer.slice().sort((a, b) => Math.abs(area(b)) - Math.abs(area(a)))[0] ?? contour;
  if (uContour) {
    const ne = nearestEdge(uContour, Up);
    const u = normalize(sub(ne.b, ne.a));
    let n = leftNormal(u);
    if (pointInPolygon(add(ne.p, mul(n, 200)), uContour)) n = mul(n, -1);
    const outPt = add(ne.p, mul(n, 150));
    if (ftx) duct('Uteluft (galler i fasaden)', [v3(add(Up, { x: 0, y: 120 }), unitTop), v3(add(Up, { x: 0, y: 120 }), unitTop + 250), ...lRoute(add(Up, { x: 0, y: 120 }), outPt).map((p) => v3(p, unitTop + 250))], dMain, C.ute);
  }
  const avAt = add(Up, { x: 0, y: -120 });
  duct('Avluft (takhuv)', [v3(avAt, unitTop), v3(avAt, hood('Takhuv avluft', avAt, unitTop))], dMain, C.av);
  // Köksfläkt med egen kanal upp genom taket
  let hoods = 0;
  floors.forEach((f, fi) => {
    for (const fu of f.furniture ?? []) {
      if (fu.type !== 'spis') continue;
      const p = toPlan(fu, { x: 0, y: -fu.d / 2 + 150 });
      box('Köksfläkt', p, sub(toPlan(fu, { x: 1, y: 0 }), toPlan(fu, { x: 0, y: 0 })), 600, 450, E(fi) + 1650, E(fi) + 1800, C.aggregat);
      duct('Köksfläkt – egen kanal genom taket', [v3(p, E(fi) + 1800), v3(p, hood('Takhuv köksfläkt', p, E(fi) + 1800))], 125, C.av);
      hoods++;
    }
  });
  // Häll med inbyggd fläkt: kolfilter, eller en platt kanal under golvet ut genom fasaden
  let hobs = 0;
  let hobOut = 0;
  let hobLen = 0;
  let hobBends = 0;
  let hobBlocked = 0;
  floors.forEach((f, fi) => {
    for (const fu of f.furniture ?? []) {
      if (fu.type !== 'hallflakt') continue;
      hobs++;
      const along = sub(toPlan(fu, { x: 1, y: 0 }), toPlan(fu, { x: 0, y: 0 }));
      const p = toPlan(fu, { x: 0, y: -fu.d / 4 });
      box('Fläkt i hällen', toPlan(fu, { x: 0, y: 0 }), along, Math.min(560, fu.w - 60), 420, E(fi) + fu.h - 220, E(fi) + fu.h - 40, C.aggregat);
      if (hobVent(fu) !== 'ut') continue;
      const d = hobDuct(f, fu);
      if (!d) {
        hobBlocked++;
        continue;
      }
      hobOut++;
      hobLen += d.length + (fi === 0 ? 1200 : 900);
      hobBends += d.bends + (fi === 0 ? 1 : 0);
      const zf = fi === 0 ? E(fi) - 150 : E(fi) - JOIST / 2;
      const zo = fi === 0 ? E(fi) + 300 : zf;
      const end = d.route[d.route.length - 1];
      const pts = [v3(p, E(fi) + fu.h - 220), ...d.route.map((q) => v3(q, zf)), v3(end, zo), v3(d.out, zo)];
      for (let i = 1; i < pts.length; i++)
        if (Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y, pts[i].z - pts[i - 1].z) > 1)
          res.parts.push({ layer: 'vent', name: 'Hällfläkt – kanal ut genom väggen', color: C.av, shape: { t: 'pipe', a: pts[i - 1], b: pts[i], d: 150 } } as CPart);
      box('Fasadgaller hällfläkt', d.out, d.along, 280, 40, zo - 90, zo + 90, '#3a3f45');
    }
  });
  // Uteluftsdon i torra rum (frånluftssystem)
  let wallVents = 0;
  if (!ftx)
    floors.forEach((_, fi) => {
      for (const x of supplyRooms.filter((s) => s.fi === fi)) {
        const ne = nearestEdge(x.r.inner, x.r.label, x.r.zoneEdges);
        box(`Uteluftsdon ${x.r.name}`, ne.p, sub(ne.b, ne.a), 300, 60, E(fi) + FH(fi) - 250, E(fi) + FH(fi) - 100, C.ute);
        wallVents++;
      }
    });

  // ---------- Uppvärmning ----------
  const hasVp = set.heat === 'luftvatten' || set.heat === 'bergvarme' || set.heat === 'fjarrvarme';
  const pvp = placeEquip(house, 'varmepump', add(Up, mul(spot.along, 750)), spot.along, spot.inward, {
    floor: floors[vf],
    w: 600,
    d: 650,
    avoid: [...(vf === uf ? [{ key: 'aggregat', c: Up, along: spot.along, front: spot.inward, w: 600, d: 600 }] : []), ...othersOn(vf)],
  });
  const vpAt = hasVp ? pvp.c : add(Up, mul(spot.along, 750));
  const zv = E(vf);
  if (set.heat === 'luftvatten' || set.heat === 'bergvarme') {
    const vpName = set.heat === 'bergvarme' ? 'Bergvärmepump' : 'Värmepump – inomhusdel med varmvattenberedare';
    box(vpName, vpAt, pvp.along, 600, 650, zv, zv + 1800, C.vp);
    eq.push({ key: 'varmepump', label: set.heat === 'bergvarme' ? 'Bergvärmepump' : 'Värmepump (inomhusdel)', floorId: floors[vf].id, c: vpAt, along: pvp.along, front: pvp.front, w: 600, d: 650, z0: zv, z1: zv + 1800, color: C.vp, locked: pvp.locked });
    if (contour) {
      const ne0 = nearestEdge(contour, vpAt);
      const u0 = normalize(sub(ne0.b, ne0.a));
      let n0 = leftNormal(u0);
      if (pointInPolygon(add(ne0.p, mul(n0, 200)), contour)) n0 = mul(n0, -1);
      const ne = ne0;
      const n = n0;
      if (set.heat === 'luftvatten') {
        const pod = placeEquip(house, 'utedel', add(ne0.p, mul(n0, 900)), u0, n0);
        const o = pod.c;
        // Rören går ut genom fasaden närmast utedelen
        const wallPt = pod.locked ? nearestEdge(contour, o).p : ne0.p;
        box('Värmepump – utedel', o, pod.along, 1000, 450, 300, 1150, C.vp);
        eq.push({ key: 'utedel', label: 'Värmepumpens utedel', floorId: L0.id, c: o, along: pod.along, front: pod.front, w: 1000, d: 450, z0: 300, z1: 1150, color: C.vp, locked: pod.locked });
        // Står värmepumpen på en annan våning går rören ut genom fasaden där och ner (eller upp) till utedelen
        duct('Köldmedierör/vattenrör till utedelen', [v3(vpAt, zv + 400), ...lRoute(vpAt, wallPt).map((p) => v3(p, zv + 400)), v3(o, zv + 400), v3(o, E(0) + 400)], 40, '#777');
      } else {
        const b = add(ne.p, mul(n, 5000));
        duct('Kollektorslang till borrhål', [v3(vpAt, zv + 300), ...lRoute(vpAt, ne.p).map((p) => v3(p, zv + 300)), v3(ne.p, -800), v3(b, -800), v3(b, -4000)], 60, '#777');
      }
    }
  } else if (set.heat === 'fjarrvarme') {
    box('Fjärrvärmecentral', vpAt, pvp.along, 600, 500, zv + 300, zv + 1300, C.vp);
    eq.push({ key: 'varmepump', label: 'Fjärrvärmecentral', floorId: floors[vf].id, c: vpAt, along: pvp.along, front: pvp.front, w: 600, d: 500, z0: zv + 300, z1: zv + 1300, color: C.vp, locked: pvp.locked });
  }

  // ---------- Värme i rummen: golvvärmeslingor eller element under fönstren ----------
  let gvArea = 0;
  let gvUpperArea = 0;
  let radiators = 0;
  let loopLen = 0;
  const loopColor = heat.hydronic ? '#e0703f' : '#d9a03f';
  const GV = { fram: '#d64a35', retur: '#9c5a2e' };
  const loopsPerFloor = new Map<number, number>();
  const zonesByFloor = new Map<number, { r: Room; zn: Rect; name: string }[]>();
  /** Del som bara syns när våningen är vald */
  const gp = (name: string, pts: V3[], d: number, color: string, fi: number) => {
    for (let i = 0; i < pts.length - 1; i++) {
      if (Math.hypot(pts[i].x - pts[i + 1].x, pts[i].y - pts[i + 1].y, pts[i].z - pts[i + 1].z) < 1) continue;
      res.parts.push({ layer: 'vent', name, color, shape: { t: 'pipe', a: pts[i], b: pts[i + 1], d }, floorId: floors[fi].id, activeOnly: true } as CPart);
    }
  };
  // Golvvärmefördelare: en per våning med vattenburen golvvärme. På bottenvåningen intill värmekällan
  // (oftast i teknikrummet), på övriga våningar helst i teknik, tvätt, förråd eller hall.
  const manifolds = new Map<number, { p: Point; along: Point; inward: Point }>();
  const srcIsVp = set.heat === 'luftvatten' || set.heat === 'bergvarme' || set.heat === 'fjarrvarme';
  const src = srcIsVp ? vpAt : Up;
  const sf = srcIsVp ? vf : uf;
  if (heat.hydronic)
    floors.forEach((f, fi) => {
      if (floorHeating(f) !== 'golvvarme') return;
      const obst = [
        ...(f.furniture ?? []).map((fu) => ({ c: fu.center, r: Math.max(fu.w, fu.d) / 2 })),
        ...(fi === 0 ? obstacles : othersOn(fi).map((o) => ({ c: o.c, r: 700 }))),
        ...(fi === uf ? [{ c: Up, r: 650 }] : []),
        ...(fi === vf ? [{ c: vpAt, r: 650 }] : []),
      ];
      const room =
        fi === 0
          ? uRoom
          : (pickRoom(rooms[fi], ['teknik', 'tvatt', 'kladkammare', 'forrad', 'hall']) ??
            rooms[fi].find((r) => pointInPolygon(src, r.outline)) ??
            rooms[fi].slice().sort((a, b) => b.area - a.area)[0]);
      if (!room) return;
      const sp0 = freeSpot(room, obst, doorsOf(f), 700);
      const pg = placeEquip(house, 'gvf:' + f.id, add(sp0.p, mul(sp0.inward, 90)), sp0.along, sp0.inward, { floor: f, w: 600, d: 150 });
      const sp = { along: pg.along, inward: pg.front };
      const M = pg.c;
      manifolds.set(fi, { p: M, along: sp.along, inward: sp.inward });
      box(fi === 0 ? 'Golvvärmefördelare med shunt' : 'Golvvärmefördelare', M, sp.along, 600, 150, E(fi) + 150, E(fi) + 750, '#e9e4dc');
      eq.push({ key: 'gvf:' + f.id, label: 'Golvvärmefördelare ' + f.name.toLowerCase(), floorId: f.id, c: M, along: sp.along, front: sp.inward, w: 600, d: 150, z0: E(fi) + 150, z1: E(fi) + 750, color: '#e9e4dc', locked: pg.locked });
      // Matning från värmekällan: på bottenvåningen längs golvet, upp genom bjälklaget till övriga våningar
      for (const [k, col] of [
        [0, GV.fram],
        [60, GV.retur],
      ] as const) {
        const a = add(src, { x: k, y: k });
        const b = add(M, { x: k, y: k });
        const z = fi === 0 ? E(0) + 250 : E(fi) - 150;
        let pts: V3[];
        if (fi === sf && fi === 0) pts = [v3(a, z), ...lRoute(a, b).map((p) => v3(p, z)), v3(b, E(fi) + 300)];
        else if (fi === sf) {
          // Samma våning som värmekällan (ovanför bottenvåningen): i bjälklaget under golvet
          const r = insideRoutes(a, b, buildingFootprint(f).outer, rooms[fi].map((r) => r.label))[0];
          pts = [v3(a, E(sf) + 250), ...r.map((p) => v3(p, z)), v3(b, E(fi) + 300)];
        } else {
          // Längs värmekällans våning (i golvet) till ett schakt, genom bjälklaget, fram till fördelaren
          const R = add(riserPoint(src, buildingFootprint(floors[fi]).outer), { x: k, y: k });
          const up = insideRoutes(R, b, buildingFootprint(f).outer, rooms[fi].map((r) => r.label))[0];
          pts = [v3(a, E(sf) + 250), ...lRoute(a, R).map((p) => v3(p, E(sf) - 100)), ...up.map((p) => v3(p, z)), v3(b, E(fi) + 300)];
        }
        duct(k ? 'Golvvärme – matning retur' : 'Golvvärme – matning fram', pts, 28, col);
      }
    });
  floors.forEach((f, fi) => {
    const mode = floorHeating(f);
    for (const r of rooms[fi]) {
      if (r.area < 2) continue;
      if (mode === 'golvvarme') {
        gvArea += r.area;
        if (fi > 0) gvUpperArea += r.area;
        // Rummet delas i zoner om högst ca 20 m² (ca 100 m rör) – en snäckslinga per zon
        const zs = heatZones(r.inner);
        const list = zonesByFloor.get(fi) ?? [];
        zs.forEach((zn, k) => list.push({ r, zn, name: `Golvvärme ${r.name.toLowerCase()}${zs.length > 1 ? ` slinga ${k + 1}` : ''}` }));
        zonesByFloor.set(fi, list);
      } else {
        // Element under varje fönster i rummet, annars ett på längsta väggen
        const wins = f.openings.filter((o) => o.kind === 'fonster');
        let placed = 0;
        for (const o of wins) {
          const w = f.walls.find((x) => x.id === o.wallId);
          if (!w) continue;
          const u = normalize(sub(w.b, w.a));
          const c = add(w.a, mul(u, o.offset));
          const n0 = leftNormal(u);
          const side = [1, -1].find((s) => pointInPolygon(add(c, mul(n0, s * (w.thickness / 2 + 150))), r.outline));
          if (!side) continue;
          const p = add(c, mul(n0, side * (w.thickness / 2 + 60)));
          box(`Element ${r.name.toLowerCase()}`, p, u, Math.min(o.width, 1400), 100, E(fi) + 150, E(fi) + 650, '#f4f4f0');
          placed++;
        }
        if (!placed) {
          const ne = longestEdge(r.inner);
          const u = normalize(sub(ne.b, ne.a));
          let n0 = leftNormal(u);
          const mid = add(ne.a, mul(u, dist(ne.a, ne.b) / 2));
          if (!pointInPolygon(add(mid, mul(n0, 100)), r.inner)) n0 = mul(n0, -1);
          box(`Element ${r.name.toLowerCase()}`, add(mid, mul(n0, 60)), u, Math.min(1000, dist(ne.a, ne.b) - 400), 100, E(fi) + 150, E(fi) + 650, '#f4f4f0');
          placed = 1;
        }
        radiators += placed;
      }
    }
  });
  for (const [fi, zones] of zonesByFloor) {
    const z = E(fi) - (fi === 0 ? 70 : 30);
    const Mf = heat.hydronic ? manifolds.get(fi) : undefined;
    const items = zones.map((it) => ({ ...it, entry: nearestOnRect(it.zn, Mf?.p ?? rectCenter(it.zn)), lane: 0, du: 0, dn: 0, dS: 0, dR: 0 }));
    if (Mf) {
      const { p: M, along: u, inward: n } = Mf;
      const rel = (p: Point) => ({ u: (p.x - M.x) * u.x + (p.y - M.y) * u.y, n: (p.x - M.x) * n.x + (p.y - M.y) * n.y });
      // Spåren vid fördelaren sorteras efter åt vilket håll slingan ligger – då behöver inga ledningar korsas
      items.sort((a, b) => rel(a.entry).u - rel(b.entry).u);
      const P = items.length;
      items.forEach((it, i) => {
        it.lane = (i - (P - 1) / 2) * 100;
        it.du = rel(it.entry).u;
        it.dn = rel(it.entry).n;
      });
      // Den som svänger åt vänster och ligger längst ut svänger först (närmast väggen), likaså åt höger
      const left = items.filter((it) => it.du < it.lane - 40).sort((a, b) => a.lane - b.lane);
      const right = items.filter((it) => it.du > it.lane + 40).sort((a, b) => b.lane - a.lane);
      left.forEach((it, r) => {
        it.dS = 150 + r * 130;
        it.dR = it.dS + 60;
      });
      right.forEach((it, r) => {
        it.dR = 150 + r * 130;
        it.dS = it.dR + 60;
      });
      for (const it of items) if (!left.includes(it) && !right.includes(it)) it.dS = it.dR = Math.max(150, it.dn - 100);
    }
    const W = (uc: number, nc: number) => (Mf ? add(add(Mf.p, mul(Mf.along, uc)), mul(Mf.inward, nc)) : { x: 0, y: 0 });
    const relU = (p: Point) => (Mf ? (p.x - Mf.p.x) * Mf.along.x + (p.y - Mf.p.y) * Mf.along.y : 0);
    const loops = new Map(
      items.map((it) => {
        const a = counterflowSpiral(it.zn, it.entry, 250);
        if (!Mf || a.length < 2 || relU(a[0]) < relU(a[a.length - 1])) return [it, a] as const;
        const b = counterflowSpiral(it.zn, it.entry, 250, true);
        return [it, b.length >= 2 && relU(b[0]) < relU(b[b.length - 1]) ? b : a] as const;
      }),
    );
    for (const it of items) {
      const loop = loops.get(it)!;
      if (loop.length < 2) continue;
      gp(it.name, loop.map((p) => v3(p, z)), 20, loopColor, fi);
      loopLen += loop.reduce((acc, p, i) => (i ? acc + dist(p, loop[i - 1]) : acc), 0);
    }
    if (!Mf) continue;
    // Fram- och returledningar i egna spår tillbaka till fördelaren. Flera dragningsordningar och sätt
    // provas – varje ledning väljer den svänghöjd som korsar minst – och den bästa helheten används.
    const nOf = (p: Point) => (p.x - Mf.p.x) * Mf.inward.x + (p.y - Mf.p.y) * Mf.inward.y;
    const routed = items.filter((it) => loops.get(it)!.length >= 2);
    const nested = [
      ...routed.filter((it) => it.du < it.lane - 40).sort((x, y) => x.lane - y.lane),
      ...routed.filter((it) => it.du > it.lane + 40).sort((x, y) => y.lane - x.lane),
      ...routed.filter((it) => Math.abs(it.du - it.lane) <= 40),
    ];
    const orders = [nested, nested.slice().reverse(), routed.slice().sort((x, y) => Math.abs(x.dn) - Math.abs(y.dn)), routed.slice().sort((x, y) => Math.abs(y.dn) - Math.abs(x.dn))];
    const attempt = (order: typeof routed, together: boolean) => {
      const placed: [Point, Point][] = [];
      const crossings = (pl: Point[]) => {
        let c = 0;
        for (let i = 0; i < pl.length - 1; i++) for (const [p, q] of placed) if (segCross(pl[i], pl[i + 1], p, q)) c++;
        return c;
      };
      const put = (pl: Point[]) => {
        for (let i = 0; i < pl.length - 1; i++) placed.push([pl[i], pl[i + 1]]);
      };
      let total = 0;
      const out: { it: (typeof routed)[number]; sup: Point[]; ret: Point[] }[] = [];
      for (const it of order) {
        const loop = loops.get(it)!;
        const goesLeft = it.du < it.lane;
        const cands: number[] = [];
        for (let d = 40; d <= Math.max(400, Math.abs(it.dn) + 400); d += 60) cands.push(d);
        cands.push(nOf(loop[0]), nOf(loop[loop.length - 1]));
        // Sista biten går rakt (vinkelrätt) in till slingans början och slut
        const uS = relU(loop[0]);
        const uR = relU(loop[loop.length - 1]);
        const mkS = (d: number) => [W(it.lane - 30, 0), W(it.lane - 30, d), W(uS, d), loop[0]];
        const mkR = (d: number) => [loop[loop.length - 1], W(uR, d), W(it.lane + 30, d), W(it.lane + 30, 0)];
        if (together) {
          let best: { sup: Point[]; ret: Point[]; c: number; d: number } | null = null;
          for (const d of cands) {
            const sup = mkS(goesLeft ? d : d + 60);
            const ret = mkR(goesLeft ? d + 60 : d);
            const c = crossings(sup) + crossings(ret) + (segCrossAny(sup, ret) ? 1 : 0);
            if (!best || c < best.c || (c === best.c && Math.abs(d - it.dS) < Math.abs(best.d - it.dS))) best = { sup, ret, c, d };
          }
          put(best!.sup);
          put(best!.ret);
          total += best!.c;
          out.push({ it, sup: best!.sup, ret: best!.ret });
        } else {
          const pick = (make: (d: number) => Point[], pref: number) => {
            let best: { pl: Point[]; c: number; d: number } | null = null;
            for (const d of cands) {
              const pl = make(d);
              const c = crossings(pl);
              if (!best || c < best.c || (c === best.c && Math.abs(d - pref) < Math.abs(best.d - pref))) best = { pl, c, d };
            }
            put(best!.pl);
            total += best!.c;
            return best!;
          };
          const sup = pick(mkS, it.dS);
          const ret = pick(mkR, goesLeft ? sup.d + 60 : sup.d - 60);
          out.push({ it, sup: sup.pl, ret: ret.pl });
        }
      }
      return { out, total };
    };
    let bestRun: ReturnType<typeof attempt> | null = null;
    for (const order of orders)
      for (const together of [true, false]) {
        const r = attempt(order, together);
        if (!bestRun || r.total < bestRun.total) bestRun = r;
        if (bestRun.total === 0) break;
      }
    for (const { it, sup, ret } of bestRun?.out ?? []) {
      gp(`${it.name} – framledning`, [v3(sup[0], E(fi) + 200), ...sup.map((p) => v3(p, z))], 20, GV.fram, fi);
      gp(`${it.name} – returledning`, [...ret.map((p) => v3(p, z)), v3(ret[ret.length - 1], E(fi) + 200)], 20, GV.retur, fi);
      loopsPerFloor.set(fi, (loopsPerFloor.get(fi) ?? 0) + 1);
    }
  }
  const radShare = atemp > 0 ? 1 - gvArea / atemp : 0;

  // ---------- Energiberäkning ----------
  const fp = floors.map((f) => buildingFootprint(f));
  const fpArea = (i: number) => (fp[i].outer.reduce((s, p) => s + Math.abs(area(p)), 0) - fp[i].holes.reduce((s, p) => s + Math.abs(area(p)), 0)) / 1e6;
  let wallA = 0;
  let winA = 0;
  let doorA = 0;
  floors.forEach((f, fi) => {
    const h = (FH(fi) + (fi < floors.length - 1 ? JOIST : 0)) / 1000;
    for (const w of f.walls) {
      if (w.kind !== 'yttervagg') continue;
      // Väggar runt ett uterum hör inte till klimatskalet – bara den mot huset gör det
      const u = normalize(sub(w.b, w.a));
      const mid = add(w.a, mul(u, wallLength(w) / 2));
      const nn = leftNormal(u);
      const heated = [1, -1].some((sg) => rooms[fi].some((r) => pointInPolygon(add(mid, mul(nn, sg * (w.thickness / 2 + 120))), r.outline)));
      if (!heated) continue;
      wallA += (wallLength(w) / 1000) * h;
      for (const o of f.openings.filter((x) => x.wallId === w.id)) {
        const a = (o.width * o.height) / 1e6;
        if (o.kind === 'fonster' || (o.kind === 'skjutdorr' && (o.model ?? 'glas') === 'glas')) winA += a;
        else doorA += a;
      }
    }
  });
  wallA -= winA + doorA;
  const uterumArea = (fi: number) => [...uterum, ...carports].filter((x) => x.fi === fi).reduce((s, x) => s + x.r.area, 0);
  const groundA = Math.max(0, fpArea(0) - uterumArea(0));
  let roofA = 0;
  floors.forEach((_, fi) => (roofA += Math.max(0, fpArea(fi) - (fi + 1 < floors.length ? fpArea(fi + 1) : 0) - uterumArea(fi))));
  // Takfönstren är hål i taket, inte i väggarna
  const skyA = builtRoofWindows(house).reduce((s, w) => s + (w.rw.width * w.rw.length) / 1e6, 0);
  roofA = Math.max(0, roofA - skyA);
  winA += skyA;
  const UA = U.vagg * wallA + U.tak * roofA + U.golv * groundA + U.fonster * winA + U.dorr * doorA;
  const Aom = wallA + roofA + groundA + winA + doorA;
  const Um = (UA * 1.15) / Math.max(1, Aom); // +15 % köldbryggor
  const eta = ftx ? 0.8 : 0;
  const Hvent = total * 1.2 * (1 - eta) + 0.04 * atemp * 1.2; // ventilation + läckage (W/K)
  const H = UA * 1.15 + Hvent;
  const heatNeed = (H * clim.gt) / 1000; // kWh/år
  // Frånluftsvärmepumpen tar värme ur frånluften – räknas som värmepump med lägre verkningsgrad
  const tvv = 20 * atemp;
  const fanPower = (ftx ? 1.5 : 0.6) * (total / 1000); // kW (SFP · flöde)
  const fastEl = fanPower * 8760 + (heat.hydronic ? 250 : 0);
  // Element kräver högre framledningstemperatur än golvvärme – värmepumpen blir mindre effektiv
  const scop = heat.scop > 1 ? heat.scop - 0.4 * radShare : heat.scop;
  const delivHeat = heatNeed / scop;
  const delivTvv = tvv / heat.scopHw;
  const bought = delivHeat + delivTvv + fastEl;
  const ep = ((delivHeat / clim.fgeo + delivTvv) * heat.pef + fastEl * 1.8) / Math.max(1, atemp);
  const epLimit = atemp > 130 ? 90 : atemp > 90 ? 95 : atemp > 50 ? 100 : Infinity;
  res.energy = { heat: delivHeat + delivTvv, el: fastEl, atemp, system: heat.id, ep, epLimit: Number.isFinite(epLimit) ? epLimit : undefined };

  // ---------- Mängder ----------
  const q = (group: string, item: string, unit: QtyLine['unit'], qty: number, note?: string) => {
    if (qty > 0) res.qty.push({ layer: 'vent', group, item, unit, qty: r1(qty), note });
  };
  q('Ventilation', ftx ? `FTX-aggregat för ca ${Math.round(total)} l/s` : set.heat === 'fvp' ? `Frånluftsvärmepump för ca ${Math.round(total)} l/s` : `Frånluftsfläkt för ca ${Math.round(total)} l/s`, 'st', 1);
  for (const [d, l] of [...len.entries()].sort((a, b) => a[0] - b[0])) if (d >= 100) q('Ventilation', `Spirokanal Ø${d}`, 'm', (l / 1000) * 1.1);
  q('Ventilation', 'Böjar och T-rör', 'st', bends);
  q('Ventilation', 'Ljuddämpare', 'st', ftx ? 2 : 1);
  q('Ventilation', 'Tilluftsdon', 'st', supplyList.length);
  q('Ventilation', 'Frånluftsdon', 'st', exhaustRooms.length);
  q('Ventilation', 'Uteluftsdon (väggventiler)', 'st', wallVents);
  q('Ventilation', 'Överluftsdon/springa under dörrar', 'st', floors.reduce((s, f) => s + doorsOf(f).length, 0));
  q('Ventilation', 'Takhuv för avluft + väggaller för uteluft', 'st', ftx ? 2 : 1);
  q('Ventilation', 'Köksfläkt med egen kanal', 'st', hoods);
  q('Ventilation', 'Häll med inbyggd fläkt (merkostnad mot en vanlig häll)', 'st', hobs);
  q('Ventilation', 'Kolfilter till hällfläkt, med luftväg genom sockeln', 'st', hobs - hobOut);
  q('Ventilation', 'Hällfläktens kanal, platt 220×90 mm', 'm', (hobLen / 1000) * 1.1, 'Tillverkarens eget kanalsystem');
  q('Ventilation', 'Hällfläktens kanal: böjar', 'st', hobBends);
  q('Ventilation', 'Fasadgaller med backspjäll till hällfläkt', 'st', hobOut);
  q('Ventilation', 'Isolering av kanaler på kall vind (100 mm)', 'm', (atticLen / 1000) * 1.1);
  if (heat.hydronic) {
    q('Uppvärmning', heat.label, 'st', 1);
    q('Uppvärmning', 'Golvvärmerör PEX 17 (c/c 200)', 'm', gvArea * 5);
    q('Uppvärmning', 'Spårskivor/värmefördelningsplåtar (golvvärme på bjälklag)', 'm²', gvUpperArea);
    for (const [fi, n] of loopsPerFloor) q('Uppvärmning', `Golvvärmefördelare ${floors[fi].name.toLowerCase()} (${n} slingor)`, 'st', 1, fi === 0 ? 'Med shuntgrupp och pump' : 'Matas från bottenvåningens shunt');
    q('Uppvärmning', 'Radiatorer (vattenburna) med termostatventil', 'st', radiators);
    q('Uppvärmning', 'Radiatorrör PEX 15 i skyddsrör', 'm', radiators * 9);
    q('Uppvärmning', 'Rumstermostater (golvvärme)', 'st', gvArea ? rooms.flat().filter((r) => r.area > 4 && floorHeating(floors[rooms.findIndex((rs) => rs.includes(r))]) === 'golvvarme').length : 0);
  } else {
    q('Uppvärmning', 'Elgolvvärme (värmekabel/folie) med termostat', 'm²', gvArea);
    q('Uppvärmning', 'Elradiatorer med termostat', 'st', radiators);
  }
  void loopLen;

  // ---------- Texter ----------
  const fmt = (n: number) => Math.round(n).toLocaleString('sv-SE');
  res.summary = `${ftx ? 'FTX' : 'Frånluft'} ${Math.round(total)} l/s · ${heat.label} · ca ${fmt(ep)} kWh/m²·år`;
  res.notes.push({
    level: 'info',
    text: `Energi (uppskattning, ${clim.label}): Atemp ${sv(atemp)} m², Um ${Um.toFixed(2).replace('.', ',')} W/m²K. Uppvärmningsbehov ca ${fmt(heatNeed)} kWh/år, varmvatten ca ${fmt(tvv)} kWh/år. Köpt energi ca ${fmt(bought)} kWh/år. Primärenergital ca ${fmt(ep)} kWh/m²·år${Number.isFinite(epLimit) ? ` – BBR-kravet för småhus i den storleken är ${epLimit}` : ''}.`,
  });
  if (ep > epLimit) res.notes.push({ level: 'warn', text: `Primärenergitalet (${fmt(ep)}) ligger över BBR-kravet (${epLimit} kWh/m²·år). Välj värmepump och FTX, mindre fönsterytor eller bättre isolering.` });
  if (Um > 0.3) res.notes.push({ level: 'warn', text: `Um ${Um.toFixed(2).replace('.', ',')} W/m²K är över BBR:s gräns 0,30 – minska glasytan eller isolera bättre.` });
  res.notes.push({
    level: 'info',
    text: `Luftflöde: minst 0,35 l/s per m² enligt BBR = ${Math.round(minTotal)} l/s. Frånluft: ${exhaustRooms.map((x) => `${(x.label ?? x.r.name).toLowerCase()} ${Math.round(x.q)}`).join(', ')} l/s.${ftx ? ` Tilluft: ${supplyRooms.map((x) => `${x.r.name.toLowerCase()} ${Math.round(x.q)}`).join(', ')} l/s.` : ''}`,
  });
  res.notes.push({ level: 'info', text: 'Siffrorna är grova uppskattningar för att jämföra alternativ. Den riktiga energiberäkningen och ventilationsprojekteringen görs av konstruktör/energiexpert – de krävs för bygglovet och slutsamrådet.' });
  if (set.heat === 'fvp' && ftx) res.notes.push({ level: 'warn', text: 'Frånluftsvärmepump hör ihop med frånluftsventilation (F). Med FTX väljer man oftast luft/vatten eller bergvärme.' });
  if (set.heat === 'luftvatten' || set.heat === 'bergvarme')
    res.notes.push({ level: 'info', text: 'Värmepumpens inomhusdel har ofta inbyggd varmvattenberedare – då behövs ingen separat beredare i VA.' });
  res.notes.push({
    level: 'info',
    text: `Värme per våning: ${floors.map((f) => `${f.name.toLowerCase()} ${floorHeating(f) === 'golvvarme' ? 'golvvärme' : 'element'}`).join(', ')}. Ändras under "Värme per våning".${radShare > 0 && heat.scop > 1 ? ' Element kräver högre vattentemperatur än golvvärme, så värmepumpen arbetar något sämre – det är medräknat.' : ''}`,
  });
  if (uterum.length)
    res.notes.push({
      level: 'info',
      text: `${uterum.map((x) => x.r.name).join(', ')} är ouppvärmt: ingen värme eller ventilation, och räknas inte in i Atemp. Väggen, fönstren och dörren mellan huset och uterummet ska vara lika välisolerade som en vanlig yttervägg – det är där klimatskalet går.`,
    });
  // Uppvärmt garage: en del av klimatskalet
  for (const [fi, rs] of allRooms.entries())
    for (const r of rs.filter((x) => x.type === 'garage')) {
      const cold = floors[fi].walls.filter((w) => r.wallIds?.includes(w.id) && (w.kind === 'kallvagg' || w.kind === 'oppen'));
      res.notes.push({
        level: cold.length ? 'warn' : 'info',
        text: cold.length
          ? `${r.name} är uppvärmt men har oisolerade väggar eller öppna sidor. Ett uppvärmt garage ska ha isolerade ytterväggar (välj väggtyp Yttervägg) och en isolerad garageport – annars går värmen rakt ut.`
          : `${r.name} är uppvärmt: det räknas in i Atemp och energiberäkningen, ligger på husets isolerade platta och får värme och frånluft (avgaser och fukt). Välj en isolerad garageport. Garaget räknas inte som boyta.`,
      });
    }
  if (hobs > hobOut) res.notes.push({ level: 'info', text: 'Hällfläkt med kolfilter: luften renas och går tillbaka ut i köket, oftast genom sockeln. Fukten från matlagningen blir kvar, så kökets frånluftsdon behövs.' });
  if (hobOut) {
    res.notes.push({ level: 'info', text: `Hällfläkt med kanal ut: på full fart suger den ut ungefär 500–600 m³/h (140–170 l/s), medan husets ventilation är ${Math.round(total)} l/s. Lika mycket luft måste komma in, till exempel genom ett eget uteluftsintag. Koppla den inte till ${ftx ? 'FTX-aggregatet' : 'husets frånluft'} om inte tillverkaren tillåter det.` });
    res.notes.push({ level: 'info', text: 'Hällfläktens kanal går under golvet. På bottenvåningen måste den ligga på plats innan plattan gjuts, och på en övervåning ska den få plats i bjälklaget. Följ tillverkarens regler för längd och böjar.' });
    if (hasFireplace(house)) res.notes.push({ level: 'warn', text: 'Hällfläkten blåser ut luft och huset har en eldstad. Kommer det inte in nog med luft kan rök sugas in i huset. Stäm av med sotaren och ventilationsfirman, eller välj kolfilter.' });
  }
  if (hobBlocked) res.notes.push({ level: 'warn', text: 'En hällfläkt ska ha kanal ut, men det finns ingen fri yttervägg att dra den till. Välj kolfilter eller flytta hällen.' });
  if (set.heat === 'bergvarme') res.notes.push({ level: 'info', text: 'Bergvärme kräver anmälan/tillstånd hos kommunen för borrhålet (ofta 100–200 m djupt).' });
  if (atticLen > 0) res.notes.push({ level: 'info', text: 'Kanaler på kall vind ska isoleras (minst 100 mm) så att de inte kondenserar eller kyler tilluften.' });
  if (!exhaustRooms.some((x) => x.r.type !== 'kladkammare' && EXHAUST[x.r.type])) res.notes.push({ level: 'info', text: 'Inga våtrum eller kök är markerade – frånluften har lagts i det största rummet. Ange rumstyper så blir ventilationen rätt.' });
  res.steps = [
    'Ventilationsprojektering: flöden per rum, aggregat och kanaldragning (ofta av leverantören).',
    'Under stomresningen: plats för kanaler i sänkt tak/inklädnader och på vinden, håltagning för takhuv och väggaller.',
    'Kanaler monteras och isoleras på vinden. Ljuddämpare närmast aggregatet.',
    heat.hydronic
      ? `${gvArea ? 'Golvvärmerör läggs i plattan före gjutning och i spårskivor på våningar med golvvärme. ' : ''}${radiators ? 'Radiatorrör dras till elementen innan väggarna kläs. ' : ''}Fördelare och värmepump/fjärrvärmecentral monteras.`
      : 'Elvärme monteras rum för rum med termostater.',
    'Don monteras och flödena injusteras. OVK (obligatorisk ventilationskontroll) görs innan huset tas i bruk.',
  ];
  return res;
}


function longestEdge(poly: Point[]) {
  let best = { a: poly[0], b: poly[1 % poly.length], l: -1 };
  poly.forEach((a, i) => {
    const b = poly[(i + 1) % poly.length];
    const l = dist(a, b);
    if (l > best.l) best = { a, b, l };
  });
  return best;
}


interface Rect {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}
const rectCenter = (r: Rect): Point => ({ x: (r.minX + r.maxX) / 2, y: (r.minY + r.maxY) / 2 });

/** Punkten på rektangelns kant närmast p */
function nearestOnRect(r: Rect, p: Point): Point {
  const pts = [
    { x: r.minX, y: r.minY },
    { x: r.maxX, y: r.minY },
    { x: r.maxX, y: r.maxY },
    { x: r.minX, y: r.maxY },
  ];
  let best = { p: pts[0], d: Infinity };
  pts.forEach((a, i) => {
    const pr = projectOnSegment(p, a, pts[(i + 1) % 4]);
    if (pr.dist < best.d) best = { p: pr.point, d: pr.dist };
  });
  return best.p;
}

/**
 * Golvvärmezoner: rummet delas i rektanglar (rätvinkliga rum) och varje rektangel i bitar om högst
 * ca 20 m² – det motsvarar ca 100 m rör, en slinga.
 */
function heatZones(poly: Point[]): Rect[] {
  const uniq = (v: number[]) => [...new Set(v.map((x) => Math.round(x)))].sort((a, b) => a - b);
  const xs = uniq(poly.map((p) => p.x));
  const ys = uniq(poly.map((p) => p.y));
  const rectilinear = poly.every((p, i) => {
    const q = poly[(i + 1) % poly.length];
    return Math.abs(p.x - q.x) < 2 || Math.abs(p.y - q.y) < 2;
  });
  let rects: Rect[] = [];
  if (!rectilinear) rects = [{ minX: xs[0], maxX: xs[xs.length - 1], minY: ys[0], maxY: ys[ys.length - 1] }];
  else {
    const nx = xs.length - 1;
    const ny = ys.length - 1;
    const inside = (i: number, j: number) => pointInPolygon({ x: (xs[i] + xs[i + 1]) / 2, y: (ys[j] + ys[j + 1]) / 2 }, poly);
    const used = Array.from({ length: nx }, () => new Array(ny).fill(false));
    for (let j = 0; j < ny; j++)
      for (let i = 0; i < nx; i++) {
        if (used[i][j] || !inside(i, j)) continue;
        let i2 = i;
        while (i2 + 1 < nx && !used[i2 + 1][j] && inside(i2 + 1, j)) i2++;
        let j2 = j;
        const rowOk = (jj: number) => {
          for (let k = i; k <= i2; k++) if (used[k][jj] || !inside(k, jj)) return false;
          return true;
        };
        while (j2 + 1 < ny && rowOk(j2 + 1)) j2++;
        for (let a = i; a <= i2; a++) for (let b = j; b <= j2; b++) used[a][b] = true;
        rects.push({ minX: xs[i], maxX: xs[i2 + 1], minY: ys[j], maxY: ys[j2 + 1] });
      }
  }
  const out: Rect[] = [];
  for (const r of rects) {
    const w = r.maxX - r.minX;
    const h = r.maxY - r.minY;
    if (Math.min(w, h) < 600) continue;
    const k = Math.max(1, Math.ceil((w * h) / 1e6 / 20));
    for (let i = 0; i < k; i++)
      out.push(
        w >= h
          ? { minX: r.minX + (w * i) / k, maxX: r.minX + (w * (i + 1)) / k, minY: r.minY, maxY: r.maxY }
          : { minX: r.minX, maxX: r.maxX, minY: r.minY + (h * i) / k, maxY: r.minY + (h * (i + 1)) / k },
      );
  }
  return out;
}

/**
 * Snäckslinga (motflöde): framledningen går inåt varv för varv och returen tillbaka utåt mellan
 * varven. Båda ändarna hamnar vid entry – den sida av zonen som ligger närmast fördelaren.
 */
function counterflowSpiral(r: Rect, entry: Point, s: number, flip = false): Point[] {
  const rings: Point[][] = [];
  for (let j = 0; ; j++) {
    const d = s / 2 + j * s;
    const x0 = r.minX + d;
    const x1 = r.maxX - d;
    const y0 = r.minY + d;
    const y1 = r.maxY - d;
    if (x1 - x0 < s * 0.8 || y1 - y0 < s * 0.8) break;
    rings.push([
      { x: x0, y: y0 },
      { x: x1, y: y0 },
      { x: x1, y: y1 },
      { x: x0, y: y1 },
    ]);
  }
  if (!rings.length) return [];
  const sup = rings.filter((_, j) => j % 2 === 0);
  const ret = rings.filter((_, j) => j % 2 === 1).reverse();
  const d1 = flip ? -1 : 1;
  return [...sup.flatMap((ring) => ringPath(ring, entry, d1, s)), ...ret.flatMap((ring) => ringPath(ring, entry, d1 === 1 ? -1 : 1, s))];
}

/** Ett varv runt en ring, öppnat vid punkten närmast e, med en lucka för övergången till nästa varv */
function ringPath(ring: Point[], e: Point, dir: number, gap: number): Point[] {
  const n = ring.length;
  let best = { k: 0, p: ring[0], d: Infinity };
  for (let k = 0; k < n; k++) {
    const pr = projectOnSegment(e, ring[k], ring[(k + 1) % n]);
    if (pr.dist < best.d) best = { k, p: pr.point, d: pr.dist };
  }
  const pts = [best.p];
  if (dir === 1) {
    for (let i = 1; i <= n; i++) pts.push(ring[(best.k + i) % n]);
    const a = ring[best.k];
    const L = dist(a, best.p);
    if (L > gap) pts.push(add(a, mul(normalize(sub(best.p, a)), L - gap)));
  } else {
    for (let i = 0; i < n; i++) pts.push(ring[(best.k - i + n) % n]);
    const b = ring[(best.k + 1) % n];
    const L = dist(b, best.p);
    if (L > gap) pts.push(add(b, mul(normalize(sub(best.p, b)), L - gap)));
  }
  return pts.filter((p, i) => i === 0 || dist(p, pts[i - 1]) > 1);
}

/** Korsar sträckorna ab och cd varandra (inte bara nuddar)? */
function segCross(a: Point, b: Point, c: Point, d: Point): boolean {
  const den = (b.x - a.x) * (d.y - c.y) - (b.y - a.y) * (d.x - c.x);
  if (Math.abs(den) < 1e-9) return false;
  const t = ((c.x - a.x) * (d.y - c.y) - (c.y - a.y) * (d.x - c.x)) / den;
  const u = ((c.x - a.x) * (b.y - a.y) - (c.y - a.y) * (b.x - a.x)) / den;
  return t > 0.001 && t < 0.999 && u > 0.001 && u < 0.999;
}

function segCrossAny(a: Point[], b: Point[]): boolean {
  for (let i = 0; i < a.length - 1; i++) for (let j = 0; j < b.length - 1; j++) if (segCross(a[i], a[i + 1], b[j], b[j + 1])) return true;
  return false;
}
