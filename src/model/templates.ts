// Mallar: färdiga hus att utgå från i stället för ett tomt papper. Ritas upp här med några korta hjälpfunktioner,
// så att de alltid följer appens standardmått för väggar, dörrar och möbler.
import { decorateFloor } from './decorate';
import { addDormer } from './dormer';
import { furnDef } from './furniture';
import { leftNormal, projectOnSegment } from './geometry';
import { addFurniture, addRectangle, addWalls, newId, updateFurniture, wallDir } from './ops';
import type { Floor, House, Opening, OpeningKind, Point, RoomTag, RoomType, Stair, WallKind } from './types';

export type TemplateId = 'enplan' | 'enochhalvt' | 'tvaplan';

export interface HouseTemplate {
  id: TemplateId;
  name: string;
  /** Kort beskrivning */
  text: string;
  build: (furniture?: boolean) => House;
}

/** Väderstreck i ritningen: uppåt är norr */
type Dir = 'N' | 'S' | 'E' | 'W';
const DIR: Record<Dir, Point> = { N: { x: 0, y: -1 }, S: { x: 0, y: 1 }, E: { x: 1, y: 0 }, W: { x: -1, y: 0 } };
/** Möbelns vridning när framsidan pekar åt ett håll */
const FACING: Record<Dir, number> = { S: 0, W: 90, N: 180, E: 270 };

/** Ritar en våning steg för steg */
class Draw {
  floor: Floor;
  constructor(
    level: number,
    private withFurniture: boolean,
  ) {
    this.floor = { id: newId('plan'), name: `Plan ${level + 1}`, level, walls: [], openings: [], roomTags: [], stairs: [], furniture: [] };
  }

  outer(w: number, h: number) {
    this.floor = addRectangle(this.floor, { x: 0, y: 0 }, { x: w, y: h }, 'yttervagg');
    return this;
  }

  /** Väggar: [x1, y1, x2, y2] */
  walls(segs: [number, number, number, number][], kind: WallKind = 'innervagg') {
    this.floor = addWalls(this.floor, segs.map(([x1, y1, x2, y2]) => [{ x: x1, y: y1 }, { x: x2, y: y2 }]), kind);
    return this;
  }

  /** Gör innerväggarna längs en linje bärande */
  bearing(y: number) {
    this.floor = { ...this.floor, walls: this.floor.walls.map((w) => (w.kind === 'innervagg' && w.a.y === y && w.b.y === y ? { ...w, bearing: true } : w)) };
    return this;
  }

  opening(kind: OpeningKind, x: number, y: number, width: number, o: Partial<Opening> = {}, into?: Dir, hinge: 'lo' | 'hi' = 'lo') {
    const p = { x, y };
    const w = this.floor.walls.find((q) => projectOnSegment(p, q.a, q.b).dist < 5);
    if (!w) throw new Error(`Mallen: ingen vägg vid ${x}, ${y}`);
    const d = wallDir(w);
    const n = leftNormal(d);
    const forward = d.x + d.y > 0;
    const op: Opening = {
      id: newId(kind === 'fonster' ? 'f' : 'd'),
      wallId: w.id,
      kind,
      offset: Math.round(Math.hypot(x - w.a.x, y - w.a.y)),
      width,
      height: 2100,
      sill: 0,
      swing: into && n.x * DIR[into].x + n.y * DIR[into].y < 0 ? -1 : 1,
      hingeAtStart: (hinge === 'lo') === forward,
      ...o,
    };
    this.floor = { ...this.floor, openings: [...this.floor.openings, op] };
    return this;
  }

  /** Slagdörr som öppnas mot ett håll, med gångjärnen i den övre/vänstra änden (lo) eller den andra (hi) */
  door(x: number, y: number, into: Dir, hinge: 'lo' | 'hi' = 'lo', width = 900) {
    return this.opening('dorr', x, y, width, {}, into, hinge);
  }
  passage(x: number, y: number, width: number) {
    return this.opening('oppning', x, y, width);
  }
  window(x: number, y: number, width: number, height: number, sill: number) {
    return this.opening('fonster', x, y, width, { height, sill });
  }
  glassDoor(x: number, y: number, width: number) {
    return this.opening('skjutdorr', x, y, width, { model: 'glas' });
  }

  room(x: number, y: number, name: string, type: RoomType, floorMat?: string, wallMat?: string) {
    const tag: RoomTag = { id: newId('r'), at: { x, y }, name, type, ...(floorMat ? { floorMat } : {}), ...(wallMat ? { wallMat } : {}) };
    this.floor = { ...this.floor, roomTags: [...this.floor.roomTags, tag] };
    return this;
  }

