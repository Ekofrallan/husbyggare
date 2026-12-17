// Three.js-material från materialbiblioteket, med texturer som upprepas i rätt skala.
import * as THREE from 'three';
import { materialSurface, materialUrl, type MaterialDef, type Surface } from '../model/materials';
import { pbrFor, pbrUrl, type PbrDef } from './pbr';

const cache = new Map<string, THREE.MeshStandardMaterial>();
const loader = new THREE.TextureLoader();
/** Anropas när en textur laddats klart – 3D-vyn ritar då om bilden (den ritar bara när något ändras) */
let textureReady: (() => void) | null = null;
export const onTextureReady = (fn: (() => void) | null) => {
  textureReady = fn;
};


/** Relief- och glansbilder per material (räknas fram en gång ur färgbilden) */
const surfaceCache = new Map<string, { normal: HTMLCanvasElement; rough: HTMLCanvasElement }>();

/**
 * Räkna fram en normalbild (relief) och en grovhetsbild (glans) ur materialets färgbild.
 * Höjden tas från ljusheten: för fogar/skarvar blir de mörkaste delarna låga, för ojämna ytor följer höjden bruset.
 */
export function surfaceMaps(img: CanvasImageSource, s: Surface, S = 256) {
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(img, 0, 0, S, S);
  const px = ctx.getImageData(0, 0, S, S).data;
  const N = S * S;
  let H: Float32Array<ArrayBuffer> = new Float32Array(N);
  for (let i = 0; i < N; i++) H[i] = (0.299 * px[i * 4] + 0.587 * px[i * 4 + 1] + 0.114 * px[i * 4 + 2]) / 255;
  const at = (x: number, y: number) => ((y + S) % S) * S + ((x + S) % S);
  if (s.kind === 'fogar') {
    // Fogar = de mörkaste pixlarna; plattor/brädor ligger högt
    const sorted = Float32Array.from(H).sort();
    const lo = sorted[Math.floor(N * 0.02)];
    const hi = sorted[Math.floor(N * 0.3)];
    const span = Math.max(0.02, hi - lo);
    for (let i = 0; i < N; i++) H[i] = Math.min(1, Math.max(0, (H[i] - lo) / span));
  } else {
    let mean = 0;
    for (let i = 0; i < N; i++) mean += H[i];
    mean /= N;
    let v = 0;
    for (let i = 0; i < N; i++) v += (H[i] - mean) ** 2;
    const sd = Math.sqrt(v / N) || 0.01;
    for (let i = 0; i < N; i++) H[i] = Math.min(1, Math.max(0, 0.5 + (H[i] - mean) / (sd * 4)));
  }
  // Mjuka kanter (sömlöst, eftersom kanterna lindas runt)
  const B = new Float32Array(N);
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) {
      let sum = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) sum += H[at(x + dx, y + dy)];
      B[y * S + x] = sum / 9;
    }
  H = B;
  const nc = document.createElement('canvas');
  nc.width = nc.height = S;
  const rc = document.createElement('canvas');
  rc.width = rc.height = S;
  const nctx = nc.getContext('2d')!;
  const rctx = rc.getContext('2d')!;
  const nimg = nctx.createImageData(S, S);
  const rimg = rctx.createImageData(S, S);
  const k = s.relief;
  const groove = s.groove ?? Math.min(1, s.rough + 0.1);
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) {
      const i = y * S + x;
      const dx = (H[at(x + 1, y)] - H[at(x - 1, y)]) * k;
      const dy = (H[at(x, y + 1)] - H[at(x, y - 1)]) * k;
      const l = Math.hypot(dx, dy, 1);
      nimg.data[i * 4] = ((-dx / l) * 0.5 + 0.5) * 255;
      // Bildens y går nedåt, normalbildens uppåt
      nimg.data[i * 4 + 1] = ((dy / l) * 0.5 + 0.5) * 255;
      nimg.data[i * 4 + 2] = ((1 / l) * 0.5 + 0.5) * 255;
      nimg.data[i * 4 + 3] = 255;
      const r = s.kind === 'fogar' ? groove + (s.rough - groove) * H[i] : s.rough + (H[i] - 0.5) * 0.12;
      const g = Math.min(255, Math.max(0, r * 255));
      rimg.data[i * 4] = rimg.data[i * 4 + 1] = rimg.data[i * 4 + 2] = g;
      rimg.data[i * 4 + 3] = 255;
    }
  nctx.putImageData(nimg, 0, 0);
  rctx.putImageData(rimg, 0, 0);
  return { normal: nc, rough: rc };
}

