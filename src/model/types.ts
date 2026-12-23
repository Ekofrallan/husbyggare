// Husmodellen – den enda sanningen. Allt annat (grund, stomme, el …) räknas fram ur den.
// Alla mått i millimeter. Koordinatsystem: x åt höger, y nedåt (som på skärmen).

export type Id = string;

export interface Point {
  x: number;
  y: number;
}

/** racke = staket/räcke, t.ex. mot ett luftrum på övervåningen */
export type WallKind = 'yttervagg' | 'innervagg' | 'racke' | 'kallvagg' | 'oppen';

/** Väggar i husets ytterkant: isolerad yttervägg, oisolerad vägg (carport/förråd) och öppen sida med stolpar */
export const isOuterKind = (k: WallKind) => k === 'yttervagg' || k === 'kallvagg' || k === 'oppen';

export type FoundationKind = 'platta' | 'kallplatta' | 'plintar';

/** Uppfart: svängd infart, rondell eller yta (parkering/vändplan) */
/** Sparad plats för en teknikdel: mitten i planen och framsidans riktning (grader, 0 = +x) */
export interface EquipPlace {
  p: Point;
  rot: number;
  /** Våningen den står på. Utan värde: bottenvåningen. */
  floorId?: Id;
}

export type PavingKind = 'vag' | 'rondell' | 'yta';
export type PavingMat = 'grus' | 'asfalt' | 'gras' | 'rabatt' | 'plattor';
export interface Paving {
  id: Id;
  kind: PavingKind;
  mat: PavingMat;
  /** Infart: punkterna kurvan går genom. Rondell: [mitten]. Yta: [hörn, motsatt hörn] */
  pts: Point[];
  /** Infartens bredd (mm) */
  width?: number;
  /** Rondell: ytterradie. Yta: hörnens radie (mm) */
  r?: number;
  /** Rondell: öns radie (mm) */
  island?: number;
  /** Kantsten längs kanterna (standard ja) */
  edge?: boolean;
}

/** En grund som användaren lagt ut själv (rektangel) */
export interface Foundation {
  id: Id;
  a: Point;
  b: Point;
  kind: FoundationKind;
}

export interface Wall {
  id: Id;
  /** Startpunkt (väggens centrumlinje) */
  a: Point;
  /** Slutpunkt (väggens centrumlinje) */
  b: Point;
  kind: WallKind;
  thickness: number;
  height: number;
  /** Bärande vägg – viktigt för stomme och grund senare */
  bearing: boolean;
  /** Innervägg av betong (gjuten eller prefab) i stället för regelvägg – t.ex. i källaren */
  concrete?: boolean;
  /** Egen färg/material på väggens sidor (vänster/höger sett från a mot b) i stället för rummets väggfärg */
  paint?: { left?: string; right?: string };
  /** Takkupa (på en vindsvåning): en högre del av en knävägg på takfotssidan blir takkupans framsida. Standard sadeltak. */
  dormer?: 'sadel' | 'pulpet';
}

/** Tjocklek för en betonginnervägg */
export const CONCRETE_WALL = 200;
/** Är väggen en betonginnervägg? */
export const isConcrete = (w: Wall) => w.kind === 'innervagg' && !!w.concrete;

export type OpeningKind = 'dorr' | 'fonster' | 'skjutdorr' | 'garageport' | 'oppning';

/** Skjutdörrsmodeller – fler kan läggas till senare */
export type SlideModel = 'glas' | 'vagghangd' | 'pocket';

