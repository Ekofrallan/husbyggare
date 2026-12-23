import { shiftedWall } from '../model/wallshift';
import { isWindowPass } from '../model/tallwindow';
import { clipBelow, insetConvex, isShaped, shapeOutline, shapeWallFills, windowLayout } from '../model/windowstyle';
import { openSidePosts, solidSpans } from '../model/stairpass';
// Översätter husmodellen till enkla 3D-byggklossar. Ingen Three.js här – bara siffror,
// så att samma logik kan återanvändas (t.ex. för stomme och materiallistor senare).
//
// Koordinater i 3D (meter): x = planens x, z = planens y, y = uppåt.
import { add, dist, mul, projectOnSegment } from '../model/geometry';
import { wallDir, wallLength } from '../model/ops';
import { wallHalves, wallShifts } from '../model/wallshift';
import { wallPolygons } from '../model/wallgeom';
import { pointKey } from '../model/geometry';
import { leftNormal } from '../model/geometry';
import type { Floor, Opening, Point, Stair, Wall } from '../model/types';
import { isOuterKind } from '../model/types';
import { isSpiral, OPEN_STAIR, SPIRAL, stairBuild, stairGeometry, treadT } from '../model/levels';

export const MM = 0.001;

export interface Box {
  key: string;
  /** Centrum i meter */
  pos: [number, number, number];
  /** Storlek i meter: längs väggen, höjd, tjocklek */
  size: [number, number, number];
  /** Rotation runt y-axeln (radianer) */
  rotY: number;
  wallId?: string;
  openingId?: string;
  stairId?: string;
  /** Position längs väggen (m), för att texturer ska gå ihop mellan väggbitar */
  u?: number;
  part: 'wall' | 'door' | 'glass' | 'frame' | 'stair';
  /** Fri form i stället för låda: polygon i planen (mm) som sträcks upp från h0 till h1 (mm). pos/size/rotY används då inte. */
  prism?: { pts: Point[]; h0: number; h1: number };
  /**
   * Fri form i väggens plan i stället för låda: polygon [s längs väggen från a, h höjd] (mm) som sträcks
   * genom väggen med tjockleken size[2]. pos är väggens startpunkt (a) vid golvet. Används runt formfönster.
   */
  face?: [number, number][];
  /** Hörnbit (prisma) vid ett snett hörn: vilken sida av väggen den hör till (1 = vänster, -1 = höger) – ger rätt material */
  prismSide?: 1 | -1;
  /** Bara fasadskiktet visas: den här sidan (1 = vänster om a→b, -1 = höger) är vindskyddet inåt */
  plainSide?: 1 | -1;
  kind?: Wall['kind'];
}

const toWorld = (p: Point, h: number): [number, number, number] => [p.x * MM, h * MM, p.y * MM];

/**
 * Högsta höjd (mm från golvet) för en vägg vid avståndet s från a – under ett snedtak på en vindsvåning.
 * null = ingen gräns. Sätts av buildWalls medan väggarna byggs.
 */
type ClipTop = (w: Wall, s: number) => number | null;
let clipTop: ClipTop | null = null;

/** Låda i väggens lokala system: s = avstånd längs väggen från a, h = höjd (mm) */
function wallBox(
  w: Wall,
  key: string,
  s0: number,
  s1: number,
  h0: number,
  h1: number,
  depth: number,
  extra: Partial<Box>,
): Box | null {
  if (s1 - s0 < 1 || h1 - h0 < 1) return null;
  const ct = clipTop;
  if (ct) {
    // Under snedtaket: väggbiten följer taket i överkant
    const n = Math.max(1, Math.ceil((s1 - s0) / 150));
    const tops: [number, number][] = [];
    let cut = false;
    for (let i = 0; i <= n; i++) {
      const s = s0 + ((s1 - s0) * i) / n;
      const t = ct(w, s);
      const h = t === null ? h1 : Math.max(h0, Math.min(h1, t));
      if (h < h1 - 1) cut = true;
      tops.push([s, h]);
    }
    if (cut) {
      if (tops.every(([, h]) => h <= h0 + 1)) return null;
      // Skär bort ändarna där taket ligger under bitens underkant – annars blir det en platt remsa
      // (lika djup som väggen) som syns ovanpå taket
      const raw = tops.map(([s]) => ct(w, s));
      const above = (i: number) => tops[i][1] > h0 + 1;
      let i0 = 0, i1 = tops.length - 1;
      while (!above(i0)) i0++;
      while (!above(i1)) i1--;
      const cross = (i: number, j: number): [number, number] => {
        // Där takets höjd passerar underkanten mellan prov i och j
        const ti = raw[i] ?? h1, tj = raw[j] ?? h1;
        const k = Math.abs(tj - ti) < 1e-6 ? 0 : (h0 - ti) / (tj - ti);
        return [tops[i][0] + (tops[j][0] - tops[i][0]) * Math.max(0, Math.min(1, k)), h0];
      };
      const run = tops.slice(i0, i1 + 1);
      const start: [number, number][] = i0 > 0 ? [cross(i0 - 1, i0)] : [[s0, h0]];
      const end: [number, number][] = i1 < tops.length - 1 ? [cross(i1, i1 + 1)] : [[s1, h0]];
      // Botten från start till slut, sedan överkanten baklänges (ändarna blir spetsar som möter taket)
      return wallFace(w, key, [...start, ...end, ...run.reverse()], depth, extra);
    }
  }
  const u = wallDir(w);
  const c = add(w.a, mul(u, (s0 + s1) / 2));
  return {
    key,
    pos: toWorld(c, (h0 + h1) / 2),
    size: [(s1 - s0) * MM, (h1 - h0) * MM, depth * MM],
    rotY: -Math.atan2(u.y, u.x),
    wallId: w.id,
    kind: w.kind,
    part: 'wall',
    u: ((s0 + s1) / 2) * MM,
    ...extra,
  };
}

