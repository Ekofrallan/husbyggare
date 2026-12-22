// Rumsbeskrivningen som tabell på ritningsblad (pappers-mm). Delas på flera blad om den är lång.
import { formatArea } from '../editor/format';
import type { RoomDesc } from '../model/roomdesc';
import { wrap } from './openingtable';
import { LW, type Prim } from './primitives';

const NOTES = [
  '(förslag) = inget eget val är gjort, appens standard visas. Ej valt = bestäm innan offert. El, värme och ventilation är räknade med tumregler och ska',
  'projekteras av installatörerna. Fönster och dörrar: se fönster- och dörrförteckningen. Rumsnumren står på planritningarna.',
];

export function roomTablePages(rows: RoomDesc[], area: { x: number; y: number; w: number; h: number }): Prim[][] {
  const size = area.w > 350 ? 2.6 : 2.1;
  const lh = size * 1.4;
  const pad = size * 0.8;
  const x0 = area.x + 4;
  const W = area.w - 8;
  const all: { title: string; w: number; get: (r: RoomDesc) => string[] }[] = [
    { title: 'Rum', w: 0.13, get: (r) => [`${r.no} ${r.name}`, formatArea(r.area), `Takhöjd ${r.height}`] },
    { title: 'Golv', w: 0.1, get: (r) => [r.golv] },
    { title: 'Väggar', w: 0.1, get: (r) => [r.vagg] },
    { title: 'Tak', w: 0.09, get: (r) => [r.tak] },
    { title: 'El', w: 0.155, get: (r) => r.el },
    { title: 'Värme och luft', w: 0.105, get: (r) => r.klimat },
    { title: 'Inredning och utrustning', w: 0.15, get: (r) => r.inredning },
    { title: 'Fönster, dörrar', w: 0.075, get: (r) => (r.marks.length ? [r.marks.join(', ')] : []) },
    { title: 'Övrigt', w: 0.095, get: (r) => r.ovrigt.split('\n').filter(Boolean) },
  ];
  // Utan fönster- och dörrförteckningen finns inga beteckningar att visa
  const cols = all.filter((c) => c.title !== 'Fönster, dörrar' || rows.some((r) => r.marks.length));
  const sum = cols.reduce((s, c) => s + c.w, 0);
  const cw = cols.map((c) => (W * c.w) / sum);
  const xs = cols.map((_, i) => x0 + cw.slice(0, i).reduce((s, v) => s + v, 0));
  const top = area.y + 6;
  const bottom = area.y + area.h - 4 - NOTES.length * lh;
  const headY = top + size + pad;

  const pages: Prim[][] = [];
  let page: Prim[] = [];
  let y = 0;
  const text = (x: number, ty: number, t: string, o: Partial<Extract<Prim, { t: 'text' }>> = {}): Prim => ({ t: 'text', p: { x, y: ty }, text: t, size, layer: 'TEXT', ...o });
  const rule = (ty: number, width: number): Prim => ({ t: 'line', a: { x: x0, y: ty }, b: { x: x0 + W, y: ty }, width, layer: 'TEXT' });
  const start = () => {
    page = [];
    pages.push(page);
    cols.forEach((c, i) => page.push(text(xs[i] + pad, top + size, c.title, { bold: true })));
    y = headY;
    page.push(rule(y, LW.medium));
    NOTES.forEach((t, i) => page.push(text(x0 + pad, bottom + (i + 1) * lh, t, { size: size * 0.85, color: '#555' })));
  };
  start();

  let floor: string | null = null;
  for (const r of rows) {
    const cells = cols.map((c, i) => {
      const lines = c.get(r).flatMap((t) => wrap(t, cw[i] - 2 * pad, size));
      return lines.length ? lines : ['–'];
    });
    const nameLines = wrap(`${r.no} ${r.name}`, cw[0] - 2 * pad, size).length;
    const rowH = Math.max(...cells.map((c) => c.length)) * lh + pad * 1.4;
    const newFloor = r.floorId !== floor;
    const headH = lh + pad * 2;
    if (y + (newFloor ? headH : 0) + rowH > bottom && y > headY) start();
    if (newFloor || y === headY) {
      page.push(text(x0 + pad, y + pad * 1.2 + size, `${r.floor.toUpperCase()}${newFloor ? '' : ' (forts.)'}`, { bold: true, size: size * 1.15 }));
      y += headH;
      page.push(rule(y, LW.thin));
      floor = r.floorId;
    }
    cells.forEach((lines, i) => lines.forEach((t, j) => page.push(text(xs[i] + pad, y + pad * 0.7 + size + j * lh, t, i === 0 && j < nameLines ? { bold: true } : {}))));
    y += rowH;
    page.push(rule(y, LW.hair));
  }
  return pages;
}