export interface Opening {
  id: Id;
  wallId: Id;
  kind: OpeningKind;
  /** Avstånd från väggens startpunkt (a) till öppningens mitt */
  offset: number;
  width: number;
  height: number;
  /** Bröstningshöjd (golv till underkant). 0 för dörrar. */
  sill: number;
  /** Vilken sida av väggen dörren slår upp mot: 1 = vänster om a→b, -1 = höger */
  swing: 1 | -1;
  /** Gångjärn i den ände som ligger närmast väggens startpunkt */
  hingeAtStart: boolean;
  /**
   * Skjutdörr: vilken modell. (För skjutdörrar betyder hingeAtStart att dörren skjuts upp mot
   * väggens startpunkt, och swing vilken sida en vägghängd dörr sitter på.)
   */
  model?: SlideModel;
  /**
   * Fönster som är högre än väggen och går upp genom bjälklaget: växel (golvet ovanför går fram till
   * fönstret) eller öppet schakt längs fönstret. Standard växel.
   */
  floorCut?: 'vaxel' | 'schakt';
  /** Schaktets djup från väggens insida (mm) */
  voidDepth?: number;
  /** Slagdörr: två dörrblad som öppnas från mitten (pardörr). Utan värde: ett dörrblad. */
  leaves?: 2;
  /** Fönster: antal bågar sida vid sida (1 = hel ruta). Utan värde: hel under 800 mm bredd, annars 2. */
  sashes?: 1 | 2 | 3;
  /** Fönster: spröjs per båge, kolumner × rader rutor (t.ex. '2x2'). Utan värde: inga spröjs. */
  bars?: '1x2' | '1x3' | '2x2' | '2x3' | '3x3';
  /** Fönster: form inom bredd × höjd. Utan värde: rektangulärt. */
  shape?: 'rund' | 'halvcirkel' | 'triangel';
  /**
   * Bara på den automatiska fortsättningen av ett högt fönster: hela fönstrets underkant och höjd räknat
   * från golvet på den här våningen (underkanten blir negativ), så att spröjsen hamnar rätt.
   */
  fullSill?: number;
  fullHeight?: number;
}

export type RoomType =
  | 'vardagsrum'
  | 'kok'
  | 'sovrum'
  | 'badrum'
  | 'wc'
  | 'tvatt'
  | 'hall'
  | 'kladkammare'
  | 'forrad'
  | 'teknik'
  | 'kontor'
  | 'uterum'
  | 'luftrum'
  | 'carport'
  | 'garage'
  | 'ute'
  | 'ovrigt';

/**
 * Rum räknas fram automatiskt ur slutna väggar. En RoomTag är en punkt som ger
 * rummet den ligger i ett namn och en typ.
 */
export interface RoomTag {
  id: Id;
  at: Point;
  name: string;
  type: RoomType;
  /** Material-id för golvet */
  floorMat?: string;
  /** Golvets läggriktning i grader (0 = brädorna går vänster–höger i planen) */
  floorRot?: number;
  /** Material-id för väggarnas insida i rummet */
  wallMat?: string;
  /** Räkna rummet som boarea eller biarea. Saknas = automatiskt efter typen */
  areaAs?: 'boa' | 'bia';
  /** Rumsbeskrivningen: innertaket och övrigt, med egna ord */
  ceilingText?: string;
  descText?: string;
}

export type RoofType = 'sadel' | 'valm' | 'pulpet' | 'platt';
export type TrussType = 'fackverk' | 'sax' | 'vind' | 'limtra' | 'stal';

export interface RoofSettings {
  type: RoofType;
  /** Taklutning i grader */
  pitch: number;
  /** Takfotsutsprång, mm */
  overhang: number;
  truss: TrussType;
  /** Pulpettak: hög sida åt andra hållet */
  flip?: boolean;
  /**
   * Hur takstolarna byggs där flyglar möts: genomgående (huvudtakets takstolar går igenom, flygeln
   * får pålagda takstolar) eller öppen (avväxling så att utrymmet under taket hänger ihop).
   */
  junction?: 'genomgaende' | 'oppen';
  /** Egen nockriktning per flygel: at = flygelns mittpunkt, alongX = nocken går vänster–höger i planen */
  ridges?: { at: Point; alongX: boolean }[];
  /**
   * Nocken flyttad i sidled per flygel (bara sadeltak): at = flygelns mittpunkt, mm = hur långt från mitten,
   * tvärs nocken (positivt = nedåt i planen om nocken går vänster–höger, annars åt höger)
   */
  ridgeShift?: { at: Point; mm: number }[];
  /** Övervåningens tak fortsätter ut över lägre delar som ligger i samma linje (ett långt obrutet tak) */
  extendUpper?: boolean;
  /** Limträ-/stålbalk: takbjälkarna syns under innertaket (standard), annars slätt innertak där bara nockbalken syns */
  exposed?: boolean;
}

