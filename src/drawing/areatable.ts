// Areorna (BOA, BIA, BTA, OPA och BYA) som tabell på ett ritningsblad (pappers-mm).
import type { HouseAreas } from '../model/areas';
import { wrap } from './openingtable';
import { LW, type Prim } from './primitives';

export const m2 = (v: number) => v.toFixed(1).replace('.', ',');

const DEFS: [string, string][] = [
  ['BOA', 'Boarea: bostadens golv innanför ytterväggarna, med innerväggar och trappor inräknade.'],
  ['BIA', 'Biarea: garage, teknikrum (pannrum), uterum, förråd som bara nås utifrån och källare. I en suterrängvåning det som ligger mer än 6 m från en yttervägg mot det fria.'],
  ['BTA', 'Bruttoarea: alla våningar mätta till ytterväggarnas utsida.'],
  ['OPA', 'Öppenarea: carport, altan och balkong som är ritade med öppna sidor. Ytan under en utskjutande övervåning räknas bara om den är ritad så.'],
  ['BYA', 'Byggnadsarea: ytan huset tar på marken, sett uppifrån, med balkonger. Takutsprång är inte medräknade.'],
];

export function areaTablePrims(a: HouseAreas, area: { x: number; y: number; w: number; h: number }): Prim[] {
  const big = area.w > 350;
  const size = big ? 3.2 : 2.5;
  const lh = size * 1.45;
  const row = size * 2.1;
  const x0 = area.x + 6;
  const W = area.w * 0.5;
  const out: Prim[] = [];
  const text = (x: number, y: number, t: string, o: Partial<Extract<Prim, { t: 'text' }>> = {}) => out.push({ t: 'text', p: { x, y }, text: t, size, layer: 'TEXT', ...o });
  const rule = (y: number, width: number, x = x0, w = W) => out.push({ t: 'line', a: { x, y }, b: { x: x + w, y }, width, layer: 'TEXT' });
  const colX = [0.52, 0.68, 0.84, 1].map((k) => x0 + W * k - 1.5);
  const line = (y: number, name: string, v: string[], bold = false) => {
    text(x0 + 1.5, y, name, { bold });
    v.forEach((t, i) => text(colX[i], y, t, { anchor: 'end', bold }));
  };
  let y = area.y + 10;
  line(y, 'Areor, m²', ['BOA', 'BIA', 'BTA', 'OPA'], true);
  rule(y + size * 0.7, LW.medium);
  for (const f of a.floors) {
    y += row;
    line(y, f.name, [f.boa, f.bia, f.bta, f.opa].map(m2));
    rule(y + size * 0.7, LW.hair);
  }
  y += row;
  line(y, 'Hela huset', [a.total.boa, a.total.bia, a.total.bta, a.total.opa].map(m2), true);
  rule(y + size * 0.7, LW.medium);
  y += row;
  text(x0 + 1.5, y, 'Byggnadsarea (BYA)', { bold: true });
  text(colX[0], y, m2(a.bya), { anchor: 'end', bold: true });

  // Vad biarean består av
  const bottom = area.y + area.h - 8 - (big ? 2 : 3) * lh;
  if (a.biaParts.length) {
    y += row * 1.6;
    text(x0 + 1.5, y, 'I biarean ingår', { bold: true });
    rule(y + size * 0.7, LW.thin);
    const max = Math.max(1, Math.floor((bottom - y) / lh) - 2);
    const parts = a.biaParts.length > max ? a.biaParts.slice(0, max - 1) : a.biaParts;
    y += size * 0.7;
    for (const p of parts) {
      y += lh;
      text(x0 + 1.5, y, wrap(`${p.floor}: ${p.room}${p.why ? ` – ${p.why}` : ''}`, W * 0.84, size)[0]);
      text(colX[3], y, m2(p.area), { anchor: 'end' });
    }
    if (parts.length < a.biaParts.length) text(x0 + 1.5, (y += lh), `… och ${a.biaParts.length - parts.length} rum till`);
  }

  // Förklaringar till höger
  const dx = x0 + W + 10;
  const dw = area.x + area.w - 6 - dx;
  let dy = area.y + 10;
  text(dx, dy, 'Så räknas de', { bold: true });
  rule(dy + size * 0.7, LW.medium, dx, dw);
  dy += size * 0.7 + lh * 1.2;
  const block = (label: string, t: string) => {
    text(dx, dy, label, { bold: true });
    for (const l of wrap(t, dw - 14, size)) {
      text(dx + 14, dy, l);
      dy += lh;
    }
    dy += lh * 0.5;
  };
  for (const [k, t] of DEFS) block(k, t);
  if (a.low > 0.05) block('Snedtak', `Golvet mäts där takhöjden är minst 1,90 m och 60 cm till ut under snedtaket. ${m2(a.low)} m² golv är för lågt och räknas inte.`);

  const note = 'Räknat ur ritningen enligt huvudreglerna i SS 21054, så som de beskrivs av SIS och Skatteverket. Areorna är preliminära: en slutlig uppgift till bygglov, lån eller försäljning ska kontrolleras mot standarden.';
  wrap(note, area.w - 14, size * 0.9).forEach((t, i) => text(x0 + 1.5, area.y + area.h - 4 - (big ? 1 : 2) * lh + i * lh, t, { size: size * 0.9, color: '#555' }));
  return out;
}
