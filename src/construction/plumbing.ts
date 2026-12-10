// Vatten och avlopp (VA). Allt räknas fram ur husmodellen:
// – tappställen och avlopp från porslinet som står i ritningen (WC, handfat, dusch …)
// – golvbrunnar i våtrum, spillvatten med fall under plattan och i bjälklaget, stam med luftning
// – tappvatten som rör-i-rör från ett fördelarskåp med varmvattenberedare
// – dagvatten: stuprör och dagvattenledning runt huset
import { add, dist, leftNormal, mul, normalize, pointInPolygon, projectOnSegment, sub } from '../model/geometry';
import { floorElevations, floorHeight, sortedFloors } from '../model/levels';
import { JOIST } from '../model/defaults';
import { toPlan } from '../model/furniture';
import { buildingFootprint, detectRooms, roomAt, type Room } from '../model/rooms';
import type { House, Point, RoomType } from '../model/types';
import { offsetPolygon } from './foundation';
import { roofModel, roofZAt } from '../model/roof';
import { insideRoutes, riserPoint } from './electrical';
import { equipFloor, placeEquip, type Equip } from './equipment';
import { r1, sv, type CPart, type LayerResult, type QtyLine, type V3 } from './types';

const C = {
  spill: '#8a9099',
  stam: '#6f757d',
  luft: '#a7adb4',
  kv: '#2f6fd6',
  vv: '#d64a35',
  dag: '#5b4a3a',
  skap: '#f2f2ee',
  vvb: '#e9ecef',
  brunn: '#4d5157',
};

/** Porslin och maskiner som behöver vatten och/eller avlopp */
const FIX: Record<string, { label: string; drain: number; cold: boolean; hot: boolean; tapZ: number; centerDrain?: boolean; mixer?: boolean }> = {
  wc: { label: 'WC', drain: 110, cold: true, hot: false, tapZ: 200 },
  handfat: { label: 'Tvättställ', drain: 32, cold: true, hot: true, tapZ: 550, mixer: true },
  dusch: { label: 'Dusch', drain: 75, cold: true, hot: true, tapZ: 1000, centerDrain: true, mixer: true },
  badkar: { label: 'Badkar', drain: 50, cold: true, hot: true, tapZ: 650, mixer: true },
  tvattmaskin: { label: 'Tvättmaskin', drain: 50, cold: true, hot: false, tapZ: 900 },
  tvattpelare: { label: 'Tvättmaskin (med torktumlare ovanpå)', drain: 50, cold: true, hot: false, tapZ: 900 },
  diskbank: { label: 'Diskbänk', drain: 50, cold: true, hot: true, tapZ: 550, mixer: true },
  diskmaskin: { label: 'Diskmaskin', drain: 50, cold: true, hot: false, tapZ: 300 },
};

const WET: RoomType[] = ['badrum', 'wc', 'tvatt'];
/** Våtrum som ska ha golvbrunn */
const NEEDS_DRAIN: RoomType[] = ['badrum', 'tvatt'];
/** Fall på spillvattenledningar (1:100) */
const FALL = 0.01;

interface Drain {
  pt: Point;
  fi: number;
  d: number;
  name: string;
}
interface Tap {
  pt: Point;
  fi: number;
  z: number;
  cold: boolean;
  hot: boolean;
  name: string;
}

const v3 = (p: Point, z: number): V3 => ({ x: p.x, y: p.y, z });

/** Var vattenrören går på nedersta våningen. Standard: i plattan för platta på mark, i taket för källare. */
export function waterRoute(house: House): 'platta' | 'tak' {
  if (house.va?.water) return house.va.water;
  const lowest = sortedFloors(house)[0];
  return lowest && lowest.level < 0 ? 'tak' : 'platta';
}

/** Vinkelrak väg i planen från p till q (först längs x, sedan y – eller tvärtom) */
function lRoute(p: Point, q: Point, xFirst = true): Point[] {
  const c = xFirst ? { x: q.x, y: p.y } : { x: p.x, y: q.y };
  return [p, c, q].filter((pt, i, a) => i === 0 || dist(pt, a[i - 1]) > 1);
}
const pathLen = (pts: Point[]) => pts.slice(1).reduce((s, p, i) => s + dist(p, pts[i]), 0);

const cache = new WeakMap<House, LayerResult>();
export function buildPlumbing(house: House): LayerResult {
  const hit = cache.get(house);
  if (hit) return hit;
  const r = buildPlumbing0(house);
  cache.set(house, r);
  return r;
}

