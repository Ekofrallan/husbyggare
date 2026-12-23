// Möbelkatalog. Varje möbel byggs av enkla lådor och cylindrar som används både för
// 2D-symbolen (sedd uppifrån) och 3D-modellen. Mått i mm, lokala koordinater:
// x längs bredden (−w/2…w/2), y längs djupet där −d/2 är ryggen (mot väggen) och +d/2 framsidan.
import { add, cross, leftNormal, mul, projectOnSegment, sub } from './geometry';
import { wallDir } from './ops';
import type { Floor, Furniture, Point } from './types';

export type FurnCat = 'vardagsrum' | 'eld' | 'kok' | 'sovrum' | 'bad' | 'kontor' | 'dekor' | 'tradgard' | 'bilar' | 'ovrigt';

export const FURN_CAT_LABEL: Record<FurnCat, string> = {
  vardagsrum: 'Vardagsrum',
  eld: 'Kamin och eldstad',
  kok: 'Kök & matplats',
  sovrum: 'Sovrum',
  bad: 'Badrum & tvätt',
  kontor: 'Kontor',
  dekor: 'Småsaker och dekor',
  tradgard: 'Trädgård',
  bilar: 'Bilar',
  ovrigt: 'Övrigt',
};

export interface Part {
  /** ball = klot (trädkrona, buske), cone = kon (gran), wheel = liggande cylinder längs x (hjul), disc = rund skiva som vetter framåt (lucka) */
  s: 'box' | 'cyl' | 'ball' | 'cone' | 'wheel' | 'disc';
  x: number;
  y: number;
  w: number;
  d: number;
  z0: number;
  z1: number;
  /** 'main' = möbelns valda färg, 'glass' = glas, 'mirror' = spegel, annars en färgkod */
  c: string;
  /** false = ritas inte i 2D */
  plan?: boolean;
  /** Rundade kanter i 3D (mm). Utan värde: en liten avrundning efter delens storlek. 0 = skarpa kanter. */
  r?: number;
}

export interface FurnDef {
  type: string;
  name: string;
  cat: FurnCat;
  w: number;
  d: number;
  h: number;
  color: string;
  parts: Part[];
  /** Extra linjer i 2D-symbolen (lokala mm) */
  lines?: [number, number, number, number][];
  /** Fäst ryggen mot närmaste vägg vid placering */
  wallSnap: boolean;
  /**
   * Eldstad: skorstenen börjar här (lokala mm, z = höjd över golvet) och går rakt upp genom våningarna
   * och taket. stal = isolerad stålskorsten (rund, size = ytterdiameter), murad = kvadratisk (size = sida).
   */
  chimney?: { x: number; y: number; z: number; kind: 'stal' | 'murad'; size: number };
  /** Växt på tomten: ritas utan ram i planen och syns i 3D även när möblerna är dolda */
  plant?: boolean;
  /** Står ute (växter, bilar): syns i 3D även när möblerna är dolda och kommer alltid med på planritningen */
  outdoor?: boolean;
  /** Liten sak eller dekor: inget hinder i kontrollen av planlösningen */
  decor?: boolean;
  /** Höjd över golvet (mm) när saken ställs ut, t.ex. en tavla på väggen */
  lift?: number;
}

const box = (x: number, y: number, w: number, d: number, z0: number, z1: number, c = 'main', plan = true): Part => ({ s: 'box', x, y, w, d, z0, z1, c, plan });
const cyl = (x: number, y: number, w: number, d: number, z0: number, z1: number, c = 'main', plan = true): Part => ({ s: 'cyl', x, y, w, d, z0, z1, c, plan });

const ball = (x: number, y: number, w: number, d: number, z0: number, z1: number, c = 'main'): Part => ({ s: 'ball', x, y, w, d, z0, z1, c });
const cone = (x: number, y: number, w: number, d: number, z0: number, z1: number, c = 'main'): Part => ({ s: 'cone', x, y, w, d, z0, z1, c });
const BARK = '#6b4f35';

/**
 * Bil sedd i lokala mm: bredden längs x, längden längs y med fronten åt +y.
 * hood = höjden på motorhuven/karossens överkant, cabin = kupéns början och slut som andel av längden (−0,5…0,5).
 * van = skåp: hela bakdelen är hög.
 */
function car(w: number, d: number, h: number, o: { hood: number; cabin: [number, number]; wheel?: number; van?: boolean }): Part[] {
  const wd = o.wheel ?? 660;
  const GLASS = '#33404d';
  const [c0, c1] = o.cabin;
  const cy = ((c0 + c1) / 2) * d;
  const cl = (c1 - c0) * d;
  const ax = w / 2 - 170;
  const ay = d / 2 - Math.max(750, d * 0.17);
  const wheel = (x: number, y: number): Part => ({ s: 'wheel', x, y, w: 230, d: wd, z0: 0, z1: wd, c: '#1d1d1f', plan: false });
  const parts: Part[] = [
    box(0, 0, w - 60, d, wd * 0.42, o.hood),
    box(0, 0, w - 120, d - 120, 160, wd * 0.42 + 10, '#2a2a2c', false),
    wheel(-ax, ay),
    wheel(ax, ay),
    wheel(-ax, -ay),
    wheel(ax, -ay),
    box(-(w / 2 - 230), d / 2 - 8, 320, 30, o.hood - 200, o.hood - 90, '#f4f1e4', false),
    box(w / 2 - 230, d / 2 - 8, 320, 30, o.hood - 200, o.hood - 90, '#f4f1e4', false),
    box(-(w / 2 - 200), -d / 2 + 8, 260, 30, o.hood - 190, o.hood - 70, '#b3261e', false),
    box(w / 2 - 200, -d / 2 + 8, 260, 30, o.hood - 190, o.hood - 70, '#b3261e', false),
  ];
  if (o.van) {
    // Skåpet bakom förarhytten och en vindruta framtill
    const back = -d / 2;
    parts.push(box(0, (back + c0 * d) / 2, w - 60, c0 * d - back + 1, o.hood - 1, h));
    parts.push(box(0, ((c0 + c1) / 2) * d, w - 120, (c1 - c0) * d, o.hood, h - 80, GLASS, false));
    parts.push(box(0, ((c0 + c1) / 2) * d - 40, w - 100, (c1 - c0) * d - 80, h - 80, h));
  } else {
    parts.push(box(0, cy, w - 220, cl, o.hood - 1, h - 70, GLASS, false));
    parts.push(box(0, cy, w - 260, cl - 220, h - 70, h));
  }
  return parts;
}

/** Samma del men med rundade kanter (mjuka dynor, madrasser) */
const soft = (p: Part, r: number): Part => ({ ...p, r });

/**
 * Luckor på framsidan (+y) av ett skåp: n luckor sida vid sida mellan z0 och z1, med smala springor
 * och ett handtag på varje. Bara i 3D.
 */
function doors(w: number, front: number, z0: number, z1: number, n: number, handle: 'upp' | 'ner' | 'sida' = 'upp', c = 'main'): Part[] {
  // Mörk skiva bakom luckorna: springorna syns som skuggade linjer
  const out: Part[] = [{ ...box(0, front + 1, w - 2, 2, z0, z1, '#6f6e6a', false), r: 0 }];
  const dw = w / n;
  for (let i = 0; i < n; i++) {
    const x = -w / 2 + dw * (i + 0.5);
    out.push({ ...box(x, front + 9, dw - 4, 18, z0 + 2, z1 - 2, c, false), r: 3 });
    // Handtaget sitter mot mitten (par av luckor) eller överst/nederst
    const hx = n > 1 ? x + (i % 2 === 0 ? dw / 2 - 45 : -dw / 2 + 45) : x + dw / 2 - 45;
    if (handle === 'sida') out.push({ ...box(hx, front + 30, 14, 14, z0 + (z1 - z0) * 0.4, z0 + (z1 - z0) * 0.6, STEEL, false), r: 5 });
    else {
      const hz = handle === 'upp' ? z1 - 60 : z0 + 60;
      out.push({ ...box(x, front + 30, Math.min(160, dw * 0.4), 14, hz - 7, hz + 7, STEEL, false), r: 5 });
    }
  }
  return out;
}

/** Lådor på framsidan: n lådor ovanpå varandra med ett handtag mitt på varje */
function drawers(w: number, front: number, z0: number, z1: number, n: number, c = 'main'): Part[] {
  const out: Part[] = [{ ...box(0, front + 1, w - 2, 2, z0, z1, '#6f6e6a', false), r: 0 }];
  const dh = (z1 - z0) / n;
  for (let i = 0; i < n; i++) {
    const a = z0 + dh * i, b = a + dh;
    out.push({ ...box(0, front + 9, w - 4, 18, a + 2, b - 2, c, false), r: 3 });
    out.push({ ...box(0, front + 30, Math.min(220, w * 0.35), 14, (a + b) / 2 - 7, (a + b) / 2 + 7, STEEL, false), r: 5 });
  }
  return out;
}

