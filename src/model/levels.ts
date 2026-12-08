// Våningar: höjder, ordning och trappgeometri.
import { DEFAULT_WALL_HEIGHT, JOIST, STAIR_RULES } from './defaults';
import { add, dist, mul } from './geometry';
import type { Floor, House, Point, Stair, StairBuild } from './types';

/** Mått för öppna trappor (mm) */
export const OPEN_STAIR = {
  /** Planstegets tjocklek */
  tread: 40,
  /** Sättsteg */
  riser: 20,
  /** Vangstycke: tjocklek (limträ resp. stål) och höjd under stegen */
  vangT: { limtra: 56, stal: 12 },
  vangD: 300,
  /** Mittbalk: bredd (limträ resp. stålbalk) och höjd */
  beamW: { limtra: 115, stal: 100 },
  beamD: 315,
  /** Stolpe under vilplan eller svängda steg */
  post: 90,
  /** Svävande trappa: tjockare plansteg (bär ut från väggen) */
  floatTread: 70,
};

/** Planstegets tjocklek för en öppen trappa */
export const treadT = (s: Stair) => ((s.build ?? 'massiv') === 'svavande' ? OPEN_STAIR.floatTread : OPEN_STAIR.tread);

/** Spiraltrappa: mittstolpens diameter och gånglinjen (andel av stegbredden ut från stolpen) */
export const SPIRAL = { pole: 140, walk: 0.65, minD: 1200, defaultD: 1600 };
export const isSpiral = (s: Stair) => s.shape === 'spiral';
/** Förvald vridning: ungefär 13 steg per varv, avrundat till 45° */
export const spiralDefaultSweep = (rises: number) => Math.max(270, Math.min(540, Math.round((rises * 360) / 13 / 45) * 45));

/** Hur trappan bärs (äldre filer och L/U-trappor med mittbalk räknas som det som går; en spiraltrappa bärs av mittstolpen och är alltid öppen) */
export const stairBuild = (s: Stair): StairBuild => {
  if (isSpiral(s)) return 'vang';
  const b = s.build ?? 'massiv';
  return b === 'mittbalk' && (s.shape ?? 'rak') !== 'rak' ? 'vang' : b;
};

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
  /** Kanterna där trappan har vangstycken (trappans långsidor) */
  sides: [Point, Point][];
  /** Framkanten (där sättsteget sitter), om den finns */
  front?: [Point, Point];
  /** Mittlinjen längs gångriktningen (för en mittbalk, bara raka steg) */
  mid?: [Point, Point];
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
  /** Ytterhörn i svängen där en stolpe bär vilplanet eller de svängda stegen */
  posts: Point[];
}

/** Fri höjd under ett steg på en öppen trappa (mm från golvet till undersidan) */
export function clearUnder(s: Stair, g: StairGeom, st: StairStep): number {
  const b = stairBuild(s);
  if (b === 'massiv') return 0;
  return st.n * g.rise - treadT(s) - (b === 'mittbalk' ? OPEN_STAIR.beamD : 0);
}

