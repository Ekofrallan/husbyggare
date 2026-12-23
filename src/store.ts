import { create } from 'zustand';
import { addFloor as addFloorOp, deleteFloor as deleteFloorOp } from './model/ops';
import { balconies } from './model/balcony';
import { followRoomTags } from './model/tagfollow';
import { followZones } from './model/zones';
import type { MultiClip, MultiItem } from './model/multisel';
import type { Balcony, ElKind, Floor, FoundationKind, House, Opening, PavingKind, PavingMat, PlanTextSize, Point, RoofWindowOpening, WallKind } from './model/types';
export type DoorKind = 'dorr' | 'pardorr' | 'skjutdorr' | 'garageport' | 'oppning';
import { VIEWER } from './viewer';
import { loadShow, saveShow, type Show, type ShowId } from './view3d/visibility';

/** En ny text som håller på att skrivas (Text-verktyget) – visas i ritningen medan man skriver */
export interface TextDraft {
  at: Point;
  arrow?: Point;
  text?: string;
  size?: PlanTextSize;
}

export type Tool = 'select' | 'wall' | 'rect' | 'door' | 'window' | 'stair' | 'furniture' | 'el' | 'grund' | 'zon' | 'uppfart' | 'tomt' | 'matt' | 'lapp' | 'text' | 'takfonster' | 'solceller' | 'balkong';

export type Selection =
  | { kind: 'wall'; id: string }
  | { kind: 'opening'; id: string }
  | { kind: 'stair'; id: string }
  | { kind: 'foundation'; id: string }
  | { kind: 'paving'; id: string }
  | { kind: 'equip'; key: string }
  | { kind: 'furniture'; id: string }
  | { kind: 'el'; key: string }
  | { kind: 'room'; at: Point }
  | { kind: 'zone'; id: string }
  | { kind: 'measure'; id: string }
  | { kind: 'note'; id: string }
  | { kind: 'text'; id: string }
  | { kind: 'roofwin'; id: string }
  | { kind: 'solar'; id: string }
  | { kind: 'balcony'; id: string }
  /** Flera saker markerade (Shift-klick, ruta eller Ctrl+A) */
  | { kind: 'multi'; items: MultiItem[] }
  | null;

export type ViewMode = '2d' | '3d' | 'split';
/** Flikarna i högerpanelen */
export type PanelTab = 'hus' | 'vaning' | 'tak' | 'bygg';
export type WallDisplay = 'hela' | 'nere';

export interface View {
  /** pixlar per millimeter */
  scale: number;
  ox: number;
  oy: number;
}

interface State {
  house: House;
  floorId: string;
  past: House[];
  future: House[];
  transientBase: House | null;
  tool: Tool;
  selection: Selection;
  wallKind: WallKind;
  /** Vägg-verktyget ritar betonginnerväggar (bara i källaren) */
  wallConcrete: boolean;
  view: View;
  viewport: { w: number; h: number };
  viewMode: ViewMode;
  wallDisplay: WallDisplay;
  /** Vilka delar av huset som syns i 3D (filterlistan) */
  show: Show;

