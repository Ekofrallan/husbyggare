// Tak för hus av alla former. Husets fotavtryck delas upp i rektangulära "flyglar" som
// överlappar där de möts (L = 2, U = 3, O = 4). Varje flygel får eget tak; där taken
// skär varandra bildas kilrännor precis som på ett riktigt hus.
import { floorElevations, floorHeight, sortedFloors } from './levels';
import { clipToConvex, halfPlane, isConvex, pointInPolygon, polygonArea, projectOnSegment, removeCollinear } from './geometry';
import { clipRoof, convexParts, hipRoof, innerCuts, innerFacet, mainAngle, offsetPolygon, rotate, wallUpToRoof } from './roofskew';
import { buildingFootprint } from './rooms';
import type { Floor, House, Point, RoofSettings, RoofType, TrussType } from './types';
import { isOuterKind } from './types';

export const ROOF_TYPES: { id: RoofType; label: string; pitch: number }[] = [
  { id: 'sadel', label: 'Sadeltak', pitch: 27 },
  { id: 'valm', label: 'Valmat tak', pitch: 22 },
  { id: 'pulpet', label: 'Pulpettak', pitch: 8 },
  { id: 'platt', label: 'Platt tak', pitch: 2 },
];

export const TRUSS_TYPES: { id: TrussType; label: string; hint: string }[] = [
  { id: 'fackverk', label: 'Fackverk (kall vind)', hint: 'Standard. Platt innertak, isolering på vindsbjälklaget.' },
  { id: 'sax', label: 'Saxtakstol (högt i tak)', hint: 'Lutande innertak – rymligt och ljust, t.ex. i vardagsrum.' },
  { id: 'vind', label: 'Inredningsbar vind', hint: 'Ger plats för rum på vinden. Kräver brant tak, ca 38° eller mer.' },
  {
    id: 'limtra',
    label: 'Limträbalk (öppet till nock)',
    hint: 'Bärande nockbalk i limträ med takbjälkar c/c 600 – helt öppet upp till nocken utan dragband eller takstolar. Nockbalken vilar på pelare i gavlarna, och vid långa spann även på en pelare inne i rummet.',
  },
  {
    id: 'stal',
    label: 'Stålbalk (öppet till nock)',
    hint: 'Nockbalk i stål (HEB) med takbjälkar c/c 600 – helt öppet upp till nocken. Klarar längre spann och blir lägre än limträ, men ska brandskyddas (målas eller kläs in).',
  },
];

/** Takstolar med bärande nockbalk – inga takstolar, bara takbjälkar */
export const isBeamTruss = (t: TrussType) => t === 'limtra' || t === 'stal';

export const DEFAULT_ROOF: RoofSettings = { type: 'sadel', pitch: 27, overhang: 500, truss: 'fackverk' };
export const roofSettings = (h: House): RoofSettings => ({ ...DEFAULT_ROOF, ...h.roof });

/** Hur vinklar byggs: standard är genomgående takstolar, utom för inredningsbar vind */
export const junctionMode = (s: RoofSettings) => s.junction ?? (s.truss === 'fackverk' ? 'genomgaende' : 'oppen');

