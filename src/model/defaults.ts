// Regeldata och standardvärden. Ändra här – inte i koden.
import type { OpeningKind, RoomType, SlideModel, WallKind } from './types';

export const WALL_PRESETS: Record<
  WallKind,
  { label: string; thickness: number; height: number; bearing: boolean }
> = {
  // Ungefärlig total tjocklek för en modern regelvägg (panel, läkt, vindskydd, regel 195, installationsskikt, gips)
  yttervagg: { label: 'Yttervägg', thickness: 300, height: 2500, bearing: true },
  // Regel 70 + gips på båda sidor
  innervagg: { label: 'Innervägg', thickness: 95, height: 2500, bearing: false },
  // Räcke/staket: stolpar, handledare och glas eller spjälor. 1,1 m enligt BBR där fallhöjden är stor
  racke: { label: 'Räcke', thickness: 50, height: 1100, bearing: false },
  // Oisolerad yttervägg: regel 45×95 med panel – carport, garage, förråd
  kallvagg: { label: 'Oisolerad yttervägg', thickness: 120, height: 2500, bearing: true },
  // Öppen sida: stolpar med bärlina som bär taket – carportens öppna sidor
  oppen: { label: 'Öppen sida (stolpar)', thickness: 120, height: 2500, bearing: true },
};

/** Pardörr: en slagdörr med två dörrblad som öppnas från mitten */
export const PARDORR = { kind: 'dorr', width: 1400, height: 2100, sill: 0, leaves: 2 } as const;

export const OPENING_PRESETS: Record<
  OpeningKind,
  { label: string; width: number; height: number; sill: number }
> = {
  dorr: { label: 'Dörr', width: 900, height: 2100, sill: 0 },
  fonster: { label: 'Fönster', width: 1200, height: 1200, sill: 900 },
  skjutdorr: { label: 'Skjutdörr', width: 1600, height: 2100, sill: 0 },
  // Takskjutport/vipport för garage – 2,5 m räcker för en bil, 5 m för två
  garageport: { label: 'Garageport', width: 2500, height: 2125, sill: 0 },
  // Ett hål utan dörr – passage mellan rum eller infart i en carport
  oppning: { label: 'Öppning (utan dörr)', width: 1200, height: 2100, sill: 0 },
};

export const SLIDE_MODELS: { id: SlideModel; label: string; hint: string }[] = [
  { id: 'glas', label: 'Glasparti (altandörr)', hint: 'Fast glas + skjutbart glas i karm – vanligt mot altan.' },
  { id: 'vagghangd', label: 'Vägghängd (ladudörr)', hint: 'Dörrbladet hänger på en skena utanpå väggen.' },
  { id: 'pocket', label: 'Inbyggd i väggen (pocket)', hint: 'Dörrbladet glider in i väggen – kräver en kassett i stommen.' },
];

/** Standardmodell för en skjutdörr: glasparti i yttervägg, vägghängd i innervägg */
export const defaultSlideModel = (wallKind: WallKind): SlideModel => (wallKind === 'yttervagg' ? 'glas' : 'vagghangd');

export const ROOM_TYPES: { id: RoomType; label: string; color: string }[] = [
  { id: 'vardagsrum', label: 'Vardagsrum', color: '#f3e3c3' },
  { id: 'kok', label: 'Kök', color: '#f6d6b8' },
  { id: 'sovrum', label: 'Sovrum', color: '#d9e6f2' },
  { id: 'badrum', label: 'Badrum', color: '#cfe9e6' },
  { id: 'wc', label: 'WC', color: '#d7ece9' },
  { id: 'tvatt', label: 'Tvätt', color: '#dde8dc' },
  { id: 'hall', label: 'Hall', color: '#ece6dc' },
  { id: 'kladkammare', label: 'Klädkammare', color: '#e6dfee' },
  { id: 'forrad', label: 'Förråd', color: '#e4e1da' },
  { id: 'teknik', label: 'Teknikrum', color: '#e0e0e0' },
  { id: 'kontor', label: 'Kontor', color: '#e3ecd6' },
  { id: 'uterum', label: 'Uterum (ouppvärmt)', color: '#e2eedb' },
  { id: 'luftrum', label: 'Luftrum (inget golv, öppet ner)', color: '#ffffff' },
  { id: 'garage', label: 'Garage (uppvärmt)', color: '#d6d9dd' },
  { id: 'carport', label: 'Carport / garage (ouppvärmt)', color: '#dedbd4' },
  { id: 'ute', label: 'Innergård / ute', color: '#c4d4ad' },
  { id: 'ovrigt', label: 'Rum', color: '#efece6' },
];

export const roomTypeInfo = (t: RoomType) => ROOM_TYPES.find((r) => r.id === t) ?? ROOM_TYPES[ROOM_TYPES.length - 1];

/** Bjälklagets tjocklek mellan våningar (golv + balkar + undertak), mm */
export const JOIST = 300;
/** Vägghöjd för en våning utan väggar, mm */
export const DEFAULT_WALL_HEIGHT = 2500;

// 16 steg à 175 mm och stegdjup 260 mm vid 2,8 m golv-till-golv → 2h + d = 610 mm
export const STAIR_PRESET = { width: 1000, length: 3900 };
/** Tumregler för trappor (kontrollera mot BBR avsnitt 8:23 innan bygge) */
export const STAIR_RULES = {
  /** Önskad steghöjd, mm */
  targetRise: 180,
  /** Högsta rimliga steghöjd inom bostad, mm */
  maxRise: 190,
  /** 2 × steghöjd + stegdjup bör ligga inom detta (mm) */
  stepRule: [600, 630] as [number, number],
};

/** Rutnät för snäpp, mm */
export const GRID = 100;
/** Kortaste tillåtna vägg, mm */
export const MIN_WALL = 50;

/** Öppen sida (carport): stolpar bara i hörnen upp till 6 m, sedan även mellan – så att det går att köra in */
export const openSideSpans = (L: number) => (L <= 6000 ? 1 : Math.ceil(L / 6000));
