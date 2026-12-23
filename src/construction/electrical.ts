// El. Räknas fram ur husmodellen:
// – elcentral på en ledig vägg (helst hall/teknikrum), mätarskåp på fasaden och serviskabel i mark
// – takuttag (DCL) i varje rum och strömbrytare innanför dörren på handtagssidan
// – vägguttag längs väggarna enligt en tumregel efter golvytan, extra uttag i kök, bad och tvätt
// – brandvarnare på varje våning, utebelysning och utomhusuttag vid ytterdörrar
// – kablar i VP-rör: i bjälklaget eller installationsskiktet och ner i väggarna
// Automatiska punkter kan tas bort eller flyttas, och egna punkter läggas till (Floor.el).
import { equipFloor, placeEquip, type Equip } from './equipment';
import { add, dist, leftNormal, mul, normalize, pointInPolygon, projectOnSegment, sub } from '../model/geometry';
import { pocketRange } from './framing';
import { floorElevations, floorHeight, sortedFloors } from '../model/levels';
import { JOIST } from '../model/defaults';
import { ceilingHeights } from '../model/roomheight';
import { furnCorners, toPlan } from '../model/furniture';
import { wallDir, wallLength } from '../model/ops';
import { buildingFootprint, detectRooms, roomAt, type Room } from '../model/rooms';
import { solarPeak } from '../model/solar';
import type { ElDevice, ElKind, Floor, House, Point, RoomType, Wall } from '../model/types';
import { isConcrete } from '../model/types';
import { buildPlumbing } from './plumbing';
import { r1, type CPart, type LayerResult, type QtyLine, type V3 } from './types';

const C = {
  kabel: '#e3a21a',
  grov: '#c2571a',
  uttag: '#fbfbf7',
  brytare: '#eeeeea',
  lampa: '#ffe9a3',
  central: '#9aa3ad',
  matare: '#6f7882',
  brand: '#e04b3c',
  ute: '#2f343a',
};

/** Standardhöjd över golvet för en typ av elpunkt */
export const EL_DEFAULT_Z: Record<ElKind, number> = { uttag: 300, brytare: 1040, lampa: 0 };
export const EL_LABEL: Record<ElKind, string> = { uttag: 'Vägguttag', brytare: 'Strömbrytare', lampa: 'Taklampa' };

/** En färdig elpunkt (automatisk eller egen) */
export interface ElPoint {
  /** Unik nyckel: auto:<typ>@x,y eller user:<id> */
  key: string;
  source: 'auto' | 'user';
  userId?: string;
  kind: ElKind;
  name: string;
  at: Point;
  along: Point;
  n: Point;
  /** Höjd över golvet (mm); för taklampor = takhöjden */
  z: number;
  fi: number;
  floorId: string;
  ded?: string;
  out?: boolean;
}

/** Tumregel för antal dubbeluttag efter rumstyp och golvyta (m²) */
function outletCount(type: RoomType, area: number): number {
  switch (type) {
    case 'vardagsrum':
    case 'sovrum':
    case 'kontor':
    case 'ovrigt':
      return Math.max(2, Math.ceil(area / 4));
    case 'kok':
    case 'hall':
      return Math.max(1, Math.ceil(area / 8));
    case 'teknik':
      return 2;
    case 'kladkammare':
    case 'forrad':
    case 'uterum':
      return 1;
    case 'carport':
      return 2; // t.ex. motorvärmare/laddning och ett allmänt uttag
    case 'garage':
      return Math.max(3, Math.ceil(area / 10)); // arbetsbänk, laddning och allmänna uttag
    default:
      return 0; // badrum, wc, tvätt: egna regler
  }
}

const v3 = (p: Point, z: number): V3 => ({ x: p.x, y: p.y, z });

export interface Door {
  w: Wall;
  dir: Point;
  /** Mittpunkt i planen och avstånd från väggens start */
  center: Point;
  off: number;
  width: number;
  /** Var handtaget sitter (mm från väggens start) och åt vilket håll längs väggen */
  latch: number;
  latchSign: number;
}

interface Ctx {
  floors: Floor[];
  E: (fi: number) => number;
  FH: (fi: number) => number;
  /** Takhöjden rakt ovanför en punkt (högre än våningen i ett högt rum eller under snedtak) */
  ceil: (fi: number, p: Point) => number;
  rooms: Room[][];
  /** Elcentralens läge och överkant */
  Cp: Point;
  /** Våningen (index) där elcentralen sitter */
  cf: number;
  cTop: number;
  centralAlong: Point;
  centralFront: Point;
  centralLocked: boolean;
  vaParts: CPart[];
}

