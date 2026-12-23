// Dagsljus genom fönstren: när man står inne i huset lyser varje fönster i rummet som ett mjukt ljus snett ner i rummet
// (himlens ljus, plus lite varmt ljus som studsat på golvet där solen faller in). Så blir rummet ljust och
// mjukt upplyst även i den vanliga 3D-bilden, inte bara i fotoläget.
// Ett fast antal ljus används hela tiden (de som inte behövs släcks), annars måste alla material byggas om
// varje gång man går in i ett nytt rum.
import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { floorElevations } from '../model/levels';
import { leftNormal, pointInPolygon } from '../model/geometry';
import { detectRooms, roomAt } from '../model/rooms';
import type { House, Opening, Wall } from '../model/types';
import { wallDir } from '../model/ops';
import { builtRoofWindows, roofGlass } from '../model/roofwindow';
import { MM } from './build';
import { floorAtHeight } from './Walk';

const N = 4;

interface Win {
  pos: THREE.Vector3;
  target: THREE.Vector3;
  w: number;
  h: number;
  /** Utåt från rummet (planens x, y) */
  out: { x: number; y: number };
  area: number;
}

const isGlazed = (o: Opening) => o.kind === 'fonster' || o.kind === 'skjutdorr' || o.model === 'glas';

export function WindowLight({ house, sky, sun, sunIntensity, night, overcast }: { house: House; sky: number; sun: [number, number, number]; sunIntensity: number; night: number; overcast: number }) {
  const invalidate = useThree((s) => s.invalidate);
  const lights = useRef<(THREE.SpotLight | null)[]>([]);
  const elev = useMemo(() => floorElevations(house), [house]);
  // Alla rum med sina fönster, per våning
  const rooms = useMemo(
    () =>
      house.floors.map((f) => {
        const fe = elev.get(f.id) ?? 0;
        const walls = new Map(f.walls.map((w) => [w.id, w] as [string, Wall]));
        const rs = detectRooms(f).filter((r) => r.type !== 'ute');
        return {
          floor: f,
          rooms: rs.map((r) => {
            const wins: Win[] = [];
            const wallOf: string[] = [];
            for (const o of f.openings) {
              if (!isGlazed(o) || !r.wallIds?.includes(o.wallId)) continue;
              const w = walls.get(o.wallId);
              if (!w) continue;
              const d = wallDir(w);
              const c = { x: w.a.x + d.x * o.offset, y: w.a.y + d.y * o.offset };
              let n = leftNormal(d);
              const probe = { x: c.x + n.x * (w.thickness / 2 + 150), y: c.y + n.y * (w.thickness / 2 + 150) };
              if (!pointInPolygon(probe, r.inner)) n = { x: -n.x, y: -n.y };
              const off = w.thickness / 2 + 40;
              const zc = fe + o.sill + o.height / 2;
              const p = { x: c.x + n.x * off, y: c.y + n.y * off };
              wallOf.push(o.wallId);
              wins.push({
                pos: new THREE.Vector3(p.x * MM, zc * MM, p.y * MM),
                // Ljuset faller snett ner mot golvet en bit in i rummet, som himmelsljus genom ett fönster
                target: new THREE.Vector3((p.x + n.x * 1600) * MM, fe * MM, (p.y + n.y * 1600) * MM),
                w: o.width * MM,
                h: o.height * MM,
                out: { x: -n.x, y: -n.y },
                area: o.width * o.height * 1e-6,
              });
            }
            // Takfönster: ljuset faller nästan rakt ner från öppningen i innertaket
            for (const s of builtRoofWindows(house)) {
              if (s.floor.id !== f.id || !pointInPolygon(s.rw.at, r.inner)) continue;
              const z = fe + (s.low + s.high) / 2 - 60;
              wallOf.push('tak');
              wins.push({
                pos: new THREE.Vector3(s.rw.at.x * MM, z * MM, s.rw.at.y * MM),
                target: new THREE.Vector3((s.rw.at.x + s.u.x * 400) * MM, fe * MM, (s.rw.at.y + s.u.y * 400) * MM),
                w: s.rw.width * MM,
                h: s.rw.length * MM,
                out: { x: -s.u.x, y: -s.u.y },
                area: roofGlass(s.rw),
              });
            }
            // Fönster tätt intill varandra på samma vägg slås ihop till ett ljus (mitt i glaset, med summan av ytan)
            // – färre ljus går fortare
            const groups: { wall: string; ws: Win[] }[] = [];
            wins.forEach((w, i) => {
              const g = groups.find((x) => x.wall === wallOf[i] && x.ws.some((v) => v.pos.distanceTo(w.pos) < 2.6));
              if (g) g.ws.push(w);
              else groups.push({ wall: wallOf[i], ws: [w] });
            });
            const merged: Win[] = groups.map(({ ws }) => {
              const A = ws.reduce((s, w) => s + w.area, 0);
              const avg = (f: (w: Win) => THREE.Vector3) => ws.reduce((v, w) => v.addScaledVector(f(w), w.area / A), new THREE.Vector3());
              return { ...ws[0], pos: avg((w) => w.pos), target: avg((w) => w.target), area: A };
            });
            return { room: r, wins: merged };
          }),
        };
      }),
    [house, elev],
  );
  const lastKey = useRef('');
  useEffect(() => () => {
    lastKey.current = '';
  }, []);

  useFrame(({ camera }) => {
    const p = camera.position;
    const zMm = p.y / MM;
    const f = floorAtHeight(house, zMm - 1200);
    const level = rooms.find((x) => x.floor.id === f.id);
    const at = { x: p.x / MM, y: p.z / MM };
    const fe = elev.get(f.id) ?? 0;
    const inside = level && zMm > fe - 100 && zMm < fe + 4000 ? roomAt(level.rooms.map((x) => x.room), at) : null;
    const entry = inside ? level!.rooms.find((x) => x.room.key === inside.key) : null;
    const day = Math.max(0, 1 - night);
    // Fönstren närmast först, och de största
    const wins = entry
      ? entry.wins
          .map((w) => ({ w, s: w.area / (1 + Math.hypot(w.pos.x - p.x, w.pos.z - p.z) * 0.15) }))
          .sort((a, b) => b.s - a.s)
          .slice(0, N)
          .map((x) => x.w)
      : [];
    const key = `${entry?.room.key ?? '-'}|${sky.toFixed(2)}|${sunIntensity.toFixed(2)}|${night.toFixed(2)}|${overcast}|${wins.length}`;
    if (key === lastKey.current) return;
    lastKey.current = key;
    // Solen i planen (riktning mot solen)
    const sl = Math.hypot(sun[0], sun[2]) || 1;
    const toSun = { x: sun[0] / sl, y: sun[2] / sl };
    for (let i = 0; i < N; i++) {
      const L = lights.current[i];
      if (!L) continue;
      const w = wins[i];
      if (!w || day <= 0) {
        L.intensity = 0;
        continue;
      }
      L.position.copy(w.pos);
      L.target.position.copy(w.target);
      L.target.updateMatrixWorld();
      // Himlens ljus genom fönstret, plus varmt studsljus när solen lyser in genom just det fönstret
      const facing = Math.max(0, w.out.x * toSun.x + w.out.y * toSun.y);
      const sunIn = facing * sunIntensity * overcast;
      L.intensity = day * Math.pow(w.area, 0.8) * (2.4 * sky + 3.6 * sunIn);
      L.color.setRGB(0.86 + 0.14 * sunIn, 0.9 + 0.04 * sunIn, 1 - 0.12 * sunIn);
    }
    invalidate();
  });

  return (
    <>
      {Array.from({ length: N }, (_, i) => (
        <spotLight key={i} ref={(l) => void (lights.current[i] = l)} intensity={0} angle={0.95} penumbra={1} decay={1.6} distance={8} />
      ))}
    </>
  );
}
