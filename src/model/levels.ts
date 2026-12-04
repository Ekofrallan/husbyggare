// Våningar: höjder, ordning och trappgeometri.
import { DEFAULT_WALL_HEIGHT, JOIST, STAIR_RULES } from './defaults';
import { add, mul } from './geometry';
import type { Floor, House, Point, Stair } from './types';

/** Vägghöjd för en våning (högsta väggen) */
export const floorHeight = (f: Floor) => (f.walls.length ? Math.max(...f.walls.map((w) => w.height)) : DEFAULT_WALL_HEIGHT);

/** Golv-till-golv-höjd från denna våning till nästa */
export const floorToFloor = (f: Floor) => floorHeight(f) + JOIST;

export const sortedFloors = (h: House) => h.floors.slice().sort((a, b) => a.level - b.level);

export const floorAbove = (h: House, f: Floor) => h.floors.find((x) => x.level === f.level + 1) ?? null;
export const floorBelow = (h: House, f: Floor) => h.floors.find((x) => x.level === f.level - 1) ?? null;

/** Färdigt golv för varje våning relativt entréplanet (mm) */
export function floorElevations(h: House): Map<string, number> {
  const out = new Map<string, number>();
  const fl = sortedFloors(h);
  const zero = fl.findIndex((f) => f.level === 0);
  if (zero < 0) {
    fl.forEach((f) => out.set(f.id, 0));
    return out;
  }
  out.set(fl[zero].id, 0);
  let z = 0;
  for (let i = zero + 1; i < fl.length; i++) {
    z += floorToFloor(fl[i - 1]);
    out.set(fl[i].id, z);
  }
  z = 0;
  for (let i = zero - 1; i >= 0; i--) {
    z -= floorToFloor(fl[i]);
    out.set(fl[i].id, z);
  }
  return out;
}

/** Ligger våningen under mark (källare)? */
export const isBasement = (h: House, f: Floor) => (floorElevations(h).get(f.id) ?? 0) < 0;

export function defaultFloorName(level: number) {
  if (level === 0) return 'Plan 1';
  if (level > 0) return `Plan ${level + 1}`;
  return level === -1 ? 'Källare' : `Källare ${-level}`;
}

export interface StairStep {
  /** Stegets yta i planet */
  poly: Point[];
  /** Vilken steghöjd steget ligger på (1 = första steget) */
  n: number;
  kind: 'steg' | 'vilplan' | 'svangt';
}

export interface StairGeom {
  /** Första loppets riktning uppåt och tvärriktning (åt höger) */
  dir: Point;
  perp: Point;
  /** Trappans kontur (rektangel, L-form eller U-form) */
  outline: Point[];
  /** Samma som outline (äldre namn) */
  corners: Point[];
  /** Konturen uppdelad i konvexa delar (för hål i golvet ovanför) */
  parts: Point[][];
  /** Antal steghöjder */
  rises: number;
  /** Antal plansteg (rises − 1, översta steget är golvet ovanför) */
  treads: number;
  rise: number;
  going: number;
  /** 2 × steghöjd + stegdjup */
  stepRule: number;
  steps: StairStep[];
  /** Gånglinjen från nedersta steget till översta */
  path: Point[];
  bottom: Point;
  top: Point;
  /** Riktning sista biten upp (för pilen) */
  topDir: Point;
  /** Plansteg före och efter svängen och antal steg i själva svängen */
  before: number;
  after: number;
  turnSteps: number;
  /** Mått på trappans omslutande rektangel: längs första loppet och tvärs */
  sizeAlong: number;
  sizeAcross: number;
}

/** Hur många plansteg svängen tar för en viss form */
export function stairTurnSteps(s: Stair): number {
  const shape = s.shape ?? 'rak';
  if (shape === 'rak') return 0;
  if ((s.turnType ?? 'vilplan') === 'vilplan') return 1;
  return shape === 'L' ? 3 : 6;
}