function context(house: House): Ctx | null {
  const floors = sortedFloors(house).filter((f) => f.walls.some((w) => w.kind === 'yttervagg'));
  if (!floors.length) return null;
  const elev = floorElevations(house);
  const E = (fi: number) => elev.get(floors[fi].id) ?? 0;
  const FH = (fi: number) => floorHeight(floors[fi]);
  const heights = ceilingHeights(house);
  const ceil = (fi: number, p: Point) => Math.round(heights(floors[fi], p));
  const rooms = floors.map((f) => detectRooms(f).filter((r) => r.type !== 'ute' && r.type !== 'luftrum'));
  const L0 = floors[0];
  const vaParts = buildPlumbing(house).parts.filter((p) => /^Fördelarskåp|^Varmvattenberedare \d/.test(p.name));
  const obstacles = [
    ...(L0.furniture ?? []).map((fu) => ({ c: fu.center, r: Math.max(fu.w, fu.d) / 2 })),
    ...vaParts.map((p) => ({ c: p.shape.t === 'prism' ? p.shape.pts[0] : p.shape.t === 'pipe' ? { x: p.shape.a.x, y: p.shape.a.y } : { x: 0, y: 0 }, r: 700 })),
  ];
  const cRoom = pickRoom(rooms[0], ['hall', 'teknik', 'tvatt', 'forrad', 'kladkammare', 'kok', 'vardagsrum', 'ovrigt']) ?? rooms[0][0];
  if (!cRoom) return null;
  const spot = freeSpot(cRoom, obstacles, doorsOf(L0), 450);
  const cf = equipFloor(house, floors, 'elcentral');
  const pc = placeEquip(house, 'elcentral', add(spot.p, mul(spot.inward, 60)), spot.along, spot.inward, {
    floor: floors[cf],
    w: 450,
    d: 120,
    avoid: (buildPlumbing(house).equipment ?? []).filter((e) => e.floorId === floors[cf].id),
  });
  return { floors, E, FH, ceil, rooms, Cp: pc.c, cf, cTop: E(cf) + 1600, centralAlong: pc.along, centralFront: pc.front, centralLocked: pc.locked, vaParts };
}

/** De automatiska elpunkterna, våning för våning */
function autoPoints(ctx: Ctx): ElPoint[] {
  const out: ElPoint[] = [];
  const { floors, ceil, rooms } = ctx;
  const push = (p: Omit<ElPoint, 'key' | 'source' | 'floorId'>) =>
    out.push({ ...p, key: `auto:${p.kind}@${Math.round(p.at.x)},${Math.round(p.at.y)}`, source: 'auto', floorId: floors[p.fi].id });

  floors.forEach((f, fi) => {
    const doors = doorsOf(f);
    const openingsOn = openingSpans(f);
    // Dubbeldörrar: två dörrar vars handtag möter varandra räknas som en öppning
    const mainDoors = doors.filter((d, i) => !doors.some((o, j) => j < i && o.w.id === d.w.id && Math.abs(o.latch - d.latch) < 100));
    const tall = (f.furniture ?? []).filter((fu) => fu.h > 1200);
    // Delar av väggar där en infälld skjutdörr går in (inga uttag där)
    const pockets = f.openings.flatMap((o) => {
      const pr = pocketRange(o);
      const w = pr && f.walls.find((x) => x.id === o.wallId);
      return pr && w ? [{ c: add(w.a, mul(wallDir(w), (pr[0] + pr[1]) / 2)), r: (pr[1] - pr[0]) / 2 + 150 }] : [];
    });
    for (const room of rooms[fi]) {
      push({ kind: 'lampa', name: `${room.name}: takuttag (DCL)`, at: room.label, along: { x: 1, y: 0 }, n: { x: 0, y: 0 }, z: ceil(fi, room.label), fi });

      // Strömbrytare innanför dörren, bredvid handtaget (förbi andra dörrar och fönster)
      let sw = 0;
      for (const d of mainDoors) {
        if (sw >= 2) break;
        const n0 = leftNormal(d.dir);
        const side = [1, -1].find((s) => pointInPolygon(add(d.center, mul(n0, s * (d.w.thickness / 2 + 150))), room.outline));
        if (!side) continue;
        const s = besideDoor(d, openingsOn.get(d.w.id) ?? [], 140);
        if (s === null) continue;
        const n = mul(n0, side);
        push({ kind: 'brytare', name: `${room.name}: strömbrytare`, at: add(add(d.w.a, mul(d.dir, s)), mul(n, d.w.thickness / 2 + 15)), along: d.dir, n, z: EL_DEFAULT_Z.brytare, fi });
        sw++;
      }

      // Allmänna vägguttag jämnt fördelade längs väggarna
      const want = outletCount(room.type, room.area);
      if (want) {
        const pts = spreadOnWalls(room.inner, want, (p) =>
          doors.some((d) => dist(p, d.center) < d.width / 2 + 200) || pockets.some((k) => dist(p, k.c) < k.r) || tall.some((fu) => pointInPolygon(p, furnCorners(fu))),
          room.zoneEdges,
        );
        for (const { p, along, n } of pts) push({ kind: 'uttag', name: `${room.name}: vägguttag`, at: p, along, n, z: EL_DEFAULT_Z.uttag, fi });
      }

      // Utrustning i rummet
      const inRoom = (f.furniture ?? []).filter((fu) => pointInPolygon(fu.center, room.outline));
      const point = (name: string, fu: (typeof inRoom)[number], local: Point, z: number, ded?: string) => {
        const p = toPlan(fu, local);
        const along = normalize(sub(toPlan(fu, { x: local.x + 1, y: local.y }), p));
        const n = normalize(sub(toPlan(fu, { x: local.x, y: local.y + 1 }), p));
        push({ kind: 'uttag', name: `${room.name}: ${name}`, at: p, along, n, z, fi, ded });
      };
      for (const fu of inRoom) {
        const back = -fu.d / 2 + 30;
        switch (fu.type) {
          case 'kokbank':
            point('uttag över bänk', fu, { x: -fu.w / 4, y: back }, 1100, 'kök');
            point('uttag över bänk', fu, { x: fu.w / 4, y: back }, 1100, 'kök');
            break;
          case 'hornskap':
          case 'hornskaph':
            point('uttag över bänk', fu, { x: (fu.type === 'hornskap' ? 1 : -1) * (fu.w / 4), y: back }, 1100, 'kök');
            break;
          case 'diskbank':
            point('uttag över bänk', fu, { x: fu.w / 2 - 150, y: back }, 1100, 'kök');
            break;
          case 'spis':
          case 'hallflakt':
            point('spisuttag (3-fas)', fu, { x: 0, y: back }, 150, 'Spis/häll (3-fas 16 A)');
            break;
          case 'ugnsskap':
            point('uttag ugn', fu, { x: -150, y: back }, 1700, 'Ugn (16 A)');
            point('uttag mikro', fu, { x: 150, y: back }, 1700);
            break;
          case 'kyl':
            point('uttag kyl/frys', fu, { x: 0, y: back }, 1950);
            break;
          case 'diskmaskin':
            point('uttag diskmaskin', fu, { x: fu.w / 2 + 100, y: back }, 300, 'Diskmaskin');
            break;
          case 'tvattmaskin':
            point('uttag tvättmaskin', fu, { x: 0, y: back }, 1200, 'Tvättmaskin');
            break;
          case 'tvattpelare':
            // Uttagen sitter bredvid pelaren, där de går att nå
            point('uttag tvättmaskin', fu, { x: fu.w / 2 + 100, y: back }, 600, 'Tvättmaskin');
            point('uttag torktumlare', fu, { x: fu.w / 2 + 100, y: back }, 1500, 'Torktumlare');
            break;
          case 'torktumlare':
            point('uttag torktumlare', fu, { x: 0, y: back }, 1200, 'Torktumlare');
            break;
          case 'tvbank':
            point('uttag tv/media', fu, { x: fu.w / 3, y: back }, 300);
            break;
          case 'handfat':
            point('uttag vid spegel', fu, { x: fu.w / 2 + 200, y: back }, 1100);
            break;
        }
      }
    }

    // Ytterdörrar: utebelysning och (vid den första) utomhusuttag
    let socket = false;
    for (const d of mainDoors) {
      if (d.w.kind !== 'yttervagg') continue;
      const n0 = leftNormal(d.dir);
      const outSide = [1, -1].find((s) => !rooms[fi].some((r) => pointInPolygon(add(d.center, mul(n0, s * (d.w.thickness / 2 + 150))), r.outline)));
      if (!outSide) continue;
      const n = mul(n0, outSide);
      const spans = openingsOn.get(d.w.id) ?? [];
      const sl = besideDoor(d, spans, 350);
      if (sl !== null)
        push({ kind: 'lampa', name: 'Utebelysning', at: add(add(d.w.a, mul(d.dir, sl)), mul(n, d.w.thickness / 2 + 60)), along: d.dir, n, z: 2100, fi, out: true });
      if (!socket) {
        const ss = besideDoor(d, [...spans, ...(sl !== null ? [{ off: sl, width: 300 }] : [])], 350);
        if (ss !== null) {
          push({ kind: 'uttag', name: 'Utomhusuttag (IP44)', at: add(add(d.w.a, mul(d.dir, ss)), mul(n, d.w.thickness / 2 + 40)), along: d.dir, n, z: 550, fi, out: true, ded: 'Utomhusuttag (IP44)' });
          socket = true;
        }
      }
    }
  });
  return out;
}

