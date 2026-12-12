// Vindsvåning och takkupor. Taket vilar på knäväggarna (se roof.ts); en högre del av en knävägg på
// takfotssidan blir framsidan på en takkupa.
import { add, mul, projectOnSegment } from './geometry';
import { breakWall, updateWall, wallDir, wallLength } from './ops';
import type { Floor, Id, Wall } from './types';
import { isOuterKind } from './types';
import { wingLocal, type RoofModel } from './roof';

/** Standardhöjd för knäväggar (mm) */
export const DEFAULT_KNEE = 1200;

/** Gavelväggar på våningen: ytterväggar tvärs nocken på takets flyglar (där gavelspetsen sitter) */
export function gableTest(model: RoofModel | null, elev: number): (w: Wall) => boolean {
  const wings = (model?.wings ?? []).filter((x) => Math.abs(x.base - elev) < 1 && !x.lean);
  return (w) =>
    wings.some((x) => {
      const r = x.rect;
      const along = x.alongX ? { x: 1, y: 0 } : { x: 0, y: 1 };
      const a = wingLocal(x, w.a), b = wingLocal(x, w.b);
      const L = Math.hypot(b.x - a.x, b.y - a.y);
      const par = L < 1 ? 1 : Math.abs(((b.x - a.x) * along.x + (b.y - a.y) * along.y) / L);
      // En sned yttervägg mer tvärs än längs nocken är en gavel
      if (model?.skew && par > 0.01 && par < 0.7) return true;
      if (par > 0.01) return false;
      // Ligger väggen vid flygelns ände?
      const m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const e = x.alongX ? Math.min(Math.abs(m.x - r.minX), Math.abs(m.x - r.maxX)) : Math.min(Math.abs(m.y - r.minY), Math.abs(m.y - r.maxY));
      const inside = x.alongX ? m.y > r.minY - 400 && m.y < r.maxY + 400 : m.x > r.minX - 400 && m.x < r.maxX + 400;
      return e < 400 && inside;
    });
}

/** Takkupans framsida: höjd från golvet (mm), så att ett fönster får plats */
export const dormerFront = (knee: number) => Math.max(2100, knee + 600);

/**
 * Gör våningen till en vindsvåning (knee = knäväggarnas höjd) eller en vanlig våning (knee = null).
 * Ytterväggarna som är lika höga som de gamla knäväggarna (eller alla på långsidorna, första gången)
 * följer med; gavelväggar (isGable), takkupor och högre gavelväggar får behålla sin höjd.
 */
export function setKnee(floor: Floor, knee: number | null, isGable: (w: Wall) => boolean = () => false): Floor {
  const old = floor.knee && floor.knee > 0 ? floor.knee : null;
  const inner = floor.walls.filter((w) => !isOuterKind(w.kind) && w.kind !== 'racke').map((w) => w.height);
  const full = inner.length ? Math.max(...inner) : 2400;
  const walls = floor.walls.map((w) => {
    if (!isOuterKind(w.kind)) return w;
    if (knee === null) return { ...w, height: full, dormer: undefined };
    if (old === null ? !isGable(w) : Math.abs(w.height - old) < 1) return { ...w, height: knee };
    return w;
  });
  const out: Floor = { ...floor, walls };
  if (knee === null) delete out.knee;
  else out.knee = knee;
  return out;
}

/**
 * Lägg en takkupa mitt på en knävägg: väggen delas så att en bit (width mm) i mitten blir högre och
 * blir kupans framsida. Är väggen kort blir hela väggen kupa. Null om det inte går (t.ex. ett fönster
 * sitter där väggen skulle delas).
 */
export function addDormer(floor: Floor, wallId: Id, width: number, front: number): { floor: Floor; id: Id } | null {
  const w = floor.walls.find((x) => x.id === wallId);
  if (!w) return null;
  const L = wallLength(w);
  if (L < width + 1200) return { floor: updateWall(floor, w.id, { height: front, dormer: w.dormer ?? 'sadel' }), id: w.id };
  const dir = wallDir(w);
  const a = w.a;
  const mid = add(a, mul(dir, L / 2));
  const wallAt = (f: Floor) =>
    f.walls.find((x) => x.kind === w.kind && projectOnSegment(mid, x.a, x.b).dist < 2 && Math.min(Math.hypot(mid.x - x.a.x, mid.y - x.a.y), Math.hypot(mid.x - x.b.x, mid.y - x.b.y)) > 50);
  const f1 = breakWall(floor, w.id, add(a, mul(dir, L / 2 - width / 2)));
  const w1 = f1 && wallAt(f1);
  if (!f1 || !w1) return null;
  const f2 = breakWall(f1, w1.id, add(a, mul(dir, L / 2 + width / 2)));
  const w2 = f2 && wallAt(f2);
  if (!f2 || !w2) return null;
  return { floor: updateWall(f2, w2.id, { height: front, dormer: 'sadel' }), id: w2.id };
}