  zone(x1: number, y1: number, x2: number, y2: number) {
    this.floor = { ...this.floor, zones: [...(this.floor.zones ?? []), { id: newId('z'), a: { x: x1, y: y1 }, b: { x: x2, y: y2 } }] };
    return this;
  }

  stair(s: Omit<Stair, 'id'>) {
    this.floor = { ...this.floor, stairs: [...(this.floor.stairs ?? []), { id: newId('t'), ...s }] };
    return this;
  }

  /** Möbel med ryggens mitt i (x, y) och framsidan åt ett håll */
  put(type: string, x: number, y: number, facing: Dir, w?: number) {
    const def = furnDef(type);
    if (!this.withFurniture || !def) return this;
    const n = DIR[facing];
    const r = addFurniture(this.floor, type, { x: x + (n.x * def.d) / 2, y: y + (n.y * def.d) / 2 }, FACING[facing]);
    if (r) this.floor = w ? updateFurniture(r.floor, r.id, { w }) : r.floor;
    return this;
  }

  /** Matbord med stolar på långsidorna (x, y = bordets mitt, bordet ligger vänster–höger) */
  dining(x: number, y: number) {
    this.put('matbord', x, y - 450, 'S');
    for (const dx of [-450, 450]) this.put('stol', x + dx, y - 800, 'S').put('stol', x + dx, y + 800, 'N');
    return this;
  }

}

/** Sätter ihop huset och lägger ut småsaker (kuddar, växter, gardiner …) om mallen ska vara möblerad */
function finish(house: House, furniture: boolean): House {
  return furniture ? { ...house, floors: house.floors.map((f) => decorateFloor(f, house).floor) } : house;
}

const KLINKER = 'golv-klinker-gra';
const KAKEL = 'vagg-kakel-metro';

/** Kök längs en rak vägg, 4 m: kyl, bänk, spis, bänk, diskbänk, diskmaskin. x = vänstra änden, y = väggens insida */
function kitchen(d: Draw, x: number, y: number) {
  return d
    .put('kyl', x + 300, y, 'S')
    .put('kokbank', x + 1000, y, 'S', 800)
    .put('spis', x + 1700, y, 'S')
    .put('kokbank', x + 2300, y, 'S', 600)
    .put('diskbank', x + 3000, y, 'S')
    .put('diskmaskin', x + 3700, y, 'S');
}