/** Alla elpunkter i huset: automatiska (minus borttagna) plus egna */
export function electricPoints(house: House): ElPoint[] {
  const ctx = context(house);
  if (!ctx) return [];
  return applyEdits(ctx, autoPoints(ctx));
}

function applyEdits(ctx: Ctx, auto: ElPoint[]): ElPoint[] {
  const out: ElPoint[] = [];
  ctx.floors.forEach((f, fi) => {
    const removed = f.el?.removed ?? [];
    for (const p of auto)
      if (p.fi === fi && !removed.some((r) => r.kind === p.kind && dist(r.at, p.at) < 30)) out.push(p);
    for (const d of f.el?.added ?? []) out.push(fromUser(d, fi, f.id, ctx));
  });
  return out;
}

function fromUser(d: ElDevice, fi: number, floorId: string, ctx: Ctx): ElPoint {
  const z = d.kind === 'lampa' && !d.out ? ctx.ceil(fi, d.at) : (d.z ?? EL_DEFAULT_Z[d.kind]);
  const room = roomAtPt(ctx.rooms[fi], d.at);
  return {
    key: `user:${d.id}`,
    source: 'user',
    userId: d.id,
    kind: d.kind,
    name: d.name ?? `${room ? `${room.name}: ` : ''}${EL_LABEL[d.kind].toLowerCase()}`,
    at: d.at,
    along: d.along ?? { x: 1, y: 0 },
    n: d.n ?? { x: 0, y: 0 },
    z,
    fi,
    floorId,
    ded: d.ded,
    out: d.out,
  };
}

const cache = new WeakMap<House, LayerResult>();
export function buildElectrical(house: House): LayerResult {
  const hit = cache.get(house);
  if (hit) return hit;
  const r = buildElectrical0(house);
  cache.set(house, r);
  return r;
}

