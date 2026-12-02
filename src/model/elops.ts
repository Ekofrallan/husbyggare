// Egna ändringar av elen på en våning: lägga till, flytta och ta bort elpunkter.
// Automatiska punkter ändras genom att de "tas bort" (och vid flytt läggs en egen kopia till).
import type { ElPoint } from '../construction/electrical';
import { leftNormal, projectOnSegment, cross, sub } from './geometry';
import { newId, wallDir } from './ops';
import type { ElDevice, ElKind, Floor, Point } from './types';

export function addElDevice(f: Floor, d: Omit<ElDevice, 'id'>): { floor: Floor; id: string } {
  const id = newId('el');
  return { floor: { ...f, el: { ...f.el, added: [...(f.el?.added ?? []), { ...d, id }] } }, id };
}

export function removeElPoint(f: Floor, p: ElPoint): Floor {
  if (p.source === 'user') return { ...f, el: { ...f.el, added: (f.el?.added ?? []).filter((d) => d.id !== p.userId) } };
  return { ...f, el: { ...f.el, removed: [...(f.el?.removed ?? []), { kind: p.kind, at: p.at }] } };
}

/** Flytta en elpunkt (eller ändra dess höjd). En automatisk punkt blir en egen. */
export function moveElPoint(f: Floor, p: ElPoint, patch: Partial<Pick<ElDevice, 'at' | 'along' | 'n' | 'z'>>): { floor: Floor; id: string } {
  if (p.source === 'user') {
    return {
      floor: { ...f, el: { ...f.el, added: (f.el?.added ?? []).map((d) => (d.id === p.userId ? { ...d, ...patch } : d)) } },
      id: p.userId!,
    };
  }
  const removed = removeElPoint(f, p);
  const lampInside = p.kind === 'lampa' && !p.out;
  return addElDevice(removed, {
    kind: p.kind,
    at: p.at,
    along: p.along,
    n: p.n,
    z: lampInside ? undefined : p.z,
    name: p.name,
    ded: p.ded,
    out: p.out,
    ...patch,
  });
}

export function resetEl(f: Floor): Floor {
  const { el: _el, ...rest } = f;
  void _el;
  return rest;
}

/**
 * Var en elpunkt hamnar när man klickar/drar: taklampor där man klickar, väggapparater
 * fästs mot närmaste väggyta på den sida man pekar.
 */
export function snapElPoint(f: Floor, p: Point, kind: ElKind, tol: number, out = false): { at: Point; along: Point; n: Point } | null {
  if (kind === 'lampa' && !out) return { at: { x: Math.round(p.x / 10) * 10, y: Math.round(p.y / 10) * 10 }, along: { x: 1, y: 0 }, n: { x: 0, y: 0 } };
  let best: { at: Point; along: Point; n: Point; d: number } | null = null;
  for (const w of f.walls) {
    const pr = projectOnSegment(p, w.a, w.b);
    if (pr.t <= 0.001 || pr.t >= 0.999) continue;
    if (pr.dist > w.thickness / 2 + tol) continue;
    if (best && pr.dist >= best.d) continue;
    const u = wallDir(w);
    const side = cross(u, sub(p, w.a)) >= 0 ? 1 : -1;
    const nl = leftNormal(u);
    const n = { x: nl.x * side, y: nl.y * side };
    const off = w.thickness / 2 + (out ? 40 : 20);
    const at = { x: Math.round(pr.point.x + n.x * off), y: Math.round(pr.point.y + n.y * off) };
    best = { at, along: u, n, d: pr.dist };
  }
  return best ? { at: best.at, along: best.along, n: best.n } : null;
}
