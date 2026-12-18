// Kvällsljus: taklamporna från elritningen (både de som räknats fram och de man ritat själv) tänds –
// ett varmt punktljus under taket och en liten lysande kupa. Rum utan lampa får en i mitten.
// Bara när det är mörkt ute. Högst 28 lampor, de i störst rum först, så att det går snabbt.
// I läget Snygg kastar de fyra lamporna närmast kameran skuggor (möbler, väggar och dörrkarmar), och
// varje lampa har ett mjukt ljussken runt kupan.
import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { floorHeight } from '../model/levels';
import { detectRooms } from '../model/rooms';
import { pointInPolygon } from '../model/geometry';
import type { Floor, House } from '../model/types';
import { electricPoints } from '../construction/electrical';
import { MM } from './build';

const shade = new THREE.MeshStandardMaterial({ color: '#fff4dc', emissive: '#ffe2a8', emissiveIntensity: 2.5, roughness: 0.4 });
const shadeGeo = new THREE.SphereGeometry(0.14, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2);

/** Mjukt ljussken: en rund, varm gradient som alltid vänds mot kameran */
let glowTex: THREE.Texture | null = null;
function glowTexture() {
  if (glowTex) return glowTex;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grd.addColorStop(0, 'rgba(255,236,200,1)');
  grd.addColorStop(0.18, 'rgba(255,214,160,0.55)');
  grd.addColorStop(0.5, 'rgba(255,200,140,0.12)');
  grd.addColorStop(1, 'rgba(255,190,130,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 128, 128);
  glowTex = new THREE.CanvasTexture(c);
  glowTex.colorSpace = THREE.SRGBColorSpace;
  return glowTex;
}

/** Antal lampor som kastar skuggor samtidigt (varje kostar sex extra bilder av huset när skuggan räknas om) */
const SHADOW_N = 4;

interface Lamp {
  x: number;
  y: number;
  z: number;
  area: number;
}

const strength = (l: Lamp, night: number) => night * Math.min(9, 3 + l.area * 0.25);
const reach = (l: Lamp) => Math.max(5, Math.sqrt(l.area) * 2.2);

export function NightLights({ house, floors, elev, night, shadows }: { house: House; floors: Floor[]; elev: Map<string, number>; night: number; shadows?: boolean }) {
  const lamps = useMemo(() => {
    const all: Lamp[] = [];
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

  const plain = useRef<(THREE.PointLight | null)[]>([]);
  const pool = useRef<(THREE.PointLight | null)[]>([]);
  const state = useRef({ key: '', refresh: 0 });

  // Välj de lampor som är närmast kameran och flytta skugglamporna dit. Skuggorna räknas bara om när
  // lamporna byts, när huset ändras och några gånger strax efteråt (3D-modeller som laddas in sent).
  useFrame(({ camera, invalidate }) => {
    if (!shadows || night <= 0) return;
    const cp = camera.position;
    const pick = lamps
      .map((l, i) => ({ i, d: Math.hypot(l.x - cp.x, (l.y - cp.y) * 1.5, l.z - cp.z) }))
      .sort((a, b) => a.d - b.d)
      .slice(0, SHADOW_N)
      .map((p) => p.i)
      .sort((a, b) => a - b);
    const key = pick.join(',');
    const st = state.current;
    if (key !== st.key) {
      st.key = key;
      st.refresh = 8;
      plain.current.forEach((L, i) => L && (L.intensity = pick.includes(i) ? 0 : strength(lamps[i], night)));
      pool.current.forEach((L, k) => {
        if (!L) return;
        const l = lamps[pick[k]];
        if (!l) {
          L.intensity = 0;
          return;
        }
        L.position.set(l.x, l.y - 0.25, l.z);
        L.intensity = strength(l, night);
        L.distance = reach(l);
        L.shadow.camera.far = reach(l);
        L.shadow.camera.updateProjectionMatrix();
      });
    }
    if (st.refresh > 0) {
      st.refresh--;
      pool.current.forEach((L) => L && (L.shadow.needsUpdate = true));
      invalidate();
    }
  });
  // Ny lista med lampor (huset ändrat): välj om och räkna om skuggorna
  useMemo(() => {
    state.current.key = '';
  }, [lamps, night]);

  if (night <= 0) return null;
  return (
    <>
      {lamps.map((l, i) => (
        <group key={i} position={[l.x, l.y, l.z]}>
          <mesh geometry={shadeGeo} material={shade} rotation={[Math.PI, 0, 0]} />
          {/* Större rum får starkare lampa */}
          <pointLight ref={(L) => void (plain.current[i] = L)} position={[0, -0.25, 0]} color="#ffd6a0" intensity={strength(l, night)} distance={reach(l)} decay={2} />
          {shadows && (
            <sprite position={[0, -0.1, 0]} scale={[1.2, 1.2, 1]} renderOrder={5}>
              <spriteMaterial map={glowTexture()} color="#ffffff" transparent opacity={0.9 * night} depthWrite={false} blending={THREE.AdditiveBlending} toneMapped={false} />
            </sprite>
          )}
        </group>
      ))}
      {shadows &&
        Array.from({ length: SHADOW_N }, (_, k) => (
          <pointLight
            key={`s${k}`}
            ref={(L) => {
              pool.current[k] = L;
              if (L) {
                L.shadow.autoUpdate = false;
                L.shadow.mapSize.set(512, 512);
                L.shadow.bias = -0.002;
                L.shadow.normalBias = 0.03;
                L.shadow.radius = 3;
                L.shadow.camera.near = 0.15;
              }
            }}
            color="#ffd6a0"
            intensity={0}
            decay={2}
            castShadow
          />
        ))}
    </>
  );
}