function buildElectrical0(house: House): LayerResult {
  const res: LayerResult = { id: 'el', title: 'El', summary: 'Rita rum så räknas elen fram', parts: [], qty: [], notes: [], steps: [] };
  const ctx = context(house);
  if (!ctx) return res;
  const { floors, E, FH, rooms, Cp, cf, cTop } = ctx;
  const L0 = floors[0];
  const points = applyEdits(ctx, autoPoints(ctx));

  let cableLen = 0;
  let heavyLen = 0;
  const cable = (name: string, pts: V3[], heavy = false) => {
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      const l = Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
      if (l < 1) continue;
      res.parts.push({ layer: 'el', name, color: heavy ? C.grov : C.kabel, shape: { t: 'pipe', a, b, d: heavy ? 32 : 20 } } as CPart);
      if (heavy) heavyLen += l;
      else cableLen += l;
    }
  };
  const dev = (name: string, c: Point, along: Point, w: number, depth: number, z0: number, z1: number, color: string) => {
    const u = normalize(along);
    const n = leftNormal(u);
    const pts = [
      add(add(c, mul(u, -w / 2)), mul(n, -depth / 2)),
      add(add(c, mul(u, w / 2)), mul(n, -depth / 2)),
      add(add(c, mul(u, w / 2)), mul(n, depth / 2)),
      add(add(c, mul(u, -w / 2)), mul(n, depth / 2)),
    ];
    res.parts.push({ layer: 'el', name, color, shape: { t: 'prism', pts, z0, z1 } });
  };

  // Kablar i taket: i bjälklaget där det finns en våning ovanför, annars i installationsskiktet
  const aboveFp = floors.map((_, fi) => (floors[fi + 1] ? buildingFootprint(floors[fi + 1]).outer : []));
  const under = (fi: number, p: Point) => aboveFp[fi].some((poly) => pointInPolygon(p, poly));
  const ceilZ = (fi: number, route: Point[]) => (route.every((p) => under(fi, p)) ? E(fi) + FH(fi) + JOIST / 2 : E(fi) + FH(fi) - 30);
  // Vägar håller sig inom våningens yta och går helst under våningen ovanför (i bjälklaget)
  const fpOf = floors.map((f) => buildingFootprint(f).outer);
  const viaOf = rooms.map((rs) => rs.map((r) => r.label));
  const route = (fi: number, a: Point, b: Point) => {
    const cands = insideRoutes(a, b, fpOf[fi], viaOf[fi]);
    return cands.find((r) => r.every((p) => under(fi, p))) ?? cands[0];
  };
  /** Kabel längs taket från en punkt till en annan och ner (eller upp) till höjden zTo */
  const feed = (name: string, fi: number, from: Point, to: Point, zTo: number, heavy = false, fromZ?: number) => {
    if (fi !== cf && from === Cp) {
      // Från centralen till en annan våning: längs centralens våning till ett schakt, sedan upp (i taket)
      // eller ner (i bjälklaget under golvet)
      const R = riserPoint(Cp, buildingFootprint(floors[fi]).outer);
      const r0 = route(cf, Cp, R);
      const z0c = fi > cf ? ceilZ(cf, r0) : E(cf) - JOIST / 2;
      const r1 = route(fi, R, to);
      const z1 = ceilZ(fi, r1);
      cable(name, [v3(Cp, fromZ ?? cTop), ...r0.map((p) => v3(p, z0c)), ...r1.map((p) => v3(p, z1)), v3(to, zTo)], heavy);
      return;
    }
    const r = route(fi, from, to);
    const z = ceilZ(fi, r);
    cable(name, [...(fromZ !== undefined ? [v3(from, fromZ)] : []), ...r.map((p) => v3(p, z)), v3(to, zTo)], heavy);
  };

  // ---------- Elcentral och mätarskåp ----------
  dev('Elcentral', Cp, ctx.centralAlong, 450, 120, E(cf) + 400, cTop, C.central);
  const eq: Equip[] = (res.equipment = []);
  eq.push({ key: 'elcentral', label: 'Elcentral', floorId: floors[cf].id, c: Cp, along: ctx.centralAlong, front: ctx.centralFront, w: 450, d: 120, z0: E(cf) + 400, z1: cTop, color: C.central, locked: ctx.centralLocked });
  const contour = buildingFootprint(L0).outer.slice().sort((a, b) => Math.abs(area(b)) - Math.abs(area(a)))[0];
  if (contour) {
    const ne0 = nearestEdge(contour, Cp);
    const u0 = normalize(sub(ne0.b, ne0.a));
    let n0 = leftNormal(u0);
    if (pointInPolygon(add(ne0.p, mul(n0, 200)), contour)) n0 = mul(n0, -1);
    const pm = placeEquip(house, 'matarskap', add(ne0.p, mul(n0, 120)), u0, n0);
    const Mp = pm.c;
    // Kablarna går in genom fasaden närmast mätarskåpet
    const ne = pm.locked ? nearestEdge(contour, Mp) : ne0;
    const n = pm.front;
    dev('Mätarskåp', Mp, pm.along, 400, 200, 900, 1700, C.matare);
    eq.push({ key: 'matarskap', label: 'Mätarskåp', floorId: L0.id, c: Mp, along: pm.along, front: pm.front, w: 400, d: 200, z0: 900, z1: 1700, color: C.matare, locked: pm.locked });
    cable('Serviskabel (från nätägaren)', [v3(Mp, 900), v3(Mp, -700), v3(add(Mp, mul(n, 3000)), -700)], true);
    cable('Matarkabel mätarskåp → elcentral', [v3(Mp, 1500), v3(ne.p, 1500)], true);
    if (cf === 0) feed('Matarkabel mätarskåp → elcentral', 0, ne.p, Cp, cTop, true, 1500);
    else {
      // Centralen på en annan våning: in på bottenvåningen till ett schakt vid centralen och upp eller ner dit
      const R = riserPoint(Cp, buildingFootprint(L0).outer);
      const r = route(0, ne.p, R);
      const z = ceilZ(0, r);
      cable('Matarkabel mätarskåp → elcentral', [v3(ne.p, 1500), ...r.map((p) => v3(p, z)), v3(R, cTop), v3(Cp, cTop)], true);
    }
  }

  // ---------- Elpunkter ----------
  const lampsOf = (fi: number) => points.filter((p) => p.fi === fi && p.kind === 'lampa' && !p.out);
  let lamps = 0;
  let switches = 0;
  let outlets = 0;
  let generalOutlets = 0;
  let outLights = 0;
  let outdoor = 0;
  const dedicated: string[] = [];
  let kitchenOutlets = 0;
  for (const p of points) {
    const z0 = E(p.fi);
    const label = p.name;
    if (p.out) {
      // Utomhus: kabeln går genom väggen från insidan
      const Ip = sub(p.at, mul(p.n, 360));
      feed(label, p.fi, Cp, Ip, z0 + p.z, false, cTop);
      cable(label, [v3(Ip, z0 + p.z), v3(p.at, z0 + p.z)]);
      if (p.kind === 'lampa') {
        dev(label, p.at, p.along, 150, 120, z0 + p.z - 100, z0 + p.z + 100, C.ute);
        outLights++;
      } else {
        dev(label, p.at, p.along, 120, 80, z0 + p.z - 75, z0 + p.z + 75, C.ute);
        outdoor++;
      }
    } else if (p.kind === 'lampa') {
      feed(label, p.fi, Cp, p.at, z0 + p.z, false, cTop);
      dev(label, p.at, { x: 1, y: 0 }, 160, 160, z0 + p.z - 40, z0 + p.z, C.lampa);
      lamps++;
    } else {
      // Matas från taklampan i samma rum, annars direkt från centralen
      const room = roomAtPt(rooms[p.fi], p.at);
      const src = room ? lampsOf(p.fi).find((l) => pointInPolygon(l.at, room.outline)) : undefined;
      const top = z0 + p.z + (p.kind === 'brytare' ? 40 : 40);
      if (src) feed(label, p.fi, src.at, p.at, top);
      else feed(label, p.fi, Cp, p.at, top, false, cTop);
      if (p.kind === 'brytare') {
        dev(label, p.at, p.along, 80, 30, z0 + p.z - 40, z0 + p.z + 40, C.brytare);
        switches++;
      } else {
        dev(label, p.at, p.along, 150, 40, z0 + p.z - 40, z0 + p.z + 40, C.uttag);
        outlets++;
        if (p.ded === 'kök') kitchenOutlets++;
        else if (p.ded) dedicated.push(p.ded);
        else generalOutlets++;
      }
    }
  }

  // Brandvarnare: i hallen, annars i största rummet
  let smoke = 0;
  floors.forEach((_, fi) => {
    const sm = pickRoom(rooms[fi], ['hall']) ?? rooms[fi].slice().sort((a, b) => b.area - a.area)[0];
    if (!sm) return;
    const p = add(sm.label, { x: 400, y: 400 });
    res.parts.push({ layer: 'el', name: 'Brandvarnare', color: C.brand, shape: { t: 'pipe', a: v3(p, E(fi) + FH(fi) - 50), b: v3(p, E(fi) + FH(fi)), d: 110 } } as CPart);
    smoke++;
  });

  // Varning: uttag nära dusch/badkar
  const warns: string[] = [];
  /** Ett uttag på andra sidan väggen räknas inte */
  const sameRoom = (fi: number, a: Point, b: Point) => {
    const ra = roomAt(rooms[fi], a), rb = roomAt(rooms[fi], b);
    return !ra || !rb || ra === rb;
  };
  floors.forEach((f, fi) => {
    const wet = (f.furniture ?? []).filter((x) => x.type === 'dusch' || x.type === 'badkar');
    for (const p of points)
      if (p.fi === fi && p.kind === 'uttag' && wet.some((x) => distToPoly(p.at, furnCorners(x)) < 600 && sameRoom(fi, p.at, x.center)))
        warns.push(`${p.name} sitter närmare än 0,6 m från dusch/badkar – flytta uttaget (zon 2 i badrum).`);
  });
  // Rum utan strömbrytare
  const noSwitch = floors.flatMap((_, fi) =>
    rooms[fi].filter((r) => !points.some((p) => p.fi === fi && p.kind === 'brytare' && pointInPolygon(p.at, r.outline))).map((r) => r.name),
  );

  // ---------- Grupper ----------
  const hasVvb = ctx.vaParts.some((p) => /^Varmvattenberedare/.test(p.name));
  if (hasVvb) dedicated.push('Varmvattenberedare (3-fas 16 A)');
  const footArea = buildingFootprint(L0).outer.reduce((s, p) => s + Math.abs(area(p)), 0) / 1e6;
  const lightGroups = floors.length + (footArea > 100 ? 1 : 0);
  const outletGroups = Math.max(1, Math.ceil(generalOutlets / 8));
  const kitchenGroups = kitchenOutlets ? 2 : 0;
  const reserve = 3; // värmepump, ventilation, laddbox
  const groups = lightGroups + outletGroups + kitchenGroups + dedicated.length;
  const modules = Math.ceil(((groups + reserve) * 1.2) / 12) * 12;
  const spis = dedicated.filter((d) => /Spis/.test(d)).length;

  // ---------- Mängder ----------
  const q = (group: string, item: string, unit: QtyLine['unit'], qty: number, note?: string) => {
    if (qty > 0) res.qty.push({ layer: 'el', group, item, unit, qty: r1(qty), note });
  };
  q('Central', `Elcentral, ${modules} moduler`, 'st', 1, `${groups} grupper + reserv för värmepump, ventilation och laddbox`);
  q('Central', 'Jordfelsbrytare 30 mA (personskydd) – t.ex. jordfelsautomater per grupp', 'st', groups);
  q('Central', 'Överspänningsskydd', 'st', 1);
  q('Central', 'Mätarskåp (fasad)', 'st', contour ? 1 : 0, 'Nätägaren monterar mätaren');
  q('Central', 'Serviskabel + matarkabel till centralen', 'm', heavyLen / 1000, 'Serviskabeln dras av nätägaren');
  q('Kabel', 'VP-rör 16 mm (flexrör) i vägg och tak', 'm', (cableLen / 1000) * 1.15);
  q('Kabel', 'Installationskabel 3G1,5 (belysning och uttag)', 'm', (cableLen / 1000) * 1.25);
  q('Kabel', 'Kabel 5G2,5 (spis, varmvattenberedare)', 'm', dedicated.filter((d) => /3-fas/.test(d)).length * 15);
  q('Apparater', 'Apparatdosor', 'st', lamps + switches + outlets);
  q('Apparater', 'Vägguttag dubbla, jordade', 'st', outlets - spis);
  q('Apparater', 'Spisuttag (3-fas)', 'st', spis);
  q('Apparater', 'Strömbrytare', 'st', switches);
  q('Apparater', 'Takuttag (DCL) med lampa', 'st', lamps);
  q('Apparater', 'Utebelysning vid ytterdörrar', 'st', outLights);
  q('Apparater', 'Utomhusuttag IP44', 'st', outdoor);
  q('Säkerhet', 'Brandvarnare (nätanslutna, seriekopplade)', 'st', smoke, 'Minst en per våningsplan');
  q('Säkerhet', 'Jordtag/grundjordare och potentialutjämning', 'st', 1);

  // ---------- Texter ----------
  const edited = floors.some((f) => (f.el?.added?.length ?? 0) + (f.el?.removed?.length ?? 0) > 0);
  res.summary = `${outlets + outdoor} uttag, ${switches} strömbrytare, ${lamps} takuttag, ca ${groups} grupper`;
  res.steps = [
    'Elinstallatören anmäler anslutning till nätägaren och väljer huvudsäkring (ofta 16–25 A för en villa, högre med elbil/elvärme).',
    'Före gjutning: grundjordare/jordtag och tomrör för serviskabeln in till mätarskåpet.',
    'Stomresning: VP-rör och dosor monteras i innerväggar och installationsskiktet – innan isolering och gips. Ångspärren ska inte punkteras.',
    'Elcentral och mätarskåp monteras. Grupper med jordfelsbrytare enligt gruppförteckningen.',
    'Efter målning: kabel dras i rören och apparater monteras (uttag, strömbrytare, takuttag).',
    'Provning, egenkontroll och dokumentation: gruppförteckning och intyg lämnas över.',
  ];
  res.notes.push({ level: 'info', text: `Flytta, ta bort eller lägg till uttag, strömbrytare och taklampor med verktyget El i ritningen.${edited ? ' Du har gjort egna ändringar – "Återställ" i El-verktyget tar bort dem.' : ''}` });
  res.notes.push({ level: 'info', text: 'Elinstallationer får bara utföras av ett registrerat elinstallationsföretag (Elsäkerhetsverket). Själv får man bara göra enklare arbeten, t.ex. byta strömbrytare eller lampor.' });
  res.notes.push({ level: 'info', text: 'Alla grupper för uttag och belysning i en ny bostad ska ha jordfelsbrytare för personskydd (30 mA).' });
  res.notes.push({ level: 'info', text: `Antalet uttag följer en tumregel (ungefär ett dubbeluttag per 4 m² i bostadsrum). Gruppförteckningen är en uppskattning: ${lightGroups} belysning, ${outletGroups} allmänna uttag${kitchenGroups ? `, ${kitchenGroups} kök` : ''}${dedicated.length ? `, ${dedicated.join(', ')}` : ''}.` });
  if (house.floors.some((f) => f.walls.some(isConcrete)))
    res.notes.push({
      level: 'info',
      text: 'Uttag och brytare på betongväggar: dosor och VP-rör gjuts in när väggen gjuts (eller fräses ur i efterhand), annars dras kablarna utanpå i kanal.',
    });
  const kw = solarPeak(house);
  if (kw)
    res.notes.push({ level: 'info', text: `Solceller ${kw.toFixed(1).replace('.', ',')} kW: planera plats för växelriktaren nära elcentralen, tomrör från taket och en brytare för solcellerna. Elinstallatören anmäler anläggningen till elnätsbolaget innan den kopplas in.` });
  res.notes.push({ level: 'info', text: `Förbered gärna för framtiden: tomrör till parkeringen för laddbox, och plats i centralen för värmepump${kw ? '' : ' och solceller'}.` });
  if (noSwitch.length) res.notes.push({ level: 'info', text: `Rum utan strömbrytare: ${[...new Set(noSwitch)].join(', ')}. Lägg till en med El-verktyget, eller styr lamporna från rummet bredvid.` });
  for (const w of warns) res.notes.push({ level: 'warn', text: w });
  if (rooms.some((rs) => rs.some((r) => r.type === 'badrum')))
    res.notes.push({ level: 'info', text: 'I badrum gäller zoner: inga uttag inom 0,6 m från dusch eller badkar, och alla apparater ska vara klassade för våtrum.' });
  return res;
}