/** Spjälstaket med längden w: en spjäla ungefär var 14:e cm och en stolpe högst var 2,5:e meter */
function fence(w: number): Part[] {
  const n = Math.max(1, Math.round((w - 70) / 142));
  const posts = Math.max(1, Math.ceil(w / 2500));
  return [
    box(0, 0, w, 45, 250, 330),
    box(0, 0, w, 45, 800, 880),
    ...Array.from({ length: n + 1 }, (_, i) => box(-w / 2 + 35 + (i * (w - 70)) / n, 30, 70, 22, 60, 1100)),
    ...Array.from({ length: posts + 1 }, (_, i) => box(-w / 2 + 45 + (i * (w - 90)) / posts, -45, 90, 90, 0, 1000, 'main', false)),
  ];
}

const DARK = '#3a3a3a';
const WHITE = '#f6f5f2';
const STEEL = '#c3c7cb';
const COUNTER = '#4a4a47';
const WOOD = '#9a7550';

function legs(w: number, d: number, inset: number, h: number, size = 45, c = DARK): Part[] {
  const x = w / 2 - inset;
  const y = d / 2 - inset;
  return [cyl(-x, -y, size, size, 0, h, c, false), cyl(x, -y, size, size, 0, h, c, false), cyl(-x, y, size, size, 0, h, c, false), cyl(x, y, size, size, 0, h, c, false)];
}

function sofa(w: number): Part[] {
  const n = w > 1600 ? 3 : w > 1000 ? 2 : 1;
  const seatW = w - 400;
  const cush: Part[] = [];
  for (let i = 0; i < n; i++) {
    const x = -seatW / 2 + seatW / n / 2 + (i * seatW) / n;
    cush.push(soft(box(x, 110, seatW / n - 12, 620, 400, 530), 60));
    // Ryggkuddar som lutar mot ryggen
    cush.push(soft(box(x, -200, seatW / n - 16, 190, 520, 820, 'main', false), 80));
  }
  return [
    ...legs(w - 80, 820, 60, 120, 40, '#5a4634'),
    soft(box(0, 100, seatW, 700, 120, 410), 30),
    soft(box(0, -350, w, 200, 120, 760), 50),
    soft(box(-w / 2 + 100, 0, 200, 900, 120, 620), 70),
    soft(box(w / 2 - 100, 0, 200, 900, 120, 620), 70),
    ...cush,
  ];
}

function bed(W: number): FurnDef {
  const w = W + 60;
  const parts: Part[] = [
    box(0, 25, w, 2050, 120, 320, WOOD),
    ...legs(w, 2050, 60, 120, 60, WOOD).map((p) => ({ ...p, y: p.y + 25 })),
    soft(box(0, 40, W, 1990, 320, 540, '#f4f2ec'), 60),
    soft(box(0, -1025, w, 60, 0, 1000, WOOD), 25),
    // Täcket hänger ner lite över kanterna
    soft(box(0, 300, W + 60, 1420, 500, 600), 70),
    soft(box(0, -380, W - 20, 120, 540, 590, 'main', false), 40),
  ];
  if (W >= 1200) parts.push(soft(box(-W / 4, -800, W / 2 - 100, 400, 540, 690, '#ffffff'), 70), soft(box(W / 4, -800, W / 2 - 100, 400, 540, 690, '#ffffff'), 70));
  else parts.push(soft(box(0, -800, W - 180, 400, 540, 690, '#ffffff'), 70));
  return { type: `sang${W / 10}`, name: `Säng ${W / 10} cm`, cat: 'sovrum', w, d: 2100, h: 1000, color: '#9fb3c8', parts, wallSnap: true };
}

/**
 * L-format hörnskåp 900 × 900 mm i köksraden: ryggen mot väggen bakom och ena kortsidan mot väggen i
 * hörnet. `side` = −1 när armen går fram längs vänstra väggen, +1 längs högra. Skåpdjup 600 mm.
 */
function cornerCabinet(side: -1 | 1): Part[] {
  // Bakre delen längs hela bredden, och armen som går fram längs väggen i hörnet
  const arms: [number, number, number, number][] = [
    [0, -150, 900, 600],
    [side * 150, 300, 600, 300],
  ];
  return arms.flatMap(([x, y, w, d]) => [
    box(x, y, w - 40, d - 40, 0, 100, '#555', false),
    box(x, y, w, d, 100, 870),
    box(x, y, w, d, 870, 900, COUNTER),
  ]);
}

/** Tvättmaskin med torktumlare staplad ovanpå (stapelsats med utdragbar hylla emellan) */
const LAUNDRY_TOWER: Part[] = [
  box(0, 0, 600, 600, 0, 850),
  box(0, 10, 600, 580, 850, 880, '#9aa0a6', false),
  box(0, 0, 600, 600, 880, 1730),
  box(0, 0, 420, 420, 1730, 1732, '#d6dade'),
];

function cabinet(w: number, extra: Part[] = [], front = true): Part[] {
  const n = Math.max(1, Math.round(w / 600));
  return [
    box(0, 0, w, 520, 0, 100, '#555', false),
    box(0, 15, w, 530, 100, 870),
    { ...box(0, 0, w, 600, 870, 900, COUNTER), r: 4 },
    ...(front ? doors(w, 280, 110, 870, n, 'upp') : []),
    ...extra,
  ];
}

/** Bokhylla 900 × 350 × 2000: sidor, hyllplan och böcker i olika färger */
function bookcase(): Part[] {
  const out: Part[] = [box(0, -165, 900, 20, 0, 2000), box(-440, 0, 20, 350, 0, 2000, 'main', false), box(440, 0, 20, 350, 0, 2000, 'main', false)];
  const COLORS = ['#8b3a3a', '#2f4f6f', '#c9a86a', '#3d5c3d', '#e8e2d4', '#5b4a6b', '#a85d2f'];
  let k = 0;
  for (let i = 0; i <= 5; i++) {
    const z = 40 + i * 380;
    out.push(box(0, 0, 860, 330, z - 20, z, 'main', false));
    if (i === 5) break;
    // Böcker på hyllan (inte på alla – lite luft)
    let x = -420;
    while (x < 380) {
      const bw = 25 + ((k * 37) % 30);
      const bh = 220 + ((k * 53) % 90);
      if ((k * 7) % 11 !== 0) out.push({ ...box(x + bw / 2, 10, bw - 2, 230, z, z + bh, COLORS[k % COLORS.length], false), r: 2 });
      x += bw;
      k++;
    }
  }
  return out;
}

/** Rund lucka på framsidan av en tvättmaskin/torktumlare */
const porthole = (front: number, zc: number): Part => ({ s: 'disc', x: 0, y: front + 6, w: 320, d: 12, z0: zc - 160, z1: zc + 160, c: '#9aa3ab', plan: false });

