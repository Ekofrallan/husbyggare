// Taklamporna från elritningen (både de som räknats fram och de man ritat själv). I kök, vardagsrum, sovrum
// och kontor pendlar de i en sladd från taket, lågt över ett bord och annars så högt att man går fritt under.
// I andra rum sitter en kupa i taket. Rum utan lampa får en i mitten.
// När det är mörkt ute tänds de med ett varmt punktljus. Högst 28 lyser, de i störst rum först, så att det går snabbt.
// I läget Snygg kastar de fyra lamporna närmast kameran skuggor (möbler, väggar och dörrkarmar), och
// varje lampa har ett mjukt ljussken runt kupan.
import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { furnCorners } from '../model/furniture';
import { ceilingHeights } from '../model/roomheight';
import { detectRooms } from '../model/rooms';
import { pointInPolygon } from '../model/geometry';
import type { Floor, House, RoomType } from '../model/types';
import { electricPoints } from '../construction/electrical';
import { MM } from './build';

const shade = new THREE.MeshStandardMaterial({ color: '#fff4dc', emissive: '#ffe2a8', emissiveIntensity: 2.5, roughness: 0.4 });
const shadeOff = new THREE.MeshStandardMaterial({ color: '#f4f1ea', roughness: 0.4 });
const pendantMat = new THREE.MeshStandardMaterial({ color: '#2b2b2b', roughness: 0.55, metalness: 0.2 });
const pendantInner = new THREE.MeshStandardMaterial({ color: '#f7f4ec', roughness: 0.6, side: THREE.BackSide });
/** Rum där taklampan pendlar */
const PENDANT_ROOMS = new Set<RoomType>(['vardagsrum', 'kok', 'sovrum', 'kontor']);
const TABLES = new Set(['matbord', 'matbordrunt', 'soffbord', 'soffbordrunt']);
/** Skärmens höjd (m) och hur långt lampan hänger ner som mest (mm) */
const SHADE_H = 0.22;
const MAX_DROP = 1500;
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
  /** Lampans höjd: kupan i taket, eller pendelns underkant */
  y: number;
  z: number;
  area: number;
  /** Pendel: takets höjd */
  top: number | null;
  /** Höjd över golvet (m) */
  over: number;
  /** Det står redan en taklampa (möbel) här, eller lampan visas inte */
  bare: boolean;
}

// En lampa som sitter högt (högt vardagsrum) behöver lysa starkare för att nå golvet
const strength = (l: Lamp, night: number) => night * Math.min(9, 3 + l.area * 0.25) * Math.min(2.5, Math.max(1, l.over / 2.6) ** 1.5);
const reach = (l: Lamp) => Math.max(5, Math.sqrt(l.area) * 2.2, l.over * 2.2);
/** Ljuskällans avstånd under lampans höjd (strax under pendelns skärm) */
const below = (l: Lamp) => (l.top === null ? 0.25 : 0.03);

/** Alla pendlar i två kroppar: sladd, takkopp och skärm, och skärmens vita insida */
function pendantGeometry(lamps: Lamp[]) {
  const dark: THREE.BufferGeometry[] = [];
  const inner: THREE.BufferGeometry[] = [];
  for (const l of lamps) {
    if (l.top === null || l.bare) continue;
    const add = (list: THREE.BufferGeometry[], g: THREE.BufferGeometry, y: number) => list.push(g.translate(l.x, y, l.z));
    const shade = () => new THREE.CylinderGeometry(0.05, 0.22, SHADE_H, 28, 1, true);
    const y0 = l.y + SHADE_H;
    add(dark, new THREE.CylinderGeometry(0.004, 0.004, Math.max(0.01, l.top - y0), 6), (l.top + y0) / 2);
    add(dark, new THREE.CylinderGeometry(0.05, 0.05, 0.03, 16), l.top - 0.015);
    add(dark, new THREE.CylinderGeometry(0.02, 0.05, 0.05, 16), y0 + 0.025);
    add(dark, shade(), l.y + SHADE_H / 2);
    add(inner, shade(), l.y + SHADE_H / 2);
  }
  const merge = (list: THREE.BufferGeometry[]) => {
    const g = list.length ? mergeGeometries(list, false) : null;
    list.forEach((x) => x.dispose());
    return g;
  };
  return { dark: merge(dark), inner: merge(inner) };
}