function buildPlumbing0(house: House): LayerResult {
  const res: LayerResult = {
    id: 'va',
    title: 'Vatten och avlopp',
    summary: 'Ställ ut WC, handfat, dusch … från möbelkatalogen så ritas VA',
    parts: [],
    qty: [],
    notes: [],
    steps: [],
  };
  const floors = sortedFloors(house).filter((f) => f.walls.some((w) => w.kind === 'yttervagg'));
  if (!floors.length) return res;
  const elev = floorElevations(house);
  const E = (fi: number) => elev.get(floors[fi].id) ?? 0;
  const rooms = floors.map((f) => detectRooms(f));
  const L0 = floors[0];
  const zu = E(0) - 450; // under plattan / källargolvet

  const len = new Map<string, number>(); // material → mm
  const addLen = (k: string, mm: number) => len.set(k, (len.get(k) ?? 0) + mm);
  let bends = 0;
  const pipe = (name: string, a: V3, b: V3, d: number, color: string, key = name) => {
    if (Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) < 1) return;
    res.parts.push({ layer: 'va', name, color, shape: { t: 'pipe', a, b, d } } as CPart);
    addLen(key, Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z));
  };
  const box = (name: string, c: Point, w: number, dd: number, z0: number, z1: number, color: string) => {
    const pts = [
      { x: c.x - w / 2, y: c.y - dd / 2 },
      { x: c.x + w / 2, y: c.y - dd / 2 },
      { x: c.x + w / 2, y: c.y + dd / 2 },
      { x: c.x - w / 2, y: c.y + dd / 2 },
    ];
    res.parts.push({ layer: 'va', name, color, shape: { t: 'prism', pts, z0, z1 } });
  };
  /** Ledning längs en väg i planen med fall mot sista punkten (som ligger på höjden zEnd) */
  const sloped = (name: string, pts: Point[], zEnd: number, d: number, color: string, key = name) => {
    let acc = 0;
    const zs: number[] = new Array(pts.length);
    zs[pts.length - 1] = zEnd;
    for (let i = pts.length - 2; i >= 0; i--) {
      acc += dist(pts[i], pts[i + 1]);
      zs[i] = zEnd + acc * FALL;
    }
    for (let i = 0; i < pts.length - 1; i++) pipe(name, v3(pts[i], zs[i]), v3(pts[i + 1], zs[i + 1]), d, color, key);
    bends += Math.max(0, pts.length - 2);
    return zs[0];
  };
  /** Ledning utan fall (vattenledningar) */
  const level = (name: string, pts: Point[], z: number, d: number, color: string, key = name) => {
    for (let i = 0; i < pts.length - 1; i++) pipe(name, v3(pts[i], z), v3(pts[i + 1], z), d, color, key);
  };

  // ---------- Tappställen och avlopp ur porslinet ----------
  const drains: Drain[] = [];
  const taps: Tap[] = [];
  const misplaced: string[] = [];
  const mixers = { n: 0 };
  floors.forEach((f, fi) => {
    for (const fu of f.furniture ?? []) {
      const spec = FIX[fu.type];
      if (!spec) continue;
      const back = toPlan(fu, { x: 0, y: -fu.d / 2 + 60 });
      const dp = spec.centerDrain ? toPlan(fu, { x: 0, y: 0 }) : back;
      drains.push({ pt: dp, fi, d: spec.drain, name: spec.label });
      taps.push({ pt: back, fi, z: E(fi) + spec.tapZ, cold: spec.cold, hot: spec.hot, name: spec.label });
      if (spec.mixer) mixers.n++;
      const room = roomAt(rooms[fi], fu.center);
      if (['wc', 'dusch', 'badkar'].includes(fu.type) && room && !WET.includes(room.type))
        misplaced.push(`${spec.label} står i ${room.name.toLowerCase()}`);
    }
  });
  // Golvbrunnar: dusch har egen, annars en mitt i våtrummet
  let floorDrains = drains.filter((d) => d.name === 'Dusch').length;
  const emptyWet: string[] = [];
  floors.forEach((f, fi) => {
    for (const r of rooms[fi]) {
      if (!WET.includes(r.type)) continue;
      const inRoom = drains.filter((d) => d.fi === fi && pointInPolygon(d.pt, r.outline));
      if (!inRoom.length) emptyWet.push(r.name);
      if (!NEEDS_DRAIN.includes(r.type) || inRoom.some((d) => d.name === 'Dusch')) continue;
      drains.push({ pt: r.label, fi, d: 75, name: 'Golvbrunn' });
      floorDrains++;
      res.parts.push({ layer: 'va', name: 'Golvbrunn', color: C.brunn, shape: { t: 'pipe', a: v3(r.label, E(fi) - 120), b: v3(r.label, E(fi) + 3), d: 200 } } as CPart);
    }
  });

  // ---------- Spillvatten ----------
  const upper = drains.filter((d) => d.fi > 0);
  const pick = (list: Drain[]) => list.slice().sort((a, b) => b.d - a.d || b.fi - a.fi)[0];
  // Stammen står vid det största avloppet på övervåningen (oftast WC) – annars samlas allt där på bottenplan
  const S = upper.length ? pick(upper).pt : null;
  const groundDrains = drains.filter((d) => d.fi === 0);
  const M = S ?? (groundDrains.length ? pick(groundDrains).pt : null);

  const fp = buildingFootprint(L0);
  const contour = fp.outer.slice().sort((a, b) => Math.abs(area(b)) - Math.abs(area(a)))[0];
  let exitIn: Point | null = null;
  let exitOut: Point | null = null;
  let n: Point = { x: 0, y: 1 };
  let wallDirAtExit: Point = { x: 1, y: 0 };
  // Utgångspunkt för ledningarna ut ur huset: närmaste ytterväggen till samlingspunkten
  const ref = M ?? (contour ? centroid(contour) : null);
  if (contour && ref) {
    let best: { p: Point; dd: number; a: Point; b: Point } | null = null;
    contour.forEach((p, i) => {
      const q = contour[(i + 1) % contour.length];
      const pr = projectOnSegment(ref, p, q);
      if (!best || pr.dist < best.dd) best = { p: pr.point, dd: pr.dist, a: p, b: q };
    });
    const b = best!;
    wallDirAtExit = normalize(sub(b.b, b.a));
    n = leftNormal(wallDirAtExit);
    if (pointInPolygon(add(b.p, mul(n, 200)), contour)) n = mul(n, -1);
    exitIn = b.p;
    exitOut = add(b.p, mul(n, 2500));
  }

  let branchMax = 0;
  let upperMax = 0;
  if (M && exitIn && exitOut) {
    // Huvudledning: från samlingspunkten ut genom grunden till förbindelsepunkten
    const xFirst = Math.abs(n.y) > Math.abs(n.x);
    const main = [...lRoute(M, exitIn, xFirst), exitOut];
    const zM = zu;
    const zOut = zM - pathLen(main) * FALL;
    sloped('Spillvattenledning 110 (huvudledning)', main, zOut, 110, C.spill, 'spill110');
    // Rensbrunn utanför huset
    res.parts.push({ layer: 'va', name: 'Rensbrunn (spillvatten)', color: C.brunn, shape: { t: 'pipe', a: v3(exitOut, zOut - 150), b: v3(exitOut, 0), d: 400 } } as CPart);
    // Grenledningar på bottenplan under plattan
    for (const d of groundDrains) {
      if (dist(d.pt, M) < 5) {
        pipe(`${d.name}: avlopp`, v3(d.pt, E(0)), v3(d.pt, zM), d.d, C.spill, `spill${d.d}`);
        continue;
      }
      const route = lRoute(d.pt, M, Math.abs(d.pt.x - M.x) < Math.abs(d.pt.y - M.y));
      branchMax = Math.max(branchMax, pathLen(route));
      const zStart = sloped(`${d.name}: grenledning`, route, zM + 20, Math.max(d.d, 50), C.spill, `spill${Math.max(d.d, 50)}`);
      pipe(`${d.name}: avlopp`, v3(d.pt, E(0)), v3(d.pt, zStart), d.d, C.spill, `spill${d.d}`);
    }
    // Övervåningar: ledningar i bjälklaget till stammen
    if (S) {
      for (const d of upper) {
        const zb = E(d.fi) - 170;
        if (dist(d.pt, S) < 5) {
          pipe(`${d.name}: avlopp`, v3(d.pt, E(d.fi)), v3(d.pt, zb), d.d, C.spill, `spill${d.d}`);
          continue;
        }
        const route = lRoute(d.pt, S, Math.abs(d.pt.x - S.x) < Math.abs(d.pt.y - S.y));
        upperMax = Math.max(upperMax, pathLen(route));
        const zStart = sloped(`${d.name}: ledning i bjälklaget`, route, zb, Math.max(d.d, 50), C.spill, `spill${Math.max(d.d, 50)}`);
        pipe(`${d.name}: avlopp`, v3(d.pt, E(d.fi)), v3(d.pt, zStart), d.d, C.spill, `spill${d.d}`);
      }
    }
    // Stam och luftning
    const topFi = Math.max(0, ...drains.map((d) => d.fi));
    // Luftningen slutar en bit ovanför takytan där den går upp
    const stamTop = E(topFi);
    const roofZ = (roofZAt(roofModel(house), M, Math.max(stamTop, E(0))) ?? Math.max(...floors.map((f, fi) => E(fi) + floorHeight(f)))) + 400;
    if (stamTop > zM + 1) pipe('Spillvattenstam 110', v3(M, zM), v3(M, stamTop), 110, C.stam, 'spill110');
    pipe('Luftningsledning 110 (upp genom taket)', v3(M, Math.max(stamTop, E(0)) + 50), v3(M, roofZ), 110, C.luft, 'luft110');
    res.parts.push({ layer: 'va', name: 'Rensöppning vid stammens fot', color: C.brunn, shape: { t: 'pipe', a: v3(add(M, { x: 0, y: 0 }), zM - 60), b: v3(M, zM + 60), d: 170 } } as CPart);
  }

  // ---------- Tappvatten: fördelarskåp, varmvattenberedare och rör-i-rör ----------
  const fRoom = pickRoom(rooms[0], ['teknik', 'tvatt', 'badrum', 'wc', 'kok', 'hall']);
  let F: Point | null = null;
  let along: Point = { x: 1, y: 0 };
  let inwardF: Point = { x: 0, y: 0 };
  if (fRoom) {
    // Leta upp den väggbit i rummet som ligger längst från porslin och möbler
    const things = (L0.furniture ?? []).map((fu) => ({ c: fu.center, r: Math.max(fu.w, fu.d) / 2 }));
    const free = (p: Point) => Math.min(5000, ...things.map((t) => dist(p, t.c) - t.r));
    let best = -Infinity;
    const poly = fRoom.inner;
    poly.forEach((a, i) => {
      const b = poly[(i + 1) % poly.length];
      const L = dist(a, b);
      if (L < 1500) return;
      const u = normalize(sub(b, a));
      let inward = leftNormal(u);
      if (!pointInPolygon(add(add(a, mul(u, L / 2)), mul(inward, 200)), poly)) inward = mul(inward, -1);
      for (let s = 350; s + 1100 <= L; s += 150) {
        const f = add(add(a, mul(u, s)), mul(inward, 200));
        const v = add(add(a, mul(u, s + 750)), mul(inward, 350));
        const score = Math.min(free(f) - 300, free(v) - 350);
        if (score > best) {
          best = score;
          F = f;
          along = u;
          inwardF = inward;
        }
      }
    });
    if (!F) {
      const w = nearestEdge(fRoom.inner, fRoom.label, fRoom.zoneEdges);
      along = normalize(sub(w.b, w.a));
      let inward = leftNormal(along);
      if (!pointInPolygon(add(w.p, mul(inward, 200)), fRoom.inner)) inward = mul(inward, -1);
      F = add(w.p, mul(inward, 200));
    }
  } else if (exitIn) F = add(exitIn, mul(n, -500));
  // Användaren kan ha flyttat fördelarskåpet
  const F0 = F as Point | null;
  // Fördelarskåpet (och beredaren som hör till det) kan stå på en annan våning – rören går då i ett schakt
  const ff = equipFloor(house, floors, 'fordelare');
  const vf = equipFloor(house, floors, 'vvb', ff);
  if (F0) {
    const pf = placeEquip(house, 'fordelare', F0, along, inwardF, { floor: floors[ff], w: 500, d: 200 });
    F = pf.c;
    along = pf.along;
    inwardF = pf.front;
  }
  const tapsWater = taps.filter((t) => t.cold || t.hot);
  const inSlab = waterRoute(house) === 'platta';
  let tapPoints = 0;
  if (F && tapsWater.length) {
    const z0 = E(ff);
    const zV = E(vf);
    box('Fördelarskåp (KV/VV)', F, 500, 200, z0 + 500, z0 + 1300, C.skap);
    const pv = placeEquip(house, 'vvb', add(add(F, mul(along, 750)), mul(inwardF, 150)), along, inwardF, {
      floor: floors[vf],
      w: 600,
      d: 600,
      avoid: vf === ff ? [{ key: 'fordelare', c: F, along, front: inwardF, w: 500, d: 200 }] : [],
    });
    const Vp = pv.c;
    const eq: Equip[] = (res.equipment = []);
    eq.push({ key: 'fordelare', label: 'Fördelarskåp', floorId: floors[ff].id, c: F, along, front: inwardF, w: 500, d: 200, z0: z0 + 500, z1: z0 + 1300, color: C.skap, locked: !!house.equipment?.fordelare });
    eq.push({ key: 'vvb', label: 'Varmvattenberedare', floorId: floors[vf].id, c: Vp, along: pv.along, front: pv.front, w: 600, d: 600, z0: zV, z1: zV + 1750, color: C.vvb, round: true, locked: pv.locked });
    const vvbLiters = drains.filter((d) => d.name === 'Dusch' || d.name === 'Badkar').length > 1 ? 300 : 200;
    res.parts.push({ layer: 'va', name: `Varmvattenberedare ${vvbLiters} l`, color: C.vvb, shape: { t: 'pipe', a: v3(Vp, zV), b: v3(Vp, zV + 1750), d: 600 } } as CPart);
    level('Varmvattenberedare: anslutning KV', lRoute(Vp, F), zV + 400, 22, C.kv, 'kvfor');
    level('Varmvattenberedare: anslutning VV', lRoute(Vp, F), zV + 1500, 22, C.vv, 'kvfor');
    if (vf !== ff) {
      // Beredaren på en annan våning: rören går upp eller ner genom bjälklaget vid skåpet
      pipe('Varmvattenberedare: anslutning KV', v3(F, zV + 400), v3(F, z0 + 400), 22, C.kv, 'kvfor');
      pipe('Varmvattenberedare: anslutning VV', v3(F, zV + 1500), v3(F, z0 + 1300), 22, C.vv, 'kvfor');
    }
    // Inkommande vatten (servis) under mark in till skåpet
    if (exitIn) {
      const sIn = add(exitIn, mul(wallDirAtExit, 900));
      const sOut = add(sIn, mul(n, 2500));
      pipe('Servisledning PE 40 (inkommande vatten)', v3(sOut, -1600), v3(sIn, zu - 150), 40, C.kv, 'servis');
      const r = lRoute(sIn, F);
      level('Servisledning PE 40 (inkommande vatten)', r, zu - 150, 40, C.kv, 'servis');
      pipe('Servisledning PE 40 (inkommande vatten)', v3(F, zu - 150), v3(F, z0 + 500), 40, C.kv, 'servis');
    }
    // Rör-i-rör från fördelaren till varje tappställe – på nedersta våningen i plattan eller i taket,
    // på våningarna ovanför i bjälklaget
    const off = mul(normalize({ x: 1, y: 1 }), 70);
    // I taket: i bjälklaget där det finns en våning ovanför, annars i installationsskiktet under ångspärren
    const aboveFp = floors.length > 1 ? buildingFootprint(floors[1]).outer : [];
    const underAbove = (p: Point) => aboveFp.some((poly) => pointInPolygon(p, poly));
    const ceilingZ = (route: Point[]) =>
      route.every(underAbove) ? E(0) + floorHeight(L0) + JOIST / 2 : E(0) + floorHeight(L0) - 30;
    for (const t of tapsWater) {
      for (const hot of [false, true]) {
        if (hot ? !t.hot : !t.cold) continue;
        const o = hot ? off : { x: 0, y: 0 };
        const a = add(F, o);
        const b = add(t.pt, o);
        const pref = Math.abs(a.x - b.x) > Math.abs(a.y - b.y);
        // Välj den svängriktning som håller rören under ovanvåningen (i bjälklaget) om det går
        const route = [lRoute(a, b, pref), lRoute(a, b, !pref)].find((r) => r.every(underAbove)) ?? lRoute(a, b, pref);
        // Rörens nivå på en våning: i plattan eller taket på bottenvåningen, annars i bjälklaget under golvet
        const levelZ = (fi: number, r: Point[]) => (fi === 0 ? (inSlab ? E(0) - 150 : ceilingZ(r)) : E(fi) - 80);
        const inner = (fi: number, p: Point, q: Point) => insideRoutes(p, q, buildingFootprint(floors[fi]).outer, rooms[fi].map((r) => r.label))[0];
        const name = `${t.name}: ${hot ? 'varmvatten' : 'kallvatten'} (rör-i-rör)`;
        const key = hot ? 'vv' : 'kv';
        let zr: number;
        if (t.fi !== ff) {
          // Till en annan våning: först på skåpets våning till ett schakt, sedan upp eller ner genom bjälklaget
          const R = add(riserPoint(F, buildingFootprint(floors[t.fi]).outer), o);
          const r0 = lRoute(a, R);
          const z0r = levelZ(ff, r0);
          pipe(name, v3(a, z0r < z0 ? z0 + 550 : z0 + 900), v3(a, z0r), 25, hot ? C.vv : C.kv, key);
          level(name, r0, z0r, 25, hot ? C.vv : C.kv, key);
          const r1 = inner(t.fi, R, b);
          zr = levelZ(t.fi, r1);
          pipe(name, v3(R, z0r), v3(R, zr), 25, hot ? C.vv : C.kv, key);
          level(name, r1, zr, 25, hot ? C.vv : C.kv, key);
        } else {
          const rt = ff === 0 ? route : inner(ff, a, b);
          zr = levelZ(ff, rt);
          pipe(name, v3(a, zr < z0 ? z0 + 550 : z0 + 900), v3(a, zr), 25, hot ? C.vv : C.kv, key);
          level(name, rt, zr, 25, hot ? C.vv : C.kv, key);
        }
        pipe(name, v3(b, zr), v3(b, t.z), 25, hot ? C.vv : C.kv, key);
        tapPoints++;
      }
    }
  }

  // ---------- Dagvatten ----------
  let downpipes = 0;
  let downLen = 0;
  let dagLen = 0;
  if (contour && exitOut && exitIn) {
    const ring = offsetPolygon(contour, 800);
    const zRing = -700;
    for (let i = 0; i < ring.length; i++) pipe('Dagvattenledning 110', v3(ring[i], zRing), v3(ring[(i + 1) % ring.length], zRing), 110, C.dag, 'dag');
    const dagOut = add(add(exitIn, mul(wallDirAtExit, -1500)), mul(n, 3000));
    const rp = nearestOnPoly(ring, dagOut);
    pipe('Dagvattenledning 110 (till anslutning)', v3(rp, zRing), v3(dagOut, zRing - 200), 110, C.dag, 'dag');
    res.parts.push({ layer: 'va', name: 'Dagvattenbrunn', color: C.brunn, shape: { t: 'pipe', a: v3(dagOut, zRing - 400), b: v3(dagOut, 0), d: 400 } } as CPart);
    // Stuprör vid takens hörn: utåtgående hörn som inte har en högre våning ovanpå
    floors.forEach((f, fi) => {
      const higher = floors.slice(fi + 1).flatMap((h) => buildingFootprint(h).outer);
      for (const poly of buildingFootprint(f).outer) {
        const sgn = Math.sign(area(poly));
        poly.forEach((p, i) => {
          const a = poly[(i - 1 + poly.length) % poly.length];
          const b = poly[(i + 1) % poly.length];
          const cr = (p.x - a.x) * (b.y - p.y) - (p.y - a.y) * (b.x - p.x);
          if (Math.sign(cr) !== sgn || Math.abs(cr) < 1) return; // inte ett utåtgående hörn
          const diag = normalize(add(normalize(sub(p, a)), normalize(sub(p, b))));
          if (higher.some((h) => pointInPolygon(add(p, mul(diag, -250)), h))) return;
          const at = add(p, mul(diag, 200));
          const top = E(fi) + floorHeight(f);
          pipe('Stuprör', v3(at, top), v3(at, 0), 90, C.dag, 'stupror');
          downLen += top;
          const rq = nearestOnPoly(ring, at);
          pipe('Dagvattenledning 110 (från stuprör)', v3(at, 0), v3(rq, zRing), 110, C.dag, 'dag');
          downpipes++;
        });
      }
    });
    dagLen = (len.get('dag') ?? 0) / 1000;
  }

  // ---------- Mängder ----------
  const m = (k: string) => (len.get(k) ?? 0) / 1000;
  const q = (group: string, item: string, unit: QtyLine['unit'], qty: number, note?: string) => {
    if (qty > 0) res.qty.push({ layer: 'va', group, item, unit, qty: r1(qty), note });
  };
  const fixtures = taps.length;
  q('Spillvatten', 'Avloppsrör PP 110 (inkl. stam)', 'm', m('spill110') * 1.1, 'Mark- och huvudledning, stam och WC');
  q('Spillvatten', 'Avloppsrör PP 75', 'm', m('spill75') * 1.1);
  q('Spillvatten', 'Avloppsrör PP 50', 'm', m('spill50') * 1.1);
  q('Spillvatten', 'Avloppsrör PP 32', 'm', m('spill32') * 1.1);
  q('Spillvatten', 'Böjar och grenrör', 'st', bends + drains.length, 'Ungefär');
  q('Spillvatten', 'Golvbrunnar med klämring för tätskikt', 'st', floorDrains);
  q('Spillvatten', 'Luftningsledning 110 + takgenomföring', 'm', m('luft110'), 'Alternativt luftningsventil på vinden');
  q('Spillvatten', 'Rensbrunn utvändigt + rensöppning vid stam', 'st', M ? 2 : 0);
  q('Tappvatten', 'Rör-i-rör PEX 15 i skyddsrör 25 – kallvatten', 'm', m('kv') * 1.1);
  q('Tappvatten', 'Rör-i-rör PEX 15 i skyddsrör 25 – varmvatten', 'm', m('vv') * 1.1);
  q('Tappvatten', 'Väggdosor/vattenmätarkopplingar', 'st', tapPoints);
  q('Tappvatten', 'Fördelarskåp med KV- och VV-fördelare', 'st', F && tapPoints ? 1 : 0, `${tapPoints} uttag`);
  q('Tappvatten', 'Varmvattenberedare', 'st', F && tapPoints ? 1 : 0, drains.filter((d) => d.name === 'Dusch' || d.name === 'Badkar').length > 1 ? '300 liter' : '200 liter');
  q('Tappvatten', 'Vattenmätare, huvudavstängning och backventil', 'st', F && tapPoints ? 1 : 0);
  q('Tappvatten', 'Servisledning PE 40 (inkommande vatten) + isolering', 'm', m('servis'), 'Frostfritt djup – ofta 1,5–2 m');
  q('Tappvatten', 'Blandare (tvättställ, dusch, badkar, diskbänk)', 'st', mixers.n);
  const wet = floors.flatMap((f, fi) => rooms[fi].filter((r) => WET.includes(r.type)));
  const wetFloor = wet.reduce((s, r) => s + r.area, 0);
  const wetWall = wet.reduce((s, r) => s + (r.perimeter / 1000) * 2.4, 0);
  q('Våtrum', 'Tätskiktssystem golv (enligt branschregler)', 'm²', wetFloor);
  q('Våtrum', 'Tätskiktssystem väggar', 'm²', wetWall, 'Hela väggen i dusch- och badutrymme');
  q('Våtrum', 'Våtrumsskivor på väggar', 'm²', wetWall);
  q('Dagvatten', 'Stuprör 90', 'm', downLen / 1000);
  q('Dagvatten', 'Dagvattenledning 110', 'm', dagLen);
  q('Dagvatten', 'Dagvattenbrunn/sandfång', 'st', downpipes ? 1 : 0);

  // ---------- Texter ----------
  const spillTot = m('spill110') + m('spill75') + m('spill50') + m('spill32');
  res.summary = fixtures
    ? `${fixtures} tappställen, ${floorDrains} golvbrunnar, ca ${sv(spillTot)} m avlopp${downpipes ? `, ${downpipes} stuprör` : ''}`
    : `Inget porslin utställt ännu${downpipes ? ` – ${downpipes} stuprör` : ''}`;
  res.steps = [
    'Kontakta kommunen om VA-anslutning (förbindelsepunkt) – eller planera egen brunn och avloppsanläggning.',
    'Markarbeten: schakt för spill-, dag- och vattenledningar. Vattenledningen läggs frostfritt och isoleras där den går in under huset.',
    'Före gjutning: spillvattenledningar med fall 1:100 under plattan, golvbrunnar och stammens fot på plats, skyddsrör för inkommande vatten. Täthetsprova innan allt täcks.',
    'Under stomresningen: stam och luftning genom bjälklag och tak, ledningar i bjälklaget med fall, hål i reglar enligt regler för håltagning.',
    inSlab
      ? 'Rör-i-rör i plattan: skyddsrören läggs ut från fördelarskåpet till varje tappställe INNAN gjutning, med stora böjradier och utan skarvar. Mät och fotografera lägena – tappställena kan inte flyttas efteråt.'
      : 'Rör-i-rör dras i taket (i installationsskiktet, innanför ångspärren) och ner i väggarna till väggdosor vid varje tappställe.',
    'Vid varje tappställe slutar rören i en väggdosa – så kan en läcka upptäckas vid fördelarskåpet och rören bytas.',
    'Våtrum: våtrumsskivor och tätskikt av behörig plattsättare, med anslutning till golvbrunnarna.',
    'Slutmontering: porslin, blandare, varmvattenberedare, fördelarskåp. Provtryckning och egenkontroll (Säker Vatten-intyg).',
    'Dagvatten: stuprör, dagvattenledning och brunnar – eller fördröjning/infiltration på tomten om kommunen kräver.',
  ];
  if (tapPoints)
    res.notes.push({
      level: 'info',
      text: inSlab
        ? 'Vattenrören på bottenvåningen ligger i plattan (rör-i-rör i skyddsrör). Det ger korta ledningar och inga hål i ångspärren, men tappställena måste vara bestämda innan gjutning. Valet görs under "Vattenrör på bottenvåningen".'
        : 'Vattenrören på bottenvåningen går i taket och ner i väggarna. Lätt att ändra senare, men rören måste ligga innanför ångspärren – aldrig ute på en kall vind där de kan frysa.',
    });
  if (tapPoints) {
    res.notes.push({
      level: 'info',
      text: 'Skyddsrör (rör-i-rör): skyddsröret ska vara obrutet hela vägen från fördelarskåpet till väggdosan, utan skarvar i dolda utrymmen. Läcker det inre röret ska vattnet rinna ut synligt i skåpet eller vid dosan. Böjarna får inte vara för snäva – det inre röret ska kunna dras ut och bytas. Rören får inte ligga i ytterväggens isolering eller ovanför ångspärren mot kall vind.',
    });
    res.notes.push({
      level: 'info',
      text: 'Håltagning: dra helst rör och ledningar längs bjälkarna. Måste de gå tvärs får hål bara tas där bjälk- eller balktillverkaren tillåter – i lättbalkar (I-balkar) finns markerade hålzoner och flänsarna får aldrig kapas. I reglar: hål i mitten av regeln och inte för stora. Lägg inte rören direkt mot golvskivan ovanför, så slipper man knäppljud. Varje genomföring i ångspärren tätas med manschett.',
    });
  }
  res.notes.push({ level: 'info', text: 'VA-arbeten ska utföras av ett företag certifierat enligt Säker Vatten och tätskikt av behörig våtrumsentreprenör – annars kan försäkringen gälla sämre vid vattenskada.' });
  if (!fixtures)
    res.notes.push({ level: 'info', text: 'Ställ ut WC, handfat, dusch, badkar, tvättmaskin, diskbänk och diskmaskin från möbelkatalogen (Bad och Kök) – då ritas ledningarna fram automatiskt.' });
  for (const nm of new Set(emptyWet)) res.notes.push({ level: 'info', text: `${nm} är ett våtrum men saknar porslin – ställ ut det från möbelkatalogen så kommer vatten och avlopp med.` });
  for (const t of misplaced) res.notes.push({ level: 'warn', text: `${t} – rummet är inte ett våtrum. Ändra rumstyp till Badrum/WC/Tvätt så får det golvbrunn och tätskikt.` });
  if (upper.length)
    res.notes.push({ level: 'info', text: 'Våtrum på övervåningen i ett trähus: golvbrunnen kräver ett nedsänkt bjälklag eller en tjockare golvuppbyggnad med fall. Var extra noga med tätskikt och läckageindikering.' });
  if (upperMax > 4000)
    res.notes.push({ level: 'warn', text: `En avloppsledning i bjälklaget är ${sv(upperMax / 1000)} m lång. Med fall 1:100 behövs mycket höjd – placera våtrummen ovanför varandra eller nära stammen.` });
  if (branchMax > 10000)
    res.notes.push({ level: 'warn', text: `Den längsta avloppsledningen under plattan är ${sv(branchMax / 1000)} m. Långa ledningar ökar risken för stopp – samla våtrum och kök nära varandra.` });
  if (F && fRoom?.type !== 'teknik' && tapPoints)
    res.notes.push({ level: 'info', text: `Fördelarskåp och varmvattenberedare har placerats i ${fRoom?.name.toLowerCase() ?? 'huset'}. Ett teknikrum (rumstyp Teknikrum) ger bättre plats för dem, värmepump och ventilation.` });
  if (fp.holes.length) res.notes.push({ level: 'info', text: 'Innergården behöver egen avvattning – dagvatten från gården leds via golvbrunn/dagvattenbrunn under huset eller till infiltration.' });
  return res;
}