// ---------- Hjälpfunktioner ----------

export function doorsOf(f: Floor): Door[] {
  const out: Door[] = [];
  for (const o of f.openings) {
    if (o.kind === 'fonster') continue;
    const w = f.walls.find((x) => x.id === o.wallId);
    if (!w) continue;
    const dir = wallDir(w);
    const latchSign = o.hingeAtStart ? 1 : -1;
    out.push({ w, dir, center: add(w.a, mul(dir, o.offset)), off: o.offset, width: o.width, latch: o.offset + (latchSign * o.width) / 2, latchSign });
  }
  return out;
}

/** Alla öppningar (dörrar och fönster) per vägg som spann längs väggen */
function openingSpans(f: Floor): Map<string, { off: number; width: number }[]> {
  const m = new Map<string, { off: number; width: number }[]>();
  for (const o of f.openings) {
    m.set(o.wallId, [...(m.get(o.wallId) ?? []), { off: o.offset, width: o.width }]);
    // Där en infälld skjutdörr går in i väggen får det inte sitta något
    const pr = pocketRange(o);
    if (pr) m.get(o.wallId)!.push({ off: (pr[0] + pr[1]) / 2, width: pr[1] - pr[0] });
  }
  return m;
}

/**
 * Plats längs väggen bredvid en dörr: helst på handtagssidan, förbi grannöppningar (t.ex. den andra
 * halvan av en dubbeldörr eller ett fönster). Returnerar avstånd från väggens start eller null.
 */