export type VentSystem = 'ftx' | 'f';
export type FloorHeating = 'golvvarme' | 'element';
export type HeatSystem = 'luftvatten' | 'bergvarme' | 'fvp' | 'fjarrvarme' | 'el';
export type ClimateZone = 'syd' | 'vast' | 'stockholm' | 'mellan' | 'norrkust' | 'inrenorr' | 'fjall';

export interface EnergySettings {
  vent?: VentSystem;
  heat?: HeatSystem;
  ort?: ClimateZone;
}

/** Källarens byggteknik */
/** Den befintliga markens lutning och hur huset placeras i den */
export interface SlopeSettings {
  pct: number;
  dir: number;
  /** plan = huset står på en plan yta (schakt uppför, fyllning nedför); suterrang = källaren är öppen mot dalsidan */
  mode?: 'plan' | 'suterrang';
  /** Hur mycket högre (mm) den plana ytan ligger än den befintliga marken mitt under huset. 0 = lika mycket schakt som fyllning. */
  lift?: number;
  /** Entréplanets golv i meter över havet (från nybyggnadskartan), för höjderna på ritningarna */
  ffh?: number;
}

export interface BasementSettings {
  /** Källarväggarna: platsgjuten betong, prefabricerade betongelement eller lättklinkerblock */
  wall?: 'gjuten' | 'element' | 'leca';
  /** Utvändig isolering, mm cellplast (XPS) */
  insulation?: 100 | 150 | 200;
  /** Grundvattnet på tomten: lågt (under källargolvet) eller högt */
  water?: 'lagt' | 'hogt';
  /** Schaktet: med slänter (kräver plats) eller spont (raka väggar, trång tomt) */
  dig?: 'slant' | 'spont';
}

export interface VaSettings {
  /** Var vattenrören (rör-i-rör) går på nedersta våningen: i plattan eller i taket */
  water?: 'platta' | 'tak';
}

export type MatCategory = 'golv' | 'vagg' | 'fasad' | 'tak';

/** Eget material skapat från en bild */
export interface CustomMaterial {
  id: Id;
  name: string;
  category: MatCategory;
  /** Hur stor yta bilden motsvarar (mm, kvadratisk) */
  tile: number;
  /**
   * Bilden (JPEG, beskuren till kvadrat): en adress på servern (/api/images/…) eller, utan server,
   * själva bilden som data-URL
   */
  dataUrl: string;
  /** Medelfärg (för ikoner och snabb visning) */
  color: string;
}

/** En möbel. Typen pekar in i möbelkatalogen. */
export interface Furniture {
  id: Id;
  type: string;
  center: Point;
  /** Grader. 0 = framsidan pekar nedåt på skärmen (ryggen mot väggen ovanför) */
  rotation: number;
  w: number;
  d: number;
  h: number;
  /** Huvudfärg (tyg, lack …) */
  color: string;
  /** 'enkel' = visa möbeln byggd i appen även om det finns en färdig 3D-modell */
  look?: 'enkel';
  /** Häll med inbyggd fläkt: 'ut' = kanal ut genom väggen, annars kolfilter */
  hobVent?: 'ut';
  /** Höjd över golvet (mm) – för saker på väggen eller ovanpå andra möbler (tavla, skål på bordet) */
  z?: number;
  /** Utlagd av knappen Inred rummen (tas bort och läggs om nästa gång man trycker) */
  auto?: true;
}

export type StairShape = 'rak' | 'L' | 'U' | 'spiral';

/**
 * Trappa som går UPP från våningen den tillhör till våningen ovanför – rak, L (kvartsvängd) eller U (halvsvängd).
 * På våningen ovanför blir samma yta ett trapphål.
 */
