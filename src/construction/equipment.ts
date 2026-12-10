// Teknik som räknas fram i VA, el och ventilation (fördelarskåp, beredare, elcentral, mätarskåp, aggregat,
// värmepump med utedel, golvvärmefördelare). Varje del får en automatisk plats, men användaren kan flytta och
// vrida den – då sparas platsen i `house.equipment` och rör, kablar och kanaler dras från den nya platsen.
import { add, dist, leftNormal, mul, pointInPolygon } from '../model/geometry';
import { furnCorners, furnDef } from '../model/furniture';
import { wallDir } from '../model/ops';
import { buildingFootprint, detectRooms, roomAt } from '../model/rooms';
import type { EquipPlace, Floor, House, Point } from '../model/types';

export interface Equip {
  /** Nyckel i house.equipment, t.ex. 'elcentral' eller 'gvf:<våningens id>' */
  key: string;
  label: string;
  floorId: string;
  /** Mitten i planen */
  c: Point;
  /** Bredden går längs `along`; framsidan (serviceutrymmet) åt `front` */
  along: Point;
  front: Point;
  w: number;
  d: number;
  z0: number;
  z1: number;
  color: string;
  /** Rund (varmvattenberedare) */
  round?: boolean;
  /** Placerad av användaren (låst) – annars automatisk */
  locked: boolean;
}

/** Kortnamn i planen, fritt utrymme framför (mm) och förklaring */
export const EQUIP_INFO: Record<string, { short: string; clear: number; outdoor?: boolean; facade?: boolean; hint: string }> = {
  fordelare: { short: 'FS', clear: 600, hint: 'Fördelarskåpet fördelar kall- och varmvatten till alla tappställen (rör-i-rör). Luckan ska gå att öppna och skåpet ska ha läckagesäker botten med indikering.' },
  vvb: { short: 'VVB', clear: 600, hint: 'Varmvattenberedaren står på golvet nära fördelarskåpet. Det ska gå att komma åt säkerhetsventil och avstängning, och golvet ska tåla vattnet om något läcker (helst golvbrunn i rummet).' },
  elcentral: { short: 'EL', clear: 800, hint: 'Elcentralen ska sitta lättåtkomligt, inte i våtrum, med fritt utrymme framför (ca 80 cm) och ovanför golvet ca 0,4–1,6 m.' },
  matarskap: { short: 'MÄT', clear: 0, facade: true, hint: 'Mätarskåpet sitter på fasaden så att nätägaren kommer åt mätaren. Matarkabeln går in till elcentralen.' },
  aggregat: { short: 'VENT', clear: 700, hint: 'Ventilationsaggregatet behöver plats framför för filterbyte och service (ca 70 cm), och gärna en golvbrunn eller avlopp för kondensvatten.' },
  varmepump: { short: 'VP', clear: 600, hint: 'Värmepumpens inomhusdel behöver fritt framför för service (ca 60 cm) och gärna lite plats på sidorna. Står helst i teknikrummet nära golvbrunn.' },
  utedel: { short: 'UTE', clear: 300, outdoor: true, hint: 'Utedelen står utomhus på ett stativ en bit från fasaden, gärna inte under sovrumsfönster (den låter lite). Den blåser kall luft framåt – ställ den inte mot en uteplats.' },
  gvf: { short: 'GVF', clear: 500, hint: 'Golvvärmefördelaren sitter på väggen (ofta i ett skåp) och ska gå att komma åt för att justera slingorna.' },
};
export const equipInfo = (key: string) => EQUIP_INFO[key.split(':')[0]] ?? EQUIP_INFO.gvf;

/** Platsen som ska användas: användarens om den finns, annars den automatiska */
export function placeEquip(house: House, key: string, c: Point, along: Point, front: Point, fit?: Fit) {
  const o = house.equipment?.[key];
  if (!o) return { ...(fit ? avoidDoors(fit, key, c, along, front) : { c, along, front }), locked: false };
  const a = (o.rot * Math.PI) / 180;
  const f = { x: Math.cos(a), y: Math.sin(a) };
  return { c: o.p, along: { x: f.y, y: -f.x }, front: f, locked: true };
}

/** Underlag för att flytta en automatisk plats undan dörrar: våningen, delens storlek och annat att inte krocka med */
export interface Fit {
  floor: Floor;
  w: number;
  d: number;
  /** Annan teknik som redan står där (med sitt serviceutrymme) */
  avoid?: Shape[];
}
type Shape = Pick<Equip, 'key' | 'c' | 'along' | 'front' | 'w' | 'd'>;

/**
 * Om en dörr slår i delen eller upp i serviceutrymmet framför: flytta delen till närmaste plats längs
 * rummets väggar där dörren går fri, delen och serviceutrymmet ryms i rummet och inget annat står i vägen.
 * Samma vägg föredras. Hittas ingen sådan plats blir den kvar (och panelen varnar).
 */
