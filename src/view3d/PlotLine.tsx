// Tomtgränsen i 3D: ett smalt band på marken som följer lutningen, och en gränspinne i varje hörn.
import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { plotPoly } from '../model/plot';
import { terrain } from '../model/terrain';
import type { House } from '../model/types';
import { MM } from './build';

const W = 60; // bandets bredd (mm)
const LIFT = 25; // över marken, så att bandet syns ovanpå gräs och grus

export function PlotLine({ house }: { house: House }) {
  const pts = plotPoly(house);
  const slope = terrain(house);
  const geo = useMemo(() => {
    if (!pts) return null;
    const h = (x: number, y: number) => ((slope ? slope.at({ x, y }) : 0) + LIFT) * MM;
    const pos: number[] = [];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length];
      const l = Math.hypot(b.x - a.x, b.y - a.y);
      if (l < 1) continue;
      const n = { x: (-(b.y - a.y) / l) * (W / 2), y: ((b.x - a.x) / l) * (W / 2) };
      const steps = Math.max(1, Math.ceil(l / 1000));
      for (let k = 0; k < steps; k++) {
        const p = { x: a.x + ((b.x - a.x) * k) / steps, y: a.y + ((b.y - a.y) * k) / steps };
        const q = { x: a.x + ((b.x - a.x) * (k + 1)) / steps, y: a.y + ((b.y - a.y) * (k + 1)) / steps };
        const v = [
          [p.x + n.x, p.y + n.y],
          [p.x - n.x, p.y - n.y],
          [q.x - n.x, q.y - n.y],
          [q.x + n.x, q.y + n.y],
        ].map(([x, y]) => [x * MM, h(x, y), y * MM]);
        for (const idx of [0, 1, 2, 0, 2, 3]) pos.push(...v[idx]);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.computeVertexNormals();
    return g;
  }, [pts, slope]);
  useEffect(() => () => geo?.dispose(), [geo]);
  if (!pts || !geo) return null;
  return (
    <group>
      <mesh geometry={geo} renderOrder={1}>
        <meshStandardMaterial color="#f2f0e6" roughness={0.9} side={THREE.DoubleSide} polygonOffset polygonOffsetFactor={-2} />
      </mesh>
      {pts.map((p, i) => {
        const y = (slope ? slope.at(p) : 0) * MM;
        return (
          <group key={i} position={[p.x * MM, y, p.y * MM]}>
            <mesh position={[0, 0.3, 0]} castShadow>
              <cylinderGeometry args={[0.025, 0.025, 0.6, 8]} />
              <meshStandardMaterial color="#e9e6dc" roughness={0.7} />
            </mesh>
            <mesh position={[0, 0.55, 0]}>
              <cylinderGeometry args={[0.027, 0.027, 0.1, 8]} />
              <meshStandardMaterial color="#d9572b" roughness={0.6} />
            </mesh>
          </group>
        );
      })}
    </group>
  );
}