export interface Stair {
  id: Id;
  /** Mittpunkt (mitt i trappans omslutande rektangel) */
  center: Point;
  /** Bredd (tvärs gångriktningen) */
  width: number;
  /** Längd i planet för en rak trappa (längs gångriktningen) */
  length: number;
  /** Riktning uppåt i grader för första loppet: 0 = höger, 90 = nedåt på skärmen, 180 = vänster, 270 = uppåt */
  rotation: number;
  /** Form (saknas = rak) */
  shape?: StairShape;
  /** Åt vilket håll trappan svänger, sett i gångriktningen uppåt */
  turn?: 'vanster' | 'hoger';
  /** Vilplan i svängen eller svängda steg */
  turnType?: 'vilplan' | 'svangd';
  /** Antal plansteg före svängen (resten kommer efter) */
  before?: number;
  /** Stegdjup för L- och U-trappor, mm */
  going?: number;
  /**
   * Hur trappan bärs: massiv (standard, ett block ner till golvet), bärande vangstycken på var sida eller
   * en mittbalk (bara rak trappa). Med vangstycken eller mittbalk blir det öppet under trappan.
   */
  build?: StairBuild;
  /** Sättsteg (den lodräta skivan mellan stegen) på en öppen trappa */
  risers?: boolean;
  /** Vangstyckenas eller mittbalkens material */
  beamMat?: 'limtra' | 'stal';
  /** Spiraltrappa: hur många grader trappan vrider sig från nedersta steget till våningen ovanför (bredd = diameter) */
  sweep?: number;
  /** Svävande trappa: hur väggen som stegen sitter i förstärks */
  wallFix?: 'regel' | 'stal' | 'massiv';
  /** Räcke på trappans öppna sidor: spjälor (standard), glas eller inget. Mot väggen sitter alltid en ledstång (utom vid inget). */
  railing?: 'spjalor' | 'glas' | 'inget';
}

export type StairBuild = 'massiv' | 'vang' | 'mittbalk' | 'svavande';

export type ElKind = 'uttag' | 'brytare' | 'lampa';

/** En elpunkt som användaren lagt till eller flyttat */
export interface ElDevice {
  id: Id;
  kind: ElKind;
  /** Position i planen (mm). Väggapparater ligger precis utanför väggens yta. */
  at: Point;
  /** Väggens riktning (för väggapparater) */
  along?: Point;
  /** Normal ut från väggytan mot rummet (eller ut från huset för utomhusapparater) */
  n?: Point;
  /** Höjd över golvet (mm). Saknas: standard för typen. */
  z?: number;
  name?: string;
  /** Egen grupp i centralen (t.ex. spis) */
  ded?: string;
  /** Sitter utomhus */
  out?: boolean;
}

export interface ElEdits {
  added?: ElDevice[];
  /** Automatiska punkter som tagits bort (eller flyttats – då finns en kopia i added) */
  removed?: { kind: ElKind; at: Point }[];
}

