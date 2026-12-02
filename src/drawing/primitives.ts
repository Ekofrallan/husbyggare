// Ritningselement i modellkoordinater (mm, y nedåt). Linjebredder och texthöjder anges i
// pappersmillimeter så att de blir rätt oavsett skala.
import type { Point } from '../model/types';

export type Layer = 'VAGG_YTTER' | 'VAGG_INNER' | 'OPPNING' | 'TEXT' | 'MATT' | 'FASAD' | 'TAK' | 'MARK' | 'MOBLER';

export type Prim =
  | {
      t: 'poly';
      pts: Point[];
      closed: boolean;
      fill?: string;
      stroke?: string;
      width?: number;
      layer: Layer;
      join?: 'miter' | 'round';
      dash?: boolean;
      /** false = bara för utskrift, tas inte med i DXF */
      cad?: false;
    }
  | { t: 'line'; a: Point; b: Point; width: number; color?: string; dash?: boolean; layer: Layer }
  /** Kortaste bågen från `from` till `to` runt `c` */
  | { t: 'arc'; c: Point; r: number; from: Point; to: Point; width: number; dash?: boolean; layer: Layer }
  | {
      t: 'text';
      p: Point;
      text: string;
      size: number;
      anchor?: 'start' | 'middle' | 'end';
      rotate?: number;
      bold?: boolean;
      color?: string;
      layer: Layer;
    };

export interface Drawing {
  prims: Prim[];
  /** Ytterkant inkl. mått och texter, modell-mm */
  bbox: { minX: number; minY: number; maxX: number; maxY: number };
}

export function bboxOf(prims: Prim[], scale: number): Drawing['bbox'] {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const addP = (p: Point, pad = 0) => {
    minX = Math.min(minX, p.x - pad);
    minY = Math.min(minY, p.y - pad);
    maxX = Math.max(maxX, p.x + pad);
    maxY = Math.max(maxY, p.y + pad);
  };
  for (const p of prims) {
    if (p.t === 'poly') p.pts.forEach((q) => addP(q));
    else if (p.t === 'line') {
      addP(p.a);
      addP(p.b);
    } else if (p.t === 'arc') addP(p.c, p.r);
    else addP(p.p, p.size * scale * Math.max(1, p.text.length * 0.3));
  }
  if (!Number.isFinite(minX)) return { minX: 0, minY: 0, maxX: 1000, maxY: 1000 };
  return { minX, minY, maxX, maxY };
}

/** Linjebredder (pappers-mm) */
export const LW = { wall: 0.5, medium: 0.35, thin: 0.18, hair: 0.13 };