function avoidDoors(fit: Fit, key: string, c: Point, along: Point, front: Point): { c: Point; along: Point; front: Point } {
  const here = { c, along, front };
  const swings = doorSwings(fit.floor);
  if (!swings.length) return here;
  const clear = equipInfo(key).clear;
  const room = roomAt(detectRooms(fit.floor), c);
  const ok = (t: { c: Point; along: Point; front: Point }) => {
    const sh = { ...t, w: fit.w, d: fit.d };
    const body = equipCorners(sh);
    const all = equipCorners(sh, clear);
    if (swings.some((s) => overlap(all, s))) return false;
    // Inte i den andras kropp eller serviceutrymme, och den andra får inte stå i vårt serviceutrymme
    if ((fit.avoid ?? []).some((a) => overlap(body, equipCorners(a, equipInfo(a.key).clear)) || overlap(all, equipCorners(a)))) return false;
    if ((fit.floor.furniture ?? []).some((f) => !furnDef(f.type)?.outdoor && overlap(all, furnCorners(f)))) return false;
    return !room || all.every((q) => pointInPolygon(q, room.inner));
  };
  // Bara om en dörr faktiskt är i vägen – annars står den kvar där den automatiska platsen valde
  if (!room || !swings.some((s) => overlap(equipCorners({ ...here, w: fit.w, d: fit.d }, clear), s))) return here;
  // Avståndet från väggen till delens mitt, som i den automatiska platsen
  const poly = room.inner;
  let gap = Infinity;
  poly.forEach((a, i) => {
    const b = poly[(i + 1) % poly.length];
    const L = dist(a, b);
    const t = Math.max(0, Math.min(1, ((c.x - a.x) * (b.x - a.x) + (c.y - a.y) * (b.y - a.y)) / Math.max(1, L * L)));
    gap = Math.min(gap, dist(c, { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }));
  });
  gap = Math.min(Math.max(gap, fit.d / 2 + 5), fit.d / 2 + 400);
  let best: { c: Point; along: Point; front: Point } | null = null;
  let bestCost = Infinity;
  poly.forEach((a, i) => {
    const b = poly[(i + 1) % poly.length];
    const L = dist(a, b);
    if (L < fit.w + 50) return;
    const u = { x: (b.x - a.x) / L, y: (b.y - a.y) / L };
    let n = leftNormal(u);
    if (!pointInPolygon(add(add(a, mul(u, L / 2)), mul(n, 100)), poly)) n = mul(n, -1);
    const same = Math.abs(n.x * front.x + n.y * front.y - 1) < 0.01;
    for (let s = fit.w / 2 + 20; s <= L - fit.w / 2 - 20; s += 50) {
      const t = { c: add(add(a, mul(u, s)), mul(n, gap)), along: { x: n.y, y: -n.x }, front: n };
      const cost = dist(t.c, c) + (same ? 0 : 1500);
      if (cost < bestCost && ok(t)) {
        best = t;
        bestCost = cost;
      }
    }
  });
  return best ?? here;
}

/** Teknik som kan stå på en annan våning (mätarskåp och utedel sitter alltid ute, golvvärmefördelaren finns per våning) */
export const canChangeFloor = (key: string) => ['fordelare', 'vvb', 'elcentral', 'aggregat', 'varmepump'].includes(key);

/**
 * Vilken våning (index i `floors`) en teknikdel står på. Utan egen plats: `def` (t.ex. samma våning som
 * delen den hör ihop med). En flyttad del utan sparad våning står på bottenvåningen.
 */
export function equipFloor(house: House, floors: Floor[], key: string, def = 0): number {
  const o = house.equipment?.[key];
  if (!o) return def;
  const i = o.floorId ? floors.findIndex((f) => f.id === o.floorId) : -1;
  return i >= 0 ? i : 0;
}

/** Mitt, längdriktning och framsida ur en sparad plats */
export function fromPlace(pl: EquipPlace) {
  const a = (pl.rot * Math.PI) / 180;
  const front = { x: Math.cos(a), y: Math.sin(a) };
  return { c: pl.p, along: { x: front.y, y: -front.x }, front };
}

/**
 * En ledig plats för en teknikdel på en våning (när den flyttas dit): helst i ett teknik-, tvätt- eller
 * förrådsrum, annars rummet vid `near` eller det största. Mot en vägg, med serviceutrymmet inne i rummet,
 * fritt från dörrar, möbler och annan teknik – så nära `near` som möjligt. Null om inget får plats.
 */
