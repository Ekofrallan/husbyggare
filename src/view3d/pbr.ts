// Fotograferade material (Poly Haven, CC0) som ersätter appens egna bilder i snygg bild.
// Varje material har tre bilder i public/texturer/<namn>/: farg.jpg (färg), relief.jpg (normalbild,
// OpenGL) och arm.jpg (R = skuggor i skrymslen, G = grovhet, B = metall).

export interface PbrDef {
  /** Mappen under public/texturer */
  dir: string;
  /** Hur stor yta en bild täcker (mm) */
  size: number;
  /** Färga om bilden så att medelfärgen blir materialets egen färg (samma bild i flera färger) */
  tint?: boolean;
  /** Vrid mönstret (grader), t.ex. liggande panel */
  rot?: number;
  /** Stora ytor (tak, mark): mjuka ljusare och mörkare fläckar över bilden, så att den inte syns upprepa sig på håll */
  macro?: boolean;
}

const panel: PbrDef = { dir: 'white_planks_clean', size: 1800, tint: true };
const puts: PbrDef = { dir: 'white_plaster_rough_01', size: 1000, tint: true };

export const PBR: Record<string, PbrDef> = {
  'golv-ek': { dir: 'wood_floor', size: 1700 },
  'golv-ljus-ek': { dir: 'wood_floor', size: 1700, tint: true },
  'golv-valnot': { dir: 'oak_wood_planks', size: 1200, tint: true },
  'golv-grabrun': { dir: 'wood_planks_grey', size: 1500 },
  'golv-klinker-gra': { dir: 'large_grey_tiles', size: 3000, tint: true },
  'golv-klinker-vit': { dir: 'large_grey_tiles', size: 1500, tint: true },
  'golv-betong': { dir: 'smooth_concrete_floor', size: 2000, tint: true },
  'fasad-panel-vit': panel,
  'fasad-panel-falu': panel,
  'fasad-panel-gul': panel,
  'fasad-panel-gra': panel,
  'fasad-panel-svart': panel,
  'fasad-liggande': { ...panel, rot: 90 },
  'fasad-tegel': { dir: 'red_brick', size: 1400 },
  'fasad-tegel-gult': { dir: 'yellow_bricks', size: 2000 },
  'fasad-puts-vit': puts,
  'fasad-puts-gra': puts,
  'tak-betong-svart': { dir: 'roof_tiles', size: 4000, tint: true, macro: true },
  'tak-tegel-rod': { dir: 'clay_roof_tiles_02', size: 2500, macro: true },
  'mark-gras': { dir: 'leafy_grass', size: 3000, tint: true, macro: true },
  'mark-grus': { dir: 'gravel_floor', size: 2250, macro: true },
  'mark-asfalt': { dir: 'asphalt_02', size: 3000, macro: true },
  'mark-rabatt': { dir: 'yellow_flower_mulch', size: 2000 },
  'mark-plattor': { dir: 'square_concrete_pavers', size: 1800 },
};

/** Används de fotograferade materialen just nu (sätts av 3D-vyn efter bildkvaliteten) */
let on = false;
export const setPbr = (v: boolean) => {
  on = v;
};
/** Snygg bild med fotograferade material och riktiga växter */
export const isPbr = () => on;
export const pbrFor = (id: string): PbrDef | null => (on ? PBR[id] ?? null : null);
export const pbrUrl = (d: PbrDef, file: 'farg' | 'relief' | 'arm') => `${import.meta.env.BASE_URL}texturer/${d.dir}/${file}.jpg`;
