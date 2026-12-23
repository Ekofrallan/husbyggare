import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { JOIST } from '../model/defaults';
import { pointInPolygon, polygonArea, projectOnSegment } from '../model/geometry';
import { floorAbove, floorBelow, floorElevations, floorToFloor, sortedFloors, stairGeometry } from '../model/levels';
import { buildingFootprint, detectRooms } from '../model/rooms';
import type { Floor, House, Point } from '../model/types';
import { shiftedWall } from '../model/wallshift';
import { defaultStart, doorStart, isPassable } from '../model/walkstart';
import { MM } from './build';
import { withStairOpenings } from '../model/stairpass';
import { voidRailings, windowVoids } from '../model/tallwindow';
import { groundCut, GROUND_WALL, onGround } from '../model/ground';
import { terrain } from '../model/terrain';
import { BALC, builtBalconies } from '../model/balcony';

/**
 * Gå-läget (förstapersonsvy): man går omkring i huset i ögonhöjd.
 * Allt räknas i mm i planen; z är höjden där fötterna står.
 */

const EYE = 1600; // ögonhöjd över golvet
const RADIUS = 250; // hur nära en vägg man kan gå
const STEP_UP = 450; // högsta steg man kliver upp på utan att stanna
const KNEE = 1000; // något som börjar lägre än så här över fötterna går man in i
const WALK = 1400; // mm/s
const RUN = 3200;

/** Något man kan stå på: en yta mellan bottom och top (mm) */
interface Surface {
  inside: (p: Point) => boolean;
  top: number;
  bottom: number;
  /** Höjden i en viss punkt (mark som lutar), annars gäller top överallt */
  topAt?: (p: Point) => number;
}
const topOf = (s: Surface, p: Point) => (s.topAt ? s.topAt(p) : s.top);

/** En vägg (eller del av en vägg mellan dörrar) som man inte kan gå igenom */
interface Seg {
  a: Point;
  b: Point;
  half: number;
  z0: number;
  z1: number;
}

export interface WalkWorld {
  surfaces: Surface[];
  segs: Seg[];
  start: { p: Point; z: number; yaw: number };
}