/** Form i väggens plan (s, h i mm) som sträcks genom väggen, t.ex. väggbitarna runt ett runt fönster */
function wallFace(w: Wall, key: string, pts: [number, number][], depth: number, extra: Partial<Box>): Box | null {
  if (pts.length < 3) return null;
  const u = wallDir(w);
  return { key, pos: toWorld(w.a, 0), size: [0, 0, depth * MM], rotY: -Math.atan2(u.y, u.x), wallId: w.id, kind: w.kind, part: 'wall', face: pts, ...extra };
}

/**
 * Väggar som lådor, uppdelade runt dörrar och fönster.
 * @param cut  Om satt: väggarna skärs av på denna höjd (mm), som "väggar nere" i Sims.
 */
export function buildWalls(floor: Floor, cut?: number, extraTop: number | ((w: Wall) => number) = 0, clip: ClipTop | null = null, outOf: ((w: Wall) => Point | null) | null = null): Box[] {
  clipTop = clip;
  try {
    return buildWalls0(floor, cut, extraTop, outOf);
  } finally {
    clipTop = null;
  }
}

function buildWalls0(floor: Floor, cut: number | undefined, extraTop: number | ((w: Wall) => number), outOf: ((w: Wall) => Point | null) | null): Box[] {
  const boxes: Box[] = [];
  const miters = obliqueCorners(floor);
  for (const w of floor.walls) {
    const L = wallLength(w);
    // Glapp i räcken och öppna sidor (t.ex. där en trappa kommer upp)
    const gaps = floor.openings
      .filter((o) => o.wallId === w.id)
      .map((o) => [o.offset - o.width / 2, o.offset + o.width / 2] as [number, number])
      .sort((a, b) => a[0] - b[0]);
    if (w.kind === 'racke') {
      boxes.push(...buildRailing(w, cut, gaps));
      continue;
    }
    if (w.kind === 'oppen') {
      boxes.push(...buildPosts(w, cut, typeof extraTop === 'number' ? extraTop : extraTop(w), gaps));
      continue;
    }
    // extraTop fyller ut bjälklaget upp till våningen ovanför
    const H = Math.min(w.height + (typeof extraTop === 'number' ? extraTop : extraTop(w)), cut ?? Infinity) - (w.kind === 'innervagg' ? 2 : 0);
    // Förläng ändarna så att räta hörn fylls. Vid sneda hörn slutar väggen i noden och en hörnbit
    // (gerad som en geringsfog) fyller i stället ut hörnet.
    // Innerväggar förlängs 1 mm mindre: annars hamnar väggänden exakt i samma plan som grannväggens
    // sida i ett hörn, och då flimrar ändens material (t.ex. kakel från tvättstugan) fram i rummet bredvid.
    const e = w.thickness / 2 - (isOuterKind(w.kind) ? 0 : 1);
    const mA = miters.get(`${w.id}:a`);
    const mB = miters.get(`${w.id}:b`);
    const ops = floor.openings
      .filter((o) => o.wallId === w.id)
      .sort((a, b) => a.offset - b.offset);
    for (const [m, at] of [
      [mA, 'a'],
      [mB, 'b'],
    ] as const)
      if (m) {
        // Hörnbiten slutar under taket, precis som väggen
        const at0 = at === 'a' ? 0 : L;
        const tops = [at0, at0 - e, at0 + e].map((x) => clipTop?.(w, x) ?? null).filter((t): t is number => t !== null);
        const h1 = Math.max(1, Math.min(H, ...tops));
        m.forEach((pts, k) =>
          boxes.push({ key: `${w.id}-mit${at}${k}`, pos: [0, 0, 0], size: [0, 0, 0], rotY: 0, wallId: w.id, kind: w.kind, part: 'wall', prism: { pts, h0: 0, h1 }, prismSide: k === 0 ? 1 : -1 }),
        );
      }
    let s = mA ? 0 : -e;
    let i = 0;
    const push = (b: Box | null) => b && boxes.push(b);
    for (const o of ops) {
      const o0 = o.offset - o.width / 2;
      const o1 = o.offset + o.width / 2;
      // Ett högt fönster fortsätter upp genom bjälklaget (H är väggen inklusive bjälklaget)
      const top = Math.min(o.sill + o.height, H);
      push(wallBox(w, `${w.id}-s${i}`, s, o0, 0, H, w.thickness, {}));
      push(wallBox(w, `${w.id}-b${i}`, o0, o1, 0, Math.min(o.sill, H), w.thickness, {}));
      push(wallBox(w, `${w.id}-t${i}`, o0, o1, top, H, w.thickness, {}));
      // Formfönster: väggen fylls ut runt formen inom fönstrets rektangel
      if (isShaped(o))
        shapeWallFills(o).forEach((poly, k) =>
          push(wallFace(w, `${w.id}-sf${i}-${k}`, clipBelow(poly.map(([ps, ph]): [number, number] => [o0 + ps, o.sill + ph]), H), w.thickness, {})),
        );
      // Fönster och ytterdörrar sitter långt ut i ytterväggen, med djup nisch på insidan
      const out = outOf?.(w);
      const off = out ? openingInset(w, o) : 0;
      boxes.push(...buildOpening(w, o, H).map((b): Box => (off && out ? { ...b, pos: [b.pos[0] + out.x * off * MM, b.pos[1], b.pos[2] + out.y * off * MM] } : b)));
      s = o1;
      i++;
    }
    push(wallBox(w, `${w.id}-s${i}`, s, L + (mB ? 0 : e), 0, H, w.thickness, {}));
  }
  // Innerväggar som är förskjutna i sidled (för att gå i liv med en yttervägg)
  const shifts = wallShifts(floor);
  if (shifts.size)
    for (const b of boxes) {
      const sh = b.wallId ? shifts.get(b.wallId) : undefined;
      const w = sh ? floor.walls.find((x) => x.id === b.wallId) : undefined;
      if (!sh || !w) continue;
      const n = leftNormal(wallDir(w));
      b.pos = [b.pos[0] + n.x * sh * MM, b.pos[1], b.pos[2] + n.y * sh * MM];
    }
  return boxes;
}

