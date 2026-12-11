// Kvällsljus: en tänd taklampa i varje rum (ett varmt punktljus under taket och en liten lysande kupa).
// Bara när det är mörkt ute. Högst 24 lampor, de största rummen först, så att det går snabbt.
import { useMemo } from 'react';
import * as THREE from 'three';
import { floorHeight } from '../model/levels';
import { detectRooms } from '../model/rooms';
import type { Floor } from '../model/types';
import { MM } from './build';

const shade = new THREE.MeshStandardMaterial({ color: '#fff4dc', emissive: '#ffe2a8', emissiveIntensity: 2.5, roughness: 0.4 });
const shadeGeo = new THREE.SphereGeometry(0.14, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2);

export function NightLights({ floors, elev, night }: { floors: Floor[]; elev: Map<string, number>; night: number }) {
  const lamps = useMemo(() => {
    const all: { x: number; y: number; z: number; area: number }[] = [];
    for (const f of floors) {
      const fe = elev.get(f.id) ?? 0;
      const top = fe + floorHeight(f) - 60;
      for (const r of detectRooms(f)) {
        if (r.type === 'ute' || r.type === 'luftrum' || r.area < 1.5) continue;
        all.push({ x: r.label.x * MM, y: top * MM, z: r.label.y * MM, area: r.area });
      }
    }
    return all.sort((a, b) => b.area - a.area).slice(0, 24);
  }, [floors, elev]);
  if (night <= 0) return null;
  return (
    <>
      {lamps.map((l, i) => (
        <group key={i} position={[l.x, l.y, l.z]}>
          <mesh geometry={shadeGeo} material={shade} rotation={[Math.PI, 0, 0]} />
          {/* Större rum får starkare lampa */}
          <pointLight position={[0, -0.25, 0]} color="#ffd6a0" intensity={night * Math.min(9, 3 + l.area * 0.25)} distance={Math.max(5, Math.sqrt(l.area) * 2.2)} decay={2} />
        </group>
      ))}
    </>
  );
}