export interface Rect {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

export interface Wing {
  rect: Rect;
  /** Nocken går längs x (annars y) */
  alongX: boolean;
  /** Änden (mot minus / plus längs nocken) går in i en annan flygels tak – ingen gavel eller utsprång där */
  cut: [boolean, boolean];
  /** Takfotens höjd för just den här flygeln (mm) */
  eave: number;
  /** Våningen flygeln sitter på */
  floorName: string;
  /** Golvnivå för våningen flygeln sitter på (mm) – där pelare står */
  base: number;
  /** Flygelns mittpunkt innan den kortats vid vinklar – används för egen nockriktning */
  key: Point;
  /** Nockriktningen är vald av användaren */
  ridgeSet?: boolean;
  /** Lägre delar som flygelns tak förlängts ut över (väggarna där byggs upp till taket) */
  extended?: { rect: Rect; floorId: string }[];
  /** Flygelns egen yta innan taket förlängts (väggar här byggs aldrig upp) */
  core?: Rect;
  /** Släptak: takfallet på sidan -1 resp. +1 (tvärs nocken) fortsätter så här långt utanför väggen (mm) */
  slide?: [number, number];
  /** Vilken flygel änden går in i (vid kilrännorna) */
  joinedTo: [Wing | null, Wing | null];
  /**
   * Lägre del som ligger mot en vägg på våningen ovanför: pulpettak som lutar bort från fasaden.
   * Värdet är sidan (längs flygelns tvärsaxel, -1/1) där taket är högt och möter fasaden.
   */
  lean?: 1 | -1;
  /** Egen taklutning (grader) – pulpettak mot fasad hålls under fönstren på våningen ovanför */
  pitch?: number;
  /** Nockens läge tvärs flygeln, från mitten (mm, längs c i wingFrame) – osymmetriskt sadeltak */
  shift?: number;
  /** Den flyttning användaren valt (även om den inte gick att använda) */
  shiftWanted?: number;
  /** Huset står snett i ritningen: rect gäller i ett system vridet så här mycket (radianer, se wingLocal) */
  rot?: number;
  /** Vindsvåning med knäväggar: innertakets högsta höjd (mm, absolut) – snedtak upp dit, sedan plant */
  collar?: number;
}

/** Vindsvåning: knäväggarnas höjd (mm), annars null */
export const kneeOf = (f: Floor) => (f.knee && f.knee > 0 ? f.knee : null);

/** En takkupa på en vindsvåning (för panelen) */
export interface DormerInfo {
  wallId: string;
  floorId: string;
  /** Varför den inte kunde byggas (null = byggd) */
  problem: string | null;
  /** Hålet i huvudtaket för kupan (planen, mm) */
  hole?: Point[];
}

/** Varför en flyttad nock inte kan användas för takstolstypen (null = det går) */
export const shiftBlockedByTruss = (t: TrussType) => (t === 'sax' || t === 'vind' ? 'Flyttad nock går inte med saxtakstolar eller inredningsbar vind – välj fackverk eller nockbalk.' : null);

/**
 * Sadeltakets profil för en flygel: nockens läge d (tvärs, från mitten), nockhöjden och lutningen på
 * var sida (tan). Den längre sidan har den valda lutningen, den kortare blir brantare.
 */
export function sadelProfile(w: Wing, H: number, pitchDeg: number) {
  const t = Math.tan(((w.pitch ?? pitchDeg) * Math.PI) / 180);
  const r = w.rect;
  const half = (w.alongX ? r.maxY - r.minY : r.maxX - r.minX) / 2;
  const d = w.shift ?? 0;
  const top = H + (half + Math.abs(d)) * t;
  return { d, top, half, tMinus: (top - H) / (half + d), tPlus: (top - H) / (half - d) };
}

/**
 * Flyglar som möter en tvärgående flygel kortas av vid dess nock. Då bildas kilrännor där taken
 * möts – i stället för att gaveln sticker upp genom det andra taket.
 */
function joinWings(wings: Wing[]): Wing[] {
  const out = wings.map((w) => ({ ...w, rect: { ...w.rect }, cut: [...w.cut] as [boolean, boolean], joinedTo: [null, null] as [Wing | null, Wing | null] }));
  const width = (w: Wing) => (w.alongX ? w.rect.maxY - w.rect.minY : w.rect.maxX - w.rect.minX);

  /** Korta av flygel X så att dess ände slutar vid flygel Y:s nock. Returnerar true om det gick. */
  const tryCut = (X: Wing, Y: Wing): boolean => {
    const r = X.rect;
    const a = Y.rect;
    if (X.alongX) {
      // X går i x-led, Y i y-led. Y måste täcka hela X:s bredd (y).
      if (a.minY > r.minY + 1 || a.maxY < r.maxY - 1) return false;
      const mid = (a.minX + a.maxX) / 2;
      if (Math.abs(a.minX - r.minX) < 1 && mid < r.maxX) {
        r.minX = mid;
        X.cut[0] = true;
        X.joinedTo[0] = Y;
        return true;
      }
      if (Math.abs(a.maxX - r.maxX) < 1 && mid > r.minX) {
        r.maxX = mid;
        X.cut[1] = true;
        X.joinedTo[1] = Y;
        return true;
      }
    } else {
      if (a.minX > r.minX + 1 || a.maxX < r.maxX - 1) return false;
      const mid = (a.minY + a.maxY) / 2;
      if (Math.abs(a.minY - r.minY) < 1 && mid < r.maxY) {
        r.minY = mid;
        X.cut[0] = true;
        X.joinedTo[0] = Y;
        return true;
      }
      if (Math.abs(a.maxY - r.maxY) < 1 && mid > r.minY) {
        r.maxY = mid;
        X.cut[1] = true;
        X.joinedTo[1] = Y;
        return true;
      }
    }
    return false;
  };

  for (let j = 1; j < out.length; j++)
    for (let i = 0; i < j; i++) {
      const A = out[i];
      const B = out[j];
      if (A.alongX === B.alongX) continue;
      // Den smalare flygeln (lägre nock) går in i den bredare – som på riktiga hus
      if (width(B) <= width(A)) tryCut(B, A) || tryCut(A, B);
      else tryCut(A, B) || tryCut(B, A);
    }
  return out;
}

/** Punkt i 3D (mm): x/y som i planen, z = höjd */
export interface P3 {
  x: number;
  y: number;
  z: number;
}

export interface RoofPoly {
  pts: P3[];
  kind: 'roof' | 'wall';
  /** Riktning längs takfoten (för texturens u-axel) */
  along: Point;
  /** Flygeln ytan hör till */
  wing?: Wing;
  /** Takkupans väggar: riktningen in mot rummet – där får väggen en vit insida */
  inside?: Point;
  /** Litet takfall över en sned vägg i ett innerhörn */
  facet?: boolean;
}

export interface RoofModel {
  settings: RoofSettings;
  wings: Wing[];
  /** Väggarnas överkant = takfotens höjd (mm) */
  eave: number;
  polys: RoofPoly[];
  ridge: number;
  /** Huset har sneda väggar: takytorna är avskurna mot husets form */
  skew: boolean;
  /** Takkupor på vindsvåningar */
  dormers: DormerInfo[];
}

const EPS = 1;

/** Hur nära (mm) två koordinater får vara för att räknas som samma linje */
const SNAP = 40;

/**
 * Slå ihop koordinater som ligger nästan på samma linje. Då blir ett hus där ett hörn hamnat
 * några millimeter snett ändå rätvinkligt för takmotorn.
 */
function clusterCoords(values: number[]): (v: number) => number {
  const sorted = [...values].sort((a, b) => a - b);
  const groups: number[][] = [];
  for (const v of sorted) {
    const g = groups.at(-1);
    if (g && v - g[g.length - 1] <= SNAP) g.push(v);
    else groups.push([v]);
  }
  const reps = groups.map((g) => ({ lo: g[0], hi: g[g.length - 1], v: Math.round(g.reduce((a, b) => a + b, 0) / g.length) }));
  return (v: number) => reps.find((r) => v >= r.lo - 0.5 && v <= r.hi + 0.5)?.v ?? v;
}

/** Dela upp en rätvinklig form i överlappande rektanglar (flyglar) */
export function wingsFor(outerIn: Point[][], holesIn: Point[][], fillSkew = false): { rects: Rect[]; simplified: boolean } {
  const pts = [...outerIn.flat(), ...holesIn.flat()];
  const cx = clusterCoords(pts.map((p) => p.x));
  const cy = clusterCoords(pts.map((p) => p.y));
  // Korta sneda bitar (t.ex. där en tjock yttervägg övergår i en tunnare carportvägg) görs till ett litet trappsteg
  const square = (poly: Point[]) =>
    poly.flatMap((p, i) => {
      const q = poly[(i + 1) % poly.length];
      const diag = Math.abs(p.x - q.x) >= EPS && Math.abs(p.y - q.y) >= EPS;
      return diag && Math.hypot(q.x - p.x, q.y - p.y) < 500 ? [p, { x: p.x, y: q.y }] : [p];
    });
  const fix = (poly: Point[]) => square(poly.map((p) => ({ x: cx(p.x), y: cy(p.y) })));
  const outer = outerIn.map(fix);
  const holes = holesIn.map(fix);
  const all = outer.flat();
  const rectilinear = outer.every((poly) =>
    poly.every((p, i) => {
      const q = poly[(i + 1) % poly.length];
      return Math.abs(p.x - q.x) < EPS || Math.abs(p.y - q.y) < EPS;
    }),
  );
  const bb = {
    minX: Math.min(...all.map((p) => p.x)),
    maxX: Math.max(...all.map((p) => p.x)),
    minY: Math.min(...all.map((p) => p.y)),
    maxY: Math.max(...all.map((p) => p.y)),
  };
  if (!rectilinear && !fillSkew) return { rects: [bb], simplified: true };
  // Sneda väggar: hörnet utanför varje sned vägg fylls ut till en fyrkant (taket skärs av där sedan)
  const corners: Point[][] = [];
  if (!rectilinear) {
    // Nästan en rektangel: ett enda tak över alltihop
    const area = outer.reduce((sum, p) => sum + Math.abs(polygonArea(p)), 0);
    if (!holes.length && outer.length === 1 && area > 0.8 * (bb.maxX - bb.minX) * (bb.maxY - bb.minY)) return { rects: [bb], simplified: true };
    for (const poly of outer)
      poly.forEach((p, i) => {
        const q = poly[(i + 1) % poly.length];
        if (Math.abs(p.x - q.x) < EPS || Math.abs(p.y - q.y) < EPS) return;
        const c1 = { x: p.x, y: q.y }, c2 = { x: q.x, y: p.y };
        const m = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 };
        const l = Math.hypot(c1.x - m.x, c1.y - m.y);
        const near = { x: m.x + ((c1.x - m.x) / l) * 20, y: m.y + ((c1.y - m.y) / l) * 20 };
        corners.push([p, pointInPolygon(near, poly) ? c2 : c1, q]);
      });
  }
  const isIn = (c: Point) => (outer.some((p) => pointInPolygon(c, p)) || corners.some((t) => pointInPolygon(c, t))) && !holes.some((h) => pointInPolygon(c, h));
  const cellIn = (x0: number, x1: number, y0: number, y1: number) => {
    if (rectilinear && !fillSkew) return isIn({ x: (x0 + x1) / 2, y: (y0 + y1) / 2 });
    for (let a = 0.5; a < 6; a++) for (let b = 0.4; b < 6; b++) if (isIn({ x: x0 + ((x1 - x0) * a) / 6, y: y0 + ((y1 - y0) * b) / 6 })) return true;
    return false;
  };