/** UV-koordinaterna i geometrin är i meter – texturen upprepas en gång per materialets "tile". */
export function threeMaterial(m: MaterialDef, opts: { double?: boolean; rotation?: number } = {}): THREE.MeshStandardMaterial {
  const rot = Math.round(opts.rotation ?? 0);
  const pbr = pbrFor(m.id);
  const key = `${m.id}|${m.tile}|${m.color}|${opts.double ? 2 : 1}|${rot}|${pbr ? 'pbr' : ''}`;
  const hit = cache.get(key);
  if (hit) return hit;
  if (pbr) {
    const mat = pbrMaterial(m, pbr, rot, !!opts.double);
    cache.set(key, mat);
    return mat;
  }
  const s = materialSurface(m);
  // Samma upprepning och läggriktning för färg-, relief- och glansbilden
  const place = (t: THREE.Texture) => {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(1000 / m.tile, 1000 / m.tile);
    // Läggriktning (golv): golvets UV är (x, −y) i planen, därav tecknet
    t.rotation = (-rot * Math.PI) / 180;
    t.anisotropy = 8;
    return t;
  };
  const mat = new THREE.MeshStandardMaterial({
    roughness: s.rough,
    metalness: s.metal ?? 0,
    side: opts.double ? THREE.DoubleSide : THREE.FrontSide,
  });
  const addSurface = (img: CanvasImageSource) => {
    if (s.relief <= 0) return;
    let maps = surfaceCache.get(m.id);
    if (!maps) surfaceCache.set(m.id, (maps = surfaceMaps(img, s)));
    mat.normalMap = place(new THREE.CanvasTexture(maps.normal));
    mat.normalScale.set(0.6, 0.6);
    mat.roughnessMap = place(new THREE.CanvasTexture(maps.rough));
    mat.roughness = 1;
    mat.needsUpdate = true;
  };
  const tex = loader.load(materialUrl(m), (t) => {
    addSurface(t.image as CanvasImageSource);
    textureReady?.();
  });
  place(tex);
  tex.colorSpace = THREE.SRGBColorSpace;
  mat.map = tex;
  cache.set(key, mat);
  return mat;
}

/** Medelfärg (linjär) för en laddad bild */
function meanColor(img: CanvasImageSource): THREE.Color {
  const c = document.createElement('canvas');
  c.width = c.height = 16;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(img, 0, 0, 16, 16);
  const d = ctx.getImageData(0, 0, 16, 16).data;
  const lin = (v: number) => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  let r = 0, g = 0, b = 0;
  for (let i = 0; i < d.length; i += 4) (r += lin(d[i])), (g += lin(d[i + 1])), (b += lin(d[i + 2]));
  const n = d.length / 4;
  return new THREE.Color(r / n, g / n, b / n);
}

/** Fotograferat material: färg, relief och grovhet/skuggor från tre bilder */
function pbrMaterial(m: MaterialDef, p: PbrDef, rot: number, double: boolean): THREE.MeshStandardMaterial {
  const place = (t: THREE.Texture) => {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(1000 / p.size, 1000 / p.size);
    t.rotation = (-(rot + (p.rot ?? 0)) * Math.PI) / 180;
    t.anisotropy = 8;
    return t;
  };
  const mat = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0, side: double ? THREE.DoubleSide : THREE.FrontSide });
  const color = loader.load(pbrUrl(p, 'farg'), (t) => {
    if (p.tint) {
      // Färga om så att medelfärgen blir materialets egen färg
      const mean = meanColor(t.image as CanvasImageSource);
      const want = new THREE.Color(m.color);
      const k = (a: number, b: number) => Math.min(4, a / Math.max(0.002, b));
      mat.color.setRGB(k(want.r, mean.r), k(want.g, mean.g), k(want.b, mean.b));
    }
    mat.needsUpdate = true;
    textureReady?.();
  });
  color.colorSpace = THREE.SRGBColorSpace;
  mat.map = place(color);
  mat.normalMap = place(loader.load(pbrUrl(p, 'relief'), () => textureReady?.()));
  mat.normalScale.set(1, 1);
  const arm = place(loader.load(pbrUrl(p, 'arm'), () => textureReady?.()));
  mat.roughnessMap = arm;
  mat.aoMap = arm;
  mat.aoMapIntensity = 0.8;
  if (p.macro) antiTile(mat);
  return mat;
}

/**
 * Mjuka fläckar (två lager brus i några meters skala) som gör färgen lite ljusare eller mörkare här
 * och där. Då syns det inte på håll att samma bild upprepas i ett rutmönster.
 */
function antiTile(mat: THREE.MeshStandardMaterial) {
  mat.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
float atHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float atNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(atHash(i), atHash(i + vec2(1.0, 0.0)), u.x), mix(atHash(i + vec2(0.0, 1.0)), atHash(i + vec2(1.0, 1.0)), u.x), u.y);
}`,
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
#ifdef USE_MAP
  {
    float n = atNoise(vMapUv * 0.6) * 0.6 + atNoise(vMapUv * 0.23 + 7.3) * 0.4;
    diffuseColor.rgb *= 0.84 + 0.32 * n;
  }
#endif`,
      );
  };
  mat.customProgramCacheKey = () => 'antiTile';
}

const colorCache = new Map<string, THREE.MeshStandardMaterial>();

export function colorMaterial(color: string, glass = false): THREE.MeshStandardMaterial {
  const key = glass ? 'glass' : color;
  const hit = colorCache.get(key);
  if (hit) return hit;
  const mat = glass
    ? new THREE.MeshStandardMaterial({ color: '#b8d4e8', roughness: 0.05, transparent: true, opacity: 0.3 })
    : new THREE.MeshStandardMaterial({ color, roughness: 0.75 });
  colorCache.set(key, mat);
  return mat;
}

/**
 * Låda med UV i meter, så att texturer får rätt storlek oavsett lådans mått.
 * uOff/vOff förskjuter mönstret så att det går ihop mellan intilliggande väggbitar.
 */
export function texturedBox(sx: number, sy: number, sz: number, uOff = 0, vOff = 0): THREE.BoxGeometry {
  const g = new THREE.BoxGeometry(sx, sy, sz);
  const pos = g.attributes.position;
  const nor = g.attributes.normal;
  const uv = g.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const nx = Math.abs(nor.getX(i));
    const ny = Math.abs(nor.getY(i));
    if (ny > 0.5) uv.setXY(i, x + uOff, z);
    else if (nx > 0.5) uv.setXY(i, z, y + vOff);
    else uv.setXY(i, x + uOff, y + vOff);
  }
  uv.needsUpdate = true;
  return g;
}
