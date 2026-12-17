// Omgivningen i snygg bild: grässtrån i gräsmattan närmast huset och en skogskant runt omkring
// (70–180 m bort) som tonar bort i diset. Allt byggs i koden och ritas som "instanser" (en form som
// upprepas), så att det går snabbt. Varken gräset eller skogen går att klicka på.
import { useThree } from '@react-three/fiber';
import { useEffect, useMemo, useState } from 'react';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { pointInPolygon } from '../model/geometry';
import { pavingShape } from '../model/paving';
import { houseFootprint } from '../model/plot';
import { terrain } from '../model/terrain';
import type { House, Point } from '../model/types';
import { plantTexturesReady, treeImpostor } from './Trees';

const MM = 0.001;
const noRay = () => null;

/** Ändras bara när huset fotavtryck, ytorna på marken eller lutningen ändras (inte vid varje möbelflytt) */
function useSiteKey(house: House) {
  return useMemo(() => {
    const ground = house.floors.find((f) => f.level === 0);
    return JSON.stringify([houseFootprint(house).outer, ground?.paving ?? [], ground?.foundations ?? [], house.slope ?? null]);
  }, [house]);
}

function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return ((s >>> 0) % 1000003) / 1000003;
  };
}

/** Ett grässtrå: smalt, böjt, mörkare nertill (höjd 1, bredd 1) */
function bladeGeo() {
  const pos: number[] = [], col: number[] = [], nor: number[] = [], idx: number[] = [];
  const seg = 3;
  for (let i = 0; i <= seg; i++) {
    const t = i / seg;
    const w = (1 - t * 0.85) * 0.5;
    const bend = t * t * 0.35;
    pos.push(-w, t, bend, w, t, bend);
    const c = 0.62 + 0.45 * t;
    col.push(c, c, c, c, c, c);
    nor.push(0, 1, 0.3, 0, 1, 0.3);
    if (i < seg) {
      const a = i * 2;
      idx.push(a, a + 1, a + 3, a, a + 3, a + 2);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  return g;
}

/** Grässtrån runt huset, inte där huset, uppfarten eller plattorna ligger */
export function GrassBlades({ house, center }: { house: House; center: [number, number] }) {
  const key = useSiteKey(house);
  const mesh = useMemo(() => {
    const R = rng(12345);
    const T = terrain(house);
    const fp = houseFootprint(house).outer;
    const ground = house.floors.find((f) => f.level === 0);
    const hard = (ground?.paving ?? []).filter((p) => p.mat !== 'gras').map((p) => pavingShape(p).outer);
    // Grundplattor som sticker ut utanför väggarna (t.ex. entréplattan) – där växer inget gräs
    const slabs = (ground?.foundations ?? []).map((g) => {
      const x0 = Math.min(g.a.x, g.b.x), x1 = Math.max(g.a.x, g.b.x), y0 = Math.min(g.a.y, g.b.y), y1 = Math.max(g.a.y, g.b.y);
      return [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];
    });
    const blocked = [...fp, ...hard, ...slabs];
    // Snabb koll: fyrkanter runt varje yta
    const boxes = blocked.map((poly) => ({
      poly,
      x0: Math.min(...poly.map((p) => p.x)) - 50,
      x1: Math.max(...poly.map((p) => p.x)) + 50,
      y0: Math.min(...poly.map((p) => p.y)) - 50,
      y1: Math.max(...poly.map((p) => p.y)) + 50,
    }));
    const free = (p: Point) => !boxes.some((b) => p.x > b.x0 && p.x < b.x1 && p.y > b.y0 && p.y < b.y1 && pointInPolygon(p, b.poly));
    const N = 110000;
    const inner = 16, outer = 28;
    const geo = bladeGeo();
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.95 });
    // Båda sidorna av strået lyses upp som marken (annars blir baksidan mörk)
    mat.onBeforeCompile = (sh) => {
      sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\n\tnormal = normalize( vNormal );');
    };
    const im = new THREE.InstancedMesh(geo, mat, N);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), s = new THREE.Vector3(), p3 = new THREE.Vector3();
    const base = new THREE.Color('#7d9e4e'), c = new THREE.Color();
    let n = 0;
    for (let tries = 0; n < N && tries < N * 3; tries++) {
      const r = outer * Math.sqrt(R()), a = R() * Math.PI * 2;
      // Glesare utåt så att gräset inte slutar i en kant
      if (r > inner && R() > (outer - r) / (outer - inner)) continue;
      const x = center[0] + Math.cos(a) * r, z = center[1] + Math.sin(a) * r;
      const pp = { x: x / MM, y: z / MM };
      if (!free(pp)) continue;
      const h = 0.04 + R() * 0.07;
      e.set((R() - 0.5) * 0.5, R() * Math.PI * 2, (R() - 0.5) * 0.5);
      q.setFromEuler(e);
      s.set(0.012 + R() * 0.01, h, 1);
      p3.set(x, (T ? T.at(pp) * MM : 0) - 0.012, z);
      m4.compose(p3, q, s);
      im.setMatrixAt(n, m4);
      c.copy(base).offsetHSL((R() - 0.5) * 0.05, (R() - 0.5) * 0.1, (R() - 0.5) * 0.08);
      im.setColorAt(n, c);
      n++;
    }
    im.count = n;
    im.instanceMatrix.needsUpdate = true;
    if (im.instanceColor) im.instanceColor.needsUpdate = true;
    im.receiveShadow = true;
    im.frustumCulled = false;
    im.raycast = noRay;
    return im;
  }, [key, center[0], center[1]]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(
    () => () => {
      mesh.geometry.dispose();
      (mesh.material as THREE.Material).dispose();
      mesh.dispose();
    },
    [mesh],
  );
  return <primitive object={mesh} />;
}

