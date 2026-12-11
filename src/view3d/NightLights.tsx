// Kvällsljus: taklamporna från elritningen (både de som räknats fram och de man ritat själv) tänds –
// ett varmt punktljus under taket och en liten lysande kupa. Rum utan lampa får en i mitten.
// Bara när det är mörkt ute. Högst 28 lampor, de i störst rum först, så att det går snabbt.
import { useMemo } from 'react';
import * as THREE from 'three';
import { floorHeight } from '../model/levels';
import { detectRooms } from '../model/rooms';
import { pointInPolygon } from '../model/geometry';
import type { Floor, House } from '../model/types';
import { electricPoints } from '../construction/electrical';
import { MM } from './build';

const shade = new THREE.MeshStandardMaterial({ color: '#fff4dc', emissive: '#ffe2a8', emissiveIntensity: 2.5, roughness: 0.4 });
const shadeGeo = new THREE.SphereGeometry(0.14, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2);

export function NightLights({ house, floors, elev, night }: { house: House; floors: Floor[]; elev: Map<string, number>; night: number }) {
  const lamps = useMemo(() => {
    const all: { x: number; y: number; z: number; area: number }[] = [];
    const points = electricPoints(house);
    for (const f of floors) {
      const fe = elev.get(f.id) ?? 0;
      const top = fe + floorHeight(f) - 60;
      const lamps = points.filter((p) => p.kind === 'lampa' && !p.out && p.floorId === f.id);
      for (const r of detectRooms(f)) {
        if (r.type === 'ute' || r.type === 'luftrum' || r.area < 1.5) continue;
        const inRoom = lamps.filter((l) => pointInPolygon(l.at, r.inner));
        // Ljuset delas mellan rummets lampor
        const share = r.area / Math.max(1, inRoom.length);
        if (inRoom.length) for (const l of inRoom) all.push({ x: l.at.x * MM, y: (fe + Math.min(l.z, floorHeight(f)) - 60) * MM, z: l.at.y * MM, area: share });
        else all.push({ x: r.label.x * MM, y: top * MM, z: r.label.y * MM, area: r.area });
      }
    }
    return all.sort((a, b) => b.area - a.area).slice(0, 28);
  }, [house, floors, elev]);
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