export interface Floor {
  id: Id;
  name: string;
  /** Våningsplan: 0 = entréplan, 1 = ovanvåning, -1 = källare */
  level: number;
  walls: Wall[];
  openings: Opening[];
  roomTags: RoomTag[];
  /** Trappor upp till nästa våning (saknas i äldre filer) */
  stairs?: Stair[];
  furniture?: Furniture[];
  /** Värme på våningen: golvvärme (standard) eller element/radiatorer */
  heating?: FloorHeating;
  /** Egna ändringar av elen: tillagda punkter och borttagna automatiska punkter */
  el?: ElEdits;
  /** Brytpunkter: punkter där en rak vägg är delad så att den kan få ett hörn eller en utbyggnad */
  breaks?: Point[];
  /** Egna grunder (används på nedersta våningen) */
  foundations?: Foundation[];
  /** Uppfart och hårdgjorda ytor på tomten (bara på våningen i marknivå) */
  paving?: Paving[];
  /**
   * Zongränser: osynliga linjer som delar ett stort rum i zoner (t.ex. kök och vardagsrum i en öppen
   * planlösning). Varje zon blir ett eget "rum" med egen typ, area och golv, men det blir ingen vägg.
   */
  zones?: ZoneLine[];
  /** Mått som lagts ut med måttbandet (ligger kvar tills de tas bort) */
  measures?: Measure[];
  /** Anteckningar (lappar) som fästs på en plats på våningen */
  notes?: Note[];
  /** Egna texter och pilar på ritningen (kommer med på utskrifterna) */
  texts?: PlanText[];
  /** Takfönster i taket ovanför våningen */
  roofWindows?: RoofWindow[];
  /** Balkonger som sitter på våningens ytterväggar */
  balconies?: Balcony[];
  /** Underlägg: en bild att rita ovanpå (bara i 2D) */
  underlay?: Underlay;
  /**
   * Vindsvåning under snedtak: knäväggarnas höjd (mm). Taket vilar då på de låga ytterväggarna och
   * innertaket följer snedtaket upp till innerväggarnas höjd. Saknas = vanlig våning.
   */
  knee?: number;
}

export type BalconySupport = 'stolpar' | 'utkragad';
export type BalconyRail = 'spjalor' | 'glas';

/** Balkong på en yttervägg. offset = mitten, mätt från väggens början (kan ligga utanför väggen om fasaden är delad) */
export interface Balcony {
  id: Id;
  wallId: Id;
  offset: number;
  /** Längs väggen */
  width: number;
  /** Ut från fasaden */
  depth: number;
  /** Saknas = stolpar */
  support?: BalconySupport;
  /** Saknas = spjälor */
  rail?: BalconyRail;
}

export type RoofWindowOpening = 'vrid' | 'topp' | 'fast';

/** Takfönster: mittpunkten i planen, och karmens mått (mm) längs takfoten och uppför takfallet */
export interface RoofWindow {
  id: Id;
  at: Point;
  width: number;
  length: number;
  /** Hur det öppnas, saknas = vridhängt */
  opens?: RoofWindowOpening;
}

/** En grupp solpaneler på ett takfall, i rader och kolumner */
export interface SolarField {
  id: Id;
  /** Mitten på fästpanelen (kolumn, rad), i planen. Takfallet under den punkten bestämmer riktning och lutning. */
  at: Point;
  anchor: [number, number];
  cols: number;
  rows: number;
  /** Panelerna ligger ner (långsidan längs takfoten) */
  lying?: boolean;
  /** Paneler som tagits bort för hand, "kolumn:rad" */
  off?: string[];
}

/** Underlägg: en bild som ligger under ritningen, med mittpunkt, bredd och vridning i ritningens mått */
export interface Underlay {
  /** Bilden som data-URL (JPEG) */
  src: string;
  /** Bildens storlek i bildpunkter */
  pxW: number;
  pxH: number;
  /** Bildens mittpunkt (mm) */
  c: Point;
  /** Bildens bredd (mm) – höjden följer bildens proportioner */
  w: number;
  /** Vridning i grader (medurs) */
  rot?: number;
  /** Hur synlig bilden är, 0–1 */
  opacity: number;
  /** Kom bilden från en PDF: sidans bredd på papperet (mm), sidnummer och antal sidor – ger skalan direkt (t.ex. 1:100) */
  paperW?: number;
  page?: number;
  pages?: number;
  /** Spegelvänd bild (när huset speglats) */
  flipX?: boolean;
  hidden?: boolean;
  /** Skalan är inställd med ett känt mått */
  scaled?: boolean;
  /** Ligger ovanpå ritningen (genomskinlig) i stället för under – bra när våningen redan har rum */
  onTop?: boolean;
}

/** En anteckning på ritningen: en lapp med text, svar och avbockning */
export type PlanTextSize = 's' | 'm' | 'l';