function besideDoor(d: Door, spans: { off: number; width: number }[], gap: number): number | null {
  const L = wallLength(d.w);
  const hit = (s: number) => spans.find((o) => Math.abs(s - o.off) < o.width / 2 + 60);
  const cands: { s: number; cost: number }[] = [];
  for (const sign of [d.latchSign, -d.latchSign]) {
    let s = d.off + sign * (d.width / 2 + gap);
    for (let k = 0; k < 6; k++) {
      const o = hit(s);
      if (!o) break;
      s = o.off + sign * (o.width / 2 + gap);
    }
    if (!hit(s) && s > 80 && s < L - 80) cands.push({ s, cost: Math.abs(s - d.off) + (sign === d.latchSign ? 0 : 400) });
  }
  cands.sort((a, b) => a.cost - b.cost);
  return cands[0]?.s ?? null;
}

/** n punkter jämnt fördelade längs en polygons kanter, flyttade förbi hinder */
function spreadOnWalls(poly: Point[], n: number, blocked: (p: Point) => boolean, skip?: boolean[]): { p: Point; along: Point; n: Point }[] {
  // Bara längs riktiga väggar (inte längs en zongräns)
  const edges = poly
    .map((a, i) => ({ a, b: poly[(i + 1) % poly.length], i }))
    .filter((e) => !skip?.[e.i] && dist(e.a, e.b) > 400);
  const total = edges.reduce((s, e) => s + dist(e.a, e.b), 0);
  if (!total) return [];
  const at = (s: number) => {
    let r = ((s % total) + total) % total;
    for (const e of edges) {
      const L = dist(e.a, e.b);
      if (r <= L) {
        const u = normalize(sub(e.b, e.a));
        const k = Math.max(250, Math.min(L - 250, r));
        let inward = leftNormal(u);
        const mid = add(e.a, mul(u, L / 2));
        if (!pointInPolygon(add(mid, mul(inward, 50)), poly)) inward = mul(inward, -1);
        return { p: add(add(e.a, mul(u, k)), mul(inward, 25)), along: u, n: inward };
      }
      r -= L;
    }
    return null;
  };
  const out: { p: Point; along: Point; n: Point }[] = [];
  for (let i = 0; i < n; i++) {
    let s = ((i + 0.5) * total) / n;
    for (let tries = 0; tries < 12; tries++) {
      const c = at(s);
      if (c && !blocked(c.p) && !out.some((o) => dist(o.p, c.p) < 500)) {
        out.push(c);
        break;
      }
      s += 300;
    }
  }
  return out;
}

