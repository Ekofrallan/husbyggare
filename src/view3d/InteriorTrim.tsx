// Golvlister och taklister runt varje rum. Följer rummets insida, hoppar över dörröppningar (golvlist)
// och kanter mot räcken och zongränser. Taklist bara där taket är plant i full höjd.
import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { ceilingAt } from '../model/ceiling';
import { floorElevations, floorHeight } from '../model/levels';
import { roofModel } from '../model/roof';
import type { Room } from '../model/rooms';
import { withStairOpenings } from '../model/stairpass';
import type { Floor, House, Point } from '../model/types';
import { MM } from './build';

const trimMat = new THREE.MeshStandardMaterial({ color: '#f4f3ef', roughness: 0.6 });
const unit = new THREE.BoxGeometry(1, 1, 1);

/** Låda längs en kant a→b: från t0 till t1 (mm), höjd z0–z1, djup d in i rummet (n = inåt) */
function strip(a: Point, u: Point, n: Point, t0: number, t1: number, z0: number, z1: number, d: number) {
  const tm = (t0 + t1) / 2;
  // Baksidan går en bit in i väggen, så att ingen glipa lyser igenom i överkanten
  const back = 6;
  const c = { x: a.x + u.x * tm + n.x * ((d - back) / 2), y: a.y + u.y * tm + n.y * ((d - back) / 2) };
  // Högerhänt system: annars vänds lådan ut och in
  const flip = u.x * n.y - u.y * n.x > 0 ? 1 : -1;
  const m = new THREE.Matrix4()
    .makeBasis(new THREE.Vector3(u.x * flip, 0, u.y * flip), new THREE.Vector3(0, 1, 0), new THREE.Vector3(n.x, 0, n.y))
    .scale(new THREE.Vector3((t1 - t0) * MM, (z1 - z0) * MM, (d + back) * MM))
    .setPosition(c.x * MM, ((z0 + z1) / 2) * MM, c.y * MM);
  return unit.clone().applyMatrix4(m);
}

export function InteriorTrim({ house, floor, rooms, cut }: { house: House; floor: Floor; rooms: Room[]; cut?: number }) {
  const geo = useMemo(() => {
    const fl = withStairOpenings(house, floor);
    const H = floorHeight(floor);
    const rm = roofModel(house);
    const fe = floorElevations(house).get(floor.id) ?? 0;
    const parts: THREE.BufferGeometry[] = [];
    for (const r of rooms) {
      if (r.type === 'ute' || r.type === 'luftrum') continue;
      const P = r.inner;
      // Rummets omloppsriktning avgör åt vilket håll "inåt" är
      let A = 0;
      for (let i = 0; i < P.length; i++) {
        const p = P[i], q = P[(i + 1) % P.length];
        A += p.x * q.y - q.x * p.y;
      }
      const sgn = A > 0 ? 1 : -1;
      for (let i = 0; i < P.length; i++) {
        if (r.railEdges?.[i] || r.zoneEdges?.[i]) continue;
        const a = P[i], b = P[(i + 1) % P.length];
        const L = Math.hypot(b.x - a.x, b.y - a.y);
        if (L < 150) continue;
        const u = { x: (b.x - a.x) / L, y: (b.y - a.y) / L };
        const n = { x: -u.y * sgn, y: u.x * sgn };
        // Dörrar och öppningar längs kanten: glapp i golvlisten
        const gaps: [number, number][] = [];
        for (const o of fl.openings) {
          if (o.kind === 'fonster') continue;
          const w = fl.walls.find((x) => x.id === o.wallId);
          if (!w) continue;
          const wl = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y) || 1;
          const c = { x: w.a.x + ((w.b.x - w.a.x) / wl) * o.offset, y: w.a.y + ((w.b.y - w.a.y) / wl) * o.offset };
          const rel = { x: c.x - a.x, y: c.y - a.y };
          const t = rel.x * u.x + rel.y * u.y;
          const off = Math.abs(rel.x * n.x + rel.y * n.y);
          if (off > w.thickness / 2 + 30 || t < -o.width / 2 || t > L + o.width / 2) continue;
          // Dörren måste gå längs kanten (inte tvärs)
          const wu = { x: (w.b.x - w.a.x) / wl, y: (w.b.y - w.a.y) / wl };
          if (Math.abs(wu.x * u.x + wu.y * u.y) < 0.9) continue;
          gaps.push([t - o.width / 2 - 56, t + o.width / 2 + 56]);
        }
        gaps.sort((x, y) => x[0] - y[0]);
        let s = 0;
        const zTop = Math.min(56, cut ?? Infinity);
        for (const [g0, g1] of [...gaps, [L, L] as [number, number]]) {
          if (g0 - s > 30) parts.push(strip(a, u, n, Math.max(0, s), Math.min(L, g0), 0, zTop, 12));
          s = Math.max(s, g1);
        }
        // Taklist där taket är plant i full höjd
        if (cut === undefined) {
          let flat = true;
          if (rm)
            for (const t of [0.1, 0.5, 0.9]) {
              const p = { x: a.x + u.x * L * t + n.x * 100, y: a.y + u.y * L * t + n.y * 100 };
              const z = ceilingAt(rm, floor, fe, p);
              if (z !== null && z - fe < H - 20) flat = false;
            }
          if (flat) parts.push(strip(a, u, n, 0, L, H - 48, H - 3, 30));
        }
      }
    }
    if (!parts.length) return null;
    const g = mergeGeometries(parts, false);
    parts.forEach((p) => p.dispose());
    return g;
  }, [house, floor, rooms, cut]);
  useEffect(() => () => geo?.dispose(), [geo]);
  return geo ? <mesh geometry={geo} material={trimMat} receiveShadow /> : null;
}
