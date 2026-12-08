// Svävande trappa: varje plansteg sitter fast i väggen bredvid och har inget stöd på andra sidan.
// Här räknas fram vilken vägg varje steg sitter i, och vad appen ska varna för.
import { dist, dot, sub } from './geometry';
import { floorToFloor, stairGeometry, type StairGeom } from './levels';
import { wallDir, wallLength } from './ops';
import type { Floor, Point, Stair, Wall } from './types';
import { isConcrete } from './types';

export type FloatFix = 'regel' | 'stal' | 'massiv';

export const FLOAT_FIX_LABEL: Record<FloatFix, string> = {
  regel: 'Förstärkt regelvägg (extra reglar och kortlingar vid varje steg)',
  stal: 'Stålprofil i väggen längs trappan',
  massiv: 'Massiv vägg (KL-trä eller betong)',
};

/** Förstärkningen som är vald (betongväggar räknas alltid som massiva) */
export const floatFix = (s: Stair): FloatFix => s.wallFix ?? 'regel';

export interface FloatHold {
  /** Stegets nummer i trappgeometrin */
  step: number;
  /** Stegets kant mot väggen */
  edge: [Point, Point];
  wall: Wall;
}

export interface FloatInfo {
  g: StairGeom;
  holds: FloatHold[];
  /** Väggar som trappan sitter i */
  walls: Wall[];
  /** Steg (index) som inte sitter i någon vägg */
  loose: number[];
  /** Den fria kanten (där räcket ska sitta), längd i mm */
  freeLen: number;
  warnings: string[];
}

/** Ligger kanten p–q längs väggens ena sida (inom tolerans)? */
function edgeOnWall(p: Point, q: Point, w: Wall): boolean {
  const L = wallLength(w);
  if (L < 1 || dist(p, q) < 1) return false;
  const u = wallDir(w);
  const n = { x: -u.y, y: u.x };
  const tol = 40;
  const ok = (x: Point) => {
    const d = sub(x, w.a);
    const along = dot(d, u);
    const off = Math.abs(dot(d, n));
    return along > -tol && along < L + tol && Math.abs(off - w.thickness / 2) < tol;
  };
  return ok(p) && ok(q);
}

/** Bär-/väggkoll för en svävande trappa */
export function floatInfo(floor: Floor, s: Stair): FloatInfo {
  const g = stairGeometry(s, floorToFloor(floor));
  const walls = floor.walls.filter((w) => w.kind !== 'racke' && w.kind !== 'oppen');
  const holds: FloatHold[] = [];
  const loose: number[] = [];
  let freeLen = 0;
  g.steps.forEach((st, i) => {
    let any = false;
    for (const e of st.sides) {
      const w = walls.find((x) => edgeOnWall(e[0], e[1], x));
      if (w) {
        holds.push({ step: i, edge: e, wall: w });
        any = true;
      } else freeLen += Math.hypot(dist(e[0], e[1]), st.kind === 'vilplan' ? 0 : g.rise);
    }
    if (!any) loose.push(i);
  });
  const used = [...new Map(holds.map((h) => [h.wall.id, h.wall])).values()];
  const warnings: string[] = [];
  if (!used.length) warnings.push('Trappan står inte mot någon vägg. En svävande trappa måste ställas dikt an mot en vägg – stegen sitter fast i den.');
  else if (loose.length)
    warnings.push(
      `${loose.length} av ${g.steps.length} steg når inte fram till en vägg (steg ${loose.map((i) => i + 1).join(', ')}). Flytta trappan mot väggen eller välj vangstycken.`,
    );
  const fix = floatFix(s);
  const soft = fix === 'massiv' ? [] : used.filter((w) => !isConcrete(w) && w.kind !== 'yttervagg');
  const weak = soft.filter((w) => !w.bearing).length;
  const thin = fix === 'regel' ? soft.filter((w) => w.thickness < 120) : [];
  const which = (n: number) => (n === 1 && used.length === 1 ? 'Väggen' : n === used.length ? 'Väggarna' : `${n} av väggarna`);
  if (weak)
    warnings.push(
      `${which(weak)} som trappan sitter i är inte bärande. ${weak === 1 ? 'Den' : 'De'} måste förstärkas och stå på något som bär (bjälke, grundbalk eller platta) – kontrollera, eller gör väggen bärande.`,
    );
  if (thin.length)
    warnings.push(
      `${which(thin.length)} är bara ${Math.min(...thin.map((w) => w.thickness))} mm ${thin.length === 1 ? 'tjock' : 'tjocka'}. En förstärkt regelvägg för en svävande trappa bör vara minst 120 mm – välj tjockare vägg, stålprofil eller massiv vägg.`,
    );
  if (freeLen > 0) warnings.push('Den fria sidan behöver räcke eller ledstång (BBR) – det ingår i trappans pris.');
  return { g, holds, walls: used, loose, freeLen, warnings };
}