export function NightLights({ house, floors, elev, night, shadows, fixtures }: { house: House; floors: Floor[]; elev: Map<string, number>; night: number; shadows?: boolean; fixtures?: boolean }) {
  const all = useMemo(() => {
    const all: Lamp[] = [];
    const points = electricPoints(house);
    const height = ceilingHeights(house);
    for (const f of floors) {
      const fe = elev.get(f.id) ?? 0;
      const furn = f.furniture ?? [];
      const tables = furn.filter((x) => TABLES.has(x.type)).map((x) => furnCorners(x));
      const own = furn.filter((x) => x.type === 'taklampa');
      const make = (at: { x: number; y: number }, type: RoomType, area: number) => {
        const h = height(f, at);
        const pos = { x: at.x * MM, z: at.y * MM, area };
        // En egen lampa från möbellistan på samma plats: bara ljuset, vid dess skärm
        const mine = own.find((x) => Math.hypot(x.center.x - at.x, x.center.y - at.y) < 600);
        if (mine) return all.push({ ...pos, y: (fe + (mine.z ?? 0)) * MM, top: (fe + h) * MM, over: (mine.z ?? 0) * MM, bare: true });
        const low = tables.some((t) => pointInPolygon(at, t)) ? 1500 : 2050;
        const under = Math.max(low, h - MAX_DROP);
        if (fixtures && PENDANT_ROOMS.has(type) && h - under > 300) all.push({ ...pos, y: (fe + under) * MM, top: (fe + h) * MM, over: under * MM, bare: false });
        else all.push({ ...pos, y: (fe + h - (fixtures ? 5 : 60)) * MM, top: null, over: h * MM, bare: false });
      };
      const lamps = points.filter((p) => p.kind === 'lampa' && !p.out && p.floorId === f.id);
      for (const r of detectRooms(f)) {
        if (r.type === 'ute' || r.type === 'luftrum' || r.area < 1.5) continue;
        const inRoom = lamps.filter((l) => pointInPolygon(l.at, r.inner));
        // Ljuset delas mellan rummets lampor
        const share = r.area / Math.max(1, inRoom.length);
        if (inRoom.length) for (const l of inRoom) make(l.at, r.type, share);
        else make(r.label, r.type, r.area);
      }
    }
    return all.sort((a, b) => b.area - a.area);
  }, [house, floors, elev, fixtures]);
  /** Lamporna som lyser */
  const lamps = useMemo(() => all.slice(0, 28), [all]);
  const pendants = useMemo(() => pendantGeometry(all), [all]);
  useEffect(
    () => () => {
      pendants.dark?.dispose();
      pendants.inner?.dispose();
    },
    [pendants],
  );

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
        L.position.set(l.x, l.y - below(l), l.z);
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

  const body = fixtures && (
    <>
      {pendants.dark && <mesh geometry={pendants.dark} material={pendantMat} />}
      {pendants.inner && <mesh geometry={pendants.inner} material={pendantInner} />}
      {all.map((l, i) => (l.top !== null || (night > 0 && i < lamps.length) ? null : <mesh key={i} geometry={shadeGeo} material={shadeOff} position={[l.x, l.y, l.z]} rotation={[Math.PI, 0, 0]} />))}
    </>
  );
  if (night <= 0) return body || null;
  return (
    <>
      {body}
      {lamps.map((l, i) => (
        <group key={i} position={[l.x, l.y, l.z]}>
          {/* Kupan i taket, eller glödlampan i pendelns skärm */}
          {l.top === null ? (
            <mesh geometry={shadeGeo} material={shade} rotation={[Math.PI, 0, 0]} />
          ) : (
            !l.bare && <mesh geometry={shadeGeo} material={shade} position={[0, 0.07, 0]} rotation={[Math.PI, 0, 0]} scale={0.45} />
          )}
          {/* Större rum får starkare lampa */}
          <pointLight ref={(L) => void (plain.current[i] = L)} position={[0, -below(l), 0]} color="#ffd6a0" intensity={strength(l, night)} distance={reach(l)} decay={2} />
          {shadows && (
            <sprite position={[0, l.top === null ? -0.1 : 0, 0]} scale={[1.2, 1.2, 1]} renderOrder={5}>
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