export const FURNITURE: FurnDef[] = [
  // Bilar: ställs i garaget, carporten eller på uppfarten. Fronten pekar åt samma håll som möbelns framsida.
  { type: 'smabil', name: 'Liten bil', cat: 'bilar', w: 1750, d: 3900, h: 1480, color: '#b8322a', wallSnap: false, outdoor: true,
    parts: car(1750, 3900, 1480, { hood: 860, cabin: [-0.4, 0.17], wheel: 620 }) },
  { type: 'kombi', name: 'Kombi', cat: 'bilar', w: 1850, d: 4800, h: 1500, color: '#7c8893', wallSnap: false, outdoor: true,
    parts: car(1850, 4800, 1500, { hood: 880, cabin: [-0.46, 0.12] }) },
  { type: 'suv', name: 'SUV', cat: 'bilar', w: 1950, d: 4750, h: 1750, color: '#2c3e50', wallSnap: false, outdoor: true,
    parts: car(1950, 4750, 1750, { hood: 1060, cabin: [-0.44, 0.14], wheel: 760 }) },
  { type: 'elbil', name: 'Elbil', cat: 'bilar', w: 1900, d: 4700, h: 1450, color: '#f2f2ef', wallSnap: false, outdoor: true,
    parts: car(1900, 4700, 1450, { hood: 820, cabin: [-0.33, 0.2], wheel: 680 }) },
  { type: 'skapbil', name: 'Skåpbil', cat: 'bilar', w: 2050, d: 5400, h: 2400, color: '#ececea', wallSnap: false, outdoor: true,
    parts: car(2050, 5400, 2400, { hood: 1150, cabin: [0.22, 0.34], wheel: 700, van: true }) },
  { type: 'husbil', name: 'Husbil', cat: 'bilar', w: 2300, d: 7000, h: 3000, color: '#f1efe9', wallSnap: false, outdoor: true,
    parts: [...car(2300, 7000, 3000, { hood: 1200, cabin: [0.26, 0.36], wheel: 760, van: true }), box(0, -400, 2310, 5300, 1500, 1650, '#5d7590', false)] },
  // Trädgård: placeras ute på tomten (våningen i marknivå). Storleken går att ändra i panelen.
  { type: 'lovtrad', name: 'Lövträd', cat: 'tradgard', w: 4500, d: 4500, h: 7000, color: '#5b8a3c', wallSnap: false, plant: true, outdoor: true,
    parts: [cyl(0, 0, 320, 320, 0, 3400, BARK), cyl(500, 200, 140, 140, 2600, 4200, BARK), ball(0, 0, 3800, 3800, 2400, 6000), ball(800, -600, 2800, 2800, 3800, 6800), ball(-900, 500, 2600, 2600, 3500, 6400), ball(-200, 300, 2600, 2600, 4800, 7000), ball(900, 900, 2200, 2200, 2900, 5000)] },
  { type: 'frukttrad', name: 'Fruktträd', cat: 'tradgard', w: 3000, d: 3000, h: 4000, color: '#6c9a44', wallSnap: false, plant: true, outdoor: true,
    parts: [cyl(0, 0, 200, 200, 0, 1800, BARK), ball(0, 0, 3000, 3000, 1100, 4000), ball(600, 900, 220, 220, 1800, 2020, '#c8382e'), ball(-900, 300, 220, 220, 2100, 2320, '#c8382e'), ball(200, -1000, 220, 220, 2500, 2720, '#c8382e')] },
  { type: 'barrtrad', name: 'Gran/barrträd', cat: 'tradgard', w: 3000, d: 3000, h: 8000, color: '#2f5e34', wallSnap: false, plant: true, outdoor: true,
    parts: [cyl(0, 0, 300, 300, 0, 1500, BARK), cone(0, 0, 3000, 3000, 500, 4200), cone(0, 0, 2400, 2400, 2300, 5600), cone(0, 0, 1700, 1700, 4000, 7000), cone(0, 0, 1000, 1000, 5600, 8000)] },
  { type: 'buske', name: 'Buske', cat: 'tradgard', w: 1600, d: 1600, h: 1400, color: '#5f8f45', wallSnap: false, plant: true, outdoor: true,
    parts: [ball(0, 0, 1600, 1600, -150, 1400), ball(350, 250, 900, 900, 600, 1400)] },
  { type: 'litenbuske', name: 'Liten buske', cat: 'tradgard', w: 700, d: 700, h: 600, color: '#6f9c4e', wallSnap: false, plant: true, outdoor: true,
    parts: [ball(0, 0, 700, 700, -80, 600)] },
  { type: 'hack', name: 'Häck', cat: 'tradgard', w: 3000, d: 600, h: 1300, color: '#4b7a37', wallSnap: false, plant: true, outdoor: true,
    parts: [box(0, 0, 3000, 600, 0, 1300)] },
  { type: 'staket', name: 'Staket (spjälor)', cat: 'tradgard', w: 3000, d: 100, h: 1100, color: '#f1efe9', wallSnap: false, outdoor: true,
    parts: fence(3000) },
  { type: 'blommor', name: 'Blommor/perenner', cat: 'tradgard', w: 800, d: 800, h: 500, color: '#7aa356', wallSnap: false, plant: true, outdoor: true,
    parts: [ball(0, 0, 800, 800, -60, 380), ball(-180, 120, 240, 240, 280, 500, '#d9577a'), ball(200, -80, 240, 240, 280, 500, '#f2c94c'), ball(-40, -220, 220, 220, 270, 480, '#9b6bd6'), ball(150, 230, 200, 200, 260, 460, '#f4f1ea')] },
  {
    type: 'utegrupp',
    name: 'Bistrogrupp (bord och 2 stolar)',
    cat: 'tradgard',
    w: 1830,
    d: 780,
    h: 860,
    color: '#a8743f',
    wallSnap: false,
    outdoor: true,
    parts: [
      cyl(0, 0, 600, 600, 700, 730),
      cyl(0, 0, 40, 40, 0, 700, '#3a3a3a', false),
      box(-650, 0, 430, 450, 430, 460),
      box(-650, -200, 430, 40, 460, 860),
      ...legs(430, 450, 30, 430, 25, '#3a3a3a').map((p) => ({ ...p, x: p.x - 650 })),
      box(650, 0, 430, 450, 430, 460),
      box(650, 200, 430, 40, 460, 860),
      ...legs(430, 450, 30, 430, 25, '#3a3a3a').map((p) => ({ ...p, x: p.x + 650 })),
    ],
  },
  // Vardagsrum
  { type: 'soffa3', name: 'Soffa 3-sits', cat: 'vardagsrum', w: 2200, d: 900, h: 800, color: '#6b7a8f', parts: sofa(2200), wallSnap: true },
  { type: 'soffa2', name: 'Soffa 2-sits', cat: 'vardagsrum', w: 1600, d: 900, h: 800, color: '#8a7b6b', parts: sofa(1600), wallSnap: true },
  {
    type: 'fatolj',
    name: 'Fåtölj',
    cat: 'vardagsrum',
    w: 850,
    d: 850,
    h: 800,
    color: '#b5835a',
    parts: [...legs(780, 780, 50, 120, 40, '#5a4634'), soft(box(0, 90, 650, 620, 120, 410), 30), soft(box(0, -325, 850, 200, 120, 800), 60), soft(box(-325, 0, 200, 850, 120, 600), 70), soft(box(325, 0, 200, 850, 120, 600), 70), soft(box(0, 110, 610, 560, 400, 530), 60), soft(box(0, -190, 600, 180, 520, 800, 'main', false), 80)],
    wallSnap: false,
  },
  { type: 'soffbord', name: 'Soffbord', cat: 'vardagsrum', w: 1200, d: 600, h: 450, color: '#a07a52', parts: [box(0, 0, 1200, 600, 410, 450), ...legs(1200, 600, 60, 410)], wallSnap: false },
  { type: 'soffbordrunt', name: 'Runt soffbord', cat: 'vardagsrum', w: 1300, d: 1300, h: 490, color: '#d9d6cf', parts: [cyl(0, 0, 1300, 1300, 450, 490), cyl(0, 0, 500, 500, 0, 450, '#2b2b2b', false)], wallSnap: false },
  { type: 'sidobord', name: 'Sidobord', cat: 'vardagsrum', w: 550, d: 450, h: 550, color: '#a07a52', parts: [box(0, 0, 550, 450, 510, 550), box(0, 0, 550, 450, 200, 230, 'main', false), ...legs(550, 450, 30, 510, 40)], wallSnap: false },
  {
    type: 'tvbank',
    name: 'TV-bänk med TV',
    cat: 'vardagsrum',
    w: 1800,
    d: 450,
    h: 500,
    color: '#f0eee9',
    parts: [box(0, -10, 1800, 430, 60, 500), box(0, 0, 1760, 420, 0, 60, DARK, false), ...doors(1800, 205, 70, 490, 3, 'sida'), { ...box(0, -60, 1300, 50, 520, 1270, '#151515', false), r: 8 }, box(0, -40, 300, 200, 500, 520, '#151515', false)],
    wallSnap: true,
  },
  { type: 'bokhylla', name: 'Bokhylla', cat: 'vardagsrum', w: 900, d: 350, h: 2000, color: '#f2f0ea', parts: bookcase(), lines: [[-450, 175, 450, 175]], wallSnap: true },
  { type: 'hyllaladar', name: 'Hylla med lådor', cat: 'vardagsrum', w: 1140, d: 490, h: 1880, color: '#b07d4f', parts: [box(0, 0, 1140, 490, 0, 1880, 'main', true), ...drawers(1140, 235, 80, 900, 4)], lines: [[-570, 245, 570, 245]], wallSnap: true },
  // Kök
  { type: 'kokbank', name: 'Köksbänk (bänkskåp)', cat: 'kok', w: 1200, d: 600, h: 900, color: WHITE, parts: cabinet(1200), wallSnap: true },
  { type: 'overskap', name: 'Överskåp', cat: 'kok', w: 1200, d: 350, h: 700, color: WHITE, parts: [box(0, -10, 1200, 330, 1450, 2150, 'main', true), ...doors(1200, 155, 1450, 2150, 2, 'ner')], lines: [[-600, 175, 600, -175]], wallSnap: true },
  {
    type: 'diskbank',
    name: 'Diskbänk',
    cat: 'kok',
    w: 800,
    d: 600,
    h: 900,
    color: WHITE,
    parts: cabinet(800, [
      // Ho i rostfritt: kant runt en mörkare, nedsänkt botten
      { ...box(0, 40, 540, 420, 896, 902, STEEL), r: 6 },
      { ...box(0, 40, 460, 340, 897, 903, '#666b6f', false), r: 30 },
      cyl(0, 40, 50, 50, 903, 904, '#5f6366', false),
      // Blandare: pelare, båge och pip
      cyl(0, -230, 50, 50, 900, 940, STEEL),
      cyl(0, -230, 30, 30, 940, 1250, STEEL, false),
      box(0, -150, 30, 190, 1225, 1255, STEEL, false),
      cyl(0, -60, 26, 26, 1160, 1240, STEEL, false),
      box(40, -230, 90, 16, 1000, 1016, STEEL, false),
    ]),
    wallSnap: true,
  },
  {
    type: 'spis',
    name: 'Spis med häll',
    cat: 'kok',
    w: 600,
    d: 600,
    h: 900,
    color: '#ececec',
    parts: [
      box(0, 0, 600, 600, 0, 900),
      { ...box(0, 0, 590, 580, 900, 908, '#121314'), r: 3 },
      box(0, 304, 520, 10, 180, 720, '#1f2326', false),
      { ...box(0, 318, 420, 16, 740, 760, STEEL, false), r: 6 },
      // Kokzoner: ljusare ringar på glaset
      cyl(-140, -130, 210, 210, 908, 909, '#3b3d40'),
      cyl(-140, -130, 180, 180, 908, 910, '#18191a', false),
      cyl(140, -130, 180, 180, 908, 909, '#3b3d40'),
      cyl(140, -130, 150, 150, 908, 910, '#18191a', false),
      cyl(-140, 140, 180, 180, 908, 909, '#3b3d40'),
      cyl(-140, 140, 150, 150, 908, 910, '#18191a', false),
      cyl(140, 140, 210, 210, 908, 909, '#3b3d40'),
      cyl(140, 140, 180, 180, 908, 910, '#18191a', false),
      // Vred på fronten
      ...[-210, -70, 70, 210].map((x) => ({ s: 'disc' as const, x, y: 315, w: 45, d: 30, z0: 800, z1: 845, c: '#2b2b2b', plan: false })),
    ],
    wallSnap: true,
  },
  {
    type: 'hallflakt',
    name: 'Häll med inbyggd fläkt',
    cat: 'kok',
    w: 800,
    d: 600,
    h: 900,
    color: WHITE,
    parts: [
      ...cabinet(800, [], false),
      // Fronten sticker ut 4 mm så att den inte flimrar mot en bänk som ligger på samma plats
      ...drawers(800, 284, 110, 870, 3),
      { ...box(0, 10, 780, 510, 900, 906, '#121314'), r: 3 },
      // Kokzoner på var sida om fläkten: ljusare ringar på glaset
      ...[[-245, -110], [-245, 125], [245, -110], [245, 125]].flatMap(([x, y]) => [
        cyl(x, y, 210, 210, 906, 907, '#3b3d40'),
        cyl(x, y, 200, 200, 906, 908, '#18191a', false),
      ]),
      // Fläktens insug mitt i hällen, med galler
      { ...box(0, -10, 130, 400, 906, 912, '#2a2c2e'), r: 3 },
      ...[-40, -20, 0, 20, 40].map((x) => box(x, -10, 8, 370, 912, 914, '#6f7376', false)),
    ],
    wallSnap: true,
  },
  {
    type: 'ugnsskap',
    name: 'Högskåp med ugn och mikro',
    cat: 'kok',
    w: 600,
    d: 600,
    h: 2100,
    color: WHITE,
    parts: [
      box(0, 0, 600, 520, 0, 100, '#555', false),
      box(0, -10, 600, 580, 100, 2100),
      ...drawers(600, 280, 110, 700, 2),
      { ...box(0, 290, 594, 20, 702, 1296, '#1b1d1f', false), r: 3 },
      { ...box(0, 301, 470, 4, 790, 1120, '#33383c', false), r: 3 },
      { ...box(0, 320, 460, 16, 1160, 1178, STEEL, false), r: 6 },
      { ...box(0, 290, 594, 20, 1300, 1676, '#1b1d1f', false), r: 3 },
      { ...box(-50, 301, 400, 4, 1350, 1620, '#33383c', false), r: 3 },
      ...doors(600, 280, 1680, 2100, 1, 'ner'),
    ],
    lines: [[-300, 300, 300, -300]],
    wallSnap: true,
  },
  { type: 'kyl', name: 'Kyl/frys', cat: 'kok', w: 600, d: 650, h: 1850, color: '#f0f0f0', parts: [box(0, -10, 600, 630, 0, 1850), ...doors(600, 305, 20, 1150, 1, 'sida'), ...doors(600, 305, 1150, 1850, 1, 'sida')], lines: [[-300, 325, 300, -325]], wallSnap: true },
  {
    type: 'hornskap',
    name: 'Hörnskåp kök (vänster hörn)',
    cat: 'kok',
    w: 900,
    d: 900,
    h: 900,
    color: WHITE,
    parts: cornerCabinet(-1),
    lines: [[-450, 450, 150, 450], [150, 450, 150, 150], [150, 150, 450, 150]],
    wallSnap: true,
  },
  {
    type: 'hornskaph',
    name: 'Hörnskåp kök (höger hörn)',
    cat: 'kok',
    w: 900,
    d: 900,
    h: 900,
    color: WHITE,
    parts: cornerCabinet(1),
    lines: [[450, 450, -150, 450], [-150, 450, -150, 150], [-150, 150, -450, 150]],
    wallSnap: true,
  },
  { type: 'diskmaskin', name: 'Diskmaskin', cat: 'kok', w: 600, d: 600, h: 900, color: '#d9dcdf', parts: cabinet(600, [box(0, 289, 596, 18, 110, 868, 'main', false), { ...box(0, 310, 400, 14, 820, 840, STEEL, false), r: 5 }], false), lines: [[-300, 300, 300, -300]], wallSnap: true },
  { type: 'matbord', name: 'Matbord', cat: 'kok', w: 1800, d: 900, h: 740, color: '#b38b5d', parts: [{ ...box(0, 0, 1800, 900, 700, 740), r: 12 }, ...legs(1800, 900, 70, 700, 60)], wallSnap: false },
  {
    type: 'matbordrunt',
    name: 'Runt matbord',
    cat: 'kok',
    w: 1100,
    d: 1100,
    h: 740,
    color: '#f0eee9',
    parts: [cyl(0, 0, 1100, 1100, 700, 740), cyl(0, 0, 110, 110, 30, 700, DARK, false), cyl(0, 0, 520, 520, 0, 30, DARK, false)],
    wallSnap: false,
  },
  { type: 'stol', name: 'Stol', cat: 'kok', w: 450, d: 500, h: 900, color: '#c49a6c', parts: [soft(box(0, 30, 450, 440, 430, 470), 15), soft(box(0, -215, 430, 40, 600, 900), 15), box(-200, -215, 30, 30, 430, 640, 'main', false), box(200, -215, 30, 30, 430, 640, 'main', false), ...legs(450, 500, 30, 430, 30)], wallSnap: false },
  // Sovrum
  bed(900),
  bed(1200),
  bed(1600),
  bed(1800),
  { type: 'garderob', name: 'Garderob', cat: 'sovrum', w: 1000, d: 600, h: 2200, color: '#f4f2ee', parts: [box(0, -10, 1000, 580, 0, 2200), ...doors(1000, 280, 60, 2190, 2, 'sida')], lines: [[-500, 300, 500, -300]], wallSnap: true },
  { type: 'byra', name: 'Byrå', cat: 'sovrum', w: 800, d: 450, h: 800, color: '#f4f2ee', parts: [box(0, -10, 800, 430, 60, 800), ...drawers(800, 205, 70, 780, 3), ...legs(800, 450, 40, 60, 40)], wallSnap: true },
  { type: 'nattduksbord', name: 'Nattduksbord', cat: 'sovrum', w: 450, d: 400, h: 500, color: '#f4f2ee', parts: [box(0, -10, 450, 380, 0, 500), ...drawers(450, 180, 260, 480, 1)], wallSnap: true },
  // Bad & tvätt
  {
    type: 'wc',
    name: 'WC',
    cat: 'bad',
    w: 380,
    d: 650,
    h: 800,
    color: '#fafafa',
    parts: [soft(box(0, -250, 380, 150, 380, 800), 30), cyl(0, 20, 240, 320, 0, 260, 'main', false), ball(0, 70, 370, 490, 130, 440), cyl(0, 70, 360, 480, 380, 400), cyl(0, 80, 260, 340, 400, 405, '#e3e9ee'), soft(box(0, -200, 340, 60, 410, 425, 'main', false), 10)],
    wallSnap: true,
  },
  { type: 'spegel', name: 'Spegel (över handfat)', cat: 'bad', w: 600, d: 30, h: 1850, color: '#e8e6e1', wallSnap: true,
    parts: [box(0, 0, 600, 20, 1050, 1850), box(0, 6, 560, 12, 1070, 1830, 'mirror')] },
  { type: 'helspegel', name: 'Helkroppsspegel', cat: 'sovrum', w: 500, d: 30, h: 1850, color: '#c9a77c', wallSnap: true,
    parts: [box(0, 0, 500, 20, 150, 1850), box(0, 6, 460, 12, 170, 1830, 'mirror')] },
  {
    type: 'handfat',
    name: 'Handfat',
    cat: 'bad',
    w: 600,
    d: 450,
    h: 850,
    color: '#fafafa',
    parts: [
      soft(box(0, 25, 600, 400, 760, 860), 30),
      cyl(0, 45, 420, 250, 860, 864, '#dfe6ec'),
      cyl(0, 45, 40, 40, 864, 865, '#8d9296', false),
      // Blandare: pelare, pip och spak
      cyl(0, -140, 50, 50, 860, 1010, STEEL, false),
      { ...box(0, -80, 34, 130, 980, 1008, STEEL, false), r: 8 },
      box(0, -150, 16, 80, 1010, 1025, STEEL, false),
      box(0, -150, 600, 150, 0, 760, '#e8e6e1', false),
    ],
    wallSnap: true,
  },
  {
    type: 'dusch',
    name: 'Dusch 90×90',
    cat: 'bad',
    w: 900,
    d: 900,
    h: 2000,
    color: '#f2f2f2',
    parts: [
      box(0, 0, 900, 900, 0, 30),
      // Glasväggar med smala profiler i kanterna
      { ...box(0, 445, 880, 8, 35, 1990, 'glass', false), r: 0 },
      { ...box(445, 0, 8, 880, 35, 1990, 'glass', false), r: 0 },
      ...[[-440, 445], [445, 445], [445, -440]].map(([x, y]) => box(x, y, 18, 18, 30, 2000, STEEL, false)),
      box(0, 445, 890, 14, 1985, 2000, STEEL, false),
      box(445, 0, 14, 890, 1985, 2000, STEEL, false),
      box(0, 445, 890, 14, 30, 45, STEEL, false),
      box(445, 0, 14, 890, 30, 45, STEEL, false),
      box(395, 462, 16, 24, 950, 1200, STEEL, false),
      cyl(0, 0, 110, 110, 30, 33, '#8a8d90'),
      // Duschstång, takdusch, blandare och handdusch
      cyl(-100, -415, 24, 24, 1050, 1970, STEEL, false),
      box(-100, -290, 24, 270, 1946, 1970, STEEL, false),
      cyl(-100, -170, 230, 230, 1925, 1940, STEEL, false),
      cyl(-100, -170, 30, 30, 1938, 1955, STEEL, false),
      box(-100, -415, 280, 45, 1030, 1075, STEEL, false),
      box(-60, -385, 40, 40, 1500, 1620, STEEL, false),
      box(250, -400, 300, 90, 1090, 1105, STEEL, false),
      cyl(190, -400, 55, 55, 1105, 1290, '#e9d9b8', false),
      cyl(270, -400, 50, 50, 1105, 1260, '#7fa3a0', false),
    ],
    lines: [
      [-450, -450, 450, 450],
      [450, -450, -450, 450],
    ],
    wallSnap: true,
  },
  {
    type: 'badkar',
    name: 'Badkar',
    cat: 'bad',
    w: 1700,
    d: 750,
    h: 550,
    color: '#fafafa',
    parts: [
      // Karet: sidor med tjock rundad kant runt en nedsänkt botten
      box(0, 0, 1640, 690, 0, 150),
      soft(box(0, -330, 1700, 90, 60, 550), 40),
      soft(box(0, 330, 1700, 90, 60, 550), 40),
      soft(box(-790, 0, 120, 750, 60, 550), 40),
      soft(box(800, 0, 100, 750, 60, 550), 40),
      // Lutande ryggstöd i tre trappsteg med mjuka kanter
      soft(box(-700, 0, 160, 620, 100, 400, 'main', false), 70),
      soft(box(-610, 0, 160, 620, 100, 260, 'main', false), 70),
      cyl(60, 0, 1450, 560, 150, 153, '#eef2f4'),
      cyl(640, 0, 60, 60, 153, 156, STEEL, false),
      // Blandare på kanten
      cyl(640, -330, 50, 50, 550, 640, STEEL, false),
      box(640, -255, 32, 180, 615, 645, STEEL, false),
      cyl(560, -330, 45, 45, 550, 595, STEEL, false),
      cyl(720, -330, 45, 45, 550, 595, STEEL, false),
    ],
    wallSnap: true,
  },
  { type: 'tvattmaskin', name: 'Tvättmaskin', cat: 'bad', w: 600, d: 600, h: 850, color: '#f4f4f4', parts: [box(0, 0, 600, 600, 0, 850), cyl(0, 0, 380, 380, 850, 852, '#d6dade'), porthole(300, 450)], wallSnap: true },
  { type: 'tvattpelare', name: 'Tvättmaskin + torktumlare (staplade)', cat: 'bad', w: 600, d: 600, h: 1732, color: '#f4f4f4', parts: LAUNDRY_TOWER, lines: [[-300, 300, 300, -300], [-300, -300, 300, 300]], wallSnap: true },
  { type: 'torktumlare', name: 'Torktumlare', cat: 'bad', w: 600, d: 600, h: 850, color: '#f4f4f4', parts: [box(0, 0, 600, 600, 0, 850), box(0, 0, 420, 420, 850, 852, '#d6dade')], wallSnap: true },
  // Kontor
  { type: 'skrivbord', name: 'Skrivbord', cat: 'kontor', w: 1400, d: 700, h: 740, color: '#f0eee9', parts: [{ ...box(0, 0, 1400, 700, 710, 740), r: 10 }, ...legs(1400, 700, 40, 710, 40)], wallSnap: true },
  {
    type: 'kontorsstol',
    name: 'Kontorsstol',
    cat: 'kontor',
    w: 600,
    d: 600,
    h: 1050,
    color: '#3d4450',
    parts: [
      // Kryssfot med hjul, gasfjäder, mjuk sits, ryggstöd och armstöd
      box(0, 0, 560, 50, 65, 95, DARK, false),
      box(0, 0, 50, 560, 65, 95, DARK, false),
      ...[[-265, 0], [265, 0], [0, -265], [0, 265]].map(([x, y]) => ({ s: 'wheel', x, y, w: 45, d: 65, z0: 0, z1: 65, c: '#1f1f20', plan: false }) as Part),
      cyl(0, 0, 90, 90, 60, 130, DARK, false),
      cyl(0, 0, 50, 50, 120, 420, STEEL, false),
      box(0, 0, 260, 220, 410, 440, DARK, false),
      soft(box(0, 30, 500, 480, 440, 530), 42),
      box(0, -235, 70, 25, 420, 720, DARK, false),
      soft(box(0, -205, 450, 75, 590, 1050), 36),
      ...[-1, 1].flatMap((s) => [box(s * 272, 10, 30, 40, 460, 690, DARK, false), soft(box(s * 272, 20, 60, 270, 685, 715, DARK, false), 14), box(s * 235, 10, 90, 40, 440, 465, DARK, false)]),
    ],
    wallSnap: false,
  },
  // Kamin och eldstad. Bakom står ett obrännbart väggskydd och framför ett golvskydd – djupet räknar med
  // avståndet till väggen bakom.
  {
    type: 'braskamin',
    name: 'Braskamin',
    cat: 'eld',
    w: 900,
    d: 950,
    h: 1110,
    color: '#2f2f30',
    parts: [
      box(0, -465, 900, 20, 0, 1500, '#cfcac2'),
      box(0, 275, 900, 400, 0, 6, '#3c3c3e'),
      // Vedfack nertill, eldstad med glaslucka och en hylla ovanför
      box(0, -50, 480, 430, 0, 40),
      box(0, -265, 500, 20, 0, 1100, 'main', false),
      box(-240, -50, 20, 450, 0, 420, 'main', false),
      box(240, -50, 20, 450, 0, 420, 'main', false),
      ...[[-130, 80], [0, 80], [130, 80], [-65, 185], [65, 185]].map(([x, z]) => ({ s: 'disc', x, y: -60, w: 115, d: 380, z0: z - 35, z1: z + 80, c: '#b98d5c', plan: false }) as Part),
      box(0, -50, 500, 450, 400, 1100),
      { ...box(0, 180, 430, 14, 450, 960, '#1b1b1c', false), r: 5 },
      { ...box(0, 188, 350, 4, 500, 910, '#0d0d0e', false), r: 0 },
      // Glöd, eld och vedträn bakom glaset
      ball(0, 189, 270, 8, 505, 600, '#b8401a'),
      ball(-55, 190, 90, 8, 540, 720, '#e2782f'),
      ball(50, 190, 110, 8, 540, 790, '#f0922f'),
      ball(5, 191, 60, 8, 540, 680, '#ffd25a'),
      box(0, 192, 250, 8, 515, 550, '#4a3222', false),
      box(195, 205, 14, 30, 640, 780, STEEL, false),
      box(0, -50, 520, 470, 1100, 1110, '#1f1f20'),
    ],
    lines: [
      [-450, 75, 450, 75],
      [-250, 175, 250, 175],
    ],
    wallSnap: true,
    chimney: { x: 0, y: -50, z: 1110, kind: 'stal', size: 250 },
  },
  {
    type: 'kakelugn',
    name: 'Kakelugn',
    cat: 'eld',
    w: 900,
    d: 1000,
    h: 2250,
    color: '#f1ede3',
    parts: [
      box(0, 365, 900, 270, 0, 6, '#8a8a8c'),
      box(0, -120, 780, 780, 0, 150, '#d9d3c6'),
      box(0, -120, 700, 700, 150, 2100),
      box(0, -120, 800, 800, 2100, 2250),
      box(0, 231, 320, 6, 550, 900, '#b08d57', false),
      box(0, 231, 220, 6, 1200, 1380, '#b08d57', false),
    ],
    lines: [[-450, 230, 450, 230]],
    wallSnap: true,
    chimney: { x: 0, y: -120, z: 2250, kind: 'stal', size: 250 },
  },
  {
    type: 'oppenspis',
    name: 'Öppen spis (murad)',
    cat: 'eld',
    w: 1500,
    d: 1000,
    h: 1300,
    color: '#ddd6ca',
    parts: [
      box(0, 350, 1500, 300, 0, 40, '#6b6b6d'),
      box(0, -150, 1400, 700, 0, 1300),
      box(0, 202, 800, 2, 250, 900, '#1f1f20', false),
      box(0, 205, 500, 2, 260, 520, '#e2782f', false),
      box(0, 230, 1500, 120, 1300, 1360, '#9a7550', false),
    ],
    lines: [[-750, 200, 750, 200]],
    wallSnap: true,
    chimney: { x: 0, y: -200, z: 1300, kind: 'murad', size: 600 },
  },
  // Övrigt
  { type: 'vaxt', name: 'Krukväxt', cat: 'ovrigt', w: 450, d: 450, h: 1200, color: '#4f7a3a', plant: true, parts: [cyl(0, 0, 340, 340, 0, 380, '#b0623a'), cyl(0, 0, 60, 60, 380, 700, BARK, false), ball(0, 0, 520, 520, 560, 1100), ball(90, -60, 360, 360, 850, 1200)], wallSnap: false },
  { type: 'matta', name: 'Matta', cat: 'ovrigt', w: 2000, d: 1400, h: 10, color: '#c9b79c', parts: [box(0, 0, 2000, 1400, 0, 10)], wallSnap: false },
  // Småsaker och dekor (färdiga 3D-modeller i snygg bild, enkla former annars)
  { type: 'krukvaxt', name: 'Krukväxt', cat: 'dekor', w: 700, d: 660, h: 840, color: '#4f7a3a', decor: true, parts: [cyl(0, 0, 470, 470, 0, 340, '#f1efe9'), ball(0, 0, 700, 660, 300, 840)], wallSnap: false },
  { type: 'litenvaxt', name: 'Liten krukväxt', cat: 'dekor', w: 170, d: 185, h: 270, color: '#4f7a3a', decor: true, parts: [cyl(0, 0, 130, 130, 0, 110, '#c98a5a'), ball(0, 0, 170, 185, 90, 270)], wallSnap: false },
  { type: 'golvvaxt', name: 'Stor golvväxt', cat: 'dekor', w: 1050, d: 1000, h: 2000, color: '#4f7a3a', decor: true, parts: [cyl(0, 0, 420, 420, 0, 400, '#e9e5dc'), cyl(0, 0, 60, 60, 400, 1200, BARK, false), ball(0, 0, 1050, 1000, 1000, 2000)], wallSnap: false },
  { type: 'kalatea', name: 'Kalatea (krukväxt)', cat: 'dekor', w: 600, d: 530, h: 650, color: '#4f7a3a', decor: true, parts: [cyl(0, 0, 300, 300, 0, 260, '#3d3f40'), ball(0, 0, 600, 530, 220, 650)], wallSnap: false },
  { type: 'tavla1', name: 'Tavla, stående', cat: 'dekor', w: 600, d: 20, h: 840, color: '#7d8b96', decor: true, lift: 1100, parts: [box(0, 0, 600, 20, 0, 840)], wallSnap: true },
  { type: 'tavla2', name: 'Tavla, liggande', cat: 'dekor', w: 900, d: 30, h: 600, color: '#7d8b96', decor: true, lift: 1250, parts: [box(0, 0, 900, 30, 0, 600)], wallSnap: true },
  { type: 'tavla3', name: 'Liten tavla', cat: 'dekor', w: 385, d: 30, h: 500, color: '#7d8b96', decor: true, lift: 1300, parts: [box(0, 0, 385, 30, 0, 500)], wallSnap: true },
  { type: 'klocka', name: 'Väggklocka', cat: 'dekor', w: 320, d: 47, h: 320, color: '#f1efe9', decor: true, lift: 1700, parts: [cyl(0, 0, 320, 47, 0, 320)], wallSnap: true },
  { type: 'bocker', name: 'Böcker', cat: 'dekor', w: 550, d: 165, h: 240, color: '#7b4a3a', decor: true, parts: [box(0, 0, 550, 165, 0, 240)], wallSnap: false },
  { type: 'vas1', name: 'Vas', cat: 'dekor', w: 205, d: 205, h: 400, color: '#d9d2c3', decor: true, parts: [cyl(0, 0, 205, 205, 0, 400)], wallSnap: false },
  { type: 'vas2', name: 'Smal vas', cat: 'dekor', w: 112, d: 112, h: 414, color: '#d9d2c3', decor: true, parts: [cyl(0, 0, 112, 112, 0, 414)], wallSnap: false },
  { type: 'skal', name: 'Skål', cat: 'dekor', w: 313, d: 309, h: 94, color: '#a07a52', decor: true, parts: [cyl(0, 0, 313, 309, 0, 94)], wallSnap: false },
  { type: 'korg', name: 'Flätad korg', cat: 'dekor', w: 383, d: 295, h: 117, color: '#b08a5a', decor: true, parts: [box(0, 0, 383, 295, 0, 117)], wallSnap: false },
  { type: 'kuddar', name: 'Soffkuddar', cat: 'dekor', w: 900, d: 350, h: 420, color: '#c0603a', decor: true, parts: [soft(box(-220, 0, 420, 150, 0, 420), 60), soft(box(220, 0, 420, 150, 0, 420), 60)], wallSnap: false },
  { type: 'taklampa', name: 'Taklampa (pendel)', cat: 'dekor', w: 430, d: 430, h: 950, color: '#2b2b2b', decor: true, lift: 1500, parts: [cyl(0, 0, 20, 20, 300, 950, '#2b2b2b', false), cone(0, 0, 430, 430, 0, 300)], wallSnap: false },
  // Kök och bad
  { type: 'stankskydd', name: 'Kakel bakom bänken', cat: 'kok', w: 1200, d: 8, h: 550, color: '#f0f0ee', decor: true, lift: 900, parts: [{ s: 'box', x: 0, y: 0, w: 1200, d: 8, z0: 0, z1: 550, c: 'tex:vagg-kakel-metro', plan: false }], wallSnap: true },
  { type: 'koksflakt', name: 'Köksfläkt', cat: 'kok', w: 600, d: 500, h: 750, color: STEEL, decor: true, parts: [{ ...box(0, 0, 600, 500, 1550, 1640), r: 6 }, box(0, -125, 300, 250, 1640, 2300), box(0, 60, 500, 360, 1549, 1551, '#6f7376', false)], lines: [[-300, 250, 300, 250]], wallSnap: true },
  { type: 'koksflakto', name: 'Köksfläkt över köksö', cat: 'kok', w: 900, d: 600, h: 850, color: STEEL, decor: true, lift: 1650, parts: [{ ...box(0, 0, 900, 600, 0, 70), r: 6 }, box(0, 0, 300, 300, 70, 850), box(0, 0, 780, 460, -1, 1, '#6f7376', false)], wallSnap: false },
  { type: 'skarbrada', name: 'Skärbräda', cat: 'dekor', w: 400, d: 280, h: 20, color: '#b88a5a', decor: true, parts: [{ ...box(0, 0, 400, 280, 0, 20), r: 8 }], wallSnap: false },
  { type: 'vattenkokare', name: 'Vattenkokare', cat: 'dekor', w: 220, d: 170, h: 240, color: '#e9e9e7', decor: true, parts: [cyl(0, 15, 190, 190, 0, 20, DARK), cyl(0, 15, 160, 160, 20, 230), cyl(0, 15, 120, 120, 230, 240, DARK, false), box(0, -80, 30, 40, 50, 225, DARK, false), box(0, 95, 30, 40, 190, 215, 'main', false)], wallSnap: false },
  { type: 'handduk', name: 'Handduk på krok', cat: 'dekor', w: 500, d: 60, h: 700, color: '#d9e3e8', decor: true, lift: 1000, parts: [box(0, -20, 560, 20, 660, 690, STEEL, false), soft(box(0, 5, 480, 25, 0, 680), 12), soft(box(0, 22, 480, 18, 220, 680), 12)], wallSnap: true },
  { type: 'badmatta', name: 'Badrumsmatta', cat: 'dekor', w: 800, d: 500, h: 12, color: '#cfd8d6', decor: true, parts: [{ ...box(0, 0, 800, 500, 0, 12), r: 6 }], wallSnap: false },
  { type: 'pappershallare', name: 'Toalettpappershållare', cat: 'dekor', w: 160, d: 120, h: 130, color: '#f7f7f5', decor: true, lift: 700, parts: [box(0, -50, 160, 20, 0, 130, STEEL, false), { s: 'wheel', x: 0, y: 5, w: 110, d: 115, z0: 0, z1: 115, c: 'main', plan: false }], wallSnap: true },
  { type: 'tvalpump', name: 'Tvålpump och mugg', cat: 'dekor', w: 200, d: 80, h: 190, color: '#f3f1ec', decor: true, parts: [cyl(-50, 0, 70, 70, 0, 150), cyl(-50, 0, 20, 20, 150, 190, STEEL, false), cyl(55, 0, 75, 75, 0, 110, '#9fc2c9')], wallSnap: false },
  { type: 'gardin', name: 'Gardin', cat: 'dekor', w: 400, d: 100, h: 2400, color: '#ece6da', decor: true, parts: curtain(400, 2400), wallSnap: true },
];