/** En ledig väggbit i rummet (längst från möbler och dörrar) */
export function freeSpot(room: Room, obstacles: { c: Point; r: number }[], doors: Door[], w: number) {
  const poly = room.inner;
  const free = (p: Point) =>
    Math.min(5000, ...obstacles.map((o) => dist(p, o.c) - o.r), ...doors.map((d) => dist(p, d.center) - d.width / 2 - 100));
  let best = { score: -Infinity, p: room.label, along: { x: 1, y: 0 }, inward: { x: 0, y: 1 } };
  poly.forEach((a, i) => {
    const b = poly[(i + 1) % poly.length];
    const L = dist(a, b);
    if (L < w + 300 || room.railEdges?.[i] || room.zoneEdges?.[i]) return; // inget uttag eller don på ett räcke
    const u = normalize(sub(b, a));
    let inward = leftNormal(u);
    if (!pointInPolygon(add(add(a, mul(u, L / 2)), mul(inward, 100)), poly)) inward = mul(inward, -1);
    for (let s = w / 2 + 150; s <= L - w / 2 - 150; s += 150) {
      const p = add(a, mul(u, s));
      const score = free(p);
      if (score > best.score) best = { score, p, along: u, inward };
    }
  });
  return best;
}

function roomAtPt(rooms: Room[], p: Point): Room | undefined {
  return rooms.find((r) => pointInPolygon(p, r.outline));
}