export function walkWorld(house: House, startFloor: Floor): WalkWorld {
  const floors = sortedFloors(house);
  const elev = floorElevations(house);
  const surfaces: Surface[] = [];
  const segs: Seg[] = [];
  const lowest = Math.min(...floors.map((f) => elev.get(f.id) ?? 0));

  for (const f of floors) {
    const e = elev.get(f.id) ?? 0;
    const fp = buildingFootprint(f);
    // Trapphålet från våningen under
    const below = floorBelow(house, f);
    // Luftrum och schakt längs höga fönster från våningen under
    const voids = [
      ...detectRooms(f)
        .filter((r) => r.type === 'luftrum')
        .map((r) => r.inner),
      ...windowVoids(house, below),
    ];
    const cuts = below ? (below.stairs ?? []).flatMap((st) => stairGeometry(st, floorToFloor(below)).parts) : [];
    const polys = [...fp.outer, ...fp.holes];
    if (fp.outer.length)
      surfaces.push({
        inside: (p) =>
          polys.filter((c) => pointInPolygon(p, c)).length % 2 === 1 && !voids.some((v) => pointInPolygon(p, v)) && !cuts.some((c) => pointInPolygon(p, c)),
        top: e,
        bottom: e - (e === lowest ? 300 : JOIST),
      });

    // Väggar, med glapp där det finns dörrar och öppningar
    for (const w0 of [...f.walls, ...voidRailings(house, below)]) {
      if (w0.kind === 'oppen') continue; // carportens öppna sida: bara stolpar
      const w = shiftedWall(f, w0);
      const L = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y);
      if (L < 1) continue;
      const d = { x: (w.b.x - w.a.x) / L, y: (w.b.y - w.a.y) / L };
      const gaps = withStairOpenings(house, f)
        .openings.filter((o) => o.wallId === w0.id && isPassable(o))
        .map((o) => [o.offset - o.width / 2, o.offset + o.width / 2] as const)
        .sort((a, b) => a[0] - b[0]);
      let s = 0;
      const at = (t: number) => ({ x: w.a.x + d.x * t, y: w.a.y + d.y * t });
      for (const [g0, g1] of [...gaps, [L, L] as const]) {
        if (g0 > s + 1) segs.push({ a: at(s), b: at(Math.min(g0, L)), half: w.thickness / 2, z0: e, z1: e + w.height });
        s = Math.max(s, g1);
      }
    }

    // Trappor: varje steg är en yta man kan kliva upp på
    if (floorAbove(house, f))
      for (const st of f.stairs ?? []) {
        const g = stairGeometry(st, floorToFloor(f));
        for (const step of g.steps) surfaces.push({ inside: (p) => pointInPolygon(p, step.poly), top: e + step.n * g.rise, bottom: e });
      }
  }

  // Balkonger: golvet och räcket
  for (const x of builtBalconies(house)) {
    surfaces.push({ inside: (p) => pointInPolygon(p, x.poly), top: x.z, bottom: x.under });
    for (const r of x.rails) segs.push({ a: r.a, b: r.b, half: 35, z0: x.z, z1: x.z + BALC.rail });
    for (const { p, z0 } of x.posts) segs.push({ a: p, b: { x: p.x + 1, y: p.y }, half: BALC.post / 2, z0, z1: x.under });
  }

  // Marken runt huset (i nivå med bottenvåningen; inte över källaren eller i en nedgång till källaren)
  const gc = groundCut(house);
  const slope = terrain(house);
  const ground = Math.max(lowest, 0) - 1;
  surfaces.push({ inside: (p) => onGround(gc, p), top: ground, bottom: -1e9, topAt: slope ? (p) => ground + slope.at(p) : undefined });
  // Stödmurarna runt en utvändig källartrappa
  for (const w of gc.walls) {
    const o = GROUND_WALL.thickness / 2;
    const sh = (p: Point) => ({ x: p.x + w.out.x * o, y: p.y + w.out.y * o });
    segs.push({ a: sh(w.a), b: sh(w.b), half: o, z0: w.z0, z1: w.z1 });
  }

  // Start: den valda startpunkten (entrén), annars utanför ytterdörren, annars mitt i det största rummet
  let start = house.walkStart ?? null;
  if (start?.doorId) {
    // Följ med dörren om den flyttats; finns den inte längre gäller den sparade punkten
    const f = house.floors.find((x) => x.id === start!.floorId);
    const o = f?.openings.find((x) => x.id === start!.doorId);
    if (f && o) start = doorStart(f, o) ?? start;
  }
  if (start && !house.floors.some((f) => f.id === start!.floorId)) start = null;
  start ??= defaultStart(house);
  if (!start) {
    const rooms = detectRooms(startFloor).filter((r) => r.type !== 'luftrum' && r.type !== 'ute');
    const big = rooms.sort((a, b) => Math.abs(polygonArea(b.inner)) - Math.abs(polygonArea(a.inner)))[0];
    start = { floorId: startFloor.id, p: big ? big.label : { x: 0, y: 0 }, yaw: 0 };
  }
  const world: WalkWorld = { surfaces, segs, start: { p: start.p, z: elev.get(start.floorId) ?? 0, yaw: start.yaw } };
  world.start = { ...world.start, ...freeSpot(world, world.start.p, world.start.z) };
  return world;
}

/**
 * En plats nära p där man kan stå och börja gå: inte inne i en trappa, en vägg eller ett luftrum.
 * Letar i ringar utåt (30 cm åt gången, upp till 6 m).
 */
function freeSpot(world: WalkWorld, p: Point, z: number): { p: Point; z: number } {
  const ok = (q: Point) => {
    const g = groundAt(world, q, z);
    if (g === null || Math.abs(g - z) > 50) return false;
    if (blocked(world, q, z)) return false;
    const pushed = pushOut(world, q, z);
    return Math.hypot(pushed.x - q.x, pushed.y - q.y) < 1;
  };
  if (ok(p)) return { p, z };
  for (let r = 300; r <= 6000; r += 300) {
    const n = Math.ceil((2 * Math.PI * r) / 300);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * 2 * Math.PI;
      const q = { x: p.x + Math.cos(a) * r, y: p.y + Math.sin(a) * r };
      if (ok(q)) return { p: q, z };
    }
  }
  return { p, z: groundAt(world, p, z + 1e6) ?? z };
}

/** Var man står just nu i gå-läget (för knappen "Börja här") */
export const walkLive: { s: { p: Point; z: number; yaw: number } | null } = { s: null };

/** Vilken våning man står på vid höjden z */
export function floorAtHeight(house: House, z: number): Floor {
  const elev = floorElevations(house);
  const fl = sortedFloors(house);
  let best = fl[0];
  for (const f of fl) if ((elev.get(f.id) ?? 0) <= z + 300) best = f;
  return best;
}