/**
 * Sneda hörn: noder där exakt två väggar möts i en vinkel som inte är rät (eller rak).
 * Ger för varje sådan vägg-ände två trianglar i planen – [vänster, höger] sett från a mot b – mellan
 * väggens rätvinkliga ände och den gerade hörnpunkten. Nyckel: "<väggid>:a" eller "<väggid>:b".
 */
function obliqueCorners(floor: Floor): Map<string, [Point[], Point[]]> {
  const out = new Map<string, [Point[], Point[]]>();
  const solid = floor.walls.filter((w) => w.kind !== 'racke' && w.kind !== 'oppen' && wallLength(w) >= 1);
  const at = new Map<string, { w: Wall; atA: boolean }[]>();
  for (const w of floor.walls) {
    if (wallLength(w) < 1) continue;
    for (const atA of [true, false]) {
      const k = pointKey(atA ? w.a : w.b);
      if (!at.has(k)) at.set(k, []);
      at.get(k)!.push({ w, atA });
    }
  }
  let polys: Map<string, Point[]> | null = null;
  for (const ends of at.values()) {
    if (ends.length !== 2 || !ends.every((e) => solid.includes(e.w))) continue;
    const [u1, u2] = ends.map((e) => wallDir(e.w));
    const c = Math.abs(u1.x * u2.y - u1.y * u2.x);
    const d = Math.abs(u1.x * u2.x + u1.y * u2.y);
    if (c < 0.02 || d < 0.02) continue; // rakt eller rätvinkligt: lådorna räcker
    polys ??= wallPolygons(floor);
    for (const { w, atA } of ends) {
      const poly = polys.get(w.id);
      if (!poly) continue;
      const N = atA ? w.a : w.b;
      const n = leftNormal(wallDir(w));
      const hv = wallHalves(floor, w);
      const Lb = add(N, mul(n, hv.left));
      const Rb = add(N, mul(n, -hv.right));
      // Polygonens hörn: [A_höger, B_höger, B, B_vänster, A_vänster, A]
      const leftC = atA ? poly[4] : poly[3];
      const rightC = atA ? poly[0] : poly[1];
      out.set(`${w.id}:${atA ? 'a' : 'b'}`, [
        [N, Lb, leftC],
        [N, rightC, Rb],
      ]);
    }
  }
  return out;
}

/** Öppen sida: stolpar och bärlina */
function buildPosts(w: Wall, cut?: number, extra = 0, gaps: [number, number][] = []): Box[] {
  const L = wallLength(w);
  const H = Math.min(w.height, cut ?? Infinity);
  const out: (Box | null)[] = [];
  for (const [i, s] of openSidePosts(L, gaps).entries())
    out.push(wallBox(w, `${w.id}-p${i}`, s - 58, s + 58, 0, Math.min(H, w.height - 225), 115, {}));
  if (H > w.height - 225) out.push(wallBox(w, `${w.id}-bl`, -60, L + 60, w.height - 225, H, 90, {}));
  // Under ett högre tak: panel från bärlinan upp till takfoten
  if (extra > 0) out.push(wallBox(w, `${w.id}-up`, -60, L + 60, w.height, Math.min(w.height + extra, cut ?? Infinity), w.thickness, {}));
  return out.filter((b): b is Box => !!b);
}

/** Räcke: stolpar och handledare i trä med glas emellan. Vid ett glapp slutar räcket med en stolpe på var sida. */
function buildRailing(w: Wall, cut?: number, gaps: [number, number][] = []): Box[] {
  const L = wallLength(w);
  const H = Math.min(w.height, cut ?? Infinity);
  const out: (Box | null)[] = [];
  const ex = (part: Box['part']): Partial<Box> => ({ part, kind: 'racke' });
  for (const [k, [a, b]] of solidSpans(L, gaps).entries()) {
    const len = b - a;
    const posts = Math.max(1, Math.ceil(len / 1200));
    for (let i = 0; i <= posts; i++) {
      const s = Math.min(b - 25, Math.max(a + 25, a + (len * i) / posts));
      out.push(wallBox(w, `${w.id}-${k}p${i}`, s - 25, s + 25, 0, H - 40, 50, ex('frame')));
    }
    out.push(wallBox(w, `${w.id}-${k}hr`, a === 0 ? -20 : a, b === L ? L + 20 : b, H - 40, H, 70, ex('frame')));
    out.push(wallBox(w, `${w.id}-${k}gl`, a + 25, b - 25, 80, H - 80, 12, ex('glass')));
  }
  return out.filter((b): b is Box => !!b);
}

