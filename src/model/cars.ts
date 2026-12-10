// Bilar i garaget, carporten eller på uppfarten: kontroll av att bilen får plats, att man kan öppna dörrarna
// och att garageporten är bred och hög nog. Mått i mm.
import { add, leftNormal, mul, pointInPolygon } from './geometry';
import { furnCorners, furnDef } from './furniture';
import { wallDir } from './ops';
import { groundFloorOf, hitPaving } from './paving';
import { detectRooms, roomAt } from './rooms';
import type { Floor, Furniture, House } from './types';

/** Plats som behövs bredvid bilen för att öppna dörrarna, och framför/bakom för att gå förbi */
export const DOOR_SPACE = 500;
export const END_SPACE = 300;

export const isCar = (type: string) => furnDef(type)?.cat === 'bilar';

const cm = (mm: number) => Math.round(mm / 10);

/** Bestämd form: 'kombin', 'SUV:en' … */
const THE: Record<string, string> = { smabil: 'den lilla bilen', kombi: 'kombin', suv: 'SUV:en', elbil: 'elbilen', skapbil: 'skåpbilen', husbil: 'husbilen' };
const the = (type: string) => THE[type] ?? 'den andra bilen';

/** Överlappar två rektanglar (separerande axlar)? */
function overlap(a: { x: number; y: number }[], b: { x: number; y: number }[]) {
  for (const poly of [a, b])
    for (let i = 0; i < poly.length; i++) {
      const p = poly[i];
      const q = poly[(i + 1) % poly.length];
      const n = { x: -(q.y - p.y), y: q.x - p.x };
      const proj = (pts: { x: number; y: number }[]) => pts.map((t) => t.x * n.x + t.y * n.y);
      const pa = proj(a);
      const pb = proj(b);
      if (Math.max(...pa) <= Math.min(...pb) || Math.max(...pb) <= Math.min(...pa)) return false;
    }
  return true;
}

export interface CarCheck {
  info: string[];
  warnings: string[];
}

export function carCheck(house: House, floor: Floor, f: Furniture): CarCheck {
  const info: string[] = [];
  const warnings: string[] = [];
  const room = roomAt(detectRooms(floor), f.center);
  const inside = (pts: { x: number; y: number }[], poly: { x: number; y: number }[]) => pts.every((p) => pointInPolygon(p, poly));

  // Andra bilar alldeles intill
  const others = (floor.furniture ?? []).filter((o) => o.id !== f.id && isCar(o.type));
  const hit = others.find((o) => overlap(furnCorners(f), furnCorners(o)));
  const near = hit ? undefined : others.find((o) => overlap(furnCorners({ ...f, w: f.w + 2 * DOOR_SPACE }), furnCorners(o)));
  if (hit) warnings.push(`Bilen står i ${the(hit.type)} – flytta isär dem.`);
  else if (near)
    warnings.push(`För nära ${the(near.type)}: det behövs ca ${cm(DOOR_SPACE)} cm mellan bilarna för att kunna öppna dörrarna.`);

  if (room && room.type !== 'ute') {
    const name = room.name.toLowerCase();
    if (!inside(furnCorners(f), room.inner)) warnings.push(`Bilen får inte plats i ${name} – den går in i en vägg.`);
    else if (!inside(furnCorners({ ...f, w: f.w + 2 * DOOR_SPACE, d: f.d + 2 * END_SPACE }), room.inner))
      warnings.push(
        `Trångt i ${name}: det behövs ca ${cm(DOOR_SPACE)} cm bredvid bilen för att kunna öppna dörrarna och ca ${cm(END_SPACE)} cm framför och bakom för att gå förbi.`,
      );
    else if (!hit && !near) info.push(`Bilen får plats i ${name}, med utrymme att öppna dörrarna och gå runt.`);

    // Garageportar i rummets väggar
    const ports = floor.openings.filter((o) => {
      if (o.kind !== 'garageport') return false;
      const w = floor.walls.find((x) => x.id === o.wallId);
      if (!w) return false;
      const c = add(w.a, mul(wallDir(w), o.offset));
      const n = leftNormal(wallDir(w));
      const s = w.thickness / 2 + 50;
      return pointInPolygon(add(c, mul(n, s)), room.inner) || pointInPolygon(add(c, mul(n, -s)), room.inner);
    });
    if (!ports.length) {
      if (room.type === 'garage' || room.type === 'carport') info.push('Rummet har ingen garageport – lägg till en med Dörr-verktyget (Garageport).');
    } else {
      const widest = ports.reduce((a, b) => (b.width > a.width ? b : a));
      const need = f.w + 500;
      if (widest.width < need)
        warnings.push(
          `Garageporten är ${cm(widest.width)} cm bred. För en bil som är ${cm(f.w)} cm bred (utan backspeglar) bör porten vara minst ${cm(need)} cm – gärna 250–300 cm.`,
        );
      if (widest.height < f.h + 100) warnings.push(`Garageporten är ${cm(widest.height)} cm hög – bilen är ${cm(f.h)} cm hög och behöver minst ${cm(f.h + 100)} cm.`);
      if (widest.width >= need && widest.height >= f.h + 100) info.push(`Garageporten (${cm(widest.width)} × ${cm(widest.height)} cm) räcker för bilen.`);
    }
  } else {
    const gf = groundFloorOf(house);
    if (gf?.id === floor.id && hitPaving(floor, f.center)) info.push('Bilen står på uppfarten.');
    else info.push('Bilen står ute på tomten.');
  }
  return { info, warnings };
}
