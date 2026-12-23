// Takfönstren i 3D: karm med plåt runt om, glas, och de vita sidorna ner till innertaket (ljusschaktet).
import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import type { RoofModel } from '../model/roof';
import { ROOF_WINDOW_FRAME, shaftBottom, type RoofWin } from '../model/roofwindow';
import { planeZ } from '../model/ceiling';
import { useStore } from '../store';
import { MM } from './build';

const box = new THREE.BoxGeometry(1, 1, 1);
const metal = new THREE.MeshStandardMaterial({ color: '#3b4046', roughness: 0.55, metalness: 0.4 });
const wood = new THREE.MeshStandardMaterial({ color: '#f4f2ec', roughness: 0.6 });
const inside = new THREE.MeshStandardMaterial({ color: '#f6f5f1', roughness: 0.95, side: THREE.DoubleSide });
const selected = new THREE.MeshStandardMaterial({ color: '#2f6fde', roughness: 0.6 });

export function RoofWindows3D({ wins, model, glass }: { wins: RoofWin[]; model: RoofModel; glass: THREE.Material }) {
  const sel = useStore((s) => (s.selection?.kind === 'roofwin' ? s.selection.id : null));
  return (
    <>
      {wins.map((w) => (
        <One key={w.rw.id} w={w} model={model} glass={glass} sel={sel === w.rw.id} />
      ))}
    </>
  );
}

function One({ w, model, glass, sel }: { w: RoofWin; model: RoofModel; glass: THREE.Material; sel: boolean }) {
  // Fönstrets eget system: x längs takfoten, y rakt ut från taket, z nedför takfallet
  const matrix = useMemo(() => {
    const Y = new THREE.Vector3(w.n.x, w.n.z, w.n.y).normalize();
    const X = new THREE.Vector3(w.a.x, 0, w.a.y);
    const Z = new THREE.Vector3().crossVectors(X, Y).normalize();
    return new THREE.Matrix4().makeBasis(X, Y, Z).setPosition(w.c.x * MM, w.c.z * MM, w.c.y * MM);
  }, [w]);
  const W = w.rw.width * MM;
  const L = w.rw.length * MM;
  const f = ROOF_WINDOW_FRAME * MM;
  // Sidorna från taket rakt ner till innertaket, i korta bitar så att de följer ett innertak som byter lutning
  const shaft = useMemo(() => {
    const pos: number[] = [];
    const N = 12;
    w.hole.forEach((p, i) => {
      const q = w.hole[(i + 1) % 4];
      for (let k = 0; k < N; k++) {
        const at = (t: number) => ({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t });
        const A = at(k / N), B = at((k + 1) / N);
        const v = (r: { x: number; y: number }, z: number) => [r.x * MM, z * MM, r.y * MM];
        const [a1, b1] = [v(A, planeZ(w.poly!, A)! - 2), v(B, planeZ(w.poly!, B)! - 2)];
        const [a0, b0] = [v(A, shaftBottom(model, w, A) - 4), v(B, shaftBottom(model, w, B) - 4)];
        pos.push(...a0, ...b0, ...b1, ...a0, ...b1, ...a1);
      }
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.computeVertexNormals();
    return g;
  }, [w, model]);
  useEffect(() => () => shaft.dispose(), [shaft]);
  // Karmen får inte sticka ut under innertaket – under ett snedtak är det bara några centimeter dit
  const depth = useMemo(() => Math.max(5, Math.min(70, Math.min(...w.hole.map((p) => planeZ(w.poly!, p)! - shaftBottom(model, w, p))) * w.n.z - 6)) * MM, [w, model]);
  // Fyra lister runt en öppning: b × l utvändigt, listens bredd t, från y0 till y1
  const rim = (key: string, b: number, l: number, t: number, y0: number, y1: number, m: THREE.Material) =>
    [
      { p: [0, (y0 + y1) / 2, l / 2 - t / 2], s: [b, y1 - y0, t] },
      { p: [0, (y0 + y1) / 2, -l / 2 + t / 2], s: [b, y1 - y0, t] },
      { p: [b / 2 - t / 2, (y0 + y1) / 2, 0], s: [t, y1 - y0, l - 2 * t] },
      { p: [-b / 2 + t / 2, (y0 + y1) / 2, 0], s: [t, y1 - y0, l - 2 * t] },
    ].map((x, i) => <mesh key={key + i} geometry={box} material={m} position={x.p as [number, number, number]} scale={x.s as [number, number, number]} castShadow receiveShadow />);
  return (
    <group
      onClick={(e) => {
        if (e.delta > 4) return;
        e.stopPropagation();
        const s = useStore.getState();
        if (s.floorId !== w.floor.id) s.setFloor(w.floor.id);
        s.setSelection({ kind: 'roofwin', id: w.rw.id });
      }}
    >
      <group matrix={matrix} matrixAutoUpdate={false}>
        {/* Intäckningsplåten: en bred krage på pannorna, sedan karmens plåtklädda utsida */}
        {rim('k', W + 0.2, L + 0.2, 0.12, -0.01, 0.04, metal)}
        {rim('p', W, L, f * 0.75, 0, 0.085, sel ? selected : metal)}
        {/* Karm och båge inifrån */}
        {rim('b', W, L, f, -depth, 0.05, wood)}
        <mesh geometry={box} material={glass} position={[0, 0.045, 0]} scale={[W - 2 * f, 0.012, L - 2 * f]} />
      </group>
      <mesh geometry={shaft} material={inside} receiveShadow />
    </group>
  );
}