export function freePlaceOn(list: Equip[], e: Equip, floor: Floor, near: Point): EquipPlace | null {
  const clear = equipInfo(e.key).clear;
  const others = list.filter((o) => o.key !== e.key && o.floorId === floor.id);
  const swings = doorSwings(floor);
  const furn = (floor.furniture ?? []).filter((f) => !furnDef(f.type)?.outdoor).map((f) => furnCorners(f));
  const rooms = detectRooms(floor).filter((r) => r.type !== 'ute' && r.type !== 'luftrum' && r.type !== 'carport');
  const good = ['teknik', 'tvatt', 'forrad', 'kladkammare'];
  const here = roomAt(rooms, near);
  const rank = (r: (typeof rooms)[number]) => (good.includes(r.type) ? good.indexOf(r.type) : r === here ? 10 : 20);
  for (const room of rooms.slice().sort((a, b) => rank(a) - rank(b) || b.area - a.area)) {
    const poly = room.inner;
    let best: { cost: number; pl: EquipPlace } | null = null;
    poly.forEach((a, i) => {
      const b = poly[(i + 1) % poly.length];
      const L = dist(a, b);
      if (L < e.w + 100) return;
      const u = { x: (b.x - a.x) / L, y: (b.y - a.y) / L };
      let n = leftNormal(u);
      if (!pointInPolygon(add(add(a, mul(u, L / 2)), mul(n, 100)), poly)) n = mul(n, -1);
      for (let s = e.w / 2 + 50; s <= L - e.w / 2 - 50; s += 100) {
        const c = add(add(a, mul(u, s)), mul(n, e.d / 2 + 10));
        const t = { c, along: { x: n.y, y: -n.x }, front: n, w: e.w, d: e.d };
        const body = equipCorners(t);
        const all = equipCorners(t, clear);
        if (!all.every((q) => pointInPolygon(q, poly))) continue;
        if (swings.some((sw) => overlap(all, sw))) continue;
        if (furn.some((f) => overlap(all, f))) continue;
        if (others.some((o) => overlap(body, equipCorners(o, equipInfo(o.key).clear)) || overlap(all, equipCorners(o)))) continue;
        const cost = dist(c, near);
        if (!best || cost < best.cost)
          best = { cost, pl: { p: { x: Math.round(c.x), y: Math.round(c.y) }, rot: Math.round((Math.atan2(n.y, n.x) * 180) / Math.PI), floorId: floor.id } };
      }
    });
    if (best) return (best as { pl: EquipPlace }).pl;
  }
  return null;
}

/** Den sparade formen av en plats (för att låsa den automatiska platsen) */
export const toPlace = (e: Pick<Equip, 'c' | 'front' | 'floorId'>): EquipPlace => ({
  floorId: e.floorId,
  p: { x: Math.round(e.c.x), y: Math.round(e.c.y) },
  rot: Math.round((Math.atan2(e.front.y, e.front.x) * 180) / Math.PI),
});

/** Hörnen (planen) för en teknikdel, eventuellt utökad med serviceutrymmet framför */
export function equipCorners(e: Pick<Equip, 'c' | 'along' | 'front' | 'w' | 'd'>, extraFront = 0): Point[] {
  const u = e.along;
  const n = e.front;
  const back = -e.d / 2;
  const fr = e.d / 2 + extraFront;
  return [
    add(add(e.c, mul(u, -e.w / 2)), mul(n, back)),
    add(add(e.c, mul(u, e.w / 2)), mul(n, back)),
    add(add(e.c, mul(u, e.w / 2)), mul(n, fr)),
    add(add(e.c, mul(u, -e.w / 2)), mul(n, fr)),
  ];
}

/** Bara serviceytan framför */
export function clearCorners(e: Equip): Point[] {
  const c = equipCorners(e, equipInfo(e.key).clear);
  const b = equipCorners(e);
  return [b[3], b[2], c[2], c[3]];
}

/**
 * Ytan som en vanlig dörr sveper över när den öppnas (en kvartscirkel, som en konvex polygon).
 * Skjutdörrar, portar och öppningar tar ingen plats.
 */
export function doorSwings(floor: Floor): Point[][] {
  const out: Point[][] = [];
  for (const o of floor.openings) {
    if (o.kind !== 'dorr') continue;
    const w = floor.walls.find((x) => x.id === o.wallId);
    if (!w) continue;
    const u = wallDir(w);
    const n = leftNormal(u);
    const c = add(w.a, mul(u, o.offset));
    const hs = o.hingeAtStart ? -1 : 1;
    const face = mul(n, o.swing * (w.thickness / 2));
    const H = add(add(c, mul(u, (hs * o.width) / 2)), face);
    const pts: Point[] = [H];
    for (let i = 0; i <= 8; i++) {
      const a = (i / 8) * (Math.PI / 2);
      // Från stängt läge (mot andra karmen) till öppet 90° (ut från väggen)
      pts.push(add(H, add(mul(u, -hs * o.width * Math.cos(a)), mul(n, o.swing * o.width * Math.sin(a)))));
    }
    out.push(pts);
  }
  return out;
}