  const uniq = (v: number[]) => [...new Set(v.map((x) => Math.round(x)))].sort((a, b) => a - b);
  const xs = uniq([...all, ...holes.flat()].map((p) => p.x));
  const ys = uniq([...all, ...holes.flat()].map((p) => p.y));
  const nx = xs.length - 1;
  const ny = ys.length - 1;
  const inside: boolean[][] = [];
  for (let i = 0; i < nx; i++) {
    inside.push([]);
    for (let j = 0; j < ny; j++) {
      inside[i].push(cellIn(xs[i], xs[i + 1], ys[j], ys[j + 1]));
    }
  }
  const full = (i0: number, i1: number, j0: number, j1: number) => {
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) if (!inside[i][j]) return false;
    return true;
  };
  // Alla maximala rektanglar av celler
  const cands: [number, number, number, number][] = [];
  for (let i0 = 0; i0 < nx; i0++)
    for (let j0 = 0; j0 < ny; j0++) {
      if (!inside[i0][j0]) continue;
      for (let i1 = i0; i1 < nx; i1++)
        for (let j1 = j0; j1 < ny; j1++) {
          if (!full(i0, i1, j0, j1)) break;
          const growI = (i0 > 0 && full(i0 - 1, i0 - 1, j0, j1)) || (i1 + 1 < nx && full(i1 + 1, i1 + 1, j0, j1));
          const growJ = (j0 > 0 && full(i0, i1, j0 - 1, j0 - 1)) || (j1 + 1 < ny && full(i0, i1, j1 + 1, j1 + 1));
          if (!growI && !growJ) cands.push([i0, i1, j0, j1]);
        }
    }
  // Girig täckning: ta den rektangel som täcker flest otäckta celler
  const covered = inside.map((col) => col.map(() => false));
  const left = () => inside.some((col, i) => col.some((v, j) => v && !covered[i][j]));
  const rects: Rect[] = [];
  const areaOf = ([i0, i1, j0, j1]: number[]) => (xs[i1 + 1] - xs[i0]) * (ys[j1 + 1] - ys[j0]);
  while (left() && rects.length < 12) {
    let best: [number, number, number, number] | null = null;
    let bestGain = -1;
    for (const c of cands) {
      let gain = 0;
      for (let i = c[0]; i <= c[1]; i++) for (let j = c[2]; j <= c[3]; j++) if (!covered[i][j]) gain += (xs[i + 1] - xs[i]) * (ys[j + 1] - ys[j]);
      if (gain > bestGain || (gain === bestGain && best && areaOf(c) > areaOf(best))) {
        bestGain = gain;
        best = c;
      }
    }
    if (!best || bestGain <= 0) break;
    // Vilka celler rektangeln faktiskt tillför – är det bara en smal remsa (t.ex. en väggtjocklek) blir det inget eget tak
    let gx0 = Infinity, gx1 = -Infinity, gy0 = Infinity, gy1 = -Infinity;
    for (let i = best[0]; i <= best[1]; i++)
      for (let j = best[2]; j <= best[3]; j++)
        if (!covered[i][j]) {
          gx0 = Math.min(gx0, xs[i]);
          gx1 = Math.max(gx1, xs[i + 1]);
          gy0 = Math.min(gy0, ys[j]);
          gy1 = Math.max(gy1, ys[j + 1]);
        }
    for (let i = best[0]; i <= best[1]; i++) for (let j = best[2]; j <= best[3]; j++) covered[i][j] = true;
    if (rects.length && Math.min(gx1 - gx0, gy1 - gy0) < 800) continue;
    rects.push({ minX: xs[best[0]], maxX: xs[best[1] + 1], minY: ys[best[2]], maxY: ys[best[3] + 1] });
  }
  // Ignorera smala remsor (t.ex. där två våningars väggar ligger några cm isär)
  return { rects: rects.filter((r) => Math.min(r.maxX - r.minX, r.maxY - r.minY) >= 800), simplified: !rectilinear };
}

/**
 * Tak på varje våning där det inte finns någon våning ovanför – t.ex. en flygel med en våning
 * bredvid en del med två våningar får eget, lägre tak.
 */