/**
 * Dörrar som står öppna (i rundturen): bladet vrids 90° runt gångjärnet, skjutdörrar skjuts undan och portar tas bort.
 */
export function openDoors(boxes: Box[], floor: Floor, open: Set<string>): Box[] {
  const doors = new Map(floor.openings.filter((o) => open.has(o.id)).map((o) => [o.id, o]));
  if (!doors.size) return boxes;
  return boxes.flatMap((b) => {
    const o = b.openingId ? doors.get(b.openingId) : undefined;
    if (!o) return [b];
    if (o.kind === 'garageport') return b.part === 'door' ? [] : [b];
    const tag = b.key.slice(b.key.lastIndexOf(`${o.id}-`) + o.id.length + 1);
    const u = { x: Math.cos(b.rotY), y: -Math.sin(b.rotY) };
    const move = (d: number): Box[] => [{ ...b, pos: [b.pos[0] + u.x * d, b.pos[1], b.pos[2] + u.y * d] }];
    const W = o.width * MM;
    if (o.kind === 'skjutdorr') {
      const model = o.model ?? 'glas';
      const sign = o.hingeAtStart ? -1 : 1;
      if (model !== 'glas') return tag.startsWith('leaf') ? move((sign * b.size[0]) / 2) : [b];
      // Glaspartiet: den ena halvan skjuts in bakom den andra
      const mine = o.hingeAtStart ? /^(g|s[a-d])-25/ : /^(g|s[a-d])25/;
      return mine.test(tag) ? move(sign * (W / 2 - 0.1)) : [b];
    }
    if (!tag.startsWith('leaf')) return [b];
    // Gångjärnet i bladets ena ände: dubbeldörrens blad hänger i var sin sida
    const atStart = o.leaves === 2 ? !tag.startsWith('leaf2') : o.hingeAtStart;
    const e = ((atStart ? -1 : 1) * b.size[0]) / 2;
    const n = leftNormal(u);
    const r = (o.swing * b.size[0]) / 2;
    return [{ ...b, pos: [b.pos[0] + u.x * e + n.x * r, b.pos[1], b.pos[2] + u.y * e + n.y * r], rotY: b.rotY + Math.PI / 2 }];
  });
}

/** Trösklar: golvet slutar vid väggen, så i en öppen dörr skulle man annars se rakt ner i marken.
 * På en övervåning går tröskeln genom bjälklaget (down), så att man inte ser upp genom springan från rummet under. */
export function doorSills(floor: Floor, down = 15): Box[] {
  return floor.openings.flatMap((o) => {
    if (o.sill > 5 || o.kind === 'fonster') return [];
    const w0 = floor.walls.find((w) => w.id === o.wallId);
    if (!w0 || w0.kind === 'racke' || w0.kind === 'oppen') return [];
    const s = wallBox(shiftedWall(floor, w0), `${o.id}-troskel`, o.offset - o.width / 2, o.offset + o.width / 2, -down, 12, w0.thickness + 4, { openingId: o.id, part: 'frame' });
    return s ? [s] : [];
  });
}

/** Karmens djup (mm) */
export const frameDepth = (w: Wall, o: Opening) => (o.kind === 'dorr' ? 40 : Math.min(o.kind === 'skjutdorr' ? 140 : 120, w.thickness));

/** Hur långt utanför väggens mittlinje ett fönster eller en ytterdörr sitter (mm): karmen 45 mm innanför fasaden */
export function openingInset(w: Wall, o: Opening): number {
  if (w.kind !== 'yttervagg' && w.kind !== 'kallvagg') return 0;
  if (o.kind !== 'fonster' && o.kind !== 'dorr' && !(o.kind === 'skjutdorr' && (o.model ?? 'glas') === 'glas')) return 0;
  return Math.max(0, w.thickness / 2 - frameDepth(w, o) / 2 - 45);
}