/** Gardinlängd: veck (smala cylindrar sida vid sida) från golvet upp till stången */
function curtain(w: number, h: number): Part[] {
  const n = Math.max(3, Math.round(w / 80));
  const step = w / n;
  const out: Part[] = [];
  for (let i = 0; i < n; i++) out.push(cyl(-w / 2 + step * (i + 0.5), 0, step * 1.25, 90, 0, h - 30, 'main', i === 0));
  out.push(cyl(0, 0, w + 80, 25, h - 25, h, '#3b3b3b', false));
  return out;
}

export const furnDef = (type: string) => FURNITURE.find((f) => f.type === type);

/** Möbelns delar skalade till dess aktuella mått */
export function scaledParts(f: Furniture): Part[] {
  const def = furnDef(f.type);
  if (!def) return [];
  const sx = f.w / def.w;
  const sy = f.d / def.d;
  const sz = f.h / def.h;
  // Staket: fler spjälor och stolpar när det blir längre, i stället för glesare
  if (f.type === 'staket') return fence(f.w).map((p) => ({ ...p, y: p.y * sy, d: p.d * sy, z0: p.z0 * sz, z1: p.z1 * sz }));
  // Fläkten över köksön: kåpan är lika tjock, det är röret upp till taket som blir längre
  if (f.type === 'koksflakto') return def.parts.map((p) => ({ ...p, x: p.x * sx, y: p.y * sy, w: p.w * sx, d: p.d * sy, z1: p.z1 === def.h ? f.h : p.z1 }));
  return def.parts.map((p) => ({ ...p, x: p.x * sx, y: p.y * sy, w: p.w * sx, d: p.d * sy, z0: p.z0 * sz, z1: p.z1 * sz }));
}