export function roofModel(house: House): RoofModel | null {
  const s = roofSettings(house);
  const elev = floorElevations(house);
  const floors = sortedFloors(house).filter((f) => f.level >= 0 && f.walls.filter((w) => isOuterKind(w.kind)).length >= 3);
  if (!floors.length) return null;
  const world = floors.map((f) => buildingFootprint(f));
  const higherOf = (ps: typeof world, i: number) => ps.slice(i + 1).flatMap((p) => p.outer);
  // Sneda väggar: allt räknas i ett system vridet efter husets huvudriktning och skärs av mot husets form
  const skew = world.some((p, i) => p.outer.length > 0 && wingsFor(p.outer, [...p.holes, ...higherOf(world, i)]).simplified);
  const rot = skew ? mainAngle(world.flatMap((p) => p.outer)) : 0;
  const loc = (p: Point) => rotate(p, -rot);
  // En sned vägg i ett innerhörn får ett eget litet takfall – flyglarna räknas som om hörnet vore rätvinkligt
  const facets = skew && (s.type === 'sadel' || s.type === 'valm');
  const inner = (poly: Point[]) => {
    const cuts = innerCuts(poly);
    return cuts.length ? removeCollinear(poly).flatMap((p) => [p, ...cuts.filter((c) => c.p === p || (c.p.x === p.x && c.p.y === p.y)).map((c) => c.c)]) : poly;
  };
  const turned = rot ? world.map((p) => ({ outer: p.outer.map((x) => x.map(loc)), holes: p.holes.map((x) => x.map(loc)) })) : world;
  const prints = facets ? turned.map((p) => ({ ...p, outer: p.outer.map(inner) })) : turned;
  const ridgesSet = (s.ridges ?? []).map((r) => ({ ...r, at: loc(r.at) }));
  const shiftsSet = (s.ridgeShift ?? []).map((r) => ({ ...r, at: loc(r.at) }));
  const wings: Wing[] = [];
  const polys: RoofPoly[] = [];
  const dormers: DormerInfo[] = [];
  const per = floors.map((f, i) => {
    if (!prints[i].outer.length) return null;
    const higher = higherOf(prints, i);
    const r = wingsFor(prints[i].outer, [...prints[i].holes, ...higher], skew);
    // Vindsvåning: taket vilar på knäväggarna
    const eave = (elev.get(f.id) ?? 0) + (kneeOf(f) ?? floorHeight(f));
    const base: Wing[] = r.rects.map((rect) => ({
      rect,
      alongX: rect.maxX - rect.minX >= rect.maxY - rect.minY,
      cut: [false, false] as [boolean, boolean],
      eave,
      floorName: f.name,
      base: elev.get(f.id) ?? 0,
      key: { x: (rect.minX + rect.maxX) / 2, y: (rect.minY + rect.maxY) / 2 },
      core: { ...rect },
      joinedTo: [null, null] as [Wing | null, Wing | null],
      ...(rot ? { rot } : {}),
    }));
    // Egen nockriktning: gäller den flygel vars mitt ligger närmast den sparade punkten (och som innehåller den)
    for (const ov of ridgesSet) {
      const cands = base.filter((w) => ov.at.x >= w.rect.minX && ov.at.x <= w.rect.maxX && ov.at.y >= w.rect.minY && ov.at.y <= w.rect.maxY);
      const best = cands.sort((a, b) => Math.hypot(a.key.x - ov.at.x, a.key.y - ov.at.y) - Math.hypot(b.key.x - ov.at.x, b.key.y - ov.at.y))[0];
      if (best) {
        best.alongX = ov.alongX;
        best.ridgeSet = true;
      }
    }
    // Flyttad nock (osymmetriskt sadeltak)
    if (s.type === 'sadel')
      for (const ov of shiftsSet) {
        const cands = base.filter((w) => ov.at.x >= w.rect.minX && ov.at.x <= w.rect.maxX && ov.at.y >= w.rect.minY && ov.at.y <= w.rect.maxY);
        const best = cands.sort((a, b) => Math.hypot(a.key.x - ov.at.x, a.key.y - ov.at.y) - Math.hypot(b.key.x - ov.at.x, b.key.y - ov.at.y))[0];
        if (best && ov.mm) best.shiftWanted = ov.mm;
      }
    return { f, i, higher, eave, base };
  });

  // Ett långt obrutet tak: en lägre del som ligger i förlängningen av en övre flygel (längs nocken)
  // och inte är bredare än den får den övre flygelns tak i stället för ett eget, lägre tak.
  // En lägre del som den övre våningen bara avgränsas från med ett räcke (en öppen läktare ner mot
  // ett rum i dubbel höjd) får alltid det övre taket – ett räcke kan aldrig bära ett tak.
  if (s.type !== 'platt') {
    const TOL = 400;
    const railsAbove = (i: number) => floors.slice(i + 1).flatMap((f) => f.walls.filter((w) => w.kind === 'racke').map((w) => (rot ? { ...w, a: loc(w.a), b: loc(w.b) } : w)));
    const railEdge = (i: number, r: Rect) =>
      railsAbove(i).some((w) => {
        const vert = Math.abs(w.a.x - w.b.x) < 50;
        const horiz = Math.abs(w.a.y - w.b.y) < 50;
        if (vert) {
          const lo = Math.min(w.a.y, w.b.y);
          const hi = Math.max(w.a.y, w.b.y);
          return (Math.abs(w.a.x - r.minX) < TOL || Math.abs(w.a.x - r.maxX) < TOL) && Math.min(hi, r.maxY) - Math.max(lo, r.minY) > 500;
        }
        if (horiz) {
          const lo = Math.min(w.a.x, w.b.x);
          const hi = Math.max(w.a.x, w.b.x);
          return (Math.abs(w.a.y - r.minY) < TOL || Math.abs(w.a.y - r.maxY) < TOL) && Math.min(hi, r.maxX) - Math.max(lo, r.minX) > 500;
        }
        return false;
      });
    const tanP = Math.tan((s.pitch * Math.PI) / 180);
    for (let i = per.length - 2; i >= 0; i--) {
      const lower = per[i];
      if (!lower) continue;
      const uppers = per.slice(i + 1).flatMap((p) => (p ? p.base : []));
      lower.base = lower.base.filter((R) => {
        const r = R.rect;
        if (!s.extendUpper && !railEdge(i, r)) return true;
        // Släptak: den lägre delen ligger på takfallets sida – takfallet fortsätter ner över den,
        // om takfoten då fortfarande hamnar över den lägre delens väggar
        if (s.type === 'sadel') {
          for (const U of uppers) {
            const u = U.rect;
            const within = U.alongX ? r.minX >= u.minX - TOL && r.maxX <= u.maxX + TOL : r.minY >= u.minY - TOL && r.maxY <= u.maxY + TOL;
            if (!within) continue;
            const lo = U.alongX ? Math.abs(r.maxY - u.minY) < TOL : Math.abs(r.maxX - u.minX) < TOL;
            const hi = U.alongX ? Math.abs(r.minY - u.maxY) < TOL : Math.abs(r.minX - u.maxX) < TOL;
            if (!lo && !hi) continue;
            const depth = U.alongX ? r.maxY - r.minY : r.maxX - r.minX;
            if (U.eave - depth * tanP < lower.eave - 100) continue; // taket skulle gå ner i väggarna
            const sl = (U.slide ??= [0, 0]);
            sl[lo ? 0 : 1] = Math.max(sl[lo ? 0 : 1], depth);
            (U.extended ??= []).push({ rect: { ...r }, floorId: lower.f.id });
            return false;
          }
        }
        const U = uppers.find((U) => {
          const u = U.rect;
          return U.alongX
            ? (Math.abs(r.maxX - u.minX) < TOL || Math.abs(r.minX - u.maxX) < TOL) && r.minY >= u.minY - TOL && r.maxY <= u.maxY + TOL
            : (Math.abs(r.maxY - u.minY) < TOL || Math.abs(r.minY - u.maxY) < TOL) && r.minX >= u.minX - TOL && r.maxX <= u.maxX + TOL;
        });
        if (!U) return true;
        const u = U.rect;
        if (U.alongX) {
          u.minX = Math.min(u.minX, r.minX);
          u.maxX = Math.max(u.maxX, r.maxX);
        } else {
          u.minY = Math.min(u.minY, r.minY);
          u.maxY = Math.max(u.maxY, r.maxY);
        }
        (U.extended ??= []).push({ rect: { ...r }, floorId: lower.f.id });
        return false;
      });
    }
  }

  per.forEach((p) => {
    if (!p) return;
    const { f, i, higher, eave, base } = p;
    // Delar som ligger an mot en vägg på våningen ovanför ska aldrig luta in mot den fasaden
    if (higher.length && s.type !== 'platt') {
      const upperElev = elev.get(floors[i + 1].id) ?? eave;
      for (const w of base) {
        const t = touchingSides(w, higher, skew);
        const r = w.rect;
        const lx = r.maxX - r.minX;
        const ly = r.maxY - r.minY;
        // Den sida som ligger an mot fasaden längst blir pulpettakets högsida – taket vrids efter den
        const sides = [
          { horiz: true, sign: -1 as const, touch: t.minY, len: lx },
          { horiz: true, sign: 1 as const, touch: t.maxY, len: lx },
          { horiz: false, sign: -1 as const, touch: t.minX, len: ly },
          { horiz: false, sign: 1 as const, touch: t.maxX, len: ly },
        ]
          .filter((sd) => sd.touch >= 0.5 * sd.len)
          .sort((a, b) => b.touch - a.touch);
        if (sides.length) {
          const sd = sides[0];
          w.alongX = sd.horiz;
          w.lean = sd.sign;
          const W = sd.horiz ? ly : lx;
          // Högsidan hamnar högst ca 800 mm över golvet ovanför – under fönsterbröstningen
          // Är våningen ovanför en vindsvåning ska taket också hamna under dess takutsprång
          const uk = kneeOf(floors[i + 1]);
          const limit = uk ? Math.min(upperElev + 800, upperElev + uk - s.overhang * Math.tan((s.pitch * Math.PI) / 180) - 150) : upperElev + 800;
          const maxPitch = (Math.atan(Math.max(0, limit - eave) / W) * 180) / Math.PI;
          w.pitch = Math.max(5, Math.min(s.pitch, Math.floor(maxPitch)));
        }
        // En ände som går mot fasaden får varken utsprång, gavel eller valm
        const W = w.alongX ? ly : lx;
        const e0 = w.alongX ? t.minX : t.minY;
        const e1 = w.alongX ? t.maxX : t.maxY;
        w.cut = [w.cut[0] || e0 >= 0.5 * W, w.cut[1] || e1 >= 0.5 * W];
      }
    }
    const ws = [...joinWings(base.filter((w) => !w.lean)), ...base.filter((w) => w.lean)];
    // Flyttad nock bara på fristående flyglar med vanliga takstolar eller nockbalk (inte där flyglar
    // möts i kilrännor, vid släptak eller pulpettak mot fasad)
    for (const w of ws) {
      if (!w.shiftWanted || shiftBlockedByTruss(s.truss) || w.lean || w.slide || w.cut[0] || w.cut[1] || ws.some((x) => x.joinedTo.includes(w))) continue;
      const half = (w.alongX ? w.rect.maxY - w.rect.minY : w.rect.maxX - w.rect.minX) / 2;
      const max = Math.max(0, half - 400);
      w.shift = Math.max(-max, Math.min(max, w.shiftWanted));
    }
    wings.push(...ws);
    const knee = kneeOf(f);
    if (skew) {
      polys.push(...skewPolys(ws, i));
      return;
    }
    for (const w of ws) {
      const wp = wingPolys(w, eave, s).map((p) => ({ ...p, wing: w }));
      if (knee && !w.lean) {
        w.collar = (elev.get(f.id) ?? 0) + floorHeight(f);
        polys.push(...kneeRoof(w, wp, f, eave, knee, s, dormers));
      } else polys.push(...wp);
    }
  });
  if (!wings.length) return null;
  if (rot) for (const w of wings) w.key = rotate(w.key, rot);

  /** Takytor och gavlar för våningens flyglar, avskurna mot husets form */
  function skewPolys(ws: Wing[], i: number): RoofPoly[] {
    const f = floors[i];
    const o = s.type === 'platt' ? Math.min(s.overhang, 300) : s.overhang;
    const knee = kneeOf(f);
    const elevF = elev.get(f.id) ?? 0;
    const foot = world[i];
    const higher = higherOf(world, i);
    const minus = [...higher, ...foot.holes.map((h) => offsetPolygon(h, -o))].filter((p) => p.length >= 3).flatMap(convexParts);
    const own = foot.outer.map((p) => offsetPolygon(p, o));
    const ownParts = own.flatMap(convexParts);
    const out: RoofPoly[] = [];
    const raw: RoofPoly[] = [];
    // Valmat tak på en enkel form: lika lutning från alla väggar, även de sneda
    const w0 = ws[0];
    const hip = s.type === 'valm' && ws.length === 1 && !w0.lean && !w0.extended?.length && !higher.length && !foot.holes.length && foot.outer.length === 1 && isConvex(removeCollinear(foot.outer[0]));
    for (const w of ws) {
      if (knee && !w.lean) w.collar = elevF + floorHeight(f);
      const full = (hip ? hipRoof(foot.outer[0], w.eave, o, Math.tan((s.pitch * Math.PI) / 180)) : wingPolys(w, w.eave, s).filter((p) => p.kind === 'roof')).map((p) => ({ ...p, wing: w }));
      raw.push(...full);
      let clipped: RoofPoly[];
      if (!w.extended?.length) clipped = full.flatMap((p) => clipRoof(p, ownParts, minus));
      else {
        // Taket förlängt över lägre delar: varje del skärs av mot sin egen vånings form
        const c = w.core!;
        const B = 1e6;
        const box = (r: Rect) => rectCorners(w, r);
        const me = { minX: -B, maxX: B, minY: -B, maxY: B };
        const zones = new Map<string, { rect: Rect; floorId: string }>();
        for (const e of w.extended) {
          const side = e.rect.maxX <= c.minX + 400 ? 'minX' : e.rect.minX >= c.maxX - 400 ? 'maxX' : e.rect.maxY <= c.minY + 400 ? 'minY' : 'maxY';
          me[side] = c[side];
          const zone = { minX: -B, maxX: B, minY: -B, maxY: B };
          zone[({ minX: 'maxX', maxX: 'minX', minY: 'maxY', maxY: 'minY' } as const)[side]] = c[side];
          zones.set(side + e.floorId, { rect: zone, floorId: e.floorId });
        }
        const inBox = (parts: Point[][], r: Rect) => parts.map((p) => clipToConvex(p, box(r))).filter((p) => p.length >= 3);
        const within = [...inBox(ownParts, me)];
        for (const zn of zones.values()) {
          const k = floors.findIndex((x) => x.id === zn.floorId);
          within.push(...inBox(world[k].outer.map((p) => offsetPolygon(p, o)).flatMap(convexParts), zn.rect));
        }
        clipped = full.flatMap((p) => clipRoof(p, within, minus));
      }
      out.push(...(knee && !w.lean ? kneeRoof(w, clipped, f, w.eave, knee, s, dormers) : clipped));
    }
    if (hip || !ws.length) return out;
    if (facets)
      for (const poly of turned[i].outer)
        for (const c0 of innerCuts(poly)) {
          const cut = { p: rotate(c0.p, rot), q: rotate(c0.q, rot), c: rotate(c0.c, rot) };
          const m = { x: (cut.p.x + cut.q.x) / 2, y: (cut.p.y + cut.q.y) / 2 };
          const l = Math.hypot(cut.c.x - m.x, cut.c.y - m.y) || 1;
          const pin = { x: cut.c.x + ((cut.c.x - m.x) / l) * 150, y: cut.c.y + ((cut.c.y - m.y) / l) * 150 };
          const near = raw.filter((r) => r.wing && !r.wing.lean && pointInPolygon(pin, r.pts)).map((r) => ({ poly: r, half: wingFrame(r.wing!).W / 2 }));
          const facet = near.length ? innerFacet(cut, near, near[0].poly.wing!.eave, 20000) : null;
          if (!facet) continue;
          const fp = { ...facet, facet: true, wing: near[0].poly.wing };
          out.push(...clipRoof(fp, ownParts, minus));
        }

    // Väggar upp till taket längs alla kanter
    const inHigher = (p: Point) => higher.some((h) => pointInPolygon(p, h));
    const edges = (polyIn: Point[], each: (p: Point, q: Point, inn: Point) => void) => {
      const poly = removeCollinear(polyIn);
      const sg = polygonArea(poly) > 0 ? 1 : -1;
      poly.forEach((p, k) => {
        const q = poly[(k + 1) % poly.length];
        const l = Math.hypot(q.x - p.x, q.y - p.y);
        if (l > 1) each(p, q, { x: (-(q.y - p.y) / l) * sg, y: ((q.x - p.x) / l) * sg });
      });
    };
    if (s.type === 'platt') {
      // Takkant (fasadmaterial) runt om
      for (const poly of own)
        edges(poly, (p, q, inn) => out.push(...wallUpToRoof(p, q, inn, raw, w0.eave, (m) => inHigher({ x: m.x - inn.x * 50, y: m.y - inn.y * 50 })).map((x) => ({ ...x, wing: w0 }))));
      return out;
    }
    const topOf = (p: Point, q: Point) => {
      // Väggen längs kanten (gavlar på en vindsvåning är högre än knäväggarna)
      const m = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 };
      if (!knee) return w0.eave;
      const tops = f.walls.filter((w) => isOuterKind(w.kind) && projectOnSegment(m, w.a, w.b).dist < w.thickness / 2 + 60).map((w) => elevF + w.height);
      return tops.length ? Math.max(w0.eave, ...tops) : w0.eave;
    };
    for (const poly of foot.outer)
      edges(poly, (p, q, inn) => {
        const skip = (m: Point) => inHigher({ x: m.x - inn.x * 100, y: m.y - inn.y * 100 }) || inHigher({ x: m.x + inn.x * 20, y: m.y + inn.y * 20 }) || ws.some((w) => (w.extended ?? []).some((e) => inWingRect(w, e.rect, { x: m.x - inn.x * 400, y: m.y - inn.y * 400 })));
        out.push(...wallUpToRoof(p, q, inn, raw, topOf(p, q), skip).map((x) => ({ ...x, wing: w0 })));
      });
    for (const w of ws)
      for (const e of w.extended ?? []) {
        const k = floors.findIndex((x) => x.id === e.floorId);
        for (const poly of world[k].outer)
          edges(poly, (p, q, inn) => out.push(...wallUpToRoof(p, q, inn, raw.filter((r) => r.wing === w), 'lowest', (m) => !inWingRect(w, e.rect, { x: m.x + inn.x * 100, y: m.y + inn.y * 100 })).map((x) => ({ ...x, wing: w }))));
      }
    return out;
  }
  const eave = Math.max(...wings.map((w) => w.eave));
  const ridge = Math.max(eave, ...polys.flatMap((p) => p.pts.map((q) => q.z)));
  return { settings: s, wings, eave, polys, ridge, skew, dormers };
}

