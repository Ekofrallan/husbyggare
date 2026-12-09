// Fönstrets utseende: hur många bågar det är delat i (hel, delad, tre bågar) och spröjs (småspröjs som
// delar varje båge i rutor). Används av 3D-vyn och fasadritningarna.
import type { Opening } from './types';

/** Spröjs per båge: kolumner × rader rutor */
export type WindowBars = '1x2' | '1x3' | '2x2' | '2x3' | '3x3';

export const SASH_LABEL: Record<1 | 2 | 3, string> = {
  1: 'Hel – en enda ruta, ingen mittpost',
  2: 'Delad – två bågar med mittpost',
  3: 'Tre bågar',
};

export const BARS_LABEL: Record<'' | WindowBars, string> = {
  '': 'Inga spröjs',
  '1x2': 'En tvärspröjs (2 rutor per båge)',
  '1x3': 'Två tvärspröjs (3 rutor per båge)',
  '2x2': 'Korsspröjs (4 rutor per båge)',
  '2x3': '6 rutor per båge',
  '3x3': '9 rutor per båge',
};

/** Antal bågar sida vid sida. Utan eget val: smala fönster är hela, bredare delade på mitten. */
export const windowSashes = (o: Opening): number => o.sashes ?? (o.width < 800 ? 1 : 2);

/** Rutor per båge [kolumner, rader] (1×1 = inga spröjs) */
export function barGrid(o: Opening): [number, number] {
  if (!o.bars) return [1, 1];
  const [c, r] = o.bars.split('x').map(Number);
  return [c || 1, r || 1];
}

export interface WindowLayout {
  /** Mittposter mellan bågarna (mm från fönstrets vänstra kant) */
  posts: number[];
  /** Stående spröjs (mm från fönstrets vänstra kant) */
  vbars: number[];
  /** Liggande spröjs (mm från golvet på våningen där öppningen sitter) */
  hbars: number[];
}

/**
 * Var mittposter och spröjs sitter. `frame` är karmens bredd. Ett fönster som går över två våningar
 * räknas som ett enda fönster: rutorna delas över hela höjden (fortsättningen har fullSill/fullHeight).
 */
export function windowLayout(o: Opening, frame: number): WindowLayout {
  const n = windowSashes(o);
  const [cols, rows] = barGrid(o);
  const inner = o.width - 2 * frame;
  const sw = inner / n;
  const posts: number[] = [];
  const vbars: number[] = [];
  for (let i = 0; i < n; i++) {
    const s0 = frame + i * sw;
    if (i > 0) posts.push(s0);
    for (let c = 1; c < cols; c++) vbars.push(s0 + (sw * c) / cols);
  }
  const bottom = o.fullSill ?? o.sill;
  const height = o.fullHeight ?? o.height;
  const hbars: number[] = [];
  for (let r = 1; r < rows; r++) hbars.push(bottom + frame + ((height - 2 * frame) * r) / rows);
  return { posts, vbars, hbars };
}

// ---------------------------------------------------------------------------------------------
// Fönsterformer: runt (eller ovalt), halvcirkel och trekant. Formen ryms i fönstrets rektangel
// (bredd × höjd, från bröstningen). Väggen runt formen fylls ut, och stommen har ett vanligt
// rektangulärt hål som fönstret monteras i.

export type WindowShape = 'rund' | 'halvcirkel' | 'triangel';

export const SHAPE_LABEL: Record<'' | WindowShape, string> = {
  '': 'Rektangulärt',
  rund: 'Runt (eller ovalt)',
  halvcirkel: 'Halvcirkel (t.ex. ovanför en dörr)',
  triangel: 'Trekantigt (t.ex. uppe i en gavel)',
};

export const isShaped = (o: Opening) => o.kind === 'fonster' && !!o.shape;

type P2 = [number, number];

/** Vänstra halvan av konturen nedifrån och upp: [s från vänster kant, h från underkant] (mm) */
function shapeProfile(shape: WindowShape, w: number, h: number, n = 16): P2[] {
  const a = w / 2;
  if (shape === 'triangel') return [[0, 0], [a, h]];
  const out: P2[] = [];
  if (shape === 'rund') {
    for (let i = 0; i <= n; i++) {
      const t = -Math.PI / 2 + (Math.PI * i) / n;
      out.push([a - a * Math.cos(t), h / 2 + (h / 2) * Math.sin(t)]);
    }
  } else {
    for (let i = 0; i <= n; i++) {
      const t = ((Math.PI / 2) * i) / n;
      out.push([a - a * Math.cos(t), h * Math.sin(t)]);
    }
  }
  return out;
}