/** Enplanshus, 15,3 × 8,9 m utvändigt */
function enplan(furniture = true): House {
  const d = new Draw(0, furniture)
    .outer(15000, 8600)
    .walls([
      [8800, 0, 8800, 8600],
      [0, 3600, 5000, 3600],
      [2600, 0, 2600, 3600],
      [5000, 0, 5000, 3600],
      [6600, 0, 6600, 3600],
      [5000, 2000, 6600, 2000],
      [5000, 3600, 6600, 3600],
      [0, 4800, 8800, 4800],
      [3900, 4800, 3900, 8600],
      [6350, 4800, 6350, 8600],
    ])
    .zone(8800, 4000, 15000, 4000)
    // Dörrar
    .door(7700, 0, 'S', 'lo', 1000)
    .passage(8800, 2900, 1400)
    .door(2000, 3600, 'N', 'hi')
    .door(4400, 3600, 'N', 'hi')
    .door(6600, 1300, 'E', 'lo', 800)
    .door(5800, 3600, 'N', 'hi', 800)
    .door(3200, 4800, 'S', 'hi')
    .door(5300, 4800, 'S', 'hi')
    .door(7300, 4800, 'S', 'lo')
    .glassDoor(12300, 8600, 2400)
    // Fönster
    .window(1700, 0, 600, 600, 1400)
    .window(3800, 0, 600, 600, 1400)
    .window(5700, 0, 600, 600, 1400)
    .window(12050, 0, 1400, 1000, 1100)
    .window(15000, 2500, 1600, 1300, 800)
    .window(15000, 6400, 1800, 1300, 800)
    .window(9900, 8600, 1400, 1300, 800)
    .window(2000, 8600, 1800, 1300, 800)
    .window(5400, 8600, 1400, 1300, 800)
    .window(7300, 8600, 1400, 1300, 800)
    .window(0, 4200, 700, 1200, 900)
    // Rum
    .room(1400, 1800, 'Badrum', 'badrum', KLINKER, KAKEL)
    .room(3800, 1800, 'Tvätt och teknik', 'tvatt', KLINKER)
    .room(5800, 1100, 'WC', 'wc', KLINKER)
    .room(5800, 2800, 'Klädkammare', 'kladkammare')
    .room(7700, 2600, 'Hall', 'hall', KLINKER)
    .room(12000, 2400, 'Kök', 'kok')
    .room(12000, 6200, 'Vardagsrum', 'vardagsrum')
    .room(2000, 6700, 'Sovrum 1', 'sovrum')
    .room(5100, 6700, 'Sovrum 2', 'sovrum')
    .room(7600, 6700, 'Sovrum 3', 'sovrum')
    // Badrum, tvätt och wc
    .put('dusch', 150, 600, 'E')
    .put('wc', 150, 1750, 'E')
    .put('handfat', 150, 2700, 'E')
    .put('tvattmaskin', 2648, 500, 'E')
    .put('torktumlare', 2648, 1120, 'E')
    .put('wc', 5400, 150, 'S')
    .put('handfat', 6150, 150, 'S')
    // Klädkammaren
    .put('garderob', 5800, 2048, 'S', 1400);
  kitchen(d, 8900, 150)
    .put('kokbank', 13400, 150, 'S', 1000)
    .dining(12300, 2700)
    // Vardagsrummet
    .put('tvbank', 8848, 6300, 'E')
    .put('soffa3', 13000, 6300, 'W')
    .put('soffbord', 11500, 6300, 'W')
    // Sovrummen
    .put('sang160', 150, 6900, 'E')
    .put('nattduksbord', 150, 5800, 'E')
    .put('garderob', 3852, 6500, 'W')
    .put('garderob', 3852, 7500, 'W')
    .put('sang90', 4420, 8450, 'N')
    .put('garderob', 6302, 6500, 'W')
    .put('skrivbord', 5600, 8450, 'N', 1200)
    .put('sang90', 8280, 8450, 'N')
    .put('garderob', 6398, 6500, 'E')
    .put('skrivbord', 7050, 8450, 'N', 1200);
  return finish({ version: 1, name: 'Enplanshus', floors: [d.floor], roof: { type: 'sadel', pitch: 27, overhang: 500, truss: 'fackverk' } }, furniture);
}

