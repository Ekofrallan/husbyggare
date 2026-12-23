// Balkongerna i 3D: golvbrädor, reglar runt om, stolpar och räcke. Allt i trä slås ihop till en kropp per färg.
import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { BALC, builtBalconies, railOf, supportOf, type Balc } from '../model/balcony';
import { add, dist, mul } from '../model/geometry';
import type { Point } from '../model/types';
import { useStore } from '../store';
import { MM } from './build';

const deckMat = new THREE.MeshStandardMaterial({ color: '#a9825a', roughness: 0.85 });
const frameMat = new THREE.MeshStandardMaterial({ color: '#8a6a48', roughness: 0.85 });
const railMat = new THREE.MeshStandardMaterial({ color: '#f2f0ea', roughness: 0.6 });
const selMat = new THREE.MeshStandardMaterial({ color: '#2f6fde', roughness: 0.6 });

/** En låda från a till b (planpunkter, mm), w bred, mellan höjderna z0 och z1 */
function bar(a: Point, b: Point, w: number, z0: number, z1: number) {
  const g = new THREE.BoxGeometry(dist(a, b) * MM, (z1 - z0) * MM, w * MM);
  g.rotateY(-Math.atan2(b.y - a.y, b.x - a.x));
  g.translate(((a.x + b.x) / 2) * MM, ((z0 + z1) / 2) * MM, ((a.y + b.y) / 2) * MM);
  return g;
}

function build(x: Balc) {
  const { width: W, depth: D } = x.b;
  const at = (s: number, d: number) => add(add(x.c, mul(x.u, s)), mul(x.out, d));
  const deck: THREE.BufferGeometry[] = [];
  const frame: THREE.BufferGeometry[] = [];
  const rail: THREE.BufferGeometry[] = [];
  const glass: THREE.BufferGeometry[] = [];
  // Brädorna går längs huset, med 5 mm springa
  const n = Math.max(1, Math.round(D / 125));
  for (let i = 0; i < n; i++) deck.push(bar(at(-W / 2, ((i + 0.5) * D) / n), at(W / 2, ((i + 0.5) * D) / n), D / n - 5, x.z - BALC.board, x.z));
  // Reglar: en runt varje kant och en var 60:e centimeter
  const [z0, z1] = [x.under, x.z - BALC.board - 1];
  for (const d of [23, D - 23]) frame.push(bar(at(-W / 2, d), at(W / 2, d), 45, z0, z1));
  const k = Math.max(1, Math.ceil(W / 600));
  for (let i = 0; i <= k; i++) {
    const s = -W / 2 + 23 + ((W - 46) * i) / k;
    frame.push(bar(at(s, 46), at(s, D - 46), 45, z0, z1));
  }
  if (supportOf(x.b) === 'stolpar' && x.posts.length) {
    const d = D - 100 - BALC.post / 2;
    frame.push(bar(at(-W / 2, d), at(W / 2, d), 90, z0 - BALC.beam, z0));
    for (const { p, z0: g } of x.posts) frame.push(bar(add(p, mul(x.u, -BALC.post / 2)), add(p, mul(x.u, BALC.post / 2)), BALC.post, g - 100, z0 - BALC.beam));
  }
  const H = x.z + BALC.rail;
  const isGlass = railOf(x.b) === 'glas';
  for (const { a, b } of x.rails) {
    const L = dist(a, b);
    const v = { x: (b.x - a.x) / L, y: (b.y - a.y) / L };
    const on = (t: number) => add(a, mul(v, t));
    const posts = Math.max(1, Math.ceil(L / 1300));
    for (let i = 0; i <= posts; i++) {
      const t = Math.max(25, Math.min(L - 25, (L * i) / posts));
      rail.push(bar(on(t - 25), on(t + 25), 50, x.z, H - 40));
    }
    rail.push(bar(on(-30), on(L + 30), 80, H - 40, H));
    if (isGlass) glass.push(bar(on(30), on(L - 30), 12, x.z + 80, H - 80));
    else {
      rail.push(bar(a, b, 35, x.z + 80, x.z + 115));
      const m = Math.max(1, Math.round(L / 110));
      for (let i = 1; i < m; i++) rail.push(bar(on((L * i) / m - 12), on((L * i) / m + 12), 24, x.z + 115, H - 40));
    }
  }
  const merge = (l: THREE.BufferGeometry[]) => {
    if (!l.length) return null;
    const g = mergeGeometries(l, false);
    l.forEach((q) => q.dispose());
    return g;
  };
  return { deck: merge(deck), frame: merge(frame), rail: merge(rail), glass: merge(glass) };
}

function One({ x, glass, sel }: { x: Balc; glass: THREE.Material; sel: boolean }) {
  const g = useMemo(() => build(x), [x]);
  useEffect(() => () => Object.values(g).forEach((q) => q?.dispose()), [g]);
  return (
    <group
      onClick={(e) => {
        if (e.delta > 4) return;
        e.stopPropagation();
        const s = useStore.getState();
        if (s.floorId !== x.floor.id) s.setFloor(x.floor.id);
        s.setSelection({ kind: 'balcony', id: x.b.id });
      }}
    >
      {g.deck && <mesh geometry={g.deck} material={sel ? selMat : deckMat} castShadow receiveShadow />}
      {g.frame && <mesh geometry={g.frame} material={frameMat} castShadow receiveShadow />}
      {g.rail && <mesh geometry={g.rail} material={railMat} castShadow receiveShadow />}
      {g.glass && <mesh geometry={g.glass} material={glass} />}
    </group>
  );
}

/** Balkongerna på våningarna som syns */
export function Balconies3D({ floorIds, glass }: { floorIds: string[]; glass: THREE.Material }) {
  const house = useStore((s) => s.house);
  const sel = useStore((s) => (s.selection?.kind === 'balcony' ? s.selection.id : null));
  return (
    <>
      {builtBalconies(house)
        .filter((x) => floorIds.includes(x.floor.id))
        .map((x) => (
          <One key={x.b.id} x={x} glass={glass} sel={sel === x.b.id} />
        ))}
    </>
  );
}
