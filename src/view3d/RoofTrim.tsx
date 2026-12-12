// Takets detaljer i 3D: takfotsbrädor, vindskivor, nockpannor, hängrännor, stuprör och plåt (se model/rooftrim.ts).
import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import type { RoofModel } from '../model/roof';
import { roofTrim, type P3, type TrimEdge } from '../model/rooftrim';
import type { House, Point } from '../model/types';
import { MM } from './build';

const box = new THREE.BoxGeometry(1, 1, 1);
const pipe = new THREE.CylinderGeometry(1, 1, 1, 12);
const ridgeGeo = new THREE.CylinderGeometry(1, 1, 1, 10, 1, false, Math.PI / 2, Math.PI);
// Halvrund ränna, öppen uppåt (geometrins x = ut, z = upp efter vridningen nedan)
const gutterGeo = new THREE.CylinderGeometry(1, 1, 1, 12, 1, true, Math.PI / 2, Math.PI);

const mats = new Map<string, THREE.MeshStandardMaterial>();
function mat(color: string, metal = false) {
  const k = color + (metal ? 'm' : '');
  let m = mats.get(k);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color, roughness: metal ? 0.45 : 0.8, metalness: metal ? 0.35 : 0, side: THREE.DoubleSide });
    mats.set(k, m);
  }
  return m;
}

const V = (p: P3) => new THREE.Vector3(p.x * MM, p.z * MM, p.y * MM);
const H = (p: Point) => new THREE.Vector3(p.x, 0, p.y).normalize();

/** Matris för en låda/cylinder längs a→b: x = längs, y = "upp" vinkelrätt mot kanten, z = ut */
function along(a: THREE.Vector3, b: THREE.Vector3, out: THREE.Vector3) {
  let X = b.clone().sub(a).normalize();
  let Y = new THREE.Vector3().crossVectors(out, X);
  if (Y.y < 0) {
    X = X.negate();
    Y = new THREE.Vector3().crossVectors(out, X);
  }
  return { X, Y: Y.normalize(), Z: out.clone() };
}

interface Piece {
  m: THREE.Matrix4;
  geo: THREE.BufferGeometry;
  mat: THREE.Material;
}

/** Bräda längs en takkant: höjd h (mm, vinkelrätt mot kanten), tjocklek t, överkant `above` mm över kanten */
function board(e: TrimEdge, h: number, t: number, above: number, material: THREE.Material): Piece {
  const A = V(e.a), B = V(e.b);
  const { X, Y, Z } = along(A, B, H(e.out));
  const len = A.distanceTo(B) + t * 2 * MM;
  const c = A.clone().add(B).multiplyScalar(0.5).addScaledVector(Z, (t / 2 + 2) * MM).addScaledVector(Y, (above - h / 2) * MM);
  const m = new THREE.Matrix4().makeBasis(X, Y, Z).scale(new THREE.Vector3(len, h * MM, t * MM)).setPosition(c);
  return { m, geo: box, mat: material };
}

/** Cylinder (rör) mellan två punkter */
function tube(a: THREE.Vector3, b: THREE.Vector3, r: number, material: THREE.Material): Piece | null {
  const d = b.clone().sub(a);
  const len = d.length();
  if (len < 1e-4) return null;
  const Y = d.normalize();
  const X = Math.abs(Y.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0).cross(Y).normalize();
  const Z = new THREE.Vector3().crossVectors(X, Y);
  const m = new THREE.Matrix4().makeBasis(X, Y, Z).scale(new THREE.Vector3(r * MM, len, r * MM)).setPosition(a.clone().add(b).multiplyScalar(0.5));
  return { m, geo: pipe, mat: material };
}

/** Färg på rännor och stuprör efter takets färg: svart, tegelröd eller galvad plåt */
function metalColor(roof: string) {
  const c = new THREE.Color(roof);
  const lum = 0.299 * c.r + 0.587 * c.g + 0.114 * c.b;
  if (c.r > c.g * 1.5 && c.r > 0.2) return '#7a2d23';
  if (lum < 0.3) return '#2b2d30';
  return '#a4a9ad';
}

const TRIM = '#f3f2ee';

