// Zongränser: osynliga linjer som delar ett stort rum i zoner (t.ex. kök och vardagsrum i en öppen
// planlösning). Varje zon räknas som ett eget rum (typ, area, golv, el, VA, ventilation), men det blir
// ingen vägg – ingenting byggs, och i 3D och på ritningen är rummet fortfarande ett.
import { dist, projectOnSegment } from './geometry';
import { newId } from './ops';
import type { Floor, Point, ZoneLine } from './types';

const round = (p: Point): Point => ({ x: Math.round(p.x), y: Math.round(p.y) });

export function addZone(floor: Floor, a: Point, b: Point): { floor: Floor; id: string } {
  const id = newId('z');
  return { floor: { ...floor, zones: [...(floor.zones ?? []), { id, a: round(a), b: round(b) }] }, id };
}

export function updateZone(floor: Floor, id: string, patch: Partial<ZoneLine>): Floor {
  return { ...floor, zones: (floor.zones ?? []).map((z) => (z.id === id ? { ...z, ...patch } : z)) };
}

export function deleteZone(floor: Floor, id: string): Floor {
  return { ...floor, zones: (floor.zones ?? []).filter((z) => z.id !== id) };
}

/** Sitter punkten på en vägg (centrumlinjen eller i väggens kropp)? */
export function zoneEndOnWall(floor: Floor, p: Point): boolean {
  return floor.walls.some((w) => projectOnSegment(p, w.a, w.b).dist <= w.thickness / 2 + 60);
}

/** Zongränsen närmast punkten (inom tol mm) */
export function hitZone(floor: Floor, p: Point, tol: number): ZoneLine | undefined {
  let best: ZoneLine | undefined;
  let bd = tol;
  for (const z of floor.zones ?? []) {
    const d = projectOnSegment(p, z.a, z.b).dist;
    if (d < bd) {
      bd = d;
      best = z;
    }
  }
  return best;
}

/**
 * Zongränserna följer med när väggarna flyttas: en ände som satt på en vägg behåller sitt avstånd till
 * den väggände som står still (eller sitt läge längs väggen om hela väggen flyttats).
 */
export function followZones(before: Floor, after: Floor): Floor {
  if (before.walls === after.walls || !after.zones?.length) return after;
  let changed = false;
  const move = (p: Point): Point => {
    for (const w of before.walls) {
      const pr = projectOnSegment(p, w.a, w.b);
      if (pr.dist > 1) continue;
      const n = after.walls.find((x) => x.id === w.id);
      if (!n) return p;
      if (dist(n.a, w.a) < 0.5 && dist(n.b, w.b) < 0.5) return p;
      const L0 = dist(w.a, w.b);
      const L1 = dist(n.a, n.b);
      if (L1 < 1) return p;
      const u = { x: (n.b.x - n.a.x) / L1, y: (n.b.y - n.a.y) / L1 };
      const s = pr.tc * L0; // avstånd från a
      let along: number;
      if (dist(w.a, n.a) < 0.5) along = s;
      else if (dist(w.b, n.b) < 0.5) along = L1 - (L0 - s);
      else along = pr.tc * L1;
      along = Math.max(0, Math.min(L1, along));
      const q = round({ x: n.a.x + u.x * along, y: n.a.y + u.y * along });
      if (q.x !== p.x || q.y !== p.y) changed = true;
      return q;
    }
    return p;
  };
  const zones = after.zones.map((z) => {
    const old = before.zones?.find((x) => x.id === z.id);
    // Rör bara gränser som ändringen själv inte flyttat
    if (!old || old.a.x !== z.a.x || old.a.y !== z.a.y || old.b.x !== z.b.x || old.b.y !== z.b.y) return z;
    const a = move(z.a);
    const b = move(z.b);
    return a === z.a && b === z.b ? z : { ...z, a, b };
  });
  return changed ? { ...after, zones } : after;
}