  setViewMode: (m: ViewMode) => void;
  /** Kontroll av planlösningen: visa markeringar på ritningen, och vilken anmärkning som är vald */
  planMarks: boolean;
  planFocus: string | null;
  setPlanMarks: (on: boolean) => void;
  /** Visa en anmärkning: byt våning, centrera ritytan på stället och markera den */
  focusPlanIssue: (key: string, floorId?: string, at?: Point) => void;
  panelTab: PanelTab;
  setPanelTab: (t: PanelTab) => void;
  toggleShow: (id: ShowId) => void;
  setShow: (s: Show) => void;
  setWallDisplay: (d: WallDisplay) => void;
  setTool: (t: Tool) => void;
  /** Underlägget: flytta bilden eller ange skalan (två punkter på bilden) */
  underlayEdit: { mode: 'move' } | { mode: 'cal'; a?: Point; b?: Point } | null;
  setUnderlayEdit: (e: State['underlayEdit']) => void;
  /** Platsen för en ny anteckning som håller på att skrivas (Lapp-verktyget) */
  noteDraft: Point | null;
  /** En ny text som håller på att skrivas: var den ska stå och var pilen pekar */
  textDraft: TextDraft | null;
  /** Storleken på nästa takfönster (samma som det förra) */
  roofWinSize: { width: number; length: number; opens?: RoofWindowOpening };
  /** Måtten på nästa balkong */
  balcSize: Pick<Balcony, 'width' | 'depth' | 'support' | 'rail'>;
  setTextDraft: (d: TextDraft | null) => void;
  setNoteDraft: (p: Point | null) => void;
  /** Visa anteckningarna i ritningen och i 3D (sparas i webbläsaren) */
  showNotes: boolean;
  setShowNotes: (on: boolean) => void;
  /** Visa en anteckning: byt våning och markera den */
  focusNote: (floorId: string, id: string) => void;
  /** Möbeltyp som håller på att placeras */
  placeType: string | null;
  /** Elpunkt som ska sättas ut med El-verktyget (null = flytta/markera) */
  placeEl: ElKind | null;
  setPlaceEl: (k: ElKind | null) => void;
  placeRot: number;
  startPlacing: (type: string) => void;
  setPlaceRot: (r: number) => void;
  setFloor: (id: string) => void;
  addFloor: (where: 'above' | 'below') => void;
  deleteFloor: (id: string) => void;
  setSelection: (s: Selection) => void;
  setWallKind: (k: WallKind, concrete?: boolean) => void;
  /** Kopierad dörr/fönster (Ctrl+C) */
  clipOpening: Opening | null;
  /** Klistrar in kopian: dörr-/fönsterverktyget sätter ut kopior av clipOpening */
  pasting: boolean;
  copyOpening: (o: Opening) => void;
  /** Kopierade saker (flera markerade, Ctrl+C) – klistras in med Ctrl+V, även på en annan våning */
  clipMulti: MultiClip | null;
  setClipMulti: (c: MultiClip | null) => void;
  /** Börja klistra in (Ctrl+V). Returnerar false om inget är kopierat */
  startPaste: () => boolean;
  /** Vilken sorts grund Grund-verktyget lägger ut */
  foundationKind: FoundationKind;
  setFoundationKind: (k: FoundationKind) => void;
  /** Vad Uppfart-verktyget ritar och av vad */
  pavingKind: PavingKind;
  pavingMat: PavingMat;
  setPavingKind: (k: PavingKind) => void;
  setPavingMat: (m: PavingMat) => void;
  /** Vilken sorts dörr dörrverktyget sätter */
  doorKind: DoorKind;
  setDoorKind: (k: DoorKind) => void;
  setView: (v: View) => void;
  setViewport: (w: number, h: number) => void;
  fitView: () => void;

  /** Ändra aktiv våning och spara i ångra-historiken */
  apply: (fn: (f: Floor) => Floor) => void;
  applyHouse: (fn: (h: House) => House) => void;
  /** För drag: ändringar räknas från ett utgångsläge och hamnar som ett enda ångra-steg */
  beginTransient: () => void;
  transient: (fn: (f: Floor) => Floor) => void;
  /** Som transient, men för hela huset (t.ex. tomtgränsen) */
  transientHouse: (fn: (h: House) => House) => void;
  endTransient: (fn?: (f: Floor) => Floor) => void;
  cancelTransient: () => void;

  undo: () => void;
  redo: () => void;
  load: (h: House) => void;
}

const STORAGE_KEY = 'husbyggare.house.v1';
const HISTORY = 200;

export function emptyHouse(): House {
  return {
    version: 1,
    name: 'Vårt hus',
    floors: [{ id: 'plan1', name: 'Plan 1', level: 0, walls: [], openings: [], roomTags: [] }],
  };
}

export function isHouse(h: unknown): h is House {
  const x = h as House;
  return !!x && x.version === 1 && Array.isArray(x.floors) && x.floors.length > 0;
}

function loadSaved(): House | null {
  if (VIEWER) return null;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const h = JSON.parse(raw);
    return isHouse(h) ? h : null;
  } catch {
    return null;
  }
}

function mapFloor(h: House, id: string, fn: (f: Floor) => Floor): House {
  let changed = false;
  const floors = h.floors.map((f) => {
    if (f.id !== id) return f;
    let n = fn(f);
    if (n !== f) {
      changed = true;
      // Rumsetiketterna och zongränserna följer med när väggarna flyttas
      n = followZones(f, n);
      n = followRoomTags(f, n);
    }
    return n;
  });
  return changed ? { ...h, floors } : h;
}

const initial = loadSaved() ?? emptyHouse();

