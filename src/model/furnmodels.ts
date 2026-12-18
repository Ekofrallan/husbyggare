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
  /** Bara de här delarna av filen (en fil kan innehålla flera varianter bredvid varandra) */
  nodes?: string[];
  /** Växt utan kruka i filen: en kruka byggs i appen (andel av höjden och krukans färg) */
  pot?: { share: number; color: string };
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
  // Småsaker och dekor
  krukvaxt: { file: 'potted_plant_02', size: [700, 660, 840], style: 'Krukväxt i vit kruka' },
  litenvaxt: { file: 'potted_plant_04', size: [170, 185, 270], style: 'Liten krukväxt' },
  golvvaxt: { file: 'pachira_aquatica_01', nodes: ['pachira_aquatica_01_bark_d', 'pachira_aquatica_01_leaves_d'], size: [1050, 1000, 2000], pot: { share: 0.2, color: '#e9e5dc' }, style: 'Stor golvväxt (pengaträd) i kruka' },
  kalatea: { file: 'calathea_orbifolia_01', nodes: ['calathea_orbifolia_01_a'], size: [600, 530, 650], pot: { share: 0.4, color: '#3d3f40' }, style: 'Kalatea med randiga blad i mörk kruka' },
  tavla1: { file: 'hanging_picture_frame_01', size: [594, 16, 841], style: 'Tavla, stående' },
  tavla2: { file: 'hanging_picture_frame_02', size: [752, 33, 500], style: 'Tavla, liggande' },
  tavla3: { file: 'hanging_picture_frame_03', size: [385, 32, 502], style: 'Liten tavla' },
  bocker: { file: 'book_encyclopedia_set_01', size: [551, 163, 237], style: 'Rad med böcker' },
  vas1: { file: 'ceramic_vase_01', size: [204, 204, 400], style: 'Vas i keramik' },
  vas2: { file: 'ceramic_vase_03', size: [112, 112, 414], style: 'Smal vas i keramik' },
  korg: { file: 'wicker_basket_01', size: [383, 295, 117], style: 'Flätad korg' },
  kuddar: { file: 'throw_pillows_01', size: [1022, 627, 450], style: 'Två mönstrade soffkuddar' },
  skal: { file: 'wooden_bowl_01', size: [313, 309, 94], style: 'Skål i trä' },
  klocka: { file: 'wall_clock', size: [320, 47, 320], style: 'Väggklocka' },
  taklampa: { file: 'modern_ceiling_lamp_01', size: [432, 432, 950], style: 'Modern taklampa' },
};

export const modelUrl = (m: FurnModel) => `${import.meta.env.BASE_URL}modeller/${m.file}/${m.file}.gltf`;

/** Modellen som möbeln ska visas med i 3D, eller null (byggd i appen) */
export const furnModel = (f: Pick<Furniture, 'type' | 'look'>): FurnModel | null => (f.look === 'enkel' ? null : FURN_MODELS[f.type] ?? null);