export function RoofTrim({ house, model, roofColor }: { house: House; model: RoofModel; roofColor: string }) {
  const pieces = useMemo(() => {
    const t = roofTrim(house, model);
    const out: Piece[] = [];
    const trim = mat(TRIM);
    const metal = mat(metalColor(roofColor), true);
    const cap = mat(new THREE.Color(roofColor).multiplyScalar(0.85).getStyle());
    // Takfotsbräda och vindskivor täcker takets kant (så att taket inte ser ut som ett papper från sidan)
    for (const e of t.eaves) out.push(board(e, 200, 25, 25, trim));
    for (const e of t.tops) out.push(board(e, 200, 25, 40, trim));
    for (const e of t.verges) out.push(board(e, 220, 25, 45, trim));
    // Nockpannor längs nock och grater
    for (const r of t.ridges) {
      const A = V(r.a), B = V(r.b);
      const X0 = B.clone().sub(A);
      const len = X0.length();
      if (len < 1e-4) continue;
      const Yax = X0.normalize();
      // Halvcylindern: rundade sidan upp (geometrins z ska peka upp)
      let Xg = new THREE.Vector3().crossVectors(Yax, new THREE.Vector3(0, 1, 0));
      if (Xg.lengthSq() < 1e-6) Xg = new THREE.Vector3(1, 0, 0);
      Xg.normalize();
      const Zg = new THREE.Vector3().crossVectors(Xg, Yax).normalize();
      if (Zg.y < 0) Xg.negate(), Zg.negate();
      // Pannans kanter vilar på takfallen: sänks så mycket som taket faller på halva bredden
      const w = 0.15;
      const drop = Math.min(0.25, w * r.slope);
      const m = new THREE.Matrix4()
        .makeBasis(Xg, Yax, Zg.clone().negate())
        .scale(new THREE.Vector3(w, len + 0.1, drop + 0.08))
        .setPosition(A.clone().add(B).multiplyScalar(0.5).addScaledVector(Zg, -drop));
      out.push({ m, geo: ridgeGeo, mat: cap });
    }
    // Hängrännor: halvrunda, utanför takfotsbrädan
    const R = 65;
    for (const e of t.eaves) {
      const A = V(e.a), B = V(e.b);
      const Z = H(e.out);
      const Yax = B.clone().sub(A).normalize();
      const up = new THREE.Vector3(0, 1, 0);
      const c = A.clone().add(B).multiplyScalar(0.5).addScaledVector(Z, (25 + 4 + R) * MM).addScaledVector(up, -40 * MM);
      // Halvcylinderns -z ska peka nedåt
      const W = new THREE.Vector3().crossVectors(Z, Yax);
      if (W.y < 0) W.negate();
      const m = new THREE.Matrix4()
        .makeBasis(Z, Yax, W)
        .scale(new THREE.Vector3(R * MM, A.distanceTo(B) + 0.06, R * MM))
        .setPosition(c);
      out.push({ m, geo: gutterGeo, mat: metal });
    }
    // Stuprör
    for (const p of t.pipes) {
      const top = V(p.top), wall = V(p.wall), bottom = V(p.bottom);
      for (const pc of [tube(top.clone().setY(top.y + 0.1), top, 40, metal), tube(top, wall, 40, metal), tube(wall, bottom, 40, metal)]) if (pc) out.push(pc);
      if (p.kick) {
        const k = bottom.clone().add(H(p.kick).multiplyScalar(0.2)).setY(0.08);
        const pc = tube(bottom, k, 40, metal);
        if (pc) out.push(pc);
      }
    }
    // Plåt i ränndalar och runt takkupor: alla remsor i en kropp
    let flash: THREE.BufferGeometry | null = null;
    if (t.flash.length) {
      const pos: number[] = [];
      for (const q of t.flash) {
        const v = q.map(V);
        for (let i = 1; i + 1 < v.length; i++) for (const p of [v[0], v[i], v[i + 1]]) pos.push(p.x, p.y, p.z);
      }
      flash = new THREE.BufferGeometry();
      flash.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      flash.computeVertexNormals();
    }
    return { out, flash, metal };
  }, [house, model, roofColor]);
  useEffect(() => () => pieces.flash?.dispose(), [pieces]);

  return (
    <group>
      {pieces.flash && <mesh geometry={pieces.flash} material={pieces.metal} receiveShadow />}
      {pieces.out.map((p, i) => (
        <mesh key={i} geometry={p.geo} material={p.mat} matrix={p.m} matrixAutoUpdate={false} castShadow receiveShadow />
      ))}
    </group>
  );
}
