// Three.js-material från materialbiblioteket, med texturer som upprepas i rätt skala.
import * as THREE from 'three';
import { materialUrl, type MaterialDef } from '../model/materials';

const cache = new Map<string, THREE.MeshStandardMaterial>();
const loader = new THREE.TextureLoader();

const ROUGH: Record<MaterialDef['category'], number> = { golv: 0.6, vagg: 0.92, fasad: 0.85, tak: 0.7 };

/** UV-koordinaterna i geometrin är i meter – texturen upprepas en gång per materialets "tile". */
export function threeMaterial(m: MaterialDef, opts: { double?: boolean; rotation?: number } = {}): THREE.MeshStandardMaterial {
  const rot = Math.round(opts.rotation ?? 0);
  const key = `${m.id}|${m.tile}|${opts.double ? 2 : 1}|${rot}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const tex = loader.load(materialUrl(m));
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1000 / m.tile, 1000 / m.tile);
  // Läggriktning (golv): golvets UV är (x, −y) i planen, därav tecknet
  tex.rotation = (-rot * Math.PI) / 180;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  const metal = m.id.includes('plat');
  const mat = new THREE.MeshStandardMaterial({
    map: tex,
    roughness: metal ? 0.45 : ROUGH[m.category],
    metalness: metal ? 0.35 : 0,
    side: opts.double ? THREE.DoubleSide : THREE.FrontSide,
  });
  cache.set(key, mat);
  return mat;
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
