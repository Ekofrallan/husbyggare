// Träd, buskar och häckar i snygg bild: stam och grenar med fotograferad bark och tusentals riktiga
// löv (ambientCG LeafSet024) eller barrkvistar (LeafSet019). Varje växt byggs i koden och blir lite
// olika beroende på sitt id. Löven är lagom stora "kort" med lövbilden; mitt i kronan finns en mörk
// kärna så att man inte ser rakt igenom.
import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Furniture } from '../model/types';

/** Möbeltyperna som byggs som riktiga växter */
export const PLANT_TYPES = new Set(['lovtrad', 'frukttrad', 'barrtrad', 'buske', 'litenbuske', 'hack']);

const BASE = import.meta.env.BASE_URL + 'texturer/';
const loader = new THREE.TextureLoader();
let redraw: (() => void) | null = null;
/** 3D-vyn ritar om när en bild har laddats */
export const onPlantTexture = (fn: (() => void) | null) => {
  redraw = fn;
};

// Bilder som laddas: när alla är klara kan skogens bilder tas fram
const pending: Promise<void>[] = [];
function tex(path: string, srgb: boolean) {
  let done: () => void = () => {};
  pending.push(new Promise<void>((res) => (done = res)));
  const t = loader.load(
    BASE + path,
    () => {
      done();
      redraw?.();
    },
    undefined,
    () => done(),
  );
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

let mats: {
  leaf: THREE.MeshStandardMaterial;
  leafDepth: THREE.MeshDepthMaterial;
  needle: THREE.MeshStandardMaterial;
  needleDepth: THREE.MeshDepthMaterial;
  bark: THREE.MeshStandardMaterial;
  pineBark: THREE.MeshStandardMaterial;
  core: THREE.MeshStandardMaterial;
  needleCore: THREE.MeshStandardMaterial;
  fruit: THREE.MeshStandardMaterial;
} | null = null;

/** Materialen skapas första gången en växt visas */
function plantMats() {
  if (mats) return mats;
  const leafAlpha = tex('LeafSet024/alfa.jpg', false);
  const needleAlpha = tex('LeafSet019/alfa.jpg', false);
  const foliage = (dir: string, alpha: THREE.Texture) =>
    new THREE.MeshStandardMaterial({
      map: tex(dir + '/farg.jpg', true),
      alphaMap: alpha,
      alphaTest: 0.45,
      side: THREE.DoubleSide,
      roughness: 0.75,
      vertexColors: true,
    });
  const depth = (alpha: THREE.Texture) => new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, alphaMap: alpha, alphaTest: 0.45 });
  const bark = (dir: string) => {
    const t = (f: string, s: boolean) => {
      const x = tex(`${dir}/${f}.jpg`, s);
      x.wrapS = x.wrapT = THREE.RepeatWrapping;
      return x;
    };
    const arm = t('arm', false);
    return new THREE.MeshStandardMaterial({ map: t('farg', true), normalMap: t('relief', false), roughnessMap: arm, aoMap: arm, roughness: 1 });
  };
  mats = {
    leaf: foliage('LeafSet024', leafAlpha),
    leafDepth: depth(leafAlpha),
    needle: foliage('LeafSet019', needleAlpha),
    needleDepth: depth(needleAlpha),
    bark: bark('bark_brown_02'),
    pineBark: bark('pine_bark'),
    core: new THREE.MeshStandardMaterial({ color: '#25381c', roughness: 1 }),
    needleCore: new THREE.MeshStandardMaterial({ color: '#22351f', roughness: 1 }),
    fruit: new THREE.MeshStandardMaterial({ color: '#b5302a', roughness: 0.45 }),
  };
  return mats;
}

/** Slumptal som blir samma varje gång för samma växt */
function rng(seed: string) {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  let s = h >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return ((s >>> 0) % 100000) / 100000;
  };
}

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

/** En gren: avsmalnande cylinder från a till b, med barkens bild i rätt skala (en bild per meter) */
function branch(a: THREE.Vector3, b: THREE.Vector3, r0: number, r1: number): THREE.BufferGeometry {
  const len = a.distanceTo(b);
  const g = new THREE.CylinderGeometry(r1, r0, len, r0 > 0.08 ? 10 : 6, 1, true);
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * Math.max(0.3, 2 * Math.PI * r0), uv.getY(i) * len);
  const dir = b.clone().sub(a).normalize();
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), dir));
  g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
  return g;
}