function overlap(a: Point[], b: Point[]) {
  for (const poly of [a, b])
    for (let i = 0; i < poly.length; i++) {
      const p = poly[i];
      const q = poly[(i + 1) % poly.length];
      const n = leftNormal({ x: q.x - p.x, y: q.y - p.y });
      const pa = a.map((t) => t.x * n.x + t.y * n.y);
      const pb = b.map((t) => t.x * n.x + t.y * n.y);
      if (Math.max(...pa) <= Math.min(...pb) + 1 || Math.max(...pb) <= Math.min(...pa) + 1) return false;
    }
  return true;
}

const theName = (e: Equip) => (/^.[A-ZÅÄÖ]/.test(e.label) ? e.label : e.label.charAt(0).toLowerCase() + e.label.slice(1));

/** Varningar och upplysningar för en teknikdel (trångt, fel sida om fasaden, krockar) */
export function equipCheck(house: House, list: Equip[], e: Equip): { info: string[]; warnings: string[] } {
  const info: string[] = [];
  const warnings: string[] = [];
  const meta = equipInfo(e.key);
  const floor = house.floors.find((f) => f.id === e.floorId);
  if (!floor) return { info, warnings };
  const fp = buildingFootprint(floor).outer;
  const inHouse = fp.some((poly) => pointInPolygon(e.c, poly));
  const rooms = detectRooms(floor);
  const room = roomAt(rooms, e.c);
  const others = list.filter((o) => o.key !== e.key && o.floorId === e.floorId);
  const me = equipCorners(e);

  if (meta.outdoor) {
    if (inHouse) warnings.push(`${e.label} ska stå utomhus – flytta den utanför huset.`);
  } else if (meta.facade) {
    const near = fp.some((poly) => poly.some((a, i) => {
      const b = poly[(i + 1) % poly.length];
      const t = Math.max(0, Math.min(1, ((e.c.x - a.x) * (b.x - a.x) + (e.c.y - a.y) * (b.y - a.y)) / Math.max(1, dist(a, b) ** 2)));
      return dist(e.c, { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }) < 400;
    }));
    if (!near) warnings.push('Mätarskåpet ska sitta på fasaden – dra det mot en yttervägg.');
  } else if (!inHouse || !room || room.type === 'ute') warnings.push(`${e.label} står utanför huset – dra in den i ett rum.`);
  else {
    if (!me.every((p) => pointInPolygon(p, room.inner))) warnings.push(`${e.label} går in i en vägg.`);
    if (e.key === 'elcentral' && /bad|wc|tvatt/.test(room.type)) warnings.push('Elcentralen bör inte sitta i ett våtrum.');
    if ((e.key === 'vvb' || e.key === 'aggregat' || e.key === 'varmepump') && !['teknik', 'tvatt', 'badrum', 'wc'].includes(room.type))
      info.push(`Står i ${room.name.toLowerCase()} – ett teknik- eller tvättrum med golvbrunn är bättre om något läcker.`);
  }

  const swings = doorSwings(floor);
  if (swings.some((sw) => overlap(me, sw))) warnings.push(`En dörr slår i ${theName(e)} när den öppnas – flytta tekniken eller vänd dörren.`);
  const hit = others.find((o) => overlap(me, equipCorners(o)));
  if (hit) warnings.push(`Krockar med ${theName(hit)} – flytta isär dem.`);

  if (meta.clear > 0) {
    const cl = clearCorners(e);
    const blockedBy =
      others.find((o) => overlap(cl, equipCorners(o)))?.label ??
      (swings.some((sw) => overlap(cl, sw)) ? 'DÖRR' : undefined) ??
      ((floor.furniture ?? []).filter((f) => !furnDef(f.type)?.outdoor).some((f) => overlap(cl, furnCorners(f))) ? 'en möbel' : undefined);
    const inside = meta.outdoor ? !fp.some((poly) => cl.some((p) => pointInPolygon(p, poly))) : !!room && cl.every((p) => pointInPolygon(p, room.inner));
    const cm = Math.round(meta.clear / 10);
    if (!inside || blockedBy)
      warnings.push(
        `För trångt framför: det behövs ca ${cm} cm fritt framför ${theName(e)} för service${blockedBy === 'DÖRR' ? ' (en dörr slår upp där – flytta tekniken eller vänd dörren)' : blockedBy ? ` (${String(blockedBy).toLowerCase()} står i vägen)` : ''}.`,
      );
    else info.push(`Det finns ${cm} cm fritt framför för service.`);
  }
  return { info, warnings };
}
