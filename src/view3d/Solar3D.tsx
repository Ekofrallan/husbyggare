// Solpanelerna i 3D: svart glas med tunna celler, i en smal ram på skenor över takpannorna.
import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { SolarGroup } from '../model/solar';
import { useStore } from '../store';
import { VIEWER } from '../viewer';
import { MM } from './build';

let cells: THREE.CanvasTexture | null = null;
/** 6 × 18 halva celler med tunna ljusa linjer */
function cellTexture() {
  if (cells) return cells;
  const c = document.createElement('canvas');
  c.width = 384;
  c.height = 600;
  const g = c.getContext('2d')!;
  g.fillStyle = '#0a0d14';
  g.fillRect(0, 0, 384, 600);
  const [w, h] = [384 / 6, 600 / 18];
  for (let i = 0; i < 6; i++)
    for (let j = 0; j < 18; j++) {
      g.fillStyle = '#121826';
      g.fillRect(i * w + 1.5, j * h + 1.5 + (j < 9 ? -1 : 1), w - 3, h - 3);
      g.fillStyle = 'rgba(150,165,190,0.16)';
      for (let k = 1; k < 6; k++) g.fillRect(i * w + (k * w) / 6, j * h + 2, 1, h - 4);
    }
  cells = new THREE.CanvasTexture(c);
  cells.colorSpace = THREE.SRGBColorSpace;
  cells.anisotropy = 8;
  return cells;
}

/** Glaset ligger tätt över ramen: rita det alltid framför, annars flimrar det på håll */
const NEAR = { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8 };

/* Ramen är helt matt: annars glimmar lamporna inomhus i dess kanter på kvällen */
let mats: { glass: THREE.Material; glassSel: THREE.Material; frame: THREE.Material; selected: THREE.Material } | null = null;
const materials = () =>
  (mats ??= {
    glass: new THREE.MeshStandardMaterial({ map: cellTexture(), roughness: 0.3, metalness: 0.1, ...NEAR }),
    glassSel: new THREE.MeshStandardMaterial({ map: cellTexture(), roughness: 0.3, metalness: 0.1, emissive: '#1f4a94', ...NEAR }),
    frame: new THREE.MeshStandardMaterial({ color: '#15171b', roughness: 1, metalness: 0 }),
    selected: new THREE.MeshStandardMaterial({ color: '#2f6fde', roughness: 0.5 }),
  });

export function Solar3D({ groups }: { groups: SolarGroup[] }) {
  const sel = useStore((s) => (s.selection?.kind === 'solar' ? s.selection.id : null));
  return (
    <>
      {groups.map((g) => (g.on.length ? <Group key={g.f.id} g={g} sel={sel === g.f.id} /> : null))}
    </>
  );
}

function Group({ g, sel }: { g: SolarGroup; sel: boolean }) {
  const geo = useMemo(() => {
    const V = (p: { x: number; y: number; z: number }) => new THREE.Vector3(p.x * MM, p.z * MM, p.y * MM);
    const N = V(g.n).normalize();
    const glass: THREE.BufferGeometry[] = [];
    const frame: THREE.BufferGeometry[] = [];
    for (const p of g.on) {
      const [bl, br, , tl] = p.corners.map(V);
      const X = br.clone().sub(bl), Z = bl.clone().sub(tl);
      const [w, l] = [X.length(), Z.length()];
      const at = (up: number) => new THREE.Matrix4().makeBasis(X.clone().normalize(), N, Z.clone().normalize()).setPosition(V(p.c).addScaledVector(N, up));
      const box = (b: number, h: number, d: number, up: number) => new THREE.BoxGeometry(b, h, d).applyMatrix4(at(up));
      frame.push(box(w, 0.03, l, -0.025));
      const top = new THREE.PlaneGeometry(w - 0.024, l - 0.024).rotateX(-Math.PI / 2);
      // Cellerna ligger alltid längs panelens långsida
      if (g.f.lying) {
        const uv = top.getAttribute('uv') as THREE.BufferAttribute;
        for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getY(i), uv.getX(i));
      }
      glass.push(top.applyMatrix4(at(0.001)));
      // Skenor längs raden, och ben när panelerna är uppställda
      for (const k of [-0.27, 0.27]) {
        const rail = new THREE.BoxGeometry(w + 0.02, 0.04, 0.04).translate(0, 0, k * l);
        frame.push(rail.applyMatrix4(at(-0.052)));
        if (g.rack) {
          const h = 0.09 + (0.5 - k) * l * Math.sin((g.tilt * Math.PI) / 180);
          for (const x of [-0.4, 0.4]) {
            const q = new THREE.Vector3(x * w, -0.07, k * l).applyMatrix4(at(0));
            frame.push(new THREE.BoxGeometry(0.04, h, 0.04).translate(q.x, q.y - h / 2, q.z));
          }
        }
      }
    }
    const out = { glass: mergeGeometries(glass, false)!, frame: mergeGeometries(frame, false)! };
    for (const x of [...glass, ...frame]) x.dispose();
    return out;
  }, [g]);
  useEffect(
    () => () => {
      geo.glass.dispose();
      geo.frame.dispose();
    },
    [geo],
  );
  const m = materials();
  return (
    <group
      onClick={(e) => {
        if (e.delta > 4 || VIEWER) return;
        e.stopPropagation();
        useStore.setState({ tool: 'solceller', selection: { kind: 'solar', id: g.f.id } });
      }}
    >
      <mesh geometry={geo.frame} material={sel ? m.selected : m.frame} castShadow receiveShadow />
      <mesh geometry={geo.glass} material={sel ? m.glassSel : m.glass} receiveShadow />
    </group>
  );
}