export function scaledLines(f: Furniture): [Point, Point][] {
  const def = furnDef(f.type);
  if (!def?.lines) return [];
  const sx = f.w / def.w;
  const sy = f.d / def.d;
  return def.lines.map(([a, b, c, d]) => [toPlan(f, { x: a * sx, y: b * sy }), toPlan(f, { x: c * sx, y: d * sy })]);
}

/** Lokala axlar: x längs bredden, y mot framsidan */
export function furnAxes(rotation: number) {
  const r = (rotation * Math.PI) / 180;
  const ax = { x: Math.round(Math.cos(r) * 1e9) / 1e9, y: Math.round(Math.sin(r) * 1e9) / 1e9 };
  return { ax, ay: { x: -ax.y, y: ax.x } };
}

export function toPlan(f: Pick<Furniture, 'center' | 'rotation'>, p: Point): Point {
  const { ax, ay } = furnAxes(f.rotation);
  return add(f.center, add(mul(ax, p.x), mul(ay, p.y)));
}

export function furnCorners(f: Pick<Furniture, 'center' | 'rotation' | 'w' | 'd'>): Point[] {
  return [
    { x: -f.w / 2, y: -f.d / 2 },
    { x: f.w / 2, y: -f.d / 2 },
    { x: f.w / 2, y: f.d / 2 },
    { x: -f.w / 2, y: f.d / 2 },
  ].map((p) => toPlan(f, p));
}