/** Samlar lövkort i en geometri */
class Cards {
  pos: number[] = [];
  nor: number[] = [];
  uv: number[] = [];
  col: number[] = [];
  idx: number[] = [];
  /**
   * Ett kort: fäst i punkten p, växer åt riktningen "along", bredden åt "side".
   * uv = [u0, v0, u1, v1] för bildens ruta; fästet ligger vid (u0+u1)/2, v0 (eller u1 med stemRight).
   */
  add(p: THREE.Vector3, along: THREE.Vector3, side: THREE.Vector3, len: number, wid: number, uv: number[], n: THREE.Vector3, c: THREE.Color, stemRight = false) {
    const i0 = this.pos.length / 3;
    const corners: [number, number, number, number][] = stemRight
      ? // Barrkvist: stjälken till höger i bilden, kvisten växer åt vänster
        [
          [0, -0.5, uv[2], uv[1]],
          [0, 0.5, uv[2], uv[3]],
          [1, 0.5, uv[0], uv[3]],
          [1, -0.5, uv[0], uv[1]],
        ]
      : [
          [0, -0.5, uv[0], uv[1]],
          [0, 0.5, uv[2], uv[1]],
          [1, 0.5, uv[2], uv[3]],
          [1, -0.5, uv[0], uv[3]],
        ];
    for (const [a, s, u, v] of corners) {
      this.pos.push(p.x + along.x * a * len + side.x * s * wid, p.y + along.y * a * len + side.y * s * wid, p.z + along.z * a * len + side.z * s * wid);
      this.nor.push(n.x, n.y, n.z);
      this.uv.push(u, v);
      this.col.push(c.r, c.g, c.b);
    }
    this.idx.push(i0, i0 + 1, i0 + 2, i0, i0 + 2, i0 + 3);
  }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setIndex(this.idx);
    g.computeBoundingSphere();
    return g;
  }
}

/** Ruta i lövbilden (3 × 3 blad) */
const leafCell = (k: number) => {
  const c = k % 3, r = Math.floor(k / 3) % 3;
  return [c / 3 + 0.01, 1 - (r + 1) / 3 + 0.005, (c + 1) / 3 - 0.01, 1 - r / 3 - 0.005];
};
/** Rad i barrbilden (3 kvistar ovanför varandra) */
const needleCell = (r: number) => [0.03, 1 - (r + 1) / 3, 0.97, 1 - r / 3];

/** Slumpad riktning */
function randDir(R: () => number) {
  const z = R() * 2 - 1, a = R() * Math.PI * 2, s = Math.sqrt(1 - z * z);
  return V(Math.cos(a) * s, z, Math.sin(a) * s);
}

interface Blob {
  c: THREE.Vector3;
  r: THREE.Vector3;
}

/** Löv i skalet på några klumpar (ger en ojämn, levande krona) */
function leafShell(cards: Cards, R: () => number, blobs: Blob[], count: number, size: number, green: THREE.Color, center: THREE.Vector3) {
  const col = new THREE.Color();
  for (let i = 0; i < count; i++) {
    const b = blobs[Math.floor(R() * blobs.length)];
    const d = randDir(R);
    const k = 0.62 + 0.38 * Math.sqrt(R());
    const p = V(b.c.x + d.x * b.r.x * k, b.c.y + d.y * b.r.y * k, b.c.z + d.z * b.r.z * k);
    // Bladet pekar ungefär utåt och lite nedåt, vänt åt slumpat håll
    const out = p.clone().sub(center).normalize();
    const along = out.clone().multiplyScalar(0.55).add(randDir(R).multiplyScalar(0.8)).add(V(0, -0.25, 0)).normalize();
    const side = new THREE.Vector3().crossVectors(along, randDir(R)).normalize();
    const n = out.clone().add(V(0, 0.35, 0)).normalize();
    const s = size * (0.75 + R() * 0.5);
    // Ljusare ytterst och upptill, mörkare inne i kronan
    const light = 0.62 + 0.38 * k + 0.12 * Math.max(0, out.y);
    col.copy(green).multiplyScalar(light * (0.85 + R() * 0.3));
    col.offsetHSL((R() - 0.5) * 0.03, 0, 0);
    cards.add(p, along, side, s, s * 0.7, leafCell(Math.floor(R() * 9)), n, col);
  }
}