export const stairRises = (f2f: number) => Math.max(2, Math.ceil(f2f / STAIR_RULES.targetRise));

/**
 * Solfjäder av svängda steg från punkten P (på rektangelns kant), från vinkeln a0 till a1 (grader), k steg.
 * Rektangeln ges som [u0, u1, v0, v1] i trappans lokala system.
 */
function fan(P: Point, a0: number, a1: number, k: number, r: [number, number, number, number]): Point[][] {
  const [u0, u1, v0, v1] = r;
  const hit = (deg: number): Point => {
    const a = (deg * Math.PI) / 180;
    const d = { x: Math.cos(a), y: Math.sin(a) };
    let t = Infinity;
    if (d.x > 1e-9) t = Math.min(t, (u1 - P.x) / d.x);
    if (d.x < -1e-9) t = Math.min(t, (u0 - P.x) / d.x);
    if (d.y > 1e-9) t = Math.min(t, (v1 - P.y) / d.y);
    if (d.y < -1e-9) t = Math.min(t, (v0 - P.y) / d.y);
    return { x: P.x + d.x * t, y: P.y + d.y * t };
  };
  const corners = [
    { x: u0, y: v0 },
    { x: u1, y: v0 },
    { x: u1, y: v1 },
    { x: u0, y: v1 },
  ]
    .filter((c) => Math.hypot(c.x - P.x, c.y - P.y) > 1)
    .map((c) => ({ c, a: (Math.atan2(c.y - P.y, c.x - P.x) * 180) / Math.PI }));
  const out: Point[][] = [];
  for (let i = 0; i < k; i++) {
    const a = a0 + ((a1 - a0) * i) / k;
    const b = a0 + ((a1 - a0) * (i + 1)) / k;
    const mid = corners.filter((x) => x.a > a + 0.01 && x.a < b - 0.01).sort((x, y) => x.a - y.a).map((x) => x.c);
    out.push([P, hit(a), ...mid, hit(b)]);
  }
  return out;
}

