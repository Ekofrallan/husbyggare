// Fotograferade himlar (Poly Haven, CC0) i public/himlar. Används i snygg bild som bakgrund och som
// himmelsljus. Himlen vrids så att solen i bilden står där solen i 3D-vyn står.
import * as THREE from 'three';
import { VIEWER } from '../viewer';
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';

export type Weather = 'sol' | 'mulet';

const KEY = VIEWER ? 'husbyggare.visa.weather.v1' : 'husbyggare.weather.v1';
export const loadWeather = (): Weather => (localStorage.getItem(KEY) === 'mulet' ? 'mulet' : 'sol');
export const saveWeather = (w: Weather) => localStorage.setItem(KEY, w);

/** Vilken himmel som passar: efter vädret och hur högt solen står (grader) */
export function skyFile(weather: Weather, elevation: number): string {
  if (weather === 'mulet') return 'kloofendal_overcast_puresky';
  if (elevation < 10) return 'belfast_sunset_puresky';
  if (elevation < 30) return 'qwantani_morning_puresky';
  return 'kloofendal_48d_partly_cloudy_puresky';
}

export interface LoadedSky {
  tex: THREE.DataTexture;
  /** Solens vinkel i bilden (radianer, samma mått som atan2(z, x) för en riktning i scenen) */
  sunAngle: number;
}

const cache = new Map<string, Promise<LoadedSky>>();

export function loadSky(file: string): Promise<LoadedSky> {
  const hit = cache.get(file);
  if (hit) return hit;
  const p = new HDRLoader().loadAsync(`${import.meta.env.BASE_URL}himlar/${file}.hdr`).then((tex) => {
    tex.mapping = THREE.EquirectangularReflectionMapping;
    // Ljusaste punkten (solen): leta i var fjärde punkt
    const img = tex.image as { data: Uint16Array | Float32Array; width: number; height: number };
    const half = img.data instanceof Uint16Array;
    const val = (i: number) => (half ? THREE.DataUtils.fromHalfFloat(img.data[i]) : img.data[i]);
    let best = -1, bx = 0;
    for (let y = 0; y < img.height / 2; y += 4)
      for (let x = 0; x < img.width; x += 4) {
        const i = (y * img.width + x) * 4;
        const l = val(i) * 0.2126 + val(i + 1) * 0.7152 + val(i + 2) * 0.0722;
        if (l > best) (best = l), (bx = x);
      }
    const u = (bx + 2) / img.width;
    return { tex, sunAngle: (u - 0.5) * 2 * Math.PI };
  });
  cache.set(file, p);
  // Bara de senaste två himlarna hålls i minnet
  if (cache.size > 2) {
    const [old] = cache.keys();
    cache.get(old)!.then((s) => s.tex.dispose());
    cache.delete(old);
  }
  return p;
}