/** Skogskant: granar och lövträd i en ring runt tomten */
/** Var skogens träd står: samma varje gång för samma tomt */
interface ForestTree {
  x: number;
  y: number;
  z: number;
  h: number;
  spruce: boolean;
  rot: number;
  hue: number;
  light: number;
  variant: number;
}

function forestTrees(house: House, center: [number, number]): ForestTree[] {
  const R = rng(777);
  const T = terrain(house);
  const out: ForestTree[] = [];
  for (let i = 0; i < 2600; i++) {
    const a = R() * Math.PI * 2;
    // Skogen börjar 70–95 m bort (ojämn kant) och fortsätter till 180 m
    const edge = 70 + 25 * (0.5 + 0.5 * Math.sin(a * 3 + 1.3) * Math.sin(a * 7));
    const r = edge + Math.pow(R(), 0.7) * (180 - edge);
    const x = center[0] + Math.cos(a) * r, z = center[1] + Math.sin(a) * r;
    out.push({
      x,
      z,
      y: T ? T.at({ x: x / MM, y: z / MM }) * MM - 0.3 : -0.3,
      h: 11 + R() * 13,
      spruce: R() < 0.6,
      rot: R() * Math.PI,
      hue: R(),
      light: R(),
      variant: R() < 0.5 ? 0 : 1,
    });
  }
  return out;
}

/** Två korslagda skivor, 1 × 1, med underkanten på marken */
function crossGeo() {
  const a = new THREE.PlaneGeometry(1, 1);
  a.translate(0, 0.5, 0);
  const b = a.clone().rotateY(Math.PI / 2);
  const g = mergeGeometries([a, b], false)!;
  a.dispose();
  b.dispose();
  return g;
}

/**
 * Skogskant: granar och lövträd i en ring runt tomten. Träden är bilder av appens egna träd (med
 * riktiga löv och barr) på korslagda skivor. Tills bilderna är klara visas enkla former.
 */