/**
 * Fäst möbeln mot närmaste vägg: ryggen mot väggen och framsidan ut i rummet.
 * Returnerar ny mittpunkt och rotation, eller null om ingen vägg är nära.
 */
export function snapToWall(floor: Floor, p: Point, d: number, tol: number): { center: Point; rotation: number } | null {
  let best: { center: Point; rotation: number; dist: number } | null = null;
  for (const w of floor.walls) {
    const pr = projectOnSegment(p, w.a, w.b);
    if (pr.t <= 0 || pr.t >= 1) continue;
    const gap = pr.dist - w.thickness / 2 - d / 2;
    if (gap > tol || pr.dist < 1) continue;
    if (best && pr.dist >= best.dist) continue;
    const u = wallDir(w);
    const n0 = leftNormal(u);
    const side = cross(u, sub(p, w.a)) >= 0 ? 1 : -1;
    const n = mul(n0, side);
    // Framsidan (lokal +y) ska peka längs n: +y = x-axeln vriden 90°
    const rotation = ((Math.round((Math.atan2(n.y, n.x) * 180) / Math.PI - 90) % 360) + 360) % 360;
    const center = add(pr.point, mul(n, w.thickness / 2 + d / 2));
    best = { center: { x: Math.round(center.x), y: Math.round(center.y) }, rotation, dist: pr.dist };
  }
  return best ? { center: best.center, rotation: best.rotation } : null;
}