/** Mörk kärna i kronan så att man inte ser igenom den */
function coreGeo(blobs: Blob[], shrink: number): THREE.BufferGeometry {
  const list = blobs.map((b) => {
    const g = new THREE.IcosahedronGeometry(1, 2);
    g.scale(b.r.x * shrink, b.r.y * shrink, b.r.z * shrink);
    g.translate(b.c.x, b.c.y, b.c.z);
    g.deleteAttribute('uv');
    return g;
  });
  const g = mergeGeometries(list, false)!;
  list.forEach((x) => x.dispose());
  return g;
}

interface PlantGeo {
  wood?: THREE.BufferGeometry;
  leaves?: THREE.BufferGeometry;
  core?: THREE.BufferGeometry;
  fruit?: THREE.BufferGeometry;
  needles: boolean;
}

/** Lövträd och fruktträd */
function broadleaf(f: Furniture, fruit: boolean): PlantGeo {
  const R = rng(f.id);
  const H = f.h / 1000, W = f.w / 1000, D = f.d / 1000;
  const trunkTop = H * (fruit ? 0.32 : 0.4);
  const crownC = V(0, (trunkTop + H) / 2 + H * 0.03, 0);
  const crown = V(W / 2, (H - trunkTop) / 2, D / 2);
  const rT = Math.max(0.06, H * (fruit ? 0.03 : 0.024));
  const wood: THREE.BufferGeometry[] = [];
  // Stammen går en bit upp i kronan och smalnar av
  const top = V((R() - 0.5) * 0.2, trunkTop + (H - trunkTop) * 0.45, (R() - 0.5) * 0.2);
  wood.push(branch(V(0, -0.05, 0), V(0, trunkTop, 0), rT * 1.15, rT));
  wood.push(branch(V(0, trunkTop, 0), top, rT, rT * 0.45));
  const blobs: Blob[] = [{ c: crownC.clone(), r: crown.clone().multiplyScalar(0.72) }];
  const nMain = fruit ? 5 : 6 + Math.floor(R() * 3);
  for (let i = 0; i < nMain; i++) {
    const a = (i / nMain) * Math.PI * 2 + R() * 0.6;
    const h0 = trunkTop + (top.y - trunkTop) * (i / nMain) * 0.9;
    const start = V(top.x * (h0 / top.y), h0, top.z * (h0 / top.y));
    const up = 0.45 + R() * 0.5;
    const dir = V(Math.cos(a), up, Math.sin(a)).normalize();
    // Grenen slutar en bit innanför kronans kant
    const reach = 0.75 * Math.min(crown.x, crown.z) + 0.3 * crown.y * up;
    const end = start.clone().addScaledVector(dir, reach);
    end.x = Math.max(-crown.x * 0.8, Math.min(crown.x * 0.8, end.x));
    end.z = Math.max(-crown.z * 0.8, Math.min(crown.z * 0.8, end.z));
    end.y = Math.min(H * 0.93, end.y);
    const r0 = rT * (0.5 - (0.15 * i) / nMain);
    wood.push(branch(start, end, r0, r0 * 0.25));
    // Två eller tre sidogrenar
    for (let j = 0; j < 3; j++) {
      const t = 0.4 + R() * 0.45;
      const s = start.clone().lerp(end, t);
      const d2 = dir.clone().add(randDir(R).multiplyScalar(0.9)).add(V(0, 0.2, 0)).normalize();
      const e2 = s.clone().addScaledVector(d2, reach * (0.3 + R() * 0.25));
      wood.push(branch(s, e2, r0 * 0.4, r0 * 0.1));
    }
    const br = 0.32 + R() * 0.16;
    blobs.push({ c: end.clone(), r: V(crown.x * br, crown.y * br * 0.85, crown.z * br) });
  }
  const cards = new Cards();
  const green = new THREE.Color(fruit ? '#9fc078' : '#8fb26a');
  const vol = (4 / 3) * Math.PI * crown.x * crown.y * crown.z;
  const count = Math.round(Math.min(10000, Math.max(900, vol * 165)));
  leafShell(cards, R, blobs, count, fruit ? 0.17 : 0.2, green, crownC);
  let fruitGeo: THREE.BufferGeometry | undefined;
  if (fruit) {
    const list: THREE.BufferGeometry[] = [];
    for (let i = 0; i < 18; i++) {
      const b = blobs[Math.floor(R() * blobs.length)];
      const d = randDir(R);
      if (d.y > 0.6) continue;
      const g = new THREE.SphereGeometry(0.045, 8, 6);
      g.translate(b.c.x + d.x * b.r.x * 0.95, b.c.y + d.y * b.r.y * 0.95, b.c.z + d.z * b.r.z * 0.95);
      list.push(g);
    }
    fruitGeo = mergeGeometries(list, false) ?? undefined;
    list.forEach((x) => x.dispose());
  }
  const w = mergeGeometries(wood, false)!;
  wood.forEach((x) => x.dispose());
  return { wood: w, leaves: cards.geometry(), core: coreGeo(blobs, 0.62), fruit: fruitGeo, needles: false };
}

