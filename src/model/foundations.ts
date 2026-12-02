// Egna grunder som användaren lägger ut själv (t.ex. en platta mellan flyglarna i ett U-hus,
// eller under en carport). Husets egen platta räknas fortfarande fram automatiskt.
import type { Floor, Foundation, FoundationKind, Point } from './types';
import { newId } from './ops';

export const FOUNDATION_KINDS: { id: FoundationKind; label: string; hint: string; color: string }[] = [
  {
    id: 'platta',
    label: 'Isolerad platta (som huset)',
    hint: 'Platta på mark med 300 mm cellplast – för ytor som ska bli varma, t.ex. en framtida tillbyggnad.',
    color: '#cbc4b6',
  },
  {
    id: 'kallplatta',
    label: 'Oisolerad betongplatta',
    hint: 'Betong på makadam utan isolering – carport, garage, förråd eller uteplats.',
    color: '#dcd9d2',
  },
  {
    id: 'plintar',
    label: 'Plintar',
    hint: 'Betongplintar under stolpar – carport med öppna sidor, altan eller trädäck.',
    color: '#ece9e2',
  },
];

export const foundationInfo = (k: FoundationKind) => FOUNDATION_KINDS.find((x) => x.id === k) ?? FOUNDATION_KINDS[1];

/** Rektangelns hörn, medurs från övre vänstra */
export function foundationPoly(f: Foundation): Point[] {
  const x0 = Math.min(f.a.x, f.b.x);
  const x1 = Math.max(f.a.x, f.b.x);
  const y0 = Math.min(f.a.y, f.b.y);
  const y1 = Math.max(f.a.y, f.b.y);
  return [
    { x: x0, y: y0 },
    { x: x1, y: y0 },
    { x: x1, y: y1 },
    { x: x0, y: y1 },
  ];
}

export const foundationSize = (f: Foundation) => ({ w: Math.abs(f.b.x - f.a.x), d: Math.abs(f.b.y - f.a.y) });

/** Plintarnas lägen: runt kanten med högst 2,4 m mellan, inklusive hörnen */
export function plintPoints(f: Foundation, inset = 150): Point[] {
  const p = foundationPoly(f);
  const x0 = p[0].x + inset;
  const x1 = p[1].x - inset;
  const y0 = p[0].y + inset;
  const y1 = p[2].y - inset;
  const n = (L: number) => Math.max(1, Math.ceil(L / 2400));
  const nx = n(x1 - x0);
  const ny = n(y1 - y0);
  const out: Point[] = [];
  for (let i = 0; i <= nx; i++) {
    const x = x0 + ((x1 - x0) * i) / nx;
    out.push({ x, y: y0 }, { x, y: y1 });
  }
  for (let j = 1; j < ny; j++) {
    const y = y0 + ((y1 - y0) * j) / ny;
    out.push({ x: x0, y }, { x: x1, y });
  }
  return out;
}

const round = (p: Point) => ({ x: Math.round(p.x / 10) * 10, y: Math.round(p.y / 10) * 10 });

export function addFoundation(floor: Floor, a: Point, b: Point, kind: FoundationKind): Floor {
  const f: Foundation = { id: newId('g'), a: round(a), b: round(b), kind };
  return { ...floor, foundations: [...(floor.foundations ?? []), f] };
}

export function updateFoundation(floor: Floor, id: string, patch: Partial<Omit<Foundation, 'id'>>): Floor {
  return { ...floor, foundations: (floor.foundations ?? []).map((f) => (f.id === id ? { ...f, ...patch } : f)) };
}

export function deleteFoundation(floor: Floor, id: string): Floor {
  return { ...floor, foundations: (floor.foundations ?? []).filter((f) => f.id !== id) };
}

export function hitFoundation(floor: Floor, p: Point): Foundation | undefined {
  return (floor.foundations ?? [])
    .slice()
    .reverse()
    .find((f) => {
      const q = foundationPoly(f);
      return p.x >= q[0].x && p.x <= q[1].x && p.y >= q[0].y && p.y <= q[2].y;
    });
}