/**
 * Hur mycket av flygelns sidor som ligger mot fasader på våningarna ovanför (mm).
 */
function touchingSides(w: Wing, higher: Point[][], skew = false) {
  const r = w.rect;
  const TOL = 150;
  const overlap = (horiz: boolean, at: number, lo: number, hi: number) => {
    let sum = 0;
    for (const poly of higher)
      poly.forEach((p, k) => {
        const q = poly[(k + 1) % poly.length];
        const [u0, u1, v0, v1] = horiz ? [p.y, q.y, p.x, q.x] : [p.x, q.x, p.y, q.y];
        if (skew) {
          // Även en sned vägg, om den går mest längs sidan och når fram till den
          if (Math.abs(u0 - u1) > 0.6 * Math.abs(v0 - v1) || at < Math.min(u0, u1) - TOL || at > Math.max(u0, u1) + TOL) return;
        } else if (Math.abs(u0 - u1) > 1 || Math.abs(u0 - at) > TOL) return;
        const a0 = horiz ? Math.min(p.x, q.x) : Math.min(p.y, q.y);
        const a1 = horiz ? Math.max(p.x, q.x) : Math.max(p.y, q.y);
        sum += Math.max(0, Math.min(hi, a1) - Math.max(lo, a0));
      });
    return sum;
  };
  const sMinY = overlap(true, r.minY, r.minX, r.maxX);
  const sMaxY = overlap(true, r.maxY, r.minX, r.maxX);
  const sMinX = overlap(false, r.minX, r.minY, r.maxY);
  const sMaxX = overlap(false, r.maxX, r.minY, r.maxY);
  return { minY: sMinY, maxY: sMaxY, minX: sMinX, maxX: sMaxX };
}

/** En punkt i ritningen i flygelns system, där rect gäller (samma punkt om huset står rakt) */
export const wingLocal = (w: Wing, p: Point): Point => rotate(p, -(w.rot ?? 0));

/** Ligger punkten i rektangeln r (i flygelns system), med marginalen m utanför? */
export const inWingRect = (w: Wing, r: Rect, p: Point, m = 0) => {
  const q = wingLocal(w, p);
  return q.x >= r.minX - m && q.x <= r.maxX + m && q.y >= r.minY - m && q.y <= r.maxY + m;
};

/** Rektangelns hörn i ritningen */
export const rectCorners = (w: Wing, r: Rect, m = 0): Point[] =>
  [
    { x: r.minX - m, y: r.minY - m },
    { x: r.maxX + m, y: r.minY - m },
    { x: r.maxX + m, y: r.maxY + m },
    { x: r.minX - m, y: r.maxY + m },
  ].map((p) => rotate(p, w.rot ?? 0));