export function pickRoom(rooms: Room[], order: RoomType[]): Room | null {
  for (const t of order) {
    const r = rooms.filter((x) => x.type === t).sort((a, b) => b.area - a.area)[0];
    if (r) return r;
  }
  return null;
}

export function nearestEdge(poly: Point[], p: Point, skip?: boolean[]) {
  let best = { p: poly[0], a: poly[0], b: poly[1 % poly.length], d: Infinity };
  poly.forEach((a, i) => {
    if (skip?.[i]) return; // t.ex. en zongräns – där finns ingen vägg
    const b = poly[(i + 1) % poly.length];
    const pr = projectOnSegment(p, a, b);
    if (pr.dist < best.d) best = { p: pr.point, a, b, d: pr.dist };
  });
  return best;
}

function distToPoly(p: Point, poly: Point[]) {
  if (pointInPolygon(p, poly)) return 0;
  return nearestEdge(poly, p).d;
}

export function area(poly: Point[]) {
  let a = 0;
  poly.forEach((p, i) => {
    const q = poly[(i + 1) % poly.length];
    a += p.x * q.y - q.x * p.y;
  });
  return a / 2;
}

/**
 * Var ledningar till en övre våning går upp: rakt ovanför startpunkten om den ligger under våningen,
 * annars i ett schakt en bit innanför våningens närmaste yttervägg – så går de aldrig utanför huset.
 */
export function riserPoint(from: Point, upper: Point[][], inset = 450): Point {
  const inside = (p: Point) => upper.some((poly) => pointInPolygon(p, poly));
  if (!upper.length) return from;
  // Redan under våningen (och inte precis vid kanten)?
  if ([{ x: inset, y: 0 }, { x: -inset, y: 0 }, { x: 0, y: inset }, { x: 0, y: -inset }].every((o) => inside(add(from, o)))) return from;
  let best: { p: Point; a: Point; b: Point; d: number } | null = null;
  for (const poly of upper)
    poly.forEach((a, i) => {
      const b = poly[(i + 1) % poly.length];
      const pr = projectOnSegment(from, a, b);
      if (!best || pr.dist < best.d) best = { p: pr.point, a, b, d: pr.dist };
    });
  const bb = best!;
  const u = normalize(sub(bb.b, bb.a));
  let n = leftNormal(u);
  if (!inside(add(bb.p, mul(n, 50)))) n = mul(n, -1);
  return add(bb.p, mul(n, inset));
}

/**
 * Vinkelräta vägar från a till b: först direkt (två svängriktningar), annars via någon av punkterna i via.
 * Bara vägar som hela vägen ligger inom polygonerna (våningens yta) godkänns – annars de direkta.
 */
export function insideRoutes(a: Point, b: Point, polys: Point[][], via: Point[] = []): Point[][] {
  const L = (p: Point, q: Point, xFirst: boolean) => {
    const c = xFirst ? { x: q.x, y: p.y } : { x: p.x, y: q.y };
    return [p, c, q].filter((pt, i, arr) => i === 0 || dist(pt, arr[i - 1]) > 1);
  };
  const inside = (p: Point) => !polys.length || polys.some((poly) => pointInPolygon(p, poly));
  const ok = (r: Point[]) =>
    r.every((p, i) => {
      if (i === 0) return true;
      const q = r[i - 1];
      for (let t = 0.1; t < 1; t += 0.2) if (!inside({ x: q.x + (p.x - q.x) * t, y: q.y + (p.y - q.y) * t })) return false;
      return true;
    });
  const pref = Math.abs(a.x - b.x) > Math.abs(a.y - b.y);
  const direct = [L(a, b, pref), L(a, b, !pref)];
  const good = direct.filter(ok);
  if (good.length) return good;
  const viaRoutes: Point[][] = [];
  for (const v of via)
    for (const x1 of [true, false])
      for (const x2 of [true, false]) {
        const r = [...L(a, v, x1), ...L(v, b, x2).slice(1)];
        if (ok(r)) viaRoutes.push(r);
      }
  const len = (r: Point[]) => r.reduce((s, p, i) => (i ? s + dist(p, r[i - 1]) : s), 0);
  viaRoutes.sort((x, y) => len(x) - len(y));
  return viaRoutes.length ? viaRoutes : direct;
}