export const useStore = create<State>((set, get) => ({
  house: initial,
  floorId: validFloor(initial, ''),
  past: [],
  future: [],
  transientBase: null,
  tool: 'select',
  selection: null,
  wallKind: 'yttervagg',
  wallConcrete: false,
  view: { scale: 0.08, ox: 400, oy: 300 },
  viewport: { w: 800, h: 600 },
  viewMode: 'split',
  wallDisplay: 'hela',
  show: loadShow(),

  setViewMode: (viewMode) => set({ viewMode }),
  planMarks: false,
  planFocus: null,
  setPlanMarks: (planMarks) => set({ planMarks, planFocus: planMarks ? get().planFocus : null }),
  focusPlanIssue: (key, floorId, at) => {
    const s = get();
    const patch: Partial<State> = { planMarks: true, planFocus: key };
    if (floorId && floorId !== s.floorId) Object.assign(patch, { floorId, selection: null });
    if (s.viewMode === '3d') patch.viewMode = 'split';
    set(patch);
    if (at) {
      const { viewport } = get();
      const scale = Math.max(get().view.scale, 0.1);
      set({ view: { scale, ox: viewport.w / 2 - at.x * scale, oy: viewport.h / 2 - at.y * scale } });
    } else if (floorId && floorId !== s.floorId) get().fitView();
  },
  panelTab: 'hus',
  setPanelTab: (panelTab) =>
    set((s) => ({ panelTab, selection: null, tool: s.tool === 'el' || s.tool === 'furniture' || s.tool === 'solceller' ? 'select' : s.tool, placeType: null, placeEl: null })),
  toggleShow: (id) =>
    set((s) => {
      const show = { ...s.show, [id]: !s.show[id] };
      saveShow(show);
      return { show };
    }),
  setShow: (show) => {
    saveShow(show);
    set({ show });
  },
  setWallDisplay: (wallDisplay) => set({ wallDisplay }),
  // Ritverktygen behöver 2D-vyn
  setTool: (tool) => {
    const was = get().tool;
    set((s) => ({
      tool,
      pasting: false,
      noteDraft: null,
      textDraft: null,
      underlayEdit: null,
      placeType: tool === 'furniture' ? s.placeType : null,
      placeEl: tool === 'el' ? s.placeEl : null,
      selection: tool !== s.tool && (tool === 'el' || s.tool === 'el' || tool === 'solceller' || s.tool === 'solceller') ? null : s.selection,
      viewMode: tool !== 'select' && s.viewMode === '3d' ? 'split' : s.viewMode,
    }));
    // Tomtgränsen: visa hela tomten när verktyget väljs
    if (tool === 'tomt' && was !== 'tomt' && get().house.plot) get().fitView();
  },
  placeEl: null,
  setPlaceEl: (placeEl) => set((s) => ({ placeEl, tool: 'el', selection: null, viewMode: s.viewMode === '3d' ? 'split' : s.viewMode })),
  setSelection: (selection) => set({ selection, noteDraft: null, textDraft: null }),
  setFloor: (floorId) => set({ floorId, selection: null, noteDraft: null, textDraft: null, underlayEdit: null }),
  underlayEdit: null,
  setUnderlayEdit: (underlayEdit) => set((s) => ({ underlayEdit, selection: underlayEdit ? null : s.selection, tool: underlayEdit ? 'select' : s.tool, viewMode: underlayEdit && s.viewMode === '3d' ? 'split' : s.viewMode })),
  noteDraft: null,
  setNoteDraft: (noteDraft) => set({ noteDraft, selection: null }),
  roofWinSize: { width: 780, length: 1180 },
  balcSize: { width: 3000, depth: 1600 },
  textDraft: null,
  setTextDraft: (textDraft) => set({ textDraft, selection: null }),
  showNotes: localStorage.getItem('husbyggare.showNotes') !== '0',
  setShowNotes: (showNotes) => {
    localStorage.setItem('husbyggare.showNotes', showNotes ? '1' : '0');
    set({ showNotes });
  },
  focusNote: (floorId, id) => {
    if (floorId !== get().floorId) get().setFloor(floorId);
    set({ selection: { kind: 'note', id }, noteDraft: null, showNotes: true });
  },
  placeType: null,
  placeRot: 0,
  startPlacing: (placeType) => set((s) => ({ placeType, tool: 'furniture', selection: null, viewMode: s.viewMode === '3d' ? 'split' : s.viewMode })),
  setPlaceRot: (placeRot) => set({ placeRot }),
  addFloor: (where) => {
    const s = get();
    const r = addFloorOp(s.house, where);
    set({ house: r.house, floorId: r.floorId, past: [...s.past.slice(-HISTORY), s.house], future: [], selection: null });
  },
  deleteFloor: (id) => {
    const s = get();
    const house = deleteFloorOp(s.house, id);
    if (house === s.house) return;
    set({ house, floorId: validFloor(house, s.floorId), past: [...s.past.slice(-HISTORY), s.house], future: [], selection: null });
  },
  setWallKind: (wallKind, concrete = false) => set({ wallKind, wallConcrete: concrete && wallKind === 'innervagg' }),
  foundationKind: 'kallplatta',
  setFoundationKind: (foundationKind) => set({ foundationKind, tool: 'grund' }),
  pavingKind: 'vag',
  pavingMat: 'grus',
  setPavingKind: (pavingKind) => set({ pavingKind, tool: 'uppfart' }),
  setPavingMat: (pavingMat) => set({ pavingMat, tool: 'uppfart' }),
  clipOpening: null,
  pasting: false,
  copyOpening: (o) => set({ clipOpening: o, clipMulti: null }),
  clipMulti: null,
  setClipMulti: (clipMulti) => set({ clipMulti, clipOpening: clipMulti ? null : get().clipOpening }),
  startPaste: () => {
    const c = get().clipOpening;
    if (!c) return false;
    set((s) => ({
      tool: c.kind === 'fonster' ? 'window' : 'door',
      pasting: true,
      selection: null,
      placeType: null,
      placeEl: null,
      viewMode: s.viewMode === '3d' ? 'split' : s.viewMode,
    }));
    return true;
  },
  doorKind: 'dorr',
  setDoorKind: (doorKind) => set({ doorKind, tool: 'door', pasting: false }),
  setView: (view) => set({ view }),
  setViewport: (w, h) => set({ viewport: { w, h } }),
  fitView: () => {
    const { house, floorId, viewport, tool } = get();
    const floor = house.floors.find((f) => f.id === floorId)!;
    const pts = floor.walls.flatMap((w) => [w.a, w.b]);
    // Balkongerna ska synas, och måttkedjorna utanför dem
    for (const x of balconies(house)) if (x.floor.id === floorId || x.floor.level === floor.level + 1) pts.push(...x.poly);
    if (tool === 'tomt' && house.plot) pts.push(...house.plot.pts);
    if (!pts.length) {
      set({ view: { scale: 0.08, ox: viewport.w / 2, oy: viewport.h / 2 } });
      return;
    }
    const minX = Math.min(...pts.map((p) => p.x));
    const maxX = Math.max(...pts.map((p) => p.x));
    const minY = Math.min(...pts.map((p) => p.y));
    const maxY = Math.max(...pts.map((p) => p.y));
    const margin = 2500;
    const scale = Math.min(viewport.w / (maxX - minX + margin * 2), viewport.h / (maxY - minY + margin * 2), 0.4);
    set({
      view: {
        scale,
        ox: viewport.w / 2 - ((minX + maxX) / 2) * scale,
        oy: viewport.h / 2 - ((minY + maxY) / 2) * scale,
      },
    });
  },

  apply: (fn) => {
    const s = get();
    const next = mapFloor(s.house, s.floorId, fn);
    if (next !== s.house) set({ house: next, past: [...s.past.slice(-HISTORY), s.house], future: [] });
  },
  applyHouse: (fn) => {
    const s = get();
    const next = fn(s.house);
    if (next !== s.house) set({ house: next, past: [...s.past.slice(-HISTORY), s.house], future: [] });
  },
  beginTransient: () => set((s) => ({ transientBase: s.house })),
  transient: (fn) => {
    const s = get();
    if (s.transientBase) set({ house: mapFloor(s.transientBase, s.floorId, fn) });
  },
  transientHouse: (fn) => {
    const s = get();
    if (s.transientBase) set({ house: fn(s.transientBase) });
  },
  endTransient: (fn) => {
    const s = get();
    const base = s.transientBase;
    if (!base) return;
    const final = fn ? mapFloor(s.house, s.floorId, fn) : s.house;
    set({ house: final, past: [...s.past.slice(-HISTORY), base], future: [], transientBase: null });
  },
  cancelTransient: () => {
    const s = get();
    if (s.transientBase) set({ house: s.transientBase, transientBase: null });
  },

  undo: () => {
    const s = get();
    if (!s.past.length) return;
    set({
      house: s.past[s.past.length - 1],
      past: s.past.slice(0, -1),
      future: [s.house, ...s.future],
      selection: null,
      floorId: validFloor(s.past[s.past.length - 1], s.floorId),
    });
  },
  redo: () => {
    const s = get();
    if (!s.future.length) return;
    set({ house: s.future[0], future: s.future.slice(1), past: [...s.past, s.house], selection: null, floorId: validFloor(s.future[0], s.floorId) });
  },
  load: (h) =>
    set((s) => ({ house: h, floorId: validFloor(h, ''), past: [...s.past, s.house], future: [], selection: null })),
}));

function validFloor(h: House, id: string) {
  return h.floors.some((f) => f.id === id) ? id : (h.floors.find((f) => f.level === 0) ?? h.floors[0]).id;
}

export const activeFloor = (s: State) => s.house.floors.find((f) => f.id === s.floorId) ?? s.house.floors[0];

// Autospara i webbläsaren
let saveTimer: number | undefined;
useStore.subscribe((s, prev) => {
  // En läslänk får aldrig skriva över huset man själv ritar på
  if (VIEWER || s.house === prev.house || s.transientBase) return;
  window.clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(s.house));
    } catch {
      // Webbläsarens utrymme är fullt (t.ex. stora underlägg) – huset sparas ändå på servern och i fil
    }
  }, 400);
});