// ---------- Möbler som fäster mot varandra ----------

/** Möbler som ställs sida vid sida i rad med ryggarna i linje (samma grupp = passar ihop) */
const ROW_GROUP: Record<string, string> = {
  kokbank: 'kok',
  diskbank: 'kok',
  spis: 'kok',
  hallflakt: 'kok',
  ugnsskap: 'kok',
  diskmaskin: 'kok',
  kyl: 'kok',
  hornskap: 'kok',
  hornskaph: 'kok',
  tvattpelare: 'tvatt',
  garderob: 'garderob',
  bokhylla: 'bokhylla',
  tvattmaskin: 'tvatt',
  torktumlare: 'tvatt',
  overskap: 'overskap',
  nattduksbord: 'sang',
  byra: 'byra',
};
const isBed = (t: string) => t.startsWith('sang');
const KITCHEN_BASE = new Set(['kokbank', 'diskbank', 'spis', 'hallflakt', 'diskmaskin', 'hornskap', 'hornskaph']);
/** Hörnskåpets arm: −1 = längs vänstra väggen, +1 = högra, 0 = inget hörnskåp */
export const cornerSide = (t: string): -1 | 0 | 1 => (t === 'hornskap' ? -1 : t === 'hornskaph' ? 1 : 0);
/** Hur långt in under bordet en stol skjuts */
const CHAIR_TUCK = 120;
/** Avstånd mellan soffans framkant och soffbordet */
const SOFA_TABLE_GAP = 450;

export interface FurnSnap {
  center: Point;
  rotation: number;
  /** Kort text om vad möbeln fäste mot (visas i ritverktyget) */
  label: string;
}

const norm = (r: number) => ((Math.round(r) % 360) + 360) % 360;
const sameRot = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180) < 1;
const perpRot = (a: number, b: number) => Math.abs(Math.abs(((a - b + 540) % 360) - 180) - 90) < 1;

/** Topphöjd (mm) – den översta delen av möbeln */
export function furnTop(f: Furniture): number {
  return Math.max(0, ...scaledParts(f).map((p) => p.z1));
}