/** 1½-planshus med vindsvåning, 11,8 × 8,3 m utvändigt */
function enochhalvt(furniture = true): House {
  const d = new Draw(0, furniture)
    .outer(11500, 8000)
    .walls([
      [4300, 0, 4300, 4200],
      [0, 4200, 11500, 4200],
      [8400, 0, 8400, 8000],
      [8400, 1800, 11500, 1800],
    ])
    .bearing(4200)
    .stair({ center: { x: 5758, y: 3150 }, rotation: 180, width: 1000, length: 3900, shape: 'U', turnType: 'vilplan', before: 7, going: 260, turn: 'hoger' })
    .door(7500, 0, 'S', 'hi', 1000)
    .passage(4300, 1450, 1000)
    .passage(7760, 4200, 1000)
    .passage(2500, 4200, 1800)
    .door(8400, 1000, 'E', 'lo')
    .door(8400, 3000, 'E', 'hi')
    .door(8400, 5400, 'E', 'hi')
    .glassDoor(6350, 8000, 2400)
    .window(3150, 0, 1400, 1000, 1100)
    .window(0, 2600, 1400, 1300, 800)
    .window(0, 6000, 1400, 1300, 800)
    .window(2100, 8000, 1800, 1300, 800)
    .window(11500, 3100, 600, 600, 1400)
    .window(11500, 6000, 1600, 1300, 800)
    .room(2000, 2000, 'Kök', 'kok')
    .room(4000, 6000, 'Vardagsrum', 'vardagsrum')
    .room(7000, 1200, 'Hall', 'hall', KLINKER)
    .room(9900, 1000, 'Tvätt och teknik', 'teknik', KLINKER)
    .room(9900, 3000, 'Badrum', 'badrum', KLINKER, KAKEL)
    .room(9900, 6000, 'Sovrum 1', 'sovrum')
    .put('garderob', 5700, 150, 'S', 1400)
    .put('tvattmaskin', 10950, 150, 'S')
    .put('torktumlare', 10330, 150, 'S')
    .put('dusch', 11350, 2300, 'W')
    .put('wc', 11350, 3130, 'W')
    .put('handfat', 11350, 3800, 'W')
    .put('tvbank', 150, 6250, 'E')
    .put('soffa3', 4300, 6250, 'W')
    .put('soffbord', 2900, 6250, 'W')
    .put('sang160', 9900, 7850, 'N')
    .put('garderob', 10850, 4248, 'S')
    .put('garderob', 9850, 4248, 'S');
  kitchen(d, 150, 150).dining(2000, 2900);

  const u = new Draw(1, furniture)
    .outer(11500, 8000)
    .walls([
      [4300, 0, 4300, 8000],
      [8400, 0, 8400, 8000],
      [4300, 2100, 8400, 2100],
      [0, 2600, 4300, 2600],
      [8400, 4000, 11500, 4000],
    ]);
  // Knäväggar på långsidorna och en takkupa mot söder
  const KNEE = 1200;
  u.floor = {
    ...u.floor,
    knee: KNEE,
    walls: u.floor.walls.map((w) => (w.kind === 'yttervagg' && w.a.y === w.b.y ? { ...w, height: KNEE } : w)),
  };
  const south = u.floor.walls.find((w) => w.kind === 'yttervagg' && w.a.y === 8000 && w.b.y === 8000 && Math.min(w.a.x, w.b.x) === 4300);
  const kupa = south && addDormer(u.floor, south.id, 2800, 2300);
  if (kupa) u.floor = kupa.floor;
  u.door(7700, 2100, 'N', 'hi', 800)
    .door(4300, 4800, 'W', 'lo')
    .door(3300, 2600, 'N', 'hi', 800)
    .door(8400, 3300, 'E', 'hi')
    .door(8400, 4700, 'E', 'lo')
    .window(6350, 8000, 2200, 1400, 800)
    .window(0, 3500, 1400, 1200, 900)
    .window(0, 6000, 1400, 1200, 900)
    .window(11500, 2500, 1400, 1200, 900)
    .window(11500, 5500, 1400, 1200, 900)
    .room(6300, 6000, 'Allrum', 'vardagsrum')
    .room(6300, 1200, 'Badrum', 'badrum', KLINKER, KAKEL)
    .room(2000, 5200, 'Sovrum 2', 'sovrum')
    .room(2000, 1500, 'Klädkammare', 'kladkammare')
    .room(9900, 2400, 'Sovrum 3', 'sovrum')
    .room(9900, 5600, 'Sovrum 4', 'sovrum')
    .put('badkar', 5250, 150, 'S')
    .put('dusch', 4348, 1560, 'E')
    .put('handfat', 6350, 2052, 'N')
    .put('wc', 7000, 2052, 'N')
    .put('sang160', 150, 4850, 'E')
    .put('garderob', 700, 2648, 'S')
    .put('garderob', 1700, 2648, 'S')
    .put('garderob', 150, 1900, 'E')
    .put('tvbank', 4348, 6300, 'E')
    .put('soffa2', 8352, 6300, 'W')
    .put('soffbord', 7000, 6300, 'W')
    .put('sang90', 11350, 700, 'W')
    .put('garderob', 10850, 3952, 'N')
    .put('sang90', 11350, 7300, 'W')
    .put('garderob', 10850, 4048, 'S')
    .put('skrivbord', 8447, 1900, 'E')
    .put('skrivbord', 8447, 6100, 'E');
  return finish({ version: 1, name: '1½-planshus', floors: [d.floor, u.floor], roof: { type: 'sadel', pitch: 45, overhang: 500, truss: 'vind' } }, furniture);
}

