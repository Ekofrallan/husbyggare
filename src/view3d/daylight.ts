// Ljuset i 3D-vyn: var solen står vid ett visst klockslag och en viss månad, sett från huset.
// Räknas för Mellansverige (59° N, svensk tid med sommartid april–oktober). Valet sparas i webbläsaren,
// inte i huset – det är bara hur man tittar.
import { northDeg, rotateCW } from '../model/north';
import { sunPosition } from '../model/sun';
import type { House } from '../model/types';
import { VIEWER } from '../viewer';

export interface Daylight {
  /** Klockslag i timmar (t.ex. 14.5 = halv tre) */
  hour: number;
  /** Månad 1–12 */
  month: number;
}

const KEY = VIEWER ? 'husbyggare.visa.light.v1' : 'husbyggare.light.v1';
export const DEFAULT_LIGHT: Daylight = { hour: 14, month: 6 };

export function loadLight(): Daylight {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (v && typeof v.hour === 'number' && typeof v.month === 'number') return { hour: Math.min(24, Math.max(0, v.hour)), month: Math.min(12, Math.max(1, Math.round(v.month))) };
  } catch {
    /* ogiltigt värde: använd standard */
  }
  return DEFAULT_LIGHT;
}
export const saveLight = (d: Daylight) => localStorage.setItem(KEY, JSON.stringify(d));

export const MONTHS = ['januari', 'februari', 'mars', 'april', 'maj', 'juni', 'juli', 'augusti', 'september', 'oktober', 'november', 'december'];

const RAD = Math.PI / 180;
export interface LightSetup {
  /** Riktning mot solen i 3D (x, höjd, z = planens y), längd 30 m */
  sun: [number, number, number];
  /** Solljusets styrka (0 när solen är nere) och färg */
  sunIntensity: number;
  sunColor: string;
  /** Himmelsljusets styrka (0–1 av dagsljus) */
  sky: number;
  /** Mörker: 0 = dag, 1 = natt (lampor tända) */
  night: number;
  elevation: number;
  azimuth: number;
}

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const mix = (a: string, b: string, t: number) => {
  const pa = parseInt(a.slice(1), 16), pb = parseInt(b.slice(1), 16);
  const ch = (s: number) => Math.round(((pa >> s) & 255) * (1 - t) + ((pb >> s) & 255) * t);
  return '#' + ((ch(16) << 16) | (ch(8) << 8) | ch(0)).toString(16).padStart(6, '0');
};

export function lightSetup(house: House, d: Daylight): LightSetup {
  const { elevation, azimuth } = sunPosition(d);
  // Kompassriktningen i planen: norr är uppåt vriden medurs med husets norr-vinkel
  const v = rotateCW({ x: 0, y: -1 }, northDeg(house) + azimuth);
  // Ljuset kommer aldrig underifrån: under horisonten används en låg vinkel (skymningsljus)
  const el = Math.max(elevation, 4) * RAD;
  const sun: [number, number, number] = [v.x * Math.cos(el) * 30, Math.sin(el) * 30, v.y * Math.cos(el) * 30];
  const up = clamp01(elevation / 12); // 0 vid horisonten, 1 när solen står högre än 12°
  const dusk = clamp01((elevation + 6) / 8); // 0 när det är mörkt (solen 6° under), 1 strax över horisonten
  return {
    sun,
    sunIntensity: up,
    sunColor: mix('#ffb27a', '#ffffff', clamp01(elevation / 25)),
    sky: 0.12 + 0.88 * dusk,
    night: 1 - clamp01((elevation + 2) / 6),
    elevation,
    azimuth,
  };
}

/** Första klockslaget efter eftermiddagen då det har blivit mörkt (lamporna tända) – sent på sommaren */
export function eveningHour(month: number) {
  for (let h = 15; h <= 23.5; h += 0.25) if (sunPosition({ hour: h, month }).elevation < -4) return h;
  return 23.5;
}

/** "kl. 14:30" */
export const clock = (h: number) => {
  const m = Math.round(h * 60);
  return `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
};