function buildOpening(w: Wall, o: Opening, maxH: number): Box[] {
  const o0 = o.offset - o.width / 2;
  const o1 = o.offset + o.width / 2;
  const top = Math.min(o.sill + o.height, maxH);
  const bottom = Math.min(o.sill, maxH);
  // Fönster som fortsätter upp på våningen ovanför: ingen karm upptill här (tvärposten sitter vid nästa golv)
  const continues = o.sill + o.height > w.height + 1;
  // Fortsättningen på våningen ovanför: ingen karm nedtill, glaset går ner till golvet – ett obrutet fönster.
  // Tunt glas i höga fönster så att skarven mellan våningarnas glasbitar inte syns som en linje.
  const pass = isWindowPass(o);
  const out: (Box | null)[] = [];
  const ex = { openingId: o.id };
  if (o.kind === 'skjutdorr') {
    const model = o.model ?? 'glas';
    const dirSign = o.hingeAtStart ? -1 : 1; // åt vilket håll dörren öppnas
    const nrm = { x: -wallDir(w).y, y: wallDir(w).x };
    const shift = (b: Box | null, off: number) => {
      if (b) {
        b.pos = [b.pos[0] + nrm.x * off * MM, b.pos[1], b.pos[2] + nrm.y * off * MM];
        out.push(b);
      }
    };
    if (model === 'glas') {
      const f = 70;
      const d = Math.min(140, w.thickness);
      out.push(wallBox(w, `${o.id}-fl`, o0, o0 + f, 0, top, d, { ...ex, part: 'frame' }));
      out.push(wallBox(w, `${o.id}-fr`, o1 - f, o1, 0, top, d, { ...ex, part: 'frame' }));
      out.push(wallBox(w, `${o.id}-ft`, o0, o1, top - f, top, d, { ...ex, part: 'frame' }));
      out.push(wallBox(w, `${o.id}-fb`, o0, o1, 0, 40, d, { ...ex, part: 'frame' }));
      // Två glaspartier i var sitt spår, lite överlappande på mitten
      const mid = (o0 + o1) / 2;
      for (const [s0, s1, off] of [
        [o0 + f, mid + 30, 25],
        [mid - 30, o1 - f, -25],
      ] as const) {
        shift(wallBox(w, `${o.id}-g${off}`, s0 + 40, s1 - 40, 80, top - f - 40, 12, { ...ex, part: 'glass' }), off);
        shift(wallBox(w, `${o.id}-sa${off}`, s0, s0 + 50, 40, top - f, 50, { ...ex, part: 'frame' }), off);
        shift(wallBox(w, `${o.id}-sb${off}`, s1 - 50, s1, 40, top - f, 50, { ...ex, part: 'frame' }), off);
        shift(wallBox(w, `${o.id}-sc${off}`, s0, s1, 40, 80, 50, { ...ex, part: 'frame' }), off);
        shift(wallBox(w, `${o.id}-sd${off}`, s0, s1, top - f - 40, top - f, 50, { ...ex, part: 'frame' }), off);
      }
    } else if (model === 'vagghangd') {
      // Dörrbladet hänger utanpå väggen, halvöppet åt öppningshållet, med en skena ovanför
      const face = o.swing * (w.thickness / 2 + 25);
      const L = o1 - o0 + 100;
      const s0 = o0 - 50 + (dirSign * L) / 2;
      shift(wallBox(w, `${o.id}-leaf`, s0, s0 + L, 10, top + 40, 40, { ...ex, part: 'door' }), face);
      shift(wallBox(w, `${o.id}-rail`, o0 - 60 + Math.min(0, dirSign * L), o1 + 60 + Math.max(0, dirSign * L), top + 60, top + 100, 30, { ...ex, part: 'frame' }), o.swing * (w.thickness / 2 + 15));
    } else {
      // Pocket: dörrbladet halvvägs inskjutet i väggen
      const L = o1 - o0;
      const s0 = o0 + (dirSign * L) / 2;
      out.push(wallBox(w, `${o.id}-leaf`, s0, s0 + L, 10, top - 10, 40, { ...ex, part: 'door' }));
    }
  } else if (o.kind === 'dorr' && o.leaves === 2) {
    const mid = (o0 + o1) / 2;
    out.push(wallBox(w, `${o.id}-leaf`, o0 + 10, mid - 3, 0, top - 10, 40, { ...ex, part: 'door' }));
    out.push(wallBox(w, `${o.id}-leaf2`, mid + 3, o1 - 10, 0, top - 10, 40, { ...ex, part: 'door' }));
  } else if (o.kind === 'dorr') {
    out.push(wallBox(w, `${o.id}-leaf`, o0 + 10, o1 - 10, 0, top - 10, 40, { ...ex, part: 'door' }));
  } else if (o.kind === 'garageport') {
    // Takskjutport: sektioner med smala springor emellan
    const n = Math.max(3, Math.round(top / 530));
    for (let i = 0; i < n; i++) {
      const z0 = (top * i) / n + (i ? 8 : 0);
      const z1 = (top * (i + 1)) / n;
      out.push(wallBox(w, `${o.id}-sec${i}`, o0 + 10, o1 - 10, z0, z1, 45, { ...ex, part: 'door' }));
    }
    // Tunnare skiva bakom: springorna blir spår – dagsljuset lyser inte igenom porten
    out.push(wallBox(w, `${o.id}-back`, o0, o1, 0, top, 25, { ...ex, part: 'door' }));
  } else if (o.kind === 'oppning') {
    // Bara ett hål
  } else if (isShaped(o)) {
    // Formfönster (runt, halvcirkel, trekant): karm längs konturen och glas innanför
    const f = 60;
    const d = Math.min(120, w.thickness);
    const outline = shapeOutline(o).map(([ps, ph]): [number, number] => [o0 + ps, o.sill + ph]);
    const inner = insetConvex(outline, f);
    out.push(wallFace(w, `${o.id}-glass`, clipBelow(inner, maxH), 12, { ...ex, part: 'glass' }));
    outline.forEach((p, i) => {
      const j = (i + 1) % outline.length;
      out.push(wallFace(w, `${o.id}-fr${i}`, clipBelow([p, outline[j], inner[j], inner[i]], maxH), d, { ...ex, part: 'frame' }));
    });
  } else {
    const f = 60; // karm
    const d = Math.min(120, w.thickness);
    out.push(wallBox(w, `${o.id}-glass`, o0 + f, o1 - f, bottom + (pass ? 0 : f), top - (continues ? 0 : f), continues || pass ? 2 : 12, { ...ex, part: 'glass' }));
    out.push(wallBox(w, `${o.id}-fl`, o0, o0 + f, bottom, top, d, { ...ex, part: 'frame' }));
    out.push(wallBox(w, `${o.id}-fr`, o1 - f, o1, bottom, top, d, { ...ex, part: 'frame' }));
    if (!pass) out.push(wallBox(w, `${o.id}-fb`, o0, o1, bottom, bottom + f, d, { ...ex, part: 'frame' }));
    if (!continues) out.push(wallBox(w, `${o.id}-ft`, o0, o1, top - f, top, d, { ...ex, part: 'frame' }));
    // Mittposter mellan bågarna och spröjs (smala ribbor på glaset)
    const lay = windowLayout(o, f);
    lay.posts.forEach((s, i) => out.push(wallBox(w, `${o.id}-fm${i}`, o0 + s - f / 3, o0 + s + f / 3, bottom, top, d * 0.6, { ...ex, part: 'frame' })));
    const gz0 = bottom + (pass ? 0 : f);
    const gz1 = top - (continues ? 0 : f);
    lay.vbars.forEach((s, i) => out.push(wallBox(w, `${o.id}-sv${i}`, o0 + s - 12, o0 + s + 12, gz0, gz1, 36, { ...ex, part: 'frame' })));
    lay.hbars.forEach((z, i) => {
      if (z - 12 > gz0 && z + 12 < gz1) out.push(wallBox(w, `${o.id}-sh${i}`, o0 + f, o1 - f, z - 12, z + 12, 36, { ...ex, part: 'frame' }));
    });
  }
  return out.filter((b): b is Box => !!b);
}

