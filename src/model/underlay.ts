// Underlägg: en bild (inskannad ritning, foto av en planritning eller nybyggnadskartan) som ligger under ritningen
// på en våning. Man anger ett känt mått på bilden så att skalan blir rätt, och ritar sedan väggarna ovanpå.
// Bilden sparas i huset (förminskad till högst MAX_PX bildpunkter på längden) och syns bara i 2D.
import { dist } from './geometry';
import type { Floor, Point, Underlay } from './types';

/** Största sida på den sparade bilden (bildpunkter) – håller husfilen lagom stor */
const MAX_PX = 2400;

/** Läser en bildfil och förminskar den vid behov. Ger bilden som data-URL och dess storlek */
export async function readUnderlayImage(file: File): Promise<{ src: string; pxW: number; pxH: number }> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((res, rej) => {
      const i = new Image();
      i.onload = () => res(i);
      i.onerror = () => rej(new Error('Bilden gick inte att läsa'));
      i.src = url;
    });
    const k = Math.min(1, MAX_PX / Math.max(img.naturalWidth, img.naturalHeight));
    const pxW = Math.max(1, Math.round(img.naturalWidth * k));
    const pxH = Math.max(1, Math.round(img.naturalHeight * k));
    const c = document.createElement('canvas');
    c.width = pxW;
    c.height = pxH;
    const g = c.getContext('2d')!;
    // Vit botten (genomskinliga PNG-bilder blir annars svåra att se)
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, pxW, pxH);
    g.drawImage(img, 0, 0, pxW, pxH);
    return { src: c.toDataURL('image/jpeg', 0.85), pxW, pxH };
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function setUnderlay(floor: Floor, u: Underlay | undefined): Floor {
  const f = { ...floor };
  if (u) f.underlay = u;
  else delete f.underlay;
  return f;
}

export function patchUnderlay(floor: Floor, patch: Partial<Underlay>): Floor {
  return floor.underlay ? { ...floor, underlay: { ...floor.underlay, ...patch } } : floor;
}

/** Bildens höjd i mm */
export const underlayH = (u: Underlay) => (u.w * u.pxH) / u.pxW;

/**
 * Skalan: punkterna a och b på bilden ligger `real` mm från varandra i verkligheten. Bilden förstoras eller
 * förminskas kring a, så att a ligger kvar där den är.
 */
export function calibrateUnderlay(u: Underlay, a: Point, b: Point, real: number): Underlay {
  const d = dist(a, b);
  if (d < 1 || real <= 0) return u;
  const k = real / d;
  return { ...u, w: u.w * k, c: { x: a.x + (u.c.x - a.x) * k, y: a.y + (u.c.y - a.y) * k } };
}

/** Läser "4,5 m", "4500", "4500 mm" eller "450 cm" → mm. Utan enhet: under 100 = meter, annars mm */
export function parseLength(s: string): number | null {
  const m = s.trim().replace(',', '.').match(/^(\d+(?:\.\d+)?)\s*(mm|cm|m)?$/i);
  if (!m) return null;
  const v = parseFloat(m[1]);
  const unit = (m[2] ?? (v < 100 ? 'm' : 'mm')).toLowerCase();
  return unit === 'm' ? v * 1000 : unit === 'cm' ? v * 10 : v;
}
