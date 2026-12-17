// Takytor med riktig form (snygg bild): pannraderna får en tjock nederkant som ligger på raden under,
// tegelpannor en mjuk våg och falsad plåt upphöjda falsar. Formen läggs så att den stämmer med bilden på
// taket (rader och falsar hamnar på samma ställen), och syns i takfoten, vid gaveln och i skuggorna.
import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { RoofPoly } from '../model/roof';
import { MM } from './build';

export interface RoofProfile {
  /** Pannrader: radens längd uppför taket och nederkantens tjocklek (m) */
  course?: { length: number; thick: number };
  /** Våg tvärs över taket (m) */
  wave?: { period: number; amp: number };
  /** Falsar (m): avstånd, bredd och höjd */
  seam?: { spacing: number; width: number; height: number };
}

/** Form efter takmaterial – bara för de material som har en bild med rader eller falsar */
export const ROOF_PROFILES: Record<string, RoofProfile> = {
  // Bilden (Poly Haven roof_tiles, 4 m) har 12 raka rader: 333 mm per rad
  'tak-betong-svart': { course: { length: 4 / 12, thick: 0.03 } },
  // Bilden (clay_roof_tiles_02) har ojämna rader: bara en mjuk våg
  'tak-tegel-rod': { wave: { period: 0.22, amp: 0.022 } },
  // Bilden har en fals var 60:e cm (1200 mm, två falsar)
  'tak-plat-svart': { seam: { spacing: 0.6, width: 0.025, height: 0.03 } },
  'tak-plat-rod': { seam: { spacing: 0.6, width: 0.025, height: 0.03 } },
};

const mod = (a: number, m: number) => ((a % m) + m) % m;

function height(p: RoofProfile, u: number, v: number) {
  let h = 0;
  if (p.course) {
    // Nederkanten (mot takfoten) är tjock och ligger på raden under; uppåt blir pannan tunnare
    const s = mod(v, p.course.length);
    const r = 0.012;
    h += s < r ? (p.course.thick * s) / r : p.course.thick * (1 - (s - r) / (p.course.length - r));
  }
  if (p.wave) h += p.wave.amp * (0.5 + 0.5 * Math.cos((2 * Math.PI * u) / p.wave.period));
  if (p.seam) {
    const d = Math.min(mod(u, p.seam.spacing), p.seam.spacing - mod(u, p.seam.spacing));
    const hw = p.seam.width / 2;
    if (d <= hw) h += p.seam.height;
    else if (d < hw + 0.006) h += p.seam.height * (1 - (d - hw) / 0.006);
  }
  return h;
}

/** Brytlinjer i en riktning: där formen ändrar lutning, plus jämnt utspridda linjer för vågen */
function breaks(lo: number, hi: number, p: RoofProfile, dir: 'u' | 'v'): number[] {
  const out = new Set<number>([lo, hi]);
  const addRange = (step: number, offs: number[]) => {
    const k0 = Math.floor(lo / step) - 1;
    const k1 = Math.ceil(hi / step) + 1;
    for (let k = k0; k <= k1; k++) for (const o of offs) {
      const x = k * step + o;
      if (x > lo && x < hi) out.add(x);
    }
  };
  if (dir === 'v') {
    if (p.course) addRange(p.course.length, [0, 0.012]);
    addRange(1.5, [0]);
  } else {
    if (p.wave) addRange(p.wave.period / 8, [0]);
    if (p.seam) {
      const hw = p.seam.width / 2;
      addRange(p.seam.spacing, [-hw - 0.006, -hw, hw, hw + 0.006]);
    }
    addRange(1.5, [0]);
  }
  return [...out].sort((a, b) => a - b);
}

/** Klipper en polygon mot en rektangel (Sutherland–Hodgman; rektangeln är konvex) */
function clipRect(poly: [number, number][], u0: number, u1: number, v0: number, v1: number): [number, number][] {
  let out = poly;
  const edges: [(q: [number, number]) => number][] = [[(q) => q[0] - u0], [(q) => u1 - q[0]], [(q) => q[1] - v0], [(q) => v1 - q[1]]];
  for (const [f] of edges) {
    const inp = out;
    out = [];
    for (let i = 0; i < inp.length; i++) {
      const A = inp[i], B = inp[(i + 1) % inp.length];
      const fa = f(A), fb = f(B);
      if (fa >= 0) out.push(A);
      if ((fa >= 0) !== (fb >= 0)) {
        const t = fa / (fa - fb);
        out.push([A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t]);
      }
    }
    if (out.length < 3) return [];
  }
  return out;
}

/** Takytorna med form. Ger null om materialet saknar form (då används den plana ytan). */
export function profiledRoofGeometry(polys: RoofPoly[], profile: RoofProfile): THREE.BufferGeometry {
  const pos: number[] = [];
  const uv: number[] = [];
  for (const p of polys) {
    if (p.kind !== 'roof') continue;
    const V = p.pts.map((q) => new THREE.Vector3(q.x * MM, q.z * MM, q.y * MM));
    const n = new THREE.Vector3().crossVectors(V[1].clone().sub(V[0]), V[2].clone().sub(V[0])).normalize();
    const a0 = new THREE.Vector3(p.along.x, 0, p.along.y).normalize();
    // Samma bildaxlar som den plana ytan, så att bilden ligger likadant
    let w0 = new THREE.Vector3().crossVectors(n, a0);
    if (w0.lengthSq() < 1e-6) w0 = new THREE.Vector3(0, 1, 0);
    w0.normalize();
    if (n.y < 0) n.negate();
    // Ortonormerade axlar i takets plan: a längs takfoten, w uppför taket
    const a = a0.clone().addScaledVector(n, -n.dot(a0)).normalize();
    const w = new THREE.Vector3().crossVectors(n, a).normalize();
    // Formens koordinater = bildens koordinater (meter), med v räknad uppför taket
    const sv = w.dot(w0) >= 0 ? 1 : -1;
    const d = V[0].dot(n);
    const P2: [number, number][] = V.map((P) => [P.dot(a0), sv * P.dot(w0)]);
    // Bildens u kan gå åt andra hållet än a
    const su = a.dot(a0) >= 0 ? 1 : -1;
    const toWorld = (u: number, v: number, h: number) => {
      // Punkt i planet: u längs a0 (= ±a), v längs ±w0
      return a.clone().multiplyScalar(su * u).addScaledVector(w, v * sv * sv).addScaledVector(n, d + h);
    };
    // Kontroll: punkten i planet för (u, v) ska motsvara P – w0 ligger i planet och är vinkelrät mot a
    const us = P2.map((q) => q[0]), vs = P2.map((q) => q[1]);
    const ub = breaks(Math.min(...us), Math.max(...us), profile, 'u');
    const vb = breaks(Math.min(...vs), Math.max(...vs), profile, 'v');
    for (let i = 0; i + 1 < ub.length; i++)
      for (let j = 0; j + 1 < vb.length; j++) {
        const cell = clipRect(P2, ub[i], ub[i + 1], vb[j], vb[j + 1]);
        if (cell.length < 3) continue;
        const tris = THREE.ShapeUtils.triangulateShape(cell.map(([x, y]) => new THREE.Vector2(x, y)), []);
        for (const t of tris)
          for (const k of t) {
            const [u, v] = cell[k];
            const W = toWorld(u, v, height(profile, u, v));
            pos.push(W.x, W.y, W.z);
            uv.push(u, sv * v);
          }
      }
  }
  let g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g = mergeVertices(g, 1e-5);
  g.computeVertexNormals();
  return g;
}