/** En egen text på ritningen, med en pil om arrow finns */
export interface PlanText {
  id: Id;
  /** Textens mittpunkt (mm) */
  at: Point;
  /** Texten (radbrytningar = flera rader) */
  text: string;
  /** Storlek: liten, mellan (standard) eller stor */
  size?: PlanTextSize;
  /** Pilens spets (mm) */
  arrow?: Point;
}

export interface Note {
  id: Id;
  /** Platsen lappen pekar på */
  at: Point;
  text: string;
  /** Vem som skrev (namnet man angett i webbläsaren) */
  by?: string;
  /** När den skrevs (ms sedan 1970) */
  time: number;
  /** Avbockad: frågan är löst */
  done?: boolean;
  replies?: NoteReply[];
}

export interface NoteReply {
  text: string;
  by?: string;
  time: number;
}

/** Ett mått som ligger kvar på ritningen (måttbandet) */
export interface Measure {
  id: Id;
  a: Point;
  b: Point;
}

/** En zongräns – ändarna sitter mot väggar (eller mot en annan zongräns) */
export interface ZoneLine {
  id: Id;
  a: Point;
  b: Point;
}

/** Eget à-pris för en rad i kostnadskalkylen (kr per enhet inkl. moms) */
export interface PriceOverride {
  mat?: number;
  arb?: number;
}

/** Val för kostnadskalkylen (fas 6) */
export interface CostSettings {
  /** Egna à-priser. Nyckel = radens del och namn, med siffror utbytta mot # (se src/result/prices.ts) */
  prices?: Record<string, PriceOverride>;
  /** Osäkerhetsmarginal i procent (standard 15) */
  margin?: number;
  /** Vi bygger själva: arbetskostnaden räknas inte med */
  noLabor?: boolean;
  /** Egna rader som inte passar någon annan rad, t.ex. tomt eller en offert (fast belopp) */
  extra?: CostExtra[];
}

/** Tidslinjen: startdatum och egna ändringar per fas */
export interface ScheduleSettings {
  /** När projektet börjar (projekteringen), "ÅÅÅÅ-MM-DD" */
  start?: string;
  phases?: Record<string, PhaseOverride>;
}

export interface PhaseOverride {
  /** Egen längd i veckor (i stället för den uträknade) */
  weeks?: number;
  /** Väntetid i veckor innan fasen börjar (t.ex. semester, leveranstid) */
  delay?: number;
  /** Vi gör den här fasen själva (egen insats) */
  own?: boolean;
}

/** Budget och månadskostnad: egna belopp och val. Det som saknas får ett förslag (se src/result/budget.ts). */
export interface BudgetSettings {
  /** Tomtens pris (kr) */
  plotPrice?: number;
  /** Egna belopp för engångsposterna (post-id → kr) */
  items?: Record<string, number>;
  /** Poster som inte ska med (post-id → true) */
  off?: Record<string, boolean>;
  /** Pantbrev som redan finns på tomten (kr) */
  oldDeeds?: number;
  /** Reserv i procent av bygget och avgifterna */
  reserve?: number;
  /** Kontantinsats (kr) */
  cash?: number;
  /** Bolåneränta i procent */
  rate?: number;
  /** Vad huset är värt när det är klart (kr), saknas = vad det kostar */
  value?: number;
  /** Elpris allt inräknat (kr/kWh) */
  elPrice?: number;
  /** Så stor del av solelen man använder själv (procent), saknas = uppskattas */
  solarOwn?: number;
  /** Vad man får för såld solel (kr/kWh) */
  solarSell?: number;
  /** Hushållsel per år (kWh) */
  householdKwh?: number;
  /** Egna driftkostnader per år (post-id → kr) */
  run?: Record<string, number>;
  /** Bankens kalkyl: hushållet, inkomster och andra lån */
  kalp?: KalpSettings;
}