/** Lokalt system för en flygel: a = längs nocken, c = tvärs */
export function wingFrame(w: Wing) {
  const r = w.rect;
  const rot = w.rot ?? 0;
  const { x: cx, y: cy } = rotate({ x: (r.minX + r.maxX) / 2, y: (r.minY + r.maxY) / 2 }, rot);
  const a = rotate(w.alongX ? { x: 1, y: 0 } : { x: 0, y: 1 }, rot);
  const c = rotate(w.alongX ? { x: 0, y: 1 } : { x: 1, y: 0 }, rot);
  const L = w.alongX ? r.maxX - r.minX : r.maxY - r.minY;
  const W = w.alongX ? r.maxY - r.minY : r.maxX - r.minX;
  const P = (al: number, ac: number, z: number): P3 => ({ x: cx + a.x * al + c.x * ac, y: cy + a.y * al + c.y * ac, z });
  return { a, c, L, W, P };
}

function wingPolys(w: Wing, H: number, s: RoofSettings): RoofPoly[] {
  const { a, L, W, P } = wingFrame(w);
  const t = Math.tan(((w.pitch ?? s.pitch) * Math.PI) / 180);
  const o = s.type === 'platt' ? Math.min(s.overhang, 300) : s.overhang;
  const half = W / 2;
  const He = H - o * t;
  const roof = (...pts: P3[]): RoofPoly => ({ pts, kind: 'roof', along: a });
  const wall = (...pts: P3[]): RoofPoly => ({ pts, kind: 'wall', along: a });
  const L2 = L / 2;
  // Utsprång vid ändarna – inget där flygeln går in i en annan flygels tak
  const e0 = -L2 - (w.cut[0] ? 0 : o);
  const e1 = L2 + (w.cut[1] ? 0 : o);

  if (w.lean) {
    // Pulpettak mot fasaden: högsidan dikt an mot väggen ovanför, inget utsprång där
    const sg = w.lean;
    const hi = H + W * t;
    const lowE = H - o * t;
    const out = [
      roof(P(e0, -sg * (half + o), lowE), P(e1, -sg * (half + o), lowE), P(e1, sg * half, hi), P(e0, sg * half, hi)),
    ];
    if (!w.cut[1]) out.push(wall(P(L2, -sg * half, H), P(L2, sg * half, H), P(L2, sg * half, hi)));
    if (!w.cut[0]) out.push(wall(P(-L2, sg * half, H), P(-L2, -sg * half, H), P(-L2, sg * half, hi)));
    return out;
  }

  switch (s.type) {
    case 'sadel': {
      if (w.shift) {
        // Osymmetriskt: nocken flyttad tvärs flygeln
        const { d, top, tMinus, tPlus } = sadelProfile(w, H, s.pitch);
        const out = [
          roof(P(e0, half + o, H - o * tPlus), P(e1, half + o, H - o * tPlus), P(e1, d, top), P(e0, d, top)),
          roof(P(e1, -half - o, H - o * tMinus), P(e0, -half - o, H - o * tMinus), P(e0, d, top), P(e1, d, top)),
        ];
        if (!w.cut[1]) out.push(wall(P(L2, -half, H), P(L2, half, H), P(L2, d, top)));
        if (!w.cut[0]) out.push(wall(P(-L2, half, H), P(-L2, -half, H), P(-L2, d, top)));
        return out;
      }
      const top = H + half * t;
      // Släptak: takfallet fortsätter längre ut på en eller båda sidor
      const [s0, s1] = w.slide ?? [0, 0];
      // Ett släptak lyfts 30 mm så att väggen ovanför inte syns igenom där takfallet passerar dess överkant
      const z1 = s1 > 0 ? 30 : 0;
      const z0 = s0 > 0 ? 30 : 0;
      const out = [
        roof(P(e0, half + s1 + o, H - (s1 + o) * t + z1), P(e1, half + s1 + o, H - (s1 + o) * t + z1), P(e1, 0, top + z1), P(e0, 0, top + z1)),
        roof(P(e1, -half - s0 - o, H - (s0 + o) * t + z0), P(e0, -half - s0 - o, H - (s0 + o) * t + z0), P(e0, 0, top + z0), P(e1, 0, top + z0)),
      ];
      if (!w.cut[1]) out.push(wall(P(L2, -half, H), P(L2, half, H), P(L2, 0, top)));
      if (!w.cut[0]) out.push(wall(P(-L2, half, H), P(-L2, -half, H), P(-L2, 0, top)));
      // Gavelbitar under släptaket (från takfoten där ner till takfallet)
      for (const [sg, sl] of [
        [-1, s0],
        [1, s1],
      ] as const) {
        if (sl <= 0) continue;
        const low = H - sl * t;
        for (const end of [-1, 1]) {
          if (w.cut[end < 0 ? 0 : 1]) continue;
          const x = end * L2;
          out.push(wall(P(x, sg * half, H), P(x, sg * (half + sl), low), P(x, sg * half, low)));
        }
      }
      return out;
    }
    case 'valm': {
      const top = H + half * t;
      // Valmade ändar bara där flygeln slutar fritt
      const r0 = w.cut[0] ? e0 : -Math.max(0, L2 - half);
      const r1 = w.cut[1] ? e1 : Math.max(0, L2 - half);
      const E = (sa: number, sc: number) => P(sa < 0 ? e0 : e1, sc * (half + o), He);
      const R1 = P(Math.min(r0, r1), 0, top);
      const R2 = P(Math.max(r0, r1), 0, top);
      const out = [roof(E(-1, 1), E(1, 1), R2, R1), roof(E(1, -1), E(-1, -1), R1, R2)];
      if (!w.cut[1]) out.push(roof(E(1, 1), E(1, -1), R2));
      if (!w.cut[0]) out.push(roof(E(-1, -1), E(-1, 1), R1));
      return out;
    }
    case 'pulpet': {
      const sgn = s.flip ? -1 : 1;
      const hi = H + W * t;
      const lowE = H - o * t;
      const hiE = hi + o * t;
      return [
        roof(P(e0, -sgn * (half + o), lowE), P(e1, -sgn * (half + o), lowE), P(e1, sgn * (half + o), hiE), P(e0, sgn * (half + o), hiE)),
        wall(P(-L2, sgn * half, H), P(L2, sgn * half, H), P(L2, sgn * half, hi), P(-L2, sgn * half, hi)),
        wall(P(L2, -sgn * half, H), P(L2, sgn * half, H), P(L2, sgn * half, hi)),
        wall(P(-L2, sgn * half, H), P(-L2, -sgn * half, H), P(-L2, sgn * half, hi)),
      ];
    }
    case 'platt': {
      const z = H + 350;
      const E = (sa: number, sc: number, zz: number) => P(sa * (L2 + o), sc * (half + o), zz);
      return [
        roof(E(-1, -1, z), E(1, -1, z), E(1, 1, z), E(-1, 1, z)),
        // Takkant (fasadmaterial) runt om
        wall(E(-1, 1, H), E(1, 1, H), E(1, 1, z), E(-1, 1, z)),
        wall(E(1, -1, H), E(-1, -1, H), E(-1, -1, z), E(1, -1, z)),
        wall(E(1, 1, H), E(1, -1, H), E(1, -1, z), E(1, 1, z)),
        wall(E(-1, -1, H), E(-1, 1, H), E(-1, 1, z), E(-1, -1, z)),
      ];
    }
  }
}

/** Höjden i punkten p på planet genom polygonens tre första hörn */
function planeAt(pts: P3[], p: Point): number {
  const [a, b, c] = pts;
  const ux = b.x - a.x, uy = b.y - a.y, uz = b.z - a.z;
  const vx = c.x - a.x, vy = c.y - a.y, vz = c.z - a.z;
  const nx = uy * vz - uz * vy;
  const ny = uz * vx - ux * vz;
  const nz = ux * vy - uy * vx;
  return Math.abs(nz) < 1e-9 ? a.z : a.z - (nx * (p.x - a.x) + ny * (p.y - a.y)) / nz;
}