export interface RoofSpec {
  /** Centrum av husets yttermått, meter */
  center: [number, number];
  /** Längs nocken (m) inkl. utsprång */
  length: number;
  /** Husets bredd vinkelrätt mot nocken (m), yttermått */
  width: number;
  /** Takfotens höjd = väggarnas överkant (m) */
  eaveHeight: number;
  /** Nockens höjd över väggens överkant (m) */
  rise: number;
  pitch: number;
  overhang: number;
  /** Nocken går längs planens y-axel (annars x) */
  alongY: boolean;
}

/** Enkelt sadeltak över ytterväggarnas omskrivande rektangel */
export function buildRoof(floor: Floor, baseMm = 0, pitchDeg = 27, overhangMm = 500): RoofSpec | null {
  const outer = floor.walls.filter((w) => w.kind === 'yttervagg');
  if (outer.length < 3) return null;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const w of outer)
    for (const p of [w.a, w.b]) {
      minX = Math.min(minX, p.x - w.thickness / 2);
      maxX = Math.max(maxX, p.x + w.thickness / 2);
      minY = Math.min(minY, p.y - w.thickness / 2);
      maxY = Math.max(maxY, p.y + w.thickness / 2);
    }
  const dx = maxX - minX;
  const dy = maxY - minY;
  if (dx < 1000 || dy < 1000) return null;
  const alongY = dy > dx;
  const width = (alongY ? dx : dy) * MM;
  const pitch = (pitchDeg * Math.PI) / 180;
  return {
    center: [((minX + maxX) / 2) * MM, ((minY + maxY) / 2) * MM],
    length: (alongY ? dy : dx) * MM,
    width,
    eaveHeight: (baseMm + Math.max(...outer.map((w) => w.height))) * MM,
    rise: (width / 2) * Math.tan(pitch),
    pitch,
    overhang: overhangMm * MM,
    alongY,
  };
}

/** Remsa längs kanten a→b, t mm in mot punkten inside */
function strip(a: Point, b: Point, t: number, inside: Point, center = false): Point[] {
  const L = dist(a, b) || 1;
  let n = { x: -(b.y - a.y) / L, y: (b.x - a.x) / L };
  const m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  if ((inside.x - m.x) * n.x + (inside.y - m.y) * n.y < 0) n = mul(n, -1);
  if (center) {
    const h = mul(n, t / 2);
    return [add(a, mul(h, -1)), add(b, mul(h, -1)), add(b, h), add(a, h)];
  }
  return [a, b, add(b, mul(n, t)), add(a, mul(n, t))];
}

const centroid = (pts: Point[]) => ({ x: pts.reduce((s, p) => s + p.x, 0) / pts.length, y: pts.reduce((s, p) => s + p.y, 0) / pts.length });

/**
 * Trappa i 3D. Massiv: ett block per plansteg, vilplan och svängt steg ner till golvet.
 * Öppen (vangstycken eller mittbalk): tunna plansteg, ev. sättsteg, och vangstycken/mittbalk under stegen,
 * med stolpar under svängen – öppet under trappan.
 */
export function buildStair(st: Stair, f2f: number, walls: Wall[] = []): Box[] {
  return [...buildStair0(st, f2f), ...stairRailing(st, f2f, walls)];
}