/** Gran: våningar av barrkvistar runt stammen, smalare uppåt */
function spruce(f: Furniture): PlantGeo {
  const R = rng(f.id);
  const H = f.h / 1000, W = f.w / 1000, D = f.d / 1000;
  const base = H * 0.08;
  const rT = Math.max(0.06, H * 0.022);
  const wood = branch(V(0, -0.05, 0), V(0, H * 0.97, 0), rT, 0.02);
  const cards = new Cards();
  const green = new THREE.Color('#7a9a66');
  const col = new THREE.Color();
  const radius = (y: number) => Math.max(0.1, Math.pow(Math.max(0, (H - y) / (H - base)), 0.8));
  const step = Math.max(0.18, H / 32);
  for (let y = base; y < H - 0.15; y += step * (0.85 + R() * 0.3)) {
    const rr = radius(y);
    const n = 7 + Math.floor(R() * 3);
    const a0 = R() * Math.PI * 2;
    for (let i = 0; i < n; i++) {
      const a = a0 + (i / n) * Math.PI * 2 + (R() - 0.5) * 0.4;
      const len = Math.max(0.25, (rr * (W / 2 + D / 2)) / 2) * (1 + R() * 0.2);
      const droop = -0.1 - R() * 0.2;
      const along = V(Math.cos(a), droop, Math.sin(a)).normalize();
      const side = new THREE.Vector3().crossVectors(along, V(0, 1, 0)).normalize();
      // Kortet lutar lite (inte helt platt) så att kvisten syns från sidan också
      side.applyAxisAngle(along, (R() - 0.5) * 0.8);
      const n2 = new THREE.Vector3().crossVectors(side, along).normalize();
      if (n2.y < 0) n2.negate();
      const nn = n2.clone().add(V(Math.cos(a), 0, Math.sin(a)).multiplyScalar(0.8)).normalize();
      const h = (y - base) / (H - base);
      col.copy(green).multiplyScalar((0.7 + 0.35 * h) * (0.85 + R() * 0.3));
      const p = V(Math.cos(a) * rT * 0.8, y, Math.sin(a) * rT * 0.8);
      cards.add(p, along, side, len, len * 0.36, needleCell(1 + Math.floor(R() * 2)), nn, col, true);
      // Sidokvistar längs huvudkvisten (tätare barr)
      for (let k = 0; k < 2; k++) {
        const t = 0.3 + R() * 0.4;
        const q = p.clone().addScaledVector(along, len * t);
        const a2 = along.clone().applyAxisAngle(V(0, 1, 0), (k ? 1 : -1) * (0.5 + R() * 0.4));
        a2.y -= 0.1;
        a2.normalize();
        const s2 = new THREE.Vector3().crossVectors(a2, V(0, 1, 0)).normalize();
        cards.add(q, a2, s2, len * 0.5, len * 0.18, needleCell(0), nn, col, true);
      }
    }
  }
  // Toppen
  cards.add(V(0, H * 0.9, 0), V(0, 1, 0), V(1, 0, 0), H * 0.1, H * 0.035, needleCell(0), V(0, 1, 0), green, true);
  // Mörk kon inuti
  const core = new THREE.ConeGeometry(1, 1, 12, 1, true);
  core.scale(W / 2 * 0.55, H - base, D / 2 * 0.55);
  core.translate(0, base + (H - base) / 2, 0);
  core.deleteAttribute('uv');
  return { wood, leaves: cards.geometry(), core, needles: true };
}