/** En plan takyta minus ett konvext hål (i planen): bitarna som blir kvar, med höjden från ytans plan */
export function cutHole(poly: RoofPoly, hole: Point[]): RoofPoly[] {
  const flat = poly.pts.map((q) => ({ x: q.x, y: q.y }));
  const h = polygonArea(hole) > 0 ? hole : hole.slice().reverse();
  const out: RoofPoly[] = [];
  let rest = flat;
  for (let i = 0; i < h.length && rest.length >= 3; i++) {
    const a = h[i];
    const b = h[(i + 1) % h.length];
    const piece = halfPlane(rest, a, b, -1);
    if (piece.length >= 3 && Math.abs(polygonArea(piece)) > 100) {
      // Bitarna görs några mm större så att de överlappar – annars kan en tunn spricka synas mellan dem
      const cx = piece.reduce((s, p) => s + p.x, 0) / piece.length;
      const cy = piece.reduce((s, p) => s + p.y, 0) / piece.length;
      const grown = piece.map((p) => {
        const l = Math.hypot(p.x - cx, p.y - cy) || 1;
        return { x: p.x + ((p.x - cx) / l) * 4, y: p.y + ((p.y - cy) / l) * 4 };
      });
      out.push({ ...poly, pts: grown.map((p) => ({ ...p, z: planeAt(poly.pts, p) })) });
    }
    rest = halfPlane(rest, a, b, 1);
  }
  // Det som blev kvar är den del som ligger i hålet – är den tom träffade hålet inte ytan
  if (rest.length < 3 || Math.abs(polygonArea(rest)) < 100) return [poly];
  return out;
}

/** Är B ett annat tak på samma våning som kan korsa A (flyglar i vinkel)? */
export function crossingRoofs(A: RoofPoly, B: RoofPoly): boolean {
  const a = A.wing, b = B.wing;
  return A.kind === 'roof' && B.kind === 'roof' && !!a && !!b && a !== b && !a.lean && !b.lean && !A.facet && !B.facet && Math.abs(a.base - b.base) < 1 && Math.abs(a.eave - b.eave) < 1;
}

/** Ta bort dubbla hörn och strimlor efter ett snitt, och börja på det hörn där ytans plan går att räkna ut säkrast */
function tidy(poly: RoofPoly): RoofPoly[] {
  const pts = poly.pts.filter((p, i) => {
    const q = poly.pts[(i + 1) % poly.pts.length];
    return Math.hypot(p.x - q.x, p.y - q.y) > 10;
  });
  if (pts.length < 3) return [];
  const long = Math.max(...pts.flatMap((p) => pts.map((q) => Math.hypot(p.x - q.x, p.y - q.y))));
  if (Math.abs(polygonArea(pts)) < long * 10) return [];
  const tri = (i: number) => Math.abs(polygonArea([0, 1, 2].map((k) => pts[(i + k) % pts.length])));
  let best = 0;
  pts.forEach((_, i) => tri(i) > tri(best) && (best = i));
  return [{ ...poly, pts: [...pts.slice(best), ...pts.slice(0, best)] }];
}

const topCache = new WeakMap<RoofModel, RoofPoly[]>();

/**
 * Taket som det syns: där flyglars tak korsar varandra tas den del bort som ligger under det andra taket.
 * Annars sticker takfallet och takfoten in i rummet innanför. (model.polys har de hela takfallen.)
 */
export function topRoofs(model: RoofModel): RoofPoly[] {
  const hit = topCache.get(model);
  if (hit) return hit;
  const out = model.polys.flatMap((A) => {
    let parts = [A];
    for (const B of model.polys) {
      if (!crossingRoofs(A, B)) continue;
      // B − A är linjär i planen: g·(p − o) + d0, positiv där B ligger överst
      const o = A.pts[0];
      const diff = (p: Point) => planeAt(B.pts, p) - planeAt(A.pts, p);
      const d0 = diff(o);
      const g = { x: (diff({ x: o.x + 1000, y: o.y }) - d0) / 1000, y: (diff({ x: o.x, y: o.y + 1000 }) - d0) / 1000 };
      const gg = g.x * g.x + g.y * g.y;
      if (gg < 1e-4) continue;
      const p = { x: o.x - (g.x * d0) / gg, y: o.y - (g.y * d0) / gg };
      const q = { x: p.x - g.y * 1000, y: p.y + g.x * 1000 };
      // Vilken sida av skärningslinjen B ligger överst på: åt g
      // (utan dubbla hörn – en kant utan längd har ingen insida)
      const over = halfPlane(B.pts.map((v) => ({ x: v.x, y: v.y })), p, q, -1).filter((v, i, l) => Math.hypot(v.x - l[(i + 1) % l.length].x, v.y - l[(i + 1) % l.length].y) > 1);
      if (over.length < 3 || Math.abs(polygonArea(over)) < 100) continue;
      parts = parts.flatMap((part) => {
        const common = clipToConvex(part.pts.map((v) => ({ x: v.x, y: v.y })), polygonArea(over) > 0 ? over : over.slice().reverse());
        return common.length >= 3 && Math.abs(polygonArea(common)) > 100 ? cutHole(part, over).flatMap(tidy) : [part];
      });
    }
    return parts;
  });
  topCache.set(model, out);
  return out;
}

/** Klipp en (vertikal) polygon så att bara delen ovanför höjden z blir kvar */
function clipAboveZ(pts: P3[], z: number): P3[] {
  const out: P3[] = [];
  pts.forEach((p, i) => {
    const q = pts[(i + 1) % pts.length];
    if (p.z >= z) out.push(p);
    if (p.z >= z !== q.z >= z) {
      const t = (z - p.z) / (q.z - p.z);
      out.push({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t, z });
    }
  });
  return out.length >= 3 ? out : [];
}

/**
 * Tak över en vindsvåning med knäväggar. Gavelspetsarna börjar ovanför gavelväggarna (som kan vara
 * högre än knäväggarna, t.ex. för fönster i gaveln). En ytterväggsbit på takfotssidan som är högre än
 * knäväggarna blir framsidan på en takkupa: kupan får eget tak (sadel eller pulpet) och väggar på sidorna,
 * och huvudtaket får ett hål där.
 */