/** Bankens kvar att leva på-kalkyl */
export interface KalpSettings {
  adults?: number;
  children?: number;
  cars?: number;
  /** Lön före skatt per månad, per vuxen (kr) */
  gross?: number[];
  /** Egen nettolön per månad, per vuxen (kr) – annars uppskattas den */
  net?: (number | null)[];
  /** Kommunalskatt i procent */
  tax?: number;
  /** Andra lån: skuld (kr) och kostnad per månad (kr) */
  otherDebt?: number;
  otherMonth?: number;
  /** Kalkylränta i procent */
  stress?: number;
  /** Egna levnadskostnader per månad (kr) i stället för schablonen */
  living?: number;
}

/** En egen rad i kostnadskalkylen: ett fast belopp i kronor inkl. moms */
export interface CostExtra {
  id: Id;
  name: string;
  amount: number;
}

/** Var gå-läget börjar: en punkt i planen (mm) på en våning, och åt vilket håll man tittar (radianer) */
export interface WalkStart {
  floorId: Id;
  p: Point;
  yaw: number;
  /** Satt vid en dörr: startpunkten följer med om dörren flyttas */
  doorId?: Id;
}

export interface House {
  version: 1;
  name: string;
  floors: Floor[];
  /** Egna material från bilder */
  materials?: CustomMaterial[];
  roof?: RoofSettings;
  /** Val för vatten och avlopp */
  va?: VaSettings;
  /** Källarens byggteknik (bara om huset har källare) */
  basement?: BasementSettings;
  /** Val för ventilation, uppvärmning och klimatort */
  energy?: EnergySettings;
  facadeMat?: string;
  roofMat?: string;
  /** Startpunkt för gå-läget (entrén) */
  walkStart?: WalkStart;
  /** Solceller på taket */
  solar?: { fields: SolarField[] };
  /** Teknik som användaren flyttat (nyckel → plats och vridning av framsidan i grader) */
  equipment?: Record<string, EquipPlace>;
  /** Kostnadskalkylens egna priser och marginal */
  cost?: CostSettings;
  /** Hela budgeten (tomt, avgifter, anslutningar) och lånet */
  budget?: BudgetSettings;
  /** Var norr är: grader medurs från uppåt i planen (0 eller saknas = uppåt är norr) */
  north?: number;
  /** Markens lutning runt huset: procent och åt vilket håll det sluttar ner (grader medurs från uppåt i planen) */
  slope?: SlopeSettings;
  /** Tomten: tomtgränsen och detaljplanens krav */
  plot?: Plot;
  /** Uteplatsen, vald i Sol och skugga (punkt i planen) */
  sunSpot?: Point;
  /** Bockade punkter i checklistan för bygglov, startbesked och kontrollplan (id → klar) */
  checklist?: Record<string, boolean>;
  /** Egna val för tidslinjen */
  schedule?: ScheduleSettings;
  /**
   * Var sektionerna går (mm i planen). a = A–A, en linje vänster–höger på detta y;
   * b = B–B, en linje upp–ner på detta x. Saknas = automatiskt nära husets mitt.
   */
  sections?: { a?: number; b?: number };
}

/** Tomten och vad detaljplanen tillåter */
export interface Plot {
  /** Tomtgränsens hörn (mm, i samma koordinater som huset) */
  pts: Point[];
  /** Fastighetsbeteckning, t.ex. Björken 1:23 */
  name?: string;
  /** Minsta avstånd till tomtgräns (mm), saknas = 4,5 m */
  minDist?: number;
  /** Största byggnadsarea enligt detaljplanen (m²) */
  maxBya?: number;
  /** Eller: största byggnadsarea i procent av tomtens area */
  maxPct?: number;
  /** Högsta nockhöjd (mm över medelmarknivån) */
  maxNock?: number;
  /** Högsta totalhöjd, högsta punkten inklusive skorsten (mm över medelmarknivån) */
  maxTotal?: number;
  /** Tillåten takvinkel (grader) */
  pitchMin?: number;
  pitchMax?: number;
  /** Högsta antal våningar (ovan mark) */
  maxFloors?: number;
  /** Prickmark (mark som inte får bebyggas) som remsor längs tomtgränsen: sida (index) och djup (mm) */
  prick?: { side: number; depth: number }[];
}