/** Den högsta yta man kan stå på här (som inte är för högt upp att kliva upp på) */
export function groundAt(world: WalkWorld, p: Point, z: number): number | null {
  let best: number | null = null;
  for (const s of world.surfaces) {
    const top = topOf(s, p);
    if (top <= z + STEP_UP && (best === null || top > best) && s.inside(p)) best = top;
  }
  return best;
}

/** Står det något i vägen här (trappans sida, en bjälklagskant), för högt för att kliva upp på? */
export const isBlocked = (world: WalkWorld, p: Point, z: number) => blocked(world, p, z);
function blocked(world: WalkWorld, p: Point, z: number) {
  return world.surfaces.some((s) => topOf(s, p) > z + STEP_UP && s.bottom < z + KNEE && s.inside(p));
}

/** Knuffa ut punkten från väggarna den går in i */
function pushOut(world: WalkWorld, p: Point, z: number): Point {
  let q = p;
  for (let it = 0; it < 3; it++)
    for (const s of world.segs) {
      // Bara väggar på den våning man står på (eller nästan har kommit upp till)
      if (z < s.z0 - 400 || z >= s.z1) continue;
      const pr = projectOnSegment(q, s.a, s.b);
      const min = RADIUS + s.half;
      if (pr.dist >= min) continue;
      const c = pr.point;
      const dx = q.x - c.x;
      const dy = q.y - c.y;
      const l = Math.hypot(dx, dy);
      if (l < 1e-3) {
        const L = Math.hypot(s.b.x - s.a.x, s.b.y - s.a.y) || 1;
        q = { x: c.x - ((s.b.y - s.a.y) / L) * min, y: c.y + ((s.b.x - s.a.x) / L) * min };
      } else q = { x: c.x + (dx / l) * min, y: c.y + (dy / l) * min };
    }
  return q;
}

/** Joystickens läge för pekskärmar (−1…1), delas mellan joysticken och kameran */
export const walkInput = { joy: { x: 0, y: 0 } };