export function ForestRing({ house, center, sky = 1 }: { house: House; center: [number, number]; sky?: number }) {
  const key = useSiteKey(house);
  const gl = useThree((s) => s.gl);
  const invalidate = useThree((s) => s.invalidate);
  const trees = useMemo(() => forestTrees(house, center), [key, center[0], center[1]]); // eslint-disable-line react-hooks/exhaustive-deps
  // Bilderna av träden (två granar och två lövträd)
  const [imp, setImp] = useState<{ tex: THREE.Texture; w: number; h: number }[] | null>(null);
  useEffect(() => {
    let alive = true;
    let made: { tex: THREE.Texture }[] = [];
    plantTexturesReady().then(() => {
      if (!alive) return;
      made = [treeImpostor(gl, 'barrtrad', 'skog-gran-1'), treeImpostor(gl, 'barrtrad', 'skog-gran-2'), treeImpostor(gl, 'lovtrad', 'skog-lov-1'), treeImpostor(gl, 'lovtrad', 'skog-lov-2')];
      setImp(made as { tex: THREE.Texture; w: number; h: number }[]);
      invalidate();
    });
    return () => {
      alive = false;
      made.forEach((m) => m.tex.dispose());
    };
  }, [gl, invalidate]);
  const shade = 0.3 + 0.7 * sky;

  const meshes = useMemo(() => {
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p3 = new THREE.Vector3(), c = new THREE.Color();
    const up = new THREE.Vector3(0, 1, 0);
    if (imp) {
      // Fyra grupper: gran 1, gran 2, lövträd 1, lövträd 2
      const geo = crossGeo();
      return imp.map((im, k) => {
        const list = trees.filter((t) => (k < 2) === t.spruce && t.variant === k % 2);
        const mat = new THREE.MeshBasicMaterial({ map: im.tex, alphaTest: 0.35, side: THREE.DoubleSide });
        const mesh = new THREE.InstancedMesh(k === 0 ? geo : geo.clone(), mat, Math.max(1, list.length));
        list.forEach((t, i) => {
          const sc = t.h / im.h;
          q.setFromAxisAngle(up, t.rot);
          s.set(im.w * sc, im.h * sc, im.w * sc);
          p3.set(t.x, t.y, t.z);
          m4.compose(p3, q, s);
          mesh.setMatrixAt(i, m4);
          mesh.setColorAt(i, c.setRGB(1, 1, 1).offsetHSL((t.hue - 0.5) * 0.04, 0, (t.light - 0.5) * 0.15));
        });
        mesh.count = list.length;
        // Fotoläget räknar ljuset själv: där används samma bild som ett vanligt, belyst material
        mesh.userData.ptMaterial = new THREE.MeshStandardMaterial({ map: im.tex, alphaTest: 0.35, side: THREE.DoubleSide, roughness: 1, color: '#ffffff' });
        return mesh;
      });
    }
    // Enkla former medan bilderna tas fram
    const cones = [0, 1, 2].map((i) => {
      const g = new THREE.ConeGeometry(0.32 - i * 0.07, 0.5, 8);
      g.translate(0, 0.33 + i * 0.25, 0);
      return g.toNonIndexed();
    });
    const spruce = mergeGeometries(cones, false)!;
    const blob = new THREE.IcosahedronGeometry(0.4, 2);
    blob.translate(0, 0.6, 0);
    const mat = new THREE.MeshStandardMaterial({ roughness: 1 });
    const a1 = new THREE.InstancedMesh(spruce, mat, trees.length);
    const a2 = new THREE.InstancedMesh(blob, mat, trees.length);
    let n1 = 0, n2 = 0;
    for (const t of trees) {
      q.setFromAxisAngle(up, t.rot);
      s.set(t.h * 0.9, t.h, t.h * 0.9);
      p3.set(t.x, t.y, t.z);
      m4.compose(p3, q, s);
      if (t.spruce) {
        a1.setMatrixAt(n1, m4);
        a1.setColorAt(n1++, c.setHSL(0.3, 0.35, 0.09 + t.light * 0.04));
      } else {
        a2.setMatrixAt(n2, m4);
        a2.setColorAt(n2++, c.setHSL(0.25, 0.4, 0.13 + t.light * 0.05));
      }
    }
    a1.count = n1;
    a2.count = n2;
    cones.forEach((g) => g.dispose());
    return [a1, a2];
  }, [trees, imp]);
  useEffect(() => {
    for (const im of meshes) {
      im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
      im.frustumCulled = false;
      im.raycast = noRay;
    }
    return () => {
      for (const m of meshes) {
        m.geometry.dispose();
        (m.material as THREE.Material).dispose();
        (m.userData.ptMaterial as THREE.Material | undefined)?.dispose();
        m.dispose();
      }
    };
  }, [meshes]);
  // Bilderna har ljuset inbakat: mörkare i skymningen
  useEffect(() => {
    if (!imp) return;
    for (const m of meshes) (m.material as THREE.MeshBasicMaterial).color.setScalar(shade);
    invalidate();
  }, [meshes, imp, shade, invalidate]);
  return (
    <>
      {meshes.map((m, i) => (
        <primitive key={i} object={m} />
      ))}
    </>
  );
}
