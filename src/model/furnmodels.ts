// Färdiga 3D-modeller (glTF) från Poly Haven (CC0, fria att använda) för några möbeltyper.
// Filerna ligger i public/modeller/<namn>/. Modellen skalas till möbelns mått i ritningen.
// Möbler med en modell kan ändå visas enkla (byggda i appen) – se Furniture.look.
import type { Furniture } from './types';

export interface FurnModel {
  /** Mappnamn och filnamn under public/modeller */
  file: string;
  /** Modellens egna mått: bredd, djup, höjd (mm) */
  size: [number, number, number];
  /** Vridning (grader) så att bredden går längs x och framsidan pekar mot +z */
  yaw?: number;
  /** Kort beskrivning av stilen, visas i panelen */
  style: string;
}

export const FURN_MODELS: Record<string, FurnModel> = {
  soffa3: { file: 'sofa_03', size: [2730, 925, 1120], style: 'Klassisk soffa i mönstrat tyg' },
  soffa2: { file: 'sofa_02', size: [1810, 820, 710], style: 'Chesterfieldsoffa i svart läder' },
  fatolj: { file: 'modern_arm_chair_01', size: [820, 990, 1020], style: 'Fåtölj i trä med lädersits' },
  soffbord: { file: 'modern_coffee_table_01', size: [1200, 600, 390], yaw: 90, style: 'Soffbord i trä' },
  soffbordrunt: { file: 'coffee_table_round_01', size: [1300, 1300, 490], style: 'Runt bord med ben i metall' },
  sidobord: { file: 'side_table_01', size: [550, 450, 550], style: 'Sidobord i trä' },
  matbord: { file: 'dining_table', size: [2260, 1390, 880], style: 'Träbord med duk' },
  stol: { file: 'dining_chair_02', size: [435, 575, 975], style: 'Klädd stol i mörkt läder' },
  bokhylla: { file: 'Shelf_01', size: [1000, 255, 2080], style: 'Sliten grå bokhylla i trä' },
  hyllaladar: { file: 'drawer_cabinet', size: [1140, 490, 1880], style: 'Hylla i trä och metall med lådor' },
  skrivbord: { file: 'metal_office_desk', size: [2000, 945, 790], style: 'Skrivbord i grå metall' },
  nattduksbord: { file: 'ClassicNightstand_01', size: [570, 425, 700], style: 'Nattduksbord i mörkt snidat trä' },
  utegrupp: { file: 'outdoor_table_chair_set_01', size: [1830, 775, 860], yaw: 90, style: 'Bistrobord och två stolar i trä och metall' },
};

export const modelUrl = (m: FurnModel) => `${import.meta.env.BASE_URL}modeller/${m.file}/${m.file}.gltf`;

/** Modellen som möbeln ska visas med i 3D, eller null (byggd i appen) */
export const furnModel = (f: Pick<Furniture, 'type' | 'look'>): FurnModel | null => (f.look === 'enkel' ? null : FURN_MODELS[f.type] ?? null);
