// Åtgärder för flera markerade saker – används av ritytan (tangenter, drag) och panelen (knappar).
import { activeFloor, useStore, type Selection } from '../store';
import {
  copyItems,
  deleteItems,
  itemsCenter,
  pasteClip,
  transformItems,
  validItems,
  type MultiClip,
  type MultiItem,
  type Xform,
} from '../model/multisel';
import type { Point } from '../model/types';

const st = () => useStore.getState();

/** En enskild markering som sak i en flermarkering (dörrar, rum m.m. går inte) */
export function selToItems(sel: Selection): MultiItem[] {
  if (!sel) return [];
  if (sel.kind === 'multi') return sel.items;
  if (sel.kind === 'wall' || sel.kind === 'furniture' || sel.kind === 'stair' || sel.kind === 'zone' || sel.kind === 'paving' || sel.kind === 'foundation')
    return [{ kind: sel.kind, id: sel.id }];
  return [];
}

/** Sätt markeringen: en sak blir en vanlig markering (med sin egen panel), flera blir en flermarkering */
export function setItems(items: MultiItem[]) {
  if (!items.length) st().setSelection(null);
  else if (items.length === 1) st().setSelection({ kind: items[0].kind, id: items[0].id } as Selection);
  else st().setSelection({ kind: 'multi', items });
}

const current = () => selToItems(st().selection);

function applyXform(x: Xform) {
  const items = current();
  if (!items.length) return;
  let next = items;
  st().apply((f) => {
    const r = transformItems(f, items, x);
    next = r.items;
    return r.floor;
  });
  setItems(next);
}

/** Flytta markeringen (mm) */
export const moveSel = (d: Point) => applyXform({ kind: 'move', d });

/** Vrid markeringen kring sin mitt (grader, positivt = medsols) */
export function rotateSel(deg: number) {
  const c = itemsCenter(activeFloor(st()), current());
  if (c) applyXform({ kind: 'rotate', c, deg });
}

/** Spegla markeringen: 'x' = vänster–höger, 'y' = upp–ner */
export function mirrorSel(axis: 'x' | 'y') {
  const c = itemsCenter(activeFloor(st()), current());
  if (c) applyXform({ kind: 'mirror', c, axis });
}

export function deleteSel() {
  const items = current();
  if (!items.length) return;
  st().apply((f) => deleteItems(f, items));
  st().setSelection(null);
}

let pasteCount = 0;

/** Kopians bredd i mm (för att lägga den bredvid originalet) */
function clipWidth(c: MultiClip): number {
  const xs = [
    ...c.walls.flatMap((w) => [w.a.x - w.thickness / 2, w.b.x + w.thickness / 2, w.a.x + w.thickness / 2, w.b.x - w.thickness / 2]),
    ...c.furniture.map((f) => f.center.x - Math.max(f.w, f.d) / 2),
    ...c.furniture.map((f) => f.center.x + Math.max(f.w, f.d) / 2),
    ...c.stairs.flatMap((s) => [s.center.x - s.length / 2, s.center.x + s.length / 2]),
    ...c.paving.flatMap((p) => p.pts.map((q) => q.x)),
    ...c.foundations.flatMap((g) => [g.a.x, g.b.x]),
  ];
  return xs.length ? Math.ceil((Math.max(...xs) - Math.min(...xs)) / 100) * 100 : 0;
}

/** Kopiera markeringen. Returnerar false om inget gick att kopiera. */
export function copySel(): boolean {
  const clip = copyItems(activeFloor(st()), current());
  if (!clip) return false;
  st().setClipMulti(clip);
  pasteCount = 0;
  return true;
}

/**
 * Klistra in den kopierade markeringen. På samma våning hamnar kopian till höger om originalet med 1 m
 * mellanrum (och en bit till för varje gång), på en annan våning på samma ställe. Kopian blir markerad så
 * att den kan dras på plats.
 */
export function pasteSel(): boolean {
  const clip = st().clipMulti;
  if (!clip) return false;
  const same = clip.floorId === st().floorId;
  pasteCount++;
  const k = same ? pasteCount : pasteCount - 1;
  const d = { x: (clipWidth(clip) + 1000) * k, y: 0 };
  let items: MultiItem[] = [];
  st().apply((f) => {
    const r = pasteClip(f, clip, d);
    items = r.items;
    return r.floor;
  });
  if (st().tool !== 'select') st().setTool('select');
  setItems(items);
  return true;
}

/** Markeringen efter ångra, våningsbyte m.m.: ta bort det som inte längre finns */
export function cleanSel() {
  const sel = st().selection;
  if (sel?.kind !== 'multi') return;
  const v = validItems(activeFloor(st()), sel.items);
  if (v.length !== sel.items.length) setItems(v);
}
