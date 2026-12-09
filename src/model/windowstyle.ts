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