export function stairGeometry(s: Stair, f2f: number): StairGeom {
  const r = (s.rotation * Math.PI) / 180;
  const dir = { x: Math.round(Math.cos(r) * 1e9) / 1e9, y: Math.round(Math.sin(r) * 1e9) / 1e9 };
  const perp = { x: -dir.y, y: dir.x };
  const W = s.width;
  const shape = s.shape ?? 'rak';
  const rises = stairRises(f2f);
  const treads = rises - 1;
  const rise = f2f / rises;
  const turnSteps = stairTurnSteps(s);
  const avail = Math.max(0, treads - turnSteps);
  const before = shape === 'rak' ? treads : Math.max(0, Math.min(avail, Math.round(s.before ?? Math.ceil(avail / 2))));
  const after = shape === 'rak' ? 0 : avail - before;
  const g = shape === 'rak' ? s.length / treads : s.going ?? 260;

  // Allt byggs i ett lokalt system: x = längs första loppet, y = tvärs (åt höger). Svänger trappan åt vänster speglas y.
  const rect = (u0: number, u1: number, v0: number, v1: number): Point[] => [
    { x: u0, y: v0 },
    { x: u1, y: v0 },
    { x: u1, y: v1 },
    { x: u0, y: v1 },
  ];
  const steps: { poly: Point[]; n: number; kind: StairStep['kind'] }[] = [];
  for (let i = 0; i < before; i++) steps.push({ poly: rect(i * g, (i + 1) * g, -W / 2, W / 2), n: i + 1, kind: 'steg' });
  const a = before * g;
  let path: Point[];
  let outline: Point[];
  let parts: Point[][];
  if (shape === 'rak') {
    path = [{ x: 0, y: 0 }, { x: s.length, y: 0 }];
    outline = rect(0, s.length, -W / 2, W / 2);
    parts = [outline];
  } else if (shape === 'L') {
    if (turnSteps === 1) steps.push({ poly: rect(a, a + W, -W / 2, W / 2), n: before + 1, kind: 'vilplan' });
    else fan({ x: a, y: W / 2 }, -90, 0, turnSteps, [a, a + W, -W / 2, W / 2]).forEach((poly, i) => steps.push({ poly, n: before + i + 1, kind: 'svangt' }));
    for (let j = 0; j < after; j++)
      steps.push({ poly: rect(a, a + W, W / 2 + j * g, W / 2 + (j + 1) * g), n: before + turnSteps + j + 1, kind: 'steg' });
    const e = W / 2 + after * g;
    path = [{ x: 0, y: 0 }, { x: a + W / 2, y: 0 }, { x: a + W / 2, y: e }];
    outline = [{ x: 0, y: -W / 2 }, { x: a + W, y: -W / 2 }, { x: a + W, y: e }, { x: a, y: e }, { x: a, y: W / 2 }, { x: 0, y: W / 2 }];
    parts = [rect(0, a + W, -W / 2, W / 2), ...(e > W / 2 + 1 ? [rect(a, a + W, W / 2, e)] : [])];
  } else {
    if (turnSteps === 1) steps.push({ poly: rect(a, a + W, -W / 2, (3 * W) / 2), n: before + 1, kind: 'vilplan' });
    else fan({ x: a, y: W / 2 }, -90, 90, turnSteps, [a, a + W, -W / 2, (3 * W) / 2]).forEach((poly, i) => steps.push({ poly, n: before + i + 1, kind: 'svangt' }));
    for (let j = 0; j < after; j++)
      steps.push({ poly: rect(a - (j + 1) * g, a - j * g, W / 2, (3 * W) / 2), n: before + turnSteps + j + 1, kind: 'steg' });
    const e = a - after * g;
    path = [{ x: 0, y: 0 }, { x: a + W / 2, y: 0 }, { x: a + W / 2, y: W }, { x: e, y: W }];
    outline =
      Math.abs(e) < 1
        ? rect(0, a + W, -W / 2, (3 * W) / 2)
        : [{ x: 0, y: -W / 2 }, { x: a + W, y: -W / 2 }, { x: a + W, y: (3 * W) / 2 }, { x: e, y: (3 * W) / 2 }, { x: e, y: W / 2 }, { x: 0, y: W / 2 }];
    parts = [rect(0, a + W, -W / 2, W / 2), rect(e, a + W, W / 2, (3 * W) / 2)];
  }

  // Spegla, centrera och vrid ut i planen
  const m = (s.turn ?? 'hoger') === 'vanster' ? -1 : 1;
  const xs = outline.map((p) => p.x);
  const ys = outline.map((p) => p.y * m);
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
  const cy = (Math.min(...ys) + Math.max(...ys)) / 2;
  const at = (p: Point) => add(s.center, add(mul(dir, p.x - cx), mul(perp, p.y * m - cy)));
  const wPath = path.map(at);
  const last = wPath.length - 1;
  const dx = wPath[last].x - wPath[last - 1].x;
  const dy = wPath[last].y - wPath[last - 1].y;
  const dl = Math.hypot(dx, dy) || 1;
  const wOutline = outline.map(at);
  return {
    parts: parts.map((p) => p.map(at)),
    dir,
    perp,
    outline: wOutline,
    corners: wOutline,
    rises,
    treads,
    rise,
    going: g,
    stepRule: 2 * rise + g,
    steps: steps.map((st) => ({ ...st, poly: st.poly.map(at) })),
    path: wPath,
    bottom: wPath[0],
    top: wPath[last],
    topDir: { x: dx / dl, y: dy / dl },
    before,
    after,
    turnSteps,
    sizeAlong: Math.max(...xs) - Math.min(...xs),
    sizeAcross: Math.max(...ys) - Math.min(...ys),
  };
}