/**
 * Fäst en möbel mot en annan möbel som den brukar stå ihop med: bänkskåp och garderober i rad, överskåp
 * ovanför bänkskåpen, nattduksbord intill sängen, stolar jämnt runt bordet, kontorsstol vid skrivbordet,
 * soffbord framför soffan och matta under soffgruppen eller bordet. `cand` är var möbeln annars skulle
 * hamna (redan fäst mot vägg om det gick). Returnerar null om ingen möbel är nära.
 */
export function snapToFurniture(
  floor: Floor,
  selfId: string | null,
  f: Pick<Furniture, 'type' | 'w' | 'd'>,
  cand: { center: Point; rotation: number },
  tol: number,
): FurnSnap | null {
  const others = (floor.furniture ?? []).filter((o) => o.id !== selfId);
  let best: (FurnSnap & { dist: number }) | null = null;
  const consider = (center: Point, rotation: number, label: string) => {
    const dist = Math.hypot(center.x - cand.center.x, center.y - cand.center.y);
    if (dist > tol || (best && dist >= best.dist)) return;
    best = { center: { x: Math.round(center.x), y: Math.round(center.y) }, rotation: norm(rotation), label, dist };
  };
  const at = (o: Furniture, x: number, y: number) => toPlan(o, { x, y });
  const group = ROW_GROUP[f.type];

  // Hörnskåp in i rummets hörn: kortsidan på armens sida mot väggen som går vinkelrätt
  const cs = cornerSide(f.type);
  if (cs) {
    const { ax, ay } = furnAxes(cand.rotation);
    for (const w of floor.walls) {
      const u = wallDir(w);
      if (Math.abs(u.x * ay.x + u.y * ay.y) < 0.99) continue;
      if (projectOnSegment(cand.center, w.a, w.b).dist > f.d + w.thickness + tol) continue;
      // Väggens mittlinje längs skåpets bredd-axel, räknat från skåpets mitt
      const c = (w.a.x - cand.center.x) * ax.x + (w.a.y - cand.center.y) * ax.y;
      if (Math.sign(c) !== cs) continue;
      const off = c - cs * (w.thickness / 2 + f.w / 2);
      consider(add(cand.center, mul(ax, off)), cand.rotation, 'I hörnet');
    }
  }

  for (const o of others) {
    const od = furnDef(o.type);
    const name = od?.name.toLowerCase() ?? 'möbeln';
    const og = ROW_GROUP[o.type];
    // Sida vid sida med ryggarna i linje (rad)
    const rowMate =
      (group && group === og) ||
      (group === 'sang' && isBed(o.type)) ||
      (isBed(f.type) && og === 'sang');
    if (rowMate && sameRot(o.rotation, cand.rotation)) {
      const y = -o.d / 2 + f.d / 2;
      const x = o.w / 2 + f.w / 2;
      // Inte på hörnskåpets armsida – där står väggen
      const oc = cornerSide(o.type);
      if (oc !== -1 && cs !== 1) consider(at(o, -x, y), o.rotation, `Intill ${name}`);
      if (oc !== 1 && cs !== -1) consider(at(o, x, y), o.rotation, `Intill ${name}`);
    }
    // Köksrad runt ett hörn: kortsidan mot framkanten på skåpet som står vinkelrätt
    if (group === 'kok' && og === 'kok' && perpRot(o.rotation, cand.rotation)) {
      const { ax } = furnAxes(cand.rotation);
      const { ax: oax, ay: oay } = furnAxes(o.rotation);
      const k = ax.x * oay.x + ax.y * oay.y;
      const rel = sub(cand.center, o.center);
      const cur = rel.x * oay.x + rel.y * oay.y;
      const t = (o.d / 2 + f.w / 2 - cur) / k;
      const c2 = add(cand.center, mul(ax, t));
      // Skåpen ska dela en bit kant (inte bara nudda hörn mot hörn)
      const along = (c2.x - o.center.x) * oax.x + (c2.y - o.center.y) * oax.y;
      // Mot ett hörnskåp: bara framför armen, inte framför den bakre delen
      const oc = cornerSide(o.type);
      const aLo = oc === 1 ? o.w / 2 - (o.w * 600) / 900 : -o.w / 2;
      const aHi = oc === -1 ? -o.w / 2 + (o.w * 600) / 900 : o.w / 2;
      const lo = Math.max(along - f.d / 2, aLo);
      const hi = Math.min(along + f.d / 2, aHi);
      if (hi - lo > 100) consider(c2, cand.rotation, `Hörn mot ${name}`);
    }
    // Överskåp rakt ovanför bänkskåpen: ryggarna i linje, mitt för eller kant i kant
    if (f.type === 'overskap' && KITCHEN_BASE.has(o.type) && sameRot(o.rotation, cand.rotation)) {
      const y = -o.d / 2 + f.d / 2;
      for (const x of [0, -(o.w / 2 - f.w / 2), o.w / 2 - f.w / 2]) consider(at(o, x, y), o.rotation, `Ovanför ${name}`);
    }
    // Stolar jämnt fördelade runt matbordet
    if (f.type === 'stol' && (o.type === 'matbord' || o.type === 'matbordrunt')) {
      const chairs = others.filter((c) => c.type === 'stol');
      const free = (p: Point) => !chairs.some((c) => Math.hypot(c.center.x - p.x, c.center.y - p.y) < 150);
      const slots: { p: Point; rot: number }[] = [];
      if (o.type === 'matbordrunt') {
        const r = Math.min(o.w, o.d) / 2 + f.d / 2 - CHAIR_TUCK;
        const n = Math.max(3, Math.floor((Math.PI * Math.min(o.w, o.d)) / 700));
        for (let i = 0; i < n; i++) {
          const a = o.rotation + (360 * i) / n;
          const u = { x: Math.cos((a * Math.PI) / 180), y: Math.sin((a * Math.PI) / 180) };
          slots.push({ p: add(o.center, mul(u, r)), rot: a + 90 });
        }
      } else {
        const n = Math.max(1, Math.floor((o.w - 100) / 600));
        const y = o.d / 2 + f.d / 2 - CHAIR_TUCK;
        for (let i = 0; i < n; i++) {
          const x = -o.w / 2 + (o.w * (i + 0.5)) / n;
          slots.push({ p: at(o, x, y), rot: o.rotation + 180 }, { p: at(o, x, -y), rot: o.rotation });
        }
        if (o.d >= 700) {
          const x = o.w / 2 + f.d / 2 - CHAIR_TUCK;
          slots.push({ p: at(o, x, 0), rot: o.rotation + 90 }, { p: at(o, -x, 0), rot: o.rotation - 90 });
        }
      }
      for (const s of slots) if (free(s.p)) consider(s.p, s.rot, `Vid ${name}`);
    }
    // Kontorsstol framför skrivbordet
    if (f.type === 'kontorsstol' && o.type === 'skrivbord') consider(at(o, 0, o.d / 2 + f.d / 2 - 200), o.rotation + 180, 'Vid skrivbordet');
    // Soffbord framför soffan
    if (f.type === 'soffbord' && (o.type === 'soffa3' || o.type === 'soffa2'))
      consider(at(o, 0, o.d / 2 + SOFA_TABLE_GAP + f.d / 2), o.rotation, `Framför ${name}`);
    // Matta under soffbordet/soffgruppen eller under matbordet
    if (f.type === 'matta' && (o.type === 'soffbord' || o.type === 'matbord' || o.type === 'matbordrunt'))
      consider(o.center, o.rotation, `Under ${name}`);
  }
  return best ? { center: (best as FurnSnap).center, rotation: (best as FurnSnap).rotation, label: (best as FurnSnap).label } : null;
}

/** Vändyta för rullstol framför en WC (Ø 1,3 m enligt BBR för bostäder) */
export const WC_TURN_D = 1300;

/** Vändytan framför WC:n: mitt och om den krockar med väggar eller andra möbler */
export function wcTurnArea(floor: Floor, wc: Furniture): { center: Point; r: number; blocked: boolean } {
  const r = WC_TURN_D / 2;
  const center = toPlan(wc, { x: 0, y: wc.d / 2 + r });
  let blocked = false;
  for (const w of floor.walls) {
    const pr = projectOnSegment(center, w.a, w.b);
    if (pr.dist < r + w.thickness / 2 - 5) blocked = true;
  }
  for (const o of floor.furniture ?? []) {
    if (o.id === wc.id || o.type === 'matta') continue;
    // Närmaste punkt på möbelns rektangel
    const { ax, ay } = furnAxes(o.rotation);
    const rel = sub(center, o.center);
    const lx = Math.max(-o.w / 2, Math.min(o.w / 2, rel.x * ax.x + rel.y * ax.y));
    const ly = Math.max(-o.d / 2, Math.min(o.d / 2, rel.x * ay.x + rel.y * ay.y));
    const q = toPlan(o, { x: lx, y: ly });
    if (Math.hypot(q.x - center.x, q.y - center.y) < r - 5) blocked = true;
  }
  return { center, r, blocked };
}