function kneeRoof(w: Wing, wp: RoofPoly[], f: Floor, H: number, knee: number, s: RoofSettings, dormers: DormerInfo[]): RoofPoly[] {
  const { a, c, L, W, P } = wingFrame(w);
  const { x: cx, y: cy } = P(0, 0, 0);
  const toAl = (p: Point) => (p.x - cx) * a.x + (p.y - cy) * a.y;
  const toAc = (p: Point) => (p.x - cx) * c.x + (p.y - cy) * c.y;
  const L2 = L / 2;
  const half = W / 2;
  const floorZ = H - knee;
  const outer = f.walls.filter((x) => isOuterKind(x.kind));
  let polys = wp;

  // Gavlar: spetsen börjar ovanför den högsta gavelväggen
  for (const end of [-1, 1]) {
    const gw = outer.filter((x) => Math.abs(toAl(x.a) - end * L2) < 400 && Math.abs(toAl(x.b) - end * L2) < 400);
    const top = Math.max(0, ...gw.map((x) => x.height));
    if (top <= knee + 1) continue;
    polys = polys.flatMap((p) => {
      if (p.kind !== 'wall' || !p.pts.every((q) => Math.abs(toAl(q) - end * L2) < 5)) return [p];
      const pts = clipAboveZ(p.pts, floorZ + top);
      return pts.length ? [{ ...p, pts }] : [];
    });
  }

  if (s.type === 'platt' || w.shift) return polys;
  const t = Math.tan(((w.pitch ?? s.pitch) * Math.PI) / 180);
  const o = s.overhang;
  const top = s.type === 'pulpet' ? H + W * t : H + half * t;
  const lowSide = s.type === 'pulpet' ? -(s.flip ? -1 : 1) : 0;
  const OD = 200; // kupans takutsprång
  const add: RoofPoly[] = [];
  for (const x of outer) {
    if (x.height <= knee + 100) continue;
    const u = { x: x.b.x - x.a.x, y: x.b.y - x.a.y };
    const len = Math.hypot(u.x, u.y);
    if (len < 400 || Math.abs((u.x * a.x + u.y * a.y) / len) < 0.99) continue; // inte längs takfoten
    const acm = (toAc(x.a) + toAc(x.b)) / 2;
    if (Math.abs(Math.abs(acm) - half) > 400) continue;
    const sg = acm > 0 ? 1 : -1;
    const a0 = Math.max(-L2, Math.min(toAl(x.a), toAl(x.b)));
    const a1 = Math.min(L2, Math.max(toAl(x.a), toAl(x.b)));
    if (a1 - a0 < 400) continue;
    const info: DormerInfo = { wallId: x.id, floorId: f.id, problem: null };
    dormers.push(info);
    if (lowSide && sg !== lowSide) {
      info.problem = 'Takkupor går bara på pulpettakets låga sida.';
      continue;
    }
    const Hf = floorZ + x.height;
    const Wd = a1 - a0;
    const am = (a0 + a1) / 2;
    // Punkt i kupans system: al längs väggen, d = avstånd in under taket från fasaden
    const Q = (al: number, d: number, z: number) => P(al, sg * (half - d), z);
    const setHole = (h: P3[]) => (info.hole = h.map((q) => ({ x: q.x, y: q.y })));
    const kind = x.dormer ?? 'sadel';
    if (kind === 'pulpet') {
      const tp = Math.tan((10 * Math.PI) / 180);
      if (t <= tp + 0.05) {
        info.problem = 'Taket är för flackt för en takkupa.';
        continue;
      }
      const d3 = (Hf - H) / (t - tp);
      if (H + d3 * t > top - 150) {
        info.problem = 'Takkupan är för hög – den når ända upp till nocken. Sänk väggen.';
        continue;
      }
      const z3 = H + d3 * t;
      const hole = [Q(a0, -o - 50, 0), Q(a1, -o - 50, 0), Q(a1, d3, 0), Q(a0, d3, 0)];
      setHole(hole);
      polys = polys.flatMap((p) => (p.kind === 'roof' ? cutHole(p, hole) : [p]));
      const zo = Hf - OD * tp;
      add.push({ kind: 'roof', along: a, wing: w, pts: [Q(a0 - OD, -OD, zo), Q(a1 + OD, -OD, zo), Q(a1 + OD, d3, z3), Q(a0 - OD, d3, z3)] });
      for (const al of [a0, a1]) add.push({ kind: 'wall', along: a, wing: w, inside: al === a0 ? a : { x: -a.x, y: -a.y }, pts: [Q(al, 0, H), Q(al, 0, Hf), Q(al, d3, z3)] });
      continue;
    }
    const tpd = t; // kupans sadeltak har samma lutning som huvudtaket
    const Hr = Hf + (Wd / 2) * tpd;
    const d1 = (Hf - H) / t;
    const d2 = (Hr - H) / t;
    if (H + d2 * t > top - 150) {
      info.problem = 'Takkupan är för bred eller hög – dess nock når över husets nock. Gör den smalare eller lägre.';
      continue;
    }
    const zo = Hf - OD * tpd;
    const dO = (zo - H) / t; // där kupans takfot (med utsprång) möter huvudtaket
    const hole = [Q(a0, -o - 50, 0), Q(a1, -o - 50, 0), Q(a1, d1, 0), Q(am, d2, 0), Q(a0, d1, 0)];
    setHole(hole);
    polys = polys.flatMap((p) => (p.kind === 'roof' ? cutHole(p, hole) : [p]));
    add.push(
      { kind: 'roof', along: { x: c.x * sg, y: c.y * sg }, wing: w, pts: [Q(a0 - OD, -OD, zo), Q(am, -OD, Hr), Q(am, d2, Hr), Q(a0 - OD, dO, zo)] },
      { kind: 'roof', along: { x: c.x * sg, y: c.y * sg }, wing: w, pts: [Q(am, -OD, Hr), Q(a1 + OD, -OD, zo), Q(a1 + OD, dO, zo), Q(am, d2, Hr)] },
      // Gavelspetsen över framsidan
      { kind: 'wall', along: a, wing: w, inside: { x: -c.x * sg, y: -c.y * sg }, pts: [Q(a0, 0, Hf), Q(a1, 0, Hf), Q(am, 0, Hr)] },
      // Sidorna: från huvudtaket upp till kupans takfot
      { kind: 'wall', along: a, wing: w, inside: a, pts: [Q(a0, 0, H), Q(a0, 0, Hf), Q(a0, d1, Hf)] },
      { kind: 'wall', along: a, wing: w, inside: { x: -a.x, y: -a.y }, pts: [Q(a1, 0, H), Q(a1, 0, Hf), Q(a1, d1, Hf)] },
    );
  }
  return [...polys, ...add];
}

/** Ytan av en plan polygon i 3D (mm²) */
export function polyArea3(pts: P3[]): number {
  let nx = 0;
  let ny = 0;
  let nz = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const q = pts[(i + 1) % pts.length];
    nx += (p.y - q.y) * (p.z + q.z);
    ny += (p.z - q.z) * (p.x + q.x);
    nz += (p.x - q.x) * (p.y + q.y);
  }
  return Math.hypot(nx, ny, nz) / 2;
}

/**
 * Takytans höjd (mm) i en punkt i planen: den första (lägsta) takytan ovanför höjden above –
 * dit en kanal eller ett rör som går rakt upp därifrån når. null om inget tak finns där.
 */
export function roofZAt(model: RoofModel | null, p: Point, above = -Infinity): number | null {
  if (!model) return null;
  let best: number | null = null;
  for (const poly of topRoofs(model)) {
    if (poly.kind !== 'roof' || poly.pts.length < 3) continue;
    if (!pointInPolygon(p, poly.pts.map((q) => ({ x: q.x, y: q.y })))) continue;
    const [a, b, c] = poly.pts;
    const ux = b.x - a.x, uy = b.y - a.y, uz = b.z - a.z;
    const vx = c.x - a.x, vy = c.y - a.y, vz = c.z - a.z;
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    if (Math.abs(nz) < 1e-6) continue;
    const z = a.z - (nx * (p.x - a.x) + ny * (p.y - a.y)) / nz;
    if (z < above) continue;
    if (best === null || z < best) best = z;
  }
  return best;
}

/**
 * Hur mycket högre en vägg ska byggas där ett övre tak förlängts ut över en lägre del (mm, 0 = inte alls).
 * Väggen byggs upp till taket – där taket lutar längs väggen till den lägsta punkten.
 */
export function extendedWallTop(model: RoofModel | null, floorId: string, a: Point, b: Point, wallTop: number): number {
  if (!model) return 0;
  const m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  // Väggar under en övre flygel (t.ex. mellan den lägre delen och huset) står inne i huset
  const inCore = (w: Wing) => !!w.core && w.extended?.length && inWingRect(w, w.core, m, -20);
  if (model.wings.some(inCore)) return 0;
  for (const w of model.wings)
    for (const e of w.extended ?? []) {
      if (e.floorId !== floorId) continue;
      if (!inWingRect(w, e.rect, m, 250)) continue;
      const zs = [a, b, m].map((p) => roofZAt(model, p, wallTop - 1)).filter((z): z is number => z !== null);
      if (!zs.length) return 0;
      return Math.max(0, Math.min(...zs) - wallTop);
    }
  return 0;
}

/**
 * Takets lägsta höjd (mm) över en yttervägg på avståndet s längs väggen (båda ytorna och mitten), ovanför höjden above.
 * Ett lägre tak som bara ligger an mot väggens utsida (uterum, garage) räknas inte – väggen fortsätter upp förbi det.
 */
export function roofOverWall(model: RoofModel | null, w: { a: Point; b: Point; thickness: number }, s: number, above: number): number | null {
  const L = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y) || 1;
  const d = { x: (w.b.x - w.a.x) / L, y: (w.b.y - w.a.y) / L };
  const zs: number[] = [];
  for (const k of [-0.5, 0, 0.5]) {
    const z = roofZAt(model, { x: w.a.x + d.x * s - d.y * w.thickness * k, y: w.a.y + d.y * s + d.x * w.thickness * k }, above);
    if (z !== null) zs.push(z);
  }
  if (!zs.length) return null;
  // Samma takfall skiljer högst så här mycket över väggens tjocklek (60° lutning)
  const top = Math.max(...zs);
  return Math.min(...zs.filter((z) => top - z < w.thickness * 1.8 + 50));
}