export function WalkControls({ world }: { world: WalkWorld }) {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera;
  const gl = useThree((s) => s.gl);
  const st = useRef({ p: world.start.p, z: world.start.z, eyeZ: world.start.z, yaw: world.start.yaw, pitch: 0 });
  const keys = useRef(new Set<string>());
  walkLive.s = st.current;
  // Endast för felsökning under utveckling
  if (import.meta.env.DEV) (window as unknown as { __walk: unknown }).__walk = st.current;

  // Ny värld (huset ändrades): behåll platsen
  const worldRef = useRef(world);
  worldRef.current = world;

  useEffect(() => {
    const fov = camera.fov;
    const near = camera.near;
    camera.fov = 70;
    camera.near = 0.05;
    camera.updateProjectionMatrix();
    return () => {
      camera.fov = fov;
      camera.near = near;
      camera.updateProjectionMatrix();
    };
  }, [camera]);

  useEffect(() => {
    const typing = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      return !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT');
    };
    // Medan man går tar gå-läget alla tangenter (utom Esc), så att ritverktygets kortkommandon
    // (W = vägg, D = dörr …) inte slår till. Lyssnar i fångstfasen, alltså före ritverktyget.
    const down = (e: KeyboardEvent) => {
      if (typing(e) || e.key === 'Escape' || e.ctrlKey || e.metaKey) return;
      e.stopPropagation();
      if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
      keys.current.add(e.code);
    };
    const up = (e: KeyboardEvent) => {
      keys.current.delete(e.code);
      if (!typing(e) && e.key !== 'Escape') e.stopPropagation();
    };
    const blur = () => keys.current.clear();
    window.addEventListener('keydown', down, true);
    window.addEventListener('keyup', up, true);
    window.addEventListener('blur', blur);

    // Titta runt: dra med musen (eller fingret) i bilden
    const el = gl.domElement;
    let last: { x: number; y: number; id: number } | null = null;
    const pd = (e: PointerEvent) => {
      if (last && last.id !== e.pointerId) return;
      last = { x: e.clientX, y: e.clientY, id: e.pointerId };
    };
    const pm = (e: PointerEvent) => {
      if (!last || last.id !== e.pointerId) return;
      const s = st.current;
      s.yaw += (e.clientX - last.x) * 0.004;
      s.pitch = Math.max(-1.3, Math.min(1.3, s.pitch - (e.clientY - last.y) * 0.004));
      last = { x: e.clientX, y: e.clientY, id: e.pointerId };
    };
    // Bara fingret som tittar runt: släpper man joysticken fortsätter det andra fingret som förut
    const pu = (e: PointerEvent) => {
      if (last?.id === e.pointerId) last = null;
    };
    el.addEventListener('pointerdown', pd);
    window.addEventListener('pointermove', pm);
    window.addEventListener('pointerup', pu);
    window.addEventListener('pointercancel', pu);
    el.style.cursor = 'grab';
    // Annars tar mobilen över draget och rullar sidan
    el.style.touchAction = 'none';
    return () => {
      window.removeEventListener('keydown', down, true);
      window.removeEventListener('keyup', up, true);
      window.removeEventListener('blur', blur);
      el.removeEventListener('pointerdown', pd);
      window.removeEventListener('pointermove', pm);
      window.removeEventListener('pointerup', pu);
      window.removeEventListener('pointercancel', pu);
      el.style.cursor = '';
    };
  }, [gl]);

  useFrame((_, dtRaw) => {
    const dt = Math.min(dtRaw, 0.1);
    const w = worldRef.current;
    const s = st.current;
    const k = keys.current;
    const has = (...c: string[]) => c.some((x) => k.has(x));
    // Vrida med piltangenterna
    if (has('ArrowLeft')) s.yaw -= 1.8 * dt;
    if (has('ArrowRight')) s.yaw += 1.8 * dt;
    let fwd = (has('KeyW', 'ArrowUp') ? 1 : 0) - (has('KeyS', 'ArrowDown') ? 1 : 0) - walkInput.joy.y;
    let side = (has('KeyD') ? 1 : 0) - (has('KeyA') ? 1 : 0) + walkInput.joy.x;
    const l = Math.hypot(fwd, side);
    if (l > 1) {
      fwd /= l;
      side /= l;
    }
    const speed = (has('ShiftLeft', 'ShiftRight') ? RUN : WALK) * dt;
    const f = { x: Math.cos(s.yaw), y: Math.sin(s.yaw) };
    const r = { x: -f.y, y: f.x };
    if (fwd || side) {
      const move = { x: (f.x * fwd + r.x * side) * speed, y: (f.y * fwd + r.y * side) * speed };
      // Försök gå rakt, annars glid längs hindret
      for (const m of [move, { x: move.x, y: 0 }, { x: 0, y: move.y }]) {
        const np = pushOut(w, { x: s.p.x + m.x, y: s.p.y + m.y }, s.z);
        if (!blocked(w, np, s.z)) {
          s.p = np;
          break;
        }
      }
    }
    // Upp och ner för trappor, och ner när man går ut över en kant
    const g = groundAt(w, s.p, s.z);
    if (g !== null) s.z = g > s.z ? g : Math.max(g, s.z - 6000 * dt);
    // Mjuk kamera i höjdled (stegen ska inte rycka)
    s.eyeZ += (s.z - s.eyeZ) * Math.min(1, dt * 12);

    const eye = new THREE.Vector3(s.p.x * MM, (s.eyeZ + EYE) * MM, s.p.y * MM);
    camera.position.copy(eye);
    const cp = Math.cos(s.pitch);
    camera.lookAt(eye.x + f.x * cp, eye.y + Math.sin(s.pitch), eye.z + f.y * cp);
  });
  return null;
}

/** Joystick för telefon och surfplatta */
export function WalkJoystick() {
  const knob = useRef<HTMLDivElement>(null);
  const coarse = useMemo(() => typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches, []);
  if (!coarse) return null;
  const R = 45;
  const move = (e: React.PointerEvent<HTMLDivElement>) => {
    const b = e.currentTarget.getBoundingClientRect();
    let x = e.clientX - (b.left + b.width / 2);
    let y = e.clientY - (b.top + b.height / 2);
    const l = Math.hypot(x, y);
    if (l > R) {
      x = (x / l) * R;
      y = (y / l) * R;
    }
    walkInput.joy = { x: x / R, y: y / R };
    if (knob.current) knob.current.style.transform = `translate(${x}px, ${y}px)`;
  };
  const end = () => {
    walkInput.joy = { x: 0, y: 0 };
    if (knob.current) knob.current.style.transform = '';
  };
  return (
    <div
      className="walk-joystick"
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        move(e);
      }}
      onPointerMove={(e) => e.buttons && move(e)}
      onPointerUp={end}
      onPointerCancel={end}
    >
      <div ref={knob} className="walk-knob" />
    </div>
  );
}