function buildStair0(st: Stair, f2f: number): Box[] {
  const g = stairGeometry(st, f2f);
  const b = stairBuild(st);
  if (isSpiral(st)) {
    // Spiraltrappa: mittstolpe hela vägen upp, tunna kilformade plansteg och en räckesspjäla vid varje stegs ytterkant
    const out: Box[] = [];
    const add3 = (key: string, pts: Point[], h0: number, h1: number) =>
      out.push({ key: `${st.id}-${key}`, pos: [0, 0, 0], size: [1, 1, 1], rotY: 0, stairId: st.id, part: 'stair', prism: { pts, h0, h1 } });
    const r = SPIRAL.pole / 2;
    add3('pole', Array.from({ length: 16 }, (_, k) => add(st.center, { x: r * Math.cos((k * Math.PI) / 8), y: r * Math.sin((k * Math.PI) / 8) })), 0, f2f + 900);
    g.steps.forEach((s, i) => {
      const top = s.n * g.rise;
      add3(`t${i}`, s.poly, top - OPEN_STAIR.tread, top);
      const arc = s.sides;
      const p = arc[Math.floor(arc.length / 2)][0];
      const d = dist(p, st.center) || 1;
      const c = add(st.center, mul({ x: p.x - st.center.x, y: p.y - st.center.y }, (d - 40) / d));
      const h = 12;
      add3(`b${i}`, [{ x: c.x - h, y: c.y - h }, { x: c.x + h, y: c.y - h }, { x: c.x + h, y: c.y + h }, { x: c.x - h, y: c.y + h }], top, top + 900);
    });
    return out;
  }
  if (b !== 'massiv') {
    const O = { ...OPEN_STAIR, tread: treadT(st) };
    const mat = st.beamMat ?? 'limtra';
    const out: Box[] = [];
    const add3 = (key: string, pts: Point[], h0: number, h1: number) => {
      if (h1 - h0 < 1) return;
      out.push({ key: `${st.id}-${key}`, pos: [0, 0, 0], size: [1, 1, 1], rotY: 0, stairId: st.id, part: 'stair', prism: { pts, h0, h1 } });
    };
    g.steps.forEach((s, i) => {
      const top = s.n * g.rise;
      const c = centroid(s.poly);
      // Planstegets undersida; vilplanet är tjockare (en ram under skivan)
      const under = top - (s.kind === 'vilplan' ? O.tread + 120 : O.tread);
      add3(`t${i}`, s.poly, top - O.tread, top);
      if (s.kind === 'vilplan') add3(`l${i}`, s.poly, under, top - O.tread);
      if (st.risers && b !== 'svavande' && s.front) add3(`r${i}`, strip(s.front[0], s.front[1], O.riser, c), top - g.rise, top - O.tread);
      if (b === 'vang')
        s.sides.forEach(([p, q], k) => add3(`v${i}-${k}`, strip(p, q, O.vangT[mat], c), Math.max(0, top - O.tread - O.vangD), top - O.tread));
      if (b === 'mittbalk' && s.mid) add3(`m${i}`, strip(s.mid[0], s.mid[1], O.beamW[mat], c, true), Math.max(0, top - O.tread - O.beamD), top - O.tread);
    });
    // Stolpar under svängen (vilplan eller svängda steg) – inte för en svävande trappa
    if (b === 'svavande') return out;
    const mid = centroid(g.outline);
    for (const [k, p] of g.posts.entries()) {
      const d = dist(p, mid) || 1;
      const c = add(p, mul({ x: mid.x - p.x, y: mid.y - p.y }, (O.post * 0.75) / d));
      const top = Math.max(...g.steps.filter((s) => s.kind !== 'steg' && s.poly.some((q) => dist(q, p) < 1)).map((s) => s.n * g.rise), 0);
      const h = O.post / 2;
      if (top > 0) add3(`p${k}`, [{ x: c.x - h, y: c.y - h }, { x: c.x + h, y: c.y - h }, { x: c.x + h, y: c.y + h }, { x: c.x - h, y: c.y + h }], 0, top - O.tread - 120);
    }
    return out;
  }
  return g.steps.map((s, i) => ({
    key: `${st.id}-${i}`,
    pos: [0, 0, 0],
    size: [1, 1, 1],
    rotY: 0,
    stairId: st.id,
    part: 'stair',
    prism: { pts: s.poly, h0: 0, h1: s.n * g.rise },
  }));
}

/** Husets mittpunkt och storlek, för kameran */
/** Räckeshöjd över stegets framkant (BBR: 0,9 m i trappor i bostäder) */
const RAIL_H = 900;

const dot2 = (a: Point, b: Point) => a.x * b.x + a.y * b.y;

/** En lutande list i ett lodrätt plan från p till q: underkant ha → hb, höjd t, bredd d (mm) */
function slopedBar(key: string, stairId: string, p: Point, q: Point, ha: number, hb: number, t: number, d: number, part: Box['part'] = 'stair', top?: [number, number]): Box | null {
  const L = dist(p, q);
  if (L < 5) return null;
  const u = mul({ x: q.x - p.x, y: q.y - p.y }, 1 / L);
  const [ta, tb] = top ?? [ha + t, hb + t];
  return {
    key,
    pos: toWorld(p, 0),
    size: [0, 0, d * MM],
    rotY: -Math.atan2(u.y, u.x),
    stairId,
    part,
    face: [[0, ha], [L, hb], [L, tb], [0, ta]],
  };
}

/**
 * Ledstång och räcke: följer trappans långsidor (där vangstyckena sitter). Ligger sidan mot en vägg
 * blir det en ledstång på konsoler en bit ut från väggen, annars ett räcke med spjälor (högst 10 cm
 * mellan) eller glas, med en handledare överst. Höjden följer lutningen, 0,9 m över stegens framkant.
 */