/** Tvåplanshus, 10,5 × 8,7 m utvändigt */
function tvaplan(furniture = true): House {
  const d = new Draw(0, furniture)
    .outer(10200, 8400)
    .walls([
      [3000, 0, 3000, 4400],
      [7000, 0, 7000, 4400],
      [0, 4400, 10200, 4400],
      [7000, 1900, 10200, 1900],
    ])
    .bearing(4400)
    .zone(4600, 4400, 4600, 8400)
    .stair({ center: { x: 4460, y: 3350 }, rotation: 180, width: 1000, length: 3900, shape: 'U', turnType: 'vilplan', before: 7, going: 260, turn: 'hoger' })
    .door(6000, 0, 'S', 'lo', 1000)
    .door(3000, 1100, 'W', 'hi')
    .door(7000, 1000, 'E', 'lo')
    .door(7000, 3500, 'E', 'hi')
    .passage(6400, 4400, 1000)
    .glassDoor(6000, 8400, 2200)
    .window(0, 2000, 600, 600, 1400)
    .window(7600, 0, 600, 600, 1400)
    .window(10200, 3150, 1400, 1300, 800)
    .window(2300, 8400, 1800, 1300, 800)
    .window(0, 6700, 1400, 1300, 800)
    .window(8800, 8400, 1800, 1300, 800)
    .window(10200, 6300, 1400, 1300, 800)
    .room(1500, 2200, 'Tvätt och teknik', 'teknik', KLINKER)
    .room(5200, 1200, 'Hall', 'hall', KLINKER)
    .room(8600, 1000, 'WC/dusch', 'badrum', KLINKER, KAKEL)
    .room(8600, 3100, 'Gästrum', 'sovrum')
    .room(2300, 6400, 'Kök', 'kok')
    .room(7400, 6400, 'Vardagsrum', 'vardagsrum')
    .put('garderob', 4450, 150, 'S', 1600)
    .put('tvattmaskin', 500, 150, 'S')
    .put('torktumlare', 1120, 150, 'S')
    .put('handfat', 8350, 1852, 'N')
    .put('dusch', 10050, 600, 'W')
    .put('wc', 10050, 1550, 'W')
    .put('sang90', 10050, 2420, 'W')
    .put('skrivbord', 10050, 3700, 'W', 1200)
    .put('garderob', 8600, 4352, 'N')
    .put('tvbank', 8700, 4448, 'S')
    .put('soffbord', 8700, 5900, 'N')
    .put('soffa3', 8700, 7900, 'N');
  kitchen(d, 150, 4448).dining(2300, 6900);

  const u = new Draw(1, furniture)
    .outer(10200, 8400)
    .walls([
      [3000, 0, 3000, 5500],
      [7000, 0, 7000, 5500],
      [3000, 2300, 7000, 2300],
      [0, 5500, 10200, 5500],
      [4950, 5500, 4950, 8400],
    ])
    .door(6400, 2300, 'N', 'hi')
    .door(3000, 4900, 'W', 'hi')
    .door(7000, 4900, 'E', 'hi')
    .door(4000, 5500, 'S', 'hi')
    .door(6100, 5500, 'S', 'lo')
    .window(5300, 0, 600, 600, 1400)
    .window(0, 3500, 1600, 1300, 800)
    .window(10200, 1500, 1400, 1300, 800)
    .window(10200, 4600, 1400, 1300, 800)
    .window(2300, 8400, 1800, 1300, 800)
    .window(8000, 8400, 1800, 1300, 800)
    .room(5000, 1300, 'Badrum', 'badrum', KLINKER, KAKEL)
    .room(5500, 4900, 'Hall', 'hall')
    .room(1500, 2800, 'Sovrum 2', 'sovrum')
    .room(8600, 2800, 'Sovrum 1', 'sovrum')
    .room(2500, 7000, 'Sovrum 3', 'sovrum')
    .room(7500, 7000, 'Sovrum 4', 'sovrum')
    .put('badkar', 3048, 1150, 'E')
    .put('dusch', 4550, 150, 'S')
    .put('handfat', 5400, 150, 'S')
    .put('wc', 6100, 150, 'S')
    .put('sang90', 650, 150, 'S')
    .put('garderob', 2952, 2500, 'W', 1800)
    .put('skrivbord', 150, 3500, 'E')
    .put('sang160', 10050, 3050, 'W')
    .put('garderob', 9500, 150, 'S')
    .put('garderob', 8500, 150, 'S')
    .put('sang90', 650, 5548, 'S')
    .put('garderob', 2350, 5548, 'S', 1800)
    .put('skrivbord', 2300, 8250, 'N')
    .put('sang90', 10050, 7700, 'W')
    .put('garderob', 8900, 5548, 'S', 1800)
    .put('skrivbord', 6700, 8250, 'N');
  return finish({ version: 1, name: 'Tvåplanshus', floors: [d.floor, u.floor], roof: { type: 'sadel', pitch: 27, overhang: 500, truss: 'fackverk' } }, furniture);
}

export const TEMPLATES: HouseTemplate[] = [
  { id: 'enplan', name: '1-plan', text: 'Allt på ett plan: tre sovrum längs ena sidan och ett öppet kök och vardagsrum tvärs genom huset.', build: enplan },
  { id: 'enochhalvt', name: '1½-plan', text: 'Vindsvåning under snedtak med takkupa. Ett sovrum nere, tre sovrum och ett allrum uppe.', build: enochhalvt },
  { id: 'tvaplan', name: '2-plan', text: 'Två hela våningar på liten tomtyta. Gästrum, kök och vardagsrum nere, fyra sovrum uppe.', build: tvaplan },
];