/** Buske: några klumpar löv ända ner till marken */
function bush(f: Furniture): PlantGeo {
  const R = rng(f.id);
  const H = f.h / 1000, W = f.w / 1000, D = f.d / 1000;
  const c = V(0, H * 0.5, 0);
  const blobs: Blob[] = [{ c: c.clone(), r: V(W / 2, H / 2, D / 2).multiplyScalar(0.85) }];
  const n = W > 1 ? 4 : 2;
  for (let i = 0; i < n; i++) {
    const a = R() * Math.PI * 2;
    blobs.push({ c: V(Math.cos(a) * W * 0.22, H * (0.4 + R() * 0.3), Math.sin(a) * D * 0.22), r: V(W * 0.32, H * 0.36, D * 0.32) });
  }
  const cards = new Cards();
  const area = W * D + 2 * H * (W + D);
  leafShell(cards, R, blobs, Math.round(Math.min(5000, Math.max(250, area * 420))), W > 1 ? 0.13 : 0.1, new THREE.Color('#86ab62'), c);
  return { leaves: cards.geometry(), core: coreGeo(blobs, 0.6), needles: false };
}

/** Häck: klippt låda av löv */
function hedge(f: Furniture): PlantGeo {
  const R = rng(f.id);
  const W = f.w / 1000, D = f.d / 1000, H = f.h / 1000;
  const cards = new Cards();
  const green = new THREE.Color('#7ea05a');
  const col = new THREE.Color();
  const area = 2 * W * H + 2 * D * H + W * D;
  const count = Math.round(Math.min(9000, area * 320));
  for (let i = 0; i < count; i++) {
    // Punkt på en av sidorna, viktat efter yta
    let t = R() * area;
    let p: THREE.Vector3, n: THREE.Vector3;
    const jitter = () => (R() - 0.5) * 0.12;
    if ((t -= W * D) < 0) (p = V((R() - 0.5) * W, H + jitter() * 0.5, (R() - 0.5) * D)), (n = V(0, 1, 0));
    else if ((t -= W * H) < 0) (p = V((R() - 0.5) * W, R() * H, D / 2 + jitter())), (n = V(0, 0, 1));
    else if ((t -= W * H) < 0) (p = V((R() - 0.5) * W, R() * H, -D / 2 + jitter())), (n = V(0, 0, -1));
    else if ((t -= D * H) < 0) (p = V(W / 2 + jitter(), R() * H, (R() - 0.5) * D)), (n = V(1, 0, 0));
    else (p = V(-W / 2 + jitter(), R() * H, (R() - 0.5) * D)), (n = V(-1, 0, 0));
    const along = n.clone().multiplyScalar(0.4).add(randDir(R)).normalize();
    const side = new THREE.Vector3().crossVectors(along, randDir(R)).normalize();
    col.copy(green).multiplyScalar((0.75 + 0.3 * (p.y / H)) * (0.85 + R() * 0.3));
    const s = 0.1 * (0.8 + R() * 0.4);
    cards.add(p, along, side, s, s * 0.7, leafCell(Math.floor(R() * 9)), n.clone().add(V(0, 0.3, 0)).normalize(), col);
  }
  const core = new THREE.BoxGeometry(Math.max(0.05, W - 0.12), Math.max(0.05, H - 0.08), Math.max(0.05, D - 0.12));
  core.translate(0, (H - 0.08) / 2, 0);
  core.deleteAttribute('uv');
  return { leaves: cards.geometry(), core, needles: false };
}

/** Löv-, barr- och barkbilderna är laddade */
export function plantTexturesReady(): Promise<void> {
  plantMats();
  return Promise.all(pending).then(() => undefined);
}

/**
 * "Fotografera" ett träd från sidan till en bild med genomskinlig bakgrund. Används för skogen långt
 * bort: en bild på två korslagda skivor i stället för tusentals löv. Ljuset bakas in i bilden.
 */