const same = (p: P2, q: P2) => Math.abs(p[0] - q[0]) < 0.5 && Math.abs(p[1] - q[1]) < 0.5;

/** Hela konturen som polygon (mm, relativt fönstrets nedre vänstra hörn) */
export function shapeOutline(o: Opening): P2[] {
  const prof = shapeProfile(o.shape ?? 'rund', o.width, o.height);
  const right = prof
    .slice()
    .reverse()
    .map(([s, h]): P2 => [o.width - s, h]);
  const out: P2[] = [];
  for (const p of [...prof, ...right]) if (!out.length || !same(out[out.length - 1], p)) out.push(p);
  if (out.length > 1 && same(out[0], out[out.length - 1])) out.pop();
  return out;
}

/** Väggbitarna inom fönstrets rektangel som ligger utanför formen (mm, relativt nedre vänstra hörnet) */
export function shapeWallFills(o: Opening): P2[][] {
  const prof = shapeProfile(o.shape ?? 'rund', o.width, o.height);
  let k = 0;
  prof.forEach((p, i) => {
    if (p[0] < prof[k][0]) k = i;
  });
  const left: P2[][] = [
    [[0, 0], ...prof.slice(0, k + 1)],
    [...prof.slice(k), [0, o.height]],
  ];
  const out: P2[][] = [];
  for (const poly of left) {
    if (Math.abs(polyArea(poly)) < 1) continue;
    out.push(poly);
    out.push(poly.map(([s, h]): P2 => [o.width - s, h]).reverse());
  }
  return out;
}

export function polyArea(pts: P2[]) {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x0, y0] = pts[i];
    const [x1, y1] = pts[(i + 1) % pts.length];
    a += x0 * y1 - x1 * y0;
  }
  return a / 2;
}

/** Fönstrets glasyta (m²) – formen, inte hela rektangeln */
export const windowArea = (o: Opening) => (isShaped(o) ? Math.abs(polyArea(shapeOutline(o))) : o.width * o.height) / 1e6;

/** En konvex polygon krympt d mm inåt (samma antal hörn, i samma ordning) */
export function insetConvex(pts: P2[], d: number): P2[] {
  const n = pts.length;
  const sgn = polyArea(pts) > 0 ? 1 : -1;
  const lines = pts.map((p, i) => {
    const q = pts[(i + 1) % n];
    const dx = q[0] - p[0];
    const dy = q[1] - p[1];
    const L = Math.hypot(dx, dy) || 1;
    const nx = (-dy / L) * sgn;
    const ny = (dx / L) * sgn;
    return { p: [p[0] + nx * d, p[1] + ny * d] as P2, dir: [dx / L, dy / L] as P2, nrm: [nx, ny] as P2 };
  });
  return pts.map((p, i) => {
    const A = lines[(i - 1 + n) % n];
    const B = lines[i];
    const den = A.dir[0] * B.dir[1] - A.dir[1] * B.dir[0];
    if (Math.abs(den) < 1e-6) return [p[0] + B.nrm[0] * d, p[1] + B.nrm[1] * d];
    const t = ((B.p[0] - A.p[0]) * B.dir[1] - (B.p[1] - A.p[1]) * B.dir[0]) / den;
    return [A.p[0] + A.dir[0] * t, A.p[1] + A.dir[1] * t];
  });
}

/** Klipp bort det som ligger ovanför höjden H (för väggar som visas nedskurna) */
export function clipBelow(pts: P2[], H: number): P2[] {
  const out: P2[] = [];
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const q = pts[(i + 1) % pts.length];
    const pin = p[1] <= H;
    const qin = q[1] <= H;
    if (pin) out.push(p);
    if (pin !== qin) {
      const t = (H - p[1]) / (q[1] - p[1]);
      out.push([p[0] + (q[0] - p[0]) * t, H]);
    }
  }
  return out;
}

/** Formens höjdled vid x mm från fönstrets vänstra kant: [nedre, övre] från underkanten, eller null utanför */
export function shapeSpan(o: Opening, x: number): [number, number] | null {
  if (!isShaped(o)) return x >= 0 && x <= o.width ? [0, o.height] : null;
  const pts = shapeOutline(o);
  let lo = Infinity;
  let hi = -Infinity;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const q = pts[(i + 1) % pts.length];
    if ((p[0] - x) * (q[0] - x) > 0 || p[0] === q[0]) continue;
    const h = p[1] + ((q[1] - p[1]) * (x - p[0])) / (q[0] - p[0]);
    lo = Math.min(lo, h);
    hi = Math.max(hi, h);
  }
  return hi > lo ? [lo, hi] : null;
}
