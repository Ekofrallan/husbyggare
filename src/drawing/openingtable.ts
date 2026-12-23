// Fönster- och dörrförteckningen som tabell på ritningsblad (pappers-mm). Delas på flera blad om den är lång.
import type { ListGroup, OpeningRow } from '../model/openinglist';
import { LW, type Prim } from './primitives';

const HEAD: Record<ListGroup, string> = { fonster: 'FÖNSTER', tak: 'TAKFÖNSTER (höjd = längden uppför taket)', dorr: 'DÖRRAR', port: 'PORTAR' };
const NOTES = [
  'Bredd och höjd är måtten på ritningen, räknade som karmens yttermått. Stäm av storlekar och hålmått med leverantören före beställning.',
  'Högerhängd = gångjärnen sitter till höger när du står på den sida dörren öppnas mot. Fönstrens öppningssätt och glas väljs med leverantören.',
];

/** Bryter en text i rader som ryms på bredden (Helvetica är i snitt ungefär halva texthöjden bred) */
export function wrap(text: string, width: number, size: number): string[] {
  const max = Math.max(4, Math.floor(width / (size * 0.52)));
  const out: string[] = [];
  let line = '';
  for (const word of text.split(' ')) {
    if (line && line.length + 1 + word.length > max) {
      out.push(line);
      line = word;
    } else line = line ? `${line} ${word}` : word;
  }
  if (line) out.push(line);
  return out;
}

/** Ett blads innehåll per element i listan */
export function openingTablePages(rows: OpeningRow[], area: { x: number; y: number; w: number; h: number }): Prim[][] {
  const size = area.w > 350 ? 2.8 : 2.3;
  const lh = size * 1.4;
  const pad = size * 0.8;
  const x0 = area.x + 4;
  const W = area.w - 8;
  const cols: { title: string; w: number; right?: boolean }[] = [
    { title: 'Beteckning', w: 0.08 },
    { title: 'Antal', w: 0.055, right: true },
    { title: 'Typ', w: 0.18 },
    { title: 'Bredd', w: 0.065, right: true },
    { title: 'Höjd', w: 0.065, right: true },
    { title: 'Bröstning', w: 0.08, right: true },
    { title: 'Utförande', w: 0.21 },
    { title: 'Placering', w: 0.265 },
  ];
  const xs = cols.map((_, i) => x0 + W * cols.slice(0, i).reduce((s, c) => s + c.w, 0));
  const top = area.y + 6;
  const bottom = area.y + area.h - 4 - NOTES.length * lh;

  const pages: Prim[][] = [];
  let page: Prim[] = [];
  let y = 0;
  const text = (x: number, ty: number, t: string, o: Partial<Extract<Prim, { t: 'text' }>> = {}): Prim => ({ t: 'text', p: { x, y: ty }, text: t, size, layer: 'TEXT', ...o });
  const rule = (ty: number, width: number): Prim => ({ t: 'line', a: { x: x0, y: ty }, b: { x: x0 + W, y: ty }, width, layer: 'TEXT' });
  const cell = (i: number, ty: number, t: string, o: Partial<Extract<Prim, { t: 'text' }>> = {}) =>
    cols[i].right ? text(xs[i] + W * cols[i].w - pad * 1.5, ty, t, { anchor: 'end', ...o }) : text(xs[i] + pad, ty, t, o);
  const start = () => {
    page = [];
    pages.push(page);
    y = top;
    cols.forEach((c, i) => page.push(cell(i, y + size, c.title, { bold: true })));
    y += size + pad;
    page.push(rule(y, LW.medium));
    NOTES.forEach((t, i) => page.push(text(x0 + pad, bottom + (i + 1) * lh, t, { size: size * 0.85, color: '#555' })));
  };
  start();

  let group: ListGroup | null = null;
  rows.forEach((r, k) => {
    const cells = [
      [r.mark],
      [String(r.count)],
      wrap(r.type, W * cols[2].w - 2 * pad, size),
      [String(r.width)],
      [String(r.height)],
      [r.sill === null ? '–' : String(r.sill)],
      wrap(r.detail || '–', W * cols[6].w - 2 * pad, size),
      r.places.flatMap((p) => wrap(p, W * cols[7].w - 2 * pad, size)),
    ];
    const rowH = Math.max(...cells.map((c) => c.length)) * lh + pad;
    const newGroup = r.group !== group;
    const headH = newGroup ? lh + pad * 2.5 : 0;
    // Sista raden i en grupp följs av summan
    const last = rows[k + 1]?.group !== r.group;
    const sumH = last ? lh + pad : 0;
    if (y + headH + rowH + sumH > bottom && y > top + size + pad + 1) {
      start();
      if (!newGroup) page.push(text(x0 + pad, (y += lh + pad) - pad * 0.5, `${HEAD[r.group]} (forts.)`, { bold: true, color: '#555' }));
    }
    if (newGroup) {
      page.push(text(x0 + pad, y + pad * 1.5 + size, HEAD[r.group], { bold: true, size: size * 1.15 }));
      y += headH;
      page.push(rule(y, LW.thin));
      group = r.group;
    }
    cells.forEach((lines, i) => lines.forEach((t, j) => page.push(cell(i, y + pad * 0.6 + size + j * lh, t, i === 0 ? { bold: true } : {}))));
    y += rowH;
    page.push(rule(y, LW.hair));
    if (last) {
      const g = rows.filter((x) => x.group === r.group);
      const m2 = g.reduce((s, x) => s + x.area, 0);
      page.push(text(x0 + pad, y + pad * 0.6 + size, `Summa ${g.reduce((s, x) => s + x.count, 0)} st${m2 ? `, ${m2.toFixed(1).replace('.', ',')} m² fönsteryta` : ''}`, { bold: true }));
      y += sumH;
    }
  });
  return pages;
}