/** Första steget (i gångriktningen) där man kan stå upprätt under en öppen trappa, och hur mycket av trappan som är lägre */
export function standUnder(s: Stair, g: StairGeom, need = 2000): { step: StairStep; index: number } | null {
  if (stairBuild(s) === 'massiv' || isSpiral(s)) return null;
  const i = g.steps.findIndex((st) => clearUnder(s, g, st) >= need);
  return i < 0 ? null : { step: g.steps[i], index: i };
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
  if (shape === 'spiral') return spiralGeometry(s, rises, rise, dir, perp);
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
  // Linjer (i det lokala systemet) där vangstycken och framkanter ligger
  type Line = { ax: 'x' | 'y'; v: number };
  type LocalStep = { poly: Point[]; n: number; kind: StairStep['kind']; side: Line[]; front?: Line; mid?: Line };
  const steps: LocalStep[] = [];
  const X = (v: number): Line => ({ ax: 'x', v });
  const Y = (v: number): Line => ({ ax: 'y', v });
  for (let i = 0; i < before; i++)
    steps.push({ poly: rect(i * g, (i + 1) * g, -W / 2, W / 2), n: i + 1, kind: 'steg', side: [Y(-W / 2), Y(W / 2)], front: X(i * g), mid: Y(0) });
  const a = before * g;
  let posts: Point[] = [];
  let path: Point[];
  let outline: Point[];
  let parts: Point[][];
  if (shape === 'rak') {
    path = [{ x: 0, y: 0 }, { x: s.length, y: 0 }];
    outline = rect(0, s.length, -W / 2, W / 2);
    parts = [outline];
  } else if (shape === 'L') {
    const turnSide = [Y(-W / 2), X(a + W)];
    if (turnSteps === 1) steps.push({ poly: rect(a, a + W, -W / 2, W / 2), n: before + 1, kind: 'vilplan', side: turnSide, front: X(a) });
    else fan({ x: a, y: W / 2 }, -90, 0, turnSteps, [a, a + W, -W / 2, W / 2]).forEach((poly, i) => steps.push({ poly, n: before + i + 1, kind: 'svangt', side: turnSide }));
    for (let j = 0; j < after; j++)
      steps.push({ poly: rect(a, a + W, W / 2 + j * g, W / 2 + (j + 1) * g), n: before + turnSteps + j + 1, kind: 'steg', side: [X(a), X(a + W)], front: Y(W / 2 + j * g) });
    posts = [{ x: a + W, y: -W / 2 }];
    const e = W / 2 + after * g;
    path = [{ x: 0, y: 0 }, { x: a + W / 2, y: 0 }, { x: a + W / 2, y: e }];
    outline = [{ x: 0, y: -W / 2 }, { x: a + W, y: -W / 2 }, { x: a + W, y: e }, { x: a, y: e }, { x: a, y: W / 2 }, { x: 0, y: W / 2 }];
    parts = [rect(0, a + W, -W / 2, W / 2), ...(e > W / 2 + 1 ? [rect(a, a + W, W / 2, e)] : [])];
  } else {
    const turnSide = [Y(-W / 2), X(a + W), Y((3 * W) / 2)];
    if (turnSteps === 1) steps.push({ poly: rect(a, a + W, -W / 2, (3 * W) / 2), n: before + 1, kind: 'vilplan', side: turnSide, front: X(a) });
    else fan({ x: a, y: W / 2 }, -90, 90, turnSteps, [a, a + W, -W / 2, (3 * W) / 2]).forEach((poly, i) => steps.push({ poly, n: before + i + 1, kind: 'svangt', side: turnSide }));
    for (let j = 0; j < after; j++)
      steps.push({ poly: rect(a - (j + 1) * g, a - j * g, W / 2, (3 * W) / 2), n: before + turnSteps + j + 1, kind: 'steg', side: [Y(W / 2), Y((3 * W) / 2)], front: X(a - j * g) });
    posts = [{ x: a + W, y: -W / 2 }, { x: a + W, y: (3 * W) / 2 }];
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
  // Kanter som ligger på en linje: vangstycken längs sidorna, framkant för sättsteg, mittlinje för mittbalk
  const onL = (p: Point, l: Line) => Math.abs((l.ax === 'x' ? p.x : p.y) - l.v) < 0.5;
  const edgesOn = (poly: Point[], lines: Line[]) => {
    const out: [Point, Point][] = [];
    poly.forEach((p, i) => {
      const q = poly[(i + 1) % poly.length];
      if (dist(p, q) > 1 && lines.some((l) => onL(p, l) && onL(q, l))) out.push([at(p), at(q)]);
    });
    return out;
  };
  /** Där linjen skär rektangelsteget (mittlinjen) */
  const across = (poly: Point[], l: Line): [Point, Point] | undefined => {
    const xs = poly.map((p) => p.x);
    const ys = poly.map((p) => p.y);
    return l.ax === 'y'
      ? [at({ x: Math.min(...xs), y: l.v }), at({ x: Math.max(...xs), y: l.v })]
      : [at({ x: l.v, y: Math.min(...ys) }), at({ x: l.v, y: Math.max(...ys) })];
  };
  const wSteps: StairStep[] = steps.map((st, i) => {
    let front = st.front ? edgesOn(st.poly, [st.front])[0] : undefined;
    // Svängda steg: framkanten är kanten mot steget före
    if (!front && i > 0) {
      const prev = steps[i - 1].poly;
      const onPrev = (p: Point) => prev.some((q, k) => {
        const r = prev[(k + 1) % prev.length];
        const L = dist(q, r);
        return L > 0 && Math.abs(dist(q, p) + dist(p, r) - L) < 0.5;
      });
      st.poly.forEach((p, k) => {
        const q = st.poly[(k + 1) % st.poly.length];
        if (!front && dist(p, q) > 1 && onPrev(p) && onPrev(q)) front = [at(p), at(q)];
      });
    }
    return {
      poly: st.poly.map(at),
      n: st.n,
      kind: st.kind,
      sides: edgesOn(st.poly, st.side),
      front,
      mid: st.mid && shape === 'rak' ? across(st.poly, st.mid) : undefined,
    };
  });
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
    steps: wSteps,
    posts: posts.map(at),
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

/**
 * Spiraltrappa: kilformade plansteg runt en mittstolpe. Lokalt system: stolpen i origo, första stegets framkant
 * pekar åt −y (bort från höger sida) och man går uppåt längs +x, så att trappan svänger åt höger (speglas för vänster).
 */
function spiralGeometry(s: Stair, rises: number, rise: number, dir: Point, perp: Point): StairGeom {
  const R = Math.max(SPIRAL.minD, s.width) / 2;
  const rp = SPIRAL.pole / 2;
  const rw = rp + (R - rp) * SPIRAL.walk;
  const treads = rises - 1;
  const sweep = s.sweep ?? spiralDefaultSweep(rises);
  const th = ((sweep / rises) * Math.PI) / 180;
  const a0 = -Math.PI / 2;
  const m = (s.turn ?? 'hoger') === 'vanster' ? -1 : 1;
  const pol = (r: number, a: number): Point => ({ x: r * Math.cos(a), y: r * Math.sin(a) });
  const at = (p: Point) => add(s.center, add(mul(dir, p.x), mul(perp, p.y * m)));
  const seg = Math.max(2, Math.ceil(th / (Math.PI / 24)));
  const steps: StairStep[] = [];
  for (let i = 0; i < treads; i++) {
    const a = a0 + i * th;
    const b = a + th;
    const outer = Array.from({ length: seg + 1 }, (_, k) => pol(R, a + ((b - a) * k) / seg));
    const poly = [pol(rp, a), ...outer, pol(rp, b)].map(at);
    const arc = outer.map(at);
    steps.push({
      poly,
      n: i + 1,
      kind: 'svangt',
      sides: arc.slice(1).map((p, k) => [arc[k], p] as [Point, Point]),
      front: [at(pol(rp, a)), at(pol(R, a))],
    });
  }
  const end = a0 + rises * th;
  const nPath = Math.max(8, Math.ceil((end - a0) / (Math.PI / 18)));
  const path = Array.from({ length: nPath + 1 }, (_, k) => at(pol(rw, a0 + ((end - a0) * k) / nPath)));
  const outline = Array.from({ length: 36 }, (_, k) => at(pol(R, (k * 2 * Math.PI) / 36)));
  const going = rw * th;
  const last = path.length - 1;
  const dx = path[last].x - path[last - 1].x;
  const dy = path[last].y - path[last - 1].y;
  const dl = Math.hypot(dx, dy) || 1;
  return {
    dir,
    perp,
    outline,
    corners: outline,
    parts: [outline],
    rises,
    treads,
    rise,
    going,
    stepRule: 2 * rise + going,
    steps,
    path,
    bottom: path[0],
    top: path[last],
    topDir: { x: dx / dl, y: dy / dl },
    before: 0,
    after: 0,
    turnSteps: treads,
    sizeAlong: 2 * R,
    sizeAcross: 2 * R,
    posts: [],
  };
}

/** Spiraltrappa: fri höjd där man går under ett varv högre upp (mm), eller null om trappan inte går ett helt varv */
export function spiralHeadroom(s: Stair, g: StairGeom): number | null {
  const sweep = s.sweep ?? spiralDefaultSweep(g.rises);
  if (sweep <= 360) return null;
  const perTurn = (360 / sweep) * g.rises;
  return perTurn * g.rise - OPEN_STAIR.tread;
}
