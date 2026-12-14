// Gemensamma typer för byggdelslagren. Varje lager räknas fram ur husmodellen och ger
// byggdelar (för 3D), mängder (materiallista), saker att tänka på och en arbetsordning.
import type { Point } from '../model/types';

/** Punkt i 3D, mm. x/y som i planen, z = höjd. */
export interface V3 {
  x: number;
  y: number;
  z: number;
}

export type Shape =
  /** Rak byggdel (regel, balk, rör …) från a till b. across = måttet längs `side`, thick = det tredje måttet. */
  | { t: 'beam'; a: V3; b: V3; across: number; thick: number; side: V3 }
  /** Platta med polygonform i planen, från z0 till z1 */
  | { t: 'prism'; pts: Point[]; z0: number; z1: number; holes?: Point[][] }
  /** Rör (rund) från a till b med ytterdiameter d */
  | { t: 'pipe'; a: V3; b: V3; d: number };

export type LayerId = 'grund' | 'stomme' | 'bjalklag' | 'tak' | 'va' | 'el' | 'vent';

export interface CPart {
  layer: LayerId;
  shape: Shape;
  color: string;
  /** Kort namn, visas när man pekar */
  name: string;
  opacity?: number;
  /** Våningen delen hör till – med activeOnly visas den bara när den våningen är vald */
  floorId?: string;
  activeOnly?: boolean;
}

export interface QtyLine {
  layer: LayerId;
  group: string;
  item: string;
  unit: 'st' | 'm' | 'm²' | 'm³' | 'kg';
  qty: number;
  note?: string;
}

export interface CNote {
  level: 'info' | 'warn';
  text: string;
}

export interface LayerResult {
  id: LayerId;
  title: string;
  /** En rad som sammanfattar lagret, t.ex. "Platta på mark, 6,4 m³ betong" */
  summary: string;
  parts: CPart[];
  qty: QtyLine[];
  notes: CNote[];
  steps: string[];
  /** Teknik som går att flytta (fördelarskåp, elcentral, aggregat …) */
  equipment?: import('./equipment').Equip[];
  /** Köpt energi per år (bara ventilation och energi): värme och varmvatten, och el till fläktar och pumpar (kWh) */
  energy?: {
    heat: number;
    el: number;
    atemp: number;
    system: import('../model/types').HeatSystem;
    /** Primärenergital (kWh/m²·år) och BBR-kravet för husets storlek */
    ep?: number;
    epLimit?: number;
  };
}

export const LAYER_TITLES: Record<LayerId, string> = {
  grund: 'Grund',
  stomme: 'Stomme (väggar)',
  bjalklag: 'Bjälklag',
  tak: 'Takstolar och tak',
  va: 'Vatten och avlopp',
  el: 'El',
  vent: 'Ventilation och energi',
};

export const COLORS = {
  tra: '#d8b47c',
  traMork: '#b98f55',
  limtra: '#c98f4f',
  stal: '#6b7480',
  betong: '#b9b8b2',
  eps: '#f2f1e6',
  makadam: '#8f8a80',
  kantelement: '#e6e5d6',
  dran: '#2f3236',
  armering: '#8a4b2b',
};

export const v3 = (p: Point, z: number): V3 => ({ x: p.x, y: p.y, z });
export const r1 = (n: number) => Math.round(n * 10) / 10;
export const r2 = (n: number) => Math.round(n * 100) / 100;
/** Svenskt talformat för texter: 56,8 */
export const sv = (n: number) => n.toLocaleString('sv-SE', { maximumFractionDigits: 1 });
export const sv2 = (n: number) => n.toLocaleString('sv-SE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
