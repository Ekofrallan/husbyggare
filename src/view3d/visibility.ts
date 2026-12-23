// Vad som syns i 3D-vyn. Varje del av huset är ett eget element som kan slås på och av,
// så att man t.ex. kan se regelverket tillsammans med el och vatten.
import { VIEWER } from '../viewer';
import type { LayerId } from '../construction/types';

export type ShowId =
  // Färdigt hus
  | 'yttervagg'
  | 'innervagg'
  | 'oppningar'
  | 'golv'
  | 'trappor'
  | 'mobler'
  | 'yttertak'
  // Stomme (samma id som byggdelslagren)
  | LayerId;

export type Show = Record<ShowId, boolean>;

export interface ShowItem {
  id: ShowId | null;
  label: string;
  /** Kommer i en senare fas */
  soon?: boolean;
}

export const SHOW_GROUPS: { title: string; items: ShowItem[] }[] = [
  {
    title: 'Färdigt hus',
    items: [
      { id: 'yttervagg', label: 'Ytterväggar' },
      { id: 'innervagg', label: 'Innerväggar och väggarnas insida' },
      { id: 'oppningar', label: 'Fönster och dörrar' },
      { id: 'golv', label: 'Golv' },
      { id: 'trappor', label: 'Trappor' },
      { id: 'mobler', label: 'Möbler' },
      { id: 'yttertak', label: 'Yttertak' },
    ],
  },
  {
    title: 'Stomme',
    items: [
      { id: 'grund', label: 'Grund' },
      { id: 'stomme', label: 'Regelverk' },
      { id: 'bjalklag', label: 'Bjälklag' },
      { id: 'tak', label: 'Takstolar' },
    ],
  },
  {
    title: 'Installationer',
    items: [
      { id: 'va', label: 'Vatten och avlopp' },
      { id: 'el', label: 'El' },
      { id: 'vent', label: 'Ventilation och värme' },
    ],
  },
];

const none: Show = {
  yttervagg: false,
  innervagg: false,
  oppningar: false,
  golv: false,
  trappor: false,
  mobler: false,
  yttertak: false,
  grund: false,
  stomme: false,
  bjalklag: false,
  tak: false,
  va: false,
  el: false,
  vent: false,
};

export const SHOW_PRESETS: { id: string; label: string; show: Show }[] = [
  {
    id: 'fardigt',
    label: 'Färdigt hus',
    show: { ...none, yttervagg: true, innervagg: true, oppningar: true, golv: true, trappor: true, mobler: true, yttertak: true },
  },
  {
    id: 'stomme',
    label: 'Stomme',
    show: { ...none, oppningar: true, trappor: true, grund: true, stomme: true, bjalklag: true, tak: true },
  },
  {
    id: 'allt',
    label: 'Allt',
    show: Object.fromEntries(Object.keys(none).map((k) => [k, true])) as Show,
  },
];

export const DEFAULT_SHOW = SHOW_PRESETS[0].show;

export const CONSTRUCTION_IDS: LayerId[] = ['grund', 'stomme', 'bjalklag', 'tak', 'va', 'el', 'vent'];
export const anyConstruction = (s: Show) => CONSTRUCTION_IDS.some((id) => s[id]);

const KEY = 'husbyggare.show.v1';

export function loadShow(): Show {
  if (VIEWER) return DEFAULT_SHOW;
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return { ...DEFAULT_SHOW, ...JSON.parse(raw) };
  } catch {
    /* ignorera */
  }
  return DEFAULT_SHOW;
}

export function saveShow(s: Show) {
  if (VIEWER) return;
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* ignorera */
  }
}