function stairRailing(st: Stair, f2f: number, walls: Wall[]): Box[] {
  const kind = st.railing ?? 'spjalor';
  if (kind === 'inget') return [];
  const g = stairGeometry(st, f2f);
  const out: Box[] = [];
  const push = (b: Box | null) => {
    if (b) out.push(b);
  };
  const sq = (c: Point, h: number): Point[] => [{ x: c.x - h, y: c.y - h }, { x: c.x + h, y: c.y - h }, { x: c.x + h, y: c.y + h }, { x: c.x - h, y: c.y + h }];
  const pillar = (key: string, c: Point, half: number, h0: number, h1: number) => {
    if (h1 - h0 > 1) out.push({ key: st.id + '-' + key, pos: [0, 0, 0], size: [1, 1, 1], rotY: 0, stairId: st.id, part: 'stair', prism: { pts: sq(c, half), h0, h1 } });
  };

  if (isSpiral(st)) {
    // Handledare som binder ihop räckesspjälornas toppar längs ytterkanten
    const tops = g.steps.map((s) => {
      const p = s.sides[Math.floor(s.sides.length / 2)][0];
      const d = dist(p, st.center) || 1;
      return { c: add(st.center, mul({ x: p.x - st.center.x, y: p.y - st.center.y }, (d - 40) / d)), h: s.n * g.rise + RAIL_H };
    });
    for (let i = 0; i + 1 < tops.length; i++) push(slopedBar(st.id + '-hr' + i, st.id, tops[i].c, tops[i + 1].c, tops[i].h - 45, tops[i + 1].h - 45, 45, 45));
    return out;
  }

  const nearWall = (a: Point, b: Point) => {
    const m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    return walls.some((w) => w.kind !== 'racke' && w.kind !== 'oppen' && projectOnSegment(m, w.a, w.b).dist <= w.thickness / 2 + 120);
  };
  // Höjd på räcket vid punkten p på steg s: följer lutningen från framkanten till nästa stegs framkant
  const railAt = (s: (typeof g.steps)[number], p: Point) => {
    const top = s.n * g.rise;
    if (!s.front || s.kind !== 'steg') return top + RAIL_H;
    const [f0, f1] = s.front;
    const fl = dist(f0, f1) || 1;
    let n = { x: -(f1.y - f0.y) / fl, y: (f1.x - f0.x) / fl };
    const c = centroid(s.poly);
    if (dot2(n, { x: c.x - f0.x, y: c.y - f0.y }) < 0) n = { x: -n.x, y: -n.y };
    const depth = Math.max(...s.poly.map((q) => dot2(n, { x: q.x - f0.x, y: q.y - f0.y }))) || 1;
    const t = Math.max(0, Math.min(1, dot2(n, { x: p.x - f0.x, y: p.y - f0.y }) / depth));
    return top + RAIL_H + g.rise * t;
  };
  let lowest: { p: Point; h: number } | null = null;
  g.steps.forEach((s, i) => {
    const top = s.n * g.rise;
    const c = centroid(s.poly);
    s.sides.forEach(([p0, q0], k) => {
      // Flytta in linjen lite mot trappans mitt (räcket står på vangstycket, ledstången en bit från väggen)
      const wall = nearWall(p0, q0);
      const L = dist(p0, q0) || 1;
      let n = { x: -(q0.y - p0.y) / L, y: (q0.x - p0.x) / L };
      if (dot2(n, { x: c.x - p0.x, y: c.y - p0.y }) < 0) n = { x: -n.x, y: -n.y };
      const inset = wall ? 70 : 30;
      const p = add(p0, mul(n, inset)), q = add(q0, mul(n, inset));
      const hp = railAt(s, p), hq = railAt(s, q);
      const key = st.id + '-rl' + i + '-' + k;
      if (wall) {
        // Ledstång (45 mm) och en konsol in i väggen på vart tredje steg
        push(slopedBar(key + '-h', st.id, p, q, hp - 45, hq - 45, 45, 45));
        if (i % 3 === 1) {
          const m = add(mul(add(p, q), 0.5), mul(n, -40));
          pillar(key + '-k', m, 8, (hp + hq) / 2 - 110, (hp + hq) / 2 - 40);
        }
        return;
      }
      // Handledare överst
      push(slopedBar(key + '-h', st.id, p, q, hp - 50, hq - 50, 50, 60));
      if (kind === 'glas') {
        // Glasskiva mellan steget och handledaren
        push(slopedBar(key + '-g', st.id, p, q, top + 60, top + 60, 0, 12, 'glass', [hp - 60, hq - 60]));
      } else {
        // Spjälor, högst 10 cm mellan (barnsäkert)
        const cnt = Math.max(1, Math.ceil(L / 120));
        for (let j = 0; j < cnt; j++) {
          const f = (j + 0.5) / cnt;
          const at = add(p, mul({ x: q.x - p.x, y: q.y - p.y }, f));
          pillar(key + '-s' + j, at, 11, top, hp + (hq - hp) * f - 50);
        }
      }
      // Stolpar vid vilplanets och de svängda stegens hörn
      if (s.kind !== 'steg') {
        pillar(key + '-p0', p, 35, top - 160, hp + 40);
        pillar(key + '-p1', q, 35, top - 160, hq + 40);
      }
      if (!lowest || hp < lowest.h) lowest = { p, h: hp };
    });
  });
  // Startstolpe vid nedersta steget på den öppna sidan
  const lo = lowest as { p: Point; h: number } | null;
  if (lo) pillar('start', lo.p, 40, 0, lo.h + 40);
  return out;
}

export function bounds(floors: Floor[]) {
  const pts = floors.flatMap((f) => f.walls.flatMap((w) => [w.a, w.b]));
  if (!pts.length) return { center: [0, 0] as [number, number], size: 10 };
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  return {
    center: [((minX + maxX) / 2) * MM, ((minY + maxY) / 2) * MM] as [number, number],
    size: Math.max(6, dist({ x: minX, y: minY }, { x: maxX, y: maxY }) * MM),
  };
}