function area(poly: Point[]) {
  let a = 0;
  poly.forEach((p, i) => {
    const q = poly[(i + 1) % poly.length];
    a += p.x * q.y - q.x * p.y;
  });
  return a / 2;
}

function centroid(poly: Point[]): Point {
  const s = poly.reduce((acc, p) => ({ x: acc.x + p.x, y: acc.y + p.y }), { x: 0, y: 0 });
  return { x: s.x / poly.length, y: s.y / poly.length };
}

function nearestEdge(poly: Point[], p: Point, skip?: boolean[]) {
  let best = { p: poly[0], a: poly[0], b: poly[1 % poly.length], d: Infinity };
  poly.forEach((a, i) => {
    if (skip?.[i]) return; // t.ex. en zongräns – där finns ingen vägg
    const b = poly[(i + 1) % poly.length];
    const pr = projectOnSegment(p, a, b);
    if (pr.dist < best.d) best = { p: pr.point, a, b, d: pr.dist };
  });
  return best;
}

function nearestOnPoly(poly: Point[], p: Point): Point {
  return nearestEdge(poly, p).p;
}

function pickRoom(rooms: Room[], order: RoomType[]): Room | null {
  for (const t of order) {
    const r = rooms.filter((x) => x.type === t).sort((a, b) => b.area - a.area)[0];
    if (r) return r;
  }
  return null;
}