export function treeImpostor(gl: THREE.WebGLRenderer, type: 'lovtrad' | 'barrtrad', seed: string): { tex: THREE.DataTexture; w: number; h: number } {
  const f = (type === 'barrtrad'
    ? { id: seed, type, w: 5000, d: 5000, h: 15000 }
    : { id: seed, type, w: 8000, d: 8000, h: 11000 }) as unknown as Furniture;
  const g = buildPlant(f);
  const m = plantMats();
  const scene = new THREE.Scene();
  const add = (geo: THREE.BufferGeometry | undefined, mat: THREE.Material) => geo && scene.add(new THREE.Mesh(geo, mat));
  add(g.wood, g.needles ? m.pineBark : m.bark);
  add(g.core, g.needles ? m.needleCore : m.core);
  add(g.leaves, g.needles ? m.needle : m.leaf);
  scene.add(new THREE.HemisphereLight('#e4eef8', '#55663f', 1.6));
  const sun = new THREE.DirectionalLight('#fff6e8', 2.2);
  sun.position.set(4, 8, 10);
  scene.add(sun);
  const W = Math.max(f.w, f.d) / 1000 * 1.08, H = (f.h / 1000) * 1.04;
  const cam = new THREE.OrthographicCamera(-W / 2, W / 2, H, 0, -50, 50);
  cam.position.set(0, 0, 10);
  cam.lookAt(0, 0, 0);
  const px = 512;
  const rt = new THREE.WebGLRenderTarget(Math.round((px * W) / H), px, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, samples: 4 });
  const prev = gl.getRenderTarget();
  const prevColor = gl.getClearColor(new THREE.Color());
  const prevAlpha = gl.getClearAlpha();
  gl.setRenderTarget(rt);
  gl.setClearColor(0x000000, 0);
  gl.clear();
  gl.render(scene, cam);
  // Bilden läses ut till en vanlig bild, så att den också fungerar i fotoläget (som har en egen ritare)
  const pw = rt.width, ph = rt.height;
  const pix = new Uint8Array(pw * ph * 4);
  gl.readRenderTargetPixels(rt, 0, 0, pw, ph, pix);
  gl.setRenderTarget(prev);
  gl.setClearColor(prevColor, prevAlpha);
  rt.dispose();
  const tex = new THREE.DataTexture(pix, pw, ph, THREE.RGBAFormat);
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  g.wood?.dispose();
  g.leaves?.dispose();
  g.core?.dispose();
  g.fruit?.dispose();
  return { tex, w: W, h: H };
}

function buildPlant(f: Furniture): PlantGeo {
  if (f.type === 'barrtrad') return spruce(f);
  if (f.type === 'lovtrad') return broadleaf(f, false);
  if (f.type === 'frukttrad') return broadleaf(f, true);
  if (f.type === 'hack') return hedge(f);
  return bush(f);
}

/** En växt i lokala koordinater (meter, y uppåt, mitt på möbelns plats) */
export function PlantMesh({ f, selected }: { f: Furniture; selected: boolean }) {
  const m = plantMats();
  const geo = useMemo(() => buildPlant(f), [f.id, f.type, f.w, f.d, f.h]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(
    () => () => {
      geo.wood?.dispose();
      geo.leaves?.dispose();
      geo.core?.dispose();
      geo.fruit?.dispose();
    },
    [geo],
  );
  const box = useMemo(() => new THREE.EdgesGeometry(new THREE.BoxGeometry(f.w / 1000, f.h / 1000, f.d / 1000)), [f.w, f.d, f.h]);
  useEffect(() => () => box.dispose(), [box]);
  return (
    <>
      {geo.wood && <mesh geometry={geo.wood} material={geo.needles ? m.pineBark : m.bark} castShadow receiveShadow />}
      {geo.core && <mesh geometry={geo.core} material={geo.needles ? m.needleCore : m.core} receiveShadow />}
      {geo.leaves && (
        <mesh geometry={geo.leaves} material={geo.needles ? m.needle : m.leaf} customDepthMaterial={geo.needles ? m.needleDepth : m.leafDepth} castShadow receiveShadow />
      )}
      {geo.fruit && <mesh geometry={geo.fruit} material={m.fruit} castShadow />}
      {selected && (
        <lineSegments geometry={box} position={[0, f.h / 2000, 0]}>
          <lineBasicMaterial color="#3b82f6" />
        </lineSegments>
      )}
    </>
  );
}
