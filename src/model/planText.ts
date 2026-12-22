// Text och pilar på ritningen: en egen text (t.ex. "Bärande vägg", "Ny altan 2027") som kan ha en pil
// som pekar på något. Texten ligger i ritningens mått och blir lika stor som på en utskrift i 1:100.
// Den kommer med på utskrivna ritningar (PDF och DXF).
import { projectOnSegment } from './geometry';
import { newId } from './ops';
import type { Floor, PlanText, PlanTextSize, Point } from './types';

/** Texthöjd på papperet (mm) */
export const TEXT_PAPER: Record<PlanTextSize, number> = { s: 2.5, m: 3.5, l: 5 };
export const TEXT_SIZE_LABEL: Record<PlanTextSize, string> = { s: 'Liten', m: 'Mellan', l: 'Stor' };
/** Texthöjd i ritningen (mm) – som på en utskrift i skala 1:100 */
export const textH = (t: PlanText, scale = 100) => TEXT_PAPER[t.size ?? 'm'] * scale;

export const textLines = (t: PlanText) => (t.text.trim() ? t.text.split('\n') : ['Text']);

/** Ungefärlig ruta runt texten (halva bredden och höjden) kring mittpunkten */
export function textBox(t: PlanText, h = textH(t)): { hw: number; hh: number } {
  const lines = textLines(t);
  const chars = Math.max(...lines.map((l) => l.length), 1);
  return { hw: (chars * 0.56 * h) / 2 + h * 0.3, hh: (lines.length * 1.25 * h) / 2 + h * 0.2 };
}

/** Var pilens linje börjar: i kanten av textens ruta, på väg mot spetsen */
export function arrowStart(t: PlanText, h = textH(t)): Point | null {
  if (!t.arrow) return null;
  const { hw, hh } = textBox(t, h);
  const dx = t.arrow.x - t.at.x;
  const dy = t.arrow.y - t.at.y;
  const k = Math.min(dx ? hw / Math.abs(dx) : Infinity, dy ? hh / Math.abs(dy) : Infinity);
  if (k >= 1) return null; // spetsen ligger inne i texten
  return { x: t.at.x + dx * k, y: t.at.y + dy * k };
}

/** Pilspetsens två ben (en fylld triangel: spetsen + de här två punkterna) */
export function arrowHead(from: Point, tip: Point, len: number): [Point, Point] {
  const L = Math.hypot(tip.x - from.x, tip.y - from.y) || 1;
  const ux = (tip.x - from.x) / L;
  const uy = (tip.y - from.y) / L;
  const w = len * 0.35;
  const bx = tip.x - ux * len;
  const by = tip.y - uy * len;
  return [
    { x: bx - uy * w, y: by + ux * w },
    { x: bx + uy * w, y: by - ux * w },
  ];
}

export function addText(floor: Floor, at: Point, arrow?: Point): { floor: Floor; id: string } {
  const t: PlanText = { id: newId('tx'), at, text: '' };
  if (arrow) t.arrow = arrow;
  return { floor: { ...floor, texts: [...(floor.texts ?? []), t] }, id: t.id };
}

export function updateText(floor: Floor, id: string, patch: Partial<PlanText>): Floor {
  return {
    ...floor,
    texts: (floor.texts ?? []).map((t) => {
      if (t.id !== id) return t;
      const n = { ...t, ...patch };
      if (patch.arrow === undefined && 'arrow' in patch) delete n.arrow;
      return n;
    }),
  };
}

export function deleteText(floor: Floor, id: string): Floor {
  const rest = (floor.texts ?? []).filter((t) => t.id !== id);
  const f: Floor = { ...floor, texts: rest };
  if (!rest.length) delete f.texts;
  return f;
}

/** Tomma texter tas bort (när man klickat ut en text men inte skrivit något) */
export function dropEmptyTexts(floor: Floor): Floor {
  if (!floor.texts?.some((t) => !t.text.trim())) return floor;
  const rest = floor.texts.filter((t) => t.text.trim());
  const f: Floor = { ...floor, texts: rest };
  if (!rest.length) delete f.texts;
  return f;
}

/** Vilken text (eller pilspets) ligger under punkten? tol = några skärmpixlar i mm */
export function hitText(floor: Floor, p: Point, tol: number): { t: PlanText; part: 'text' | 'tip' } | null {
  const list = floor.texts ?? [];
  for (let i = list.length - 1; i >= 0; i--) {
    const t = list[i];
    if (t.arrow && Math.hypot(p.x - t.arrow.x, p.y - t.arrow.y) <= tol * 1.6) return { t, part: 'tip' };
  }
  for (let i = list.length - 1; i >= 0; i--) {
    const t = list[i];
    const { hw, hh } = textBox(t);
    if (Math.abs(p.x - t.at.x) <= hw + tol && Math.abs(p.y - t.at.y) <= hh + tol) return { t, part: 'text' };
    const s = arrowStart(t);
    if (s && t.arrow && projectOnSegment(p, s, t.arrow).dist <= tol) return { t, part: 'text' };
  }
  return null;
}
