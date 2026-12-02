// Ritningsblad → SVG (används både för förhandsvisning och som underlag till PDF).
import { cross, sub } from '../model/geometry';
import type { Prim } from './primitives';
import type { Sheet } from './sheet';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const n = (v: number) => (Math.round(v * 100) / 100).toString();

/** s = skalfaktor (modell-mm per pappers-mm) för linjebredd och text */
export function primToSvg(p: Prim, s: number): string {
  switch (p.t) {
    case 'poly': {
      const pts = p.pts.map((q) => `${n(q.x)},${n(q.y)}`).join(' ');
      const tag = p.closed ? 'polygon' : 'polyline';
      const dash = p.dash ? ` stroke-dasharray="${n(2 * s)} ${n(1.2 * s)}"` : '';
      const stroke = p.stroke ? `stroke="${p.stroke}" stroke-width="${n((p.width ?? 0.25) * s)}" stroke-linejoin="${p.join ?? 'miter'}"${dash}` : 'stroke="none"';
      return `<${tag} points="${pts}" fill="${p.fill ?? 'none'}" ${stroke}/>`;
    }
    case 'line':
      return `<line x1="${n(p.a.x)}" y1="${n(p.a.y)}" x2="${n(p.b.x)}" y2="${n(p.b.y)}" stroke="${p.color ?? '#000'}" stroke-width="${n(p.width * s)}"${p.dash ? ` stroke-dasharray="${n(2 * s)} ${n(1.2 * s)}"` : ''}/>`;
    case 'arc': {
      const sweep = cross(sub(p.from, p.c), sub(p.to, p.c)) > 0 ? 1 : 0;
      return `<path d="M ${n(p.from.x)} ${n(p.from.y)} A ${n(p.r)} ${n(p.r)} 0 0 ${sweep} ${n(p.to.x)} ${n(p.to.y)}" fill="none" stroke="#000" stroke-width="${n(p.width * s)}"/>`;
    }
    case 'text': {
      const rot = p.rotate ? ` transform="rotate(${p.rotate} ${n(p.p.x)} ${n(p.p.y)})"` : '';
      return `<text x="${n(p.p.x)}" y="${n(p.p.y)}" font-family="helvetica" font-size="${n(p.size * s)}" text-anchor="${p.anchor ?? 'start'}"${p.bold ? ' font-weight="bold"' : ''} fill="${p.color ?? '#000'}"${rot}>${esc(p.text)}</text>`;
    }
  }
}

export function sheetToSvg(sheet: Sheet): string {
  const parts: string[] = [];
  parts.push(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${sheet.w}mm" height="${sheet.h}mm" viewBox="0 0 ${sheet.w} ${sheet.h}">`,
  );
  parts.push(`<rect x="0" y="0" width="${sheet.w}" height="${sheet.h}" fill="#fff"/>`);
  for (const v of sheet.views) {
    const k = 1 / v.scale;
    const tx = v.x - v.drawing.bbox.minX * k;
    const ty = v.y - v.drawing.bbox.minY * k;
    parts.push(`<g transform="translate(${n(tx)} ${n(ty)}) scale(${k})">`);
    for (const p of v.drawing.prims) parts.push(primToSvg(p, v.scale));
    parts.push('</g>');
  }
  for (const p of sheet.overlay) parts.push(primToSvg(p, 1));
  parts.push('</svg>');
  return parts.join('\n');
}
