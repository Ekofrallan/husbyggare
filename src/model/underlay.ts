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

/** Är filen en PDF? */
export const isPdf = (file: File) => file.type === 'application/pdf' || /\.pdf$/i.test(file.name);

/**
 * Läser en sida ur en PDF (t.ex. en ritning från arkitekten eller kommunen) och gör den till en bild.
 * pdf.js laddas först när den behövs, så appen blir inte tyngre för den som inte använder PDF.
 * Ger också sidans bredd på papperet, så att skalan kan anges som 1:100 i stället för med ett mått.
 */
export async function readUnderlayPdf(
  file: File,
  pageNo = 1,
): Promise<{ src: string; pxW: number; pxH: number; paperW: number; page: number; pages: number }> {
  const pdfjs = await import('pdfjs-dist');
  const worker = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;
  pdfjs.GlobalWorkerOptions.workerSrc = worker;
  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
  const doc = await task.promise;
  try {
    const pages = doc.numPages;
    const page = Math.min(Math.max(1, pageNo), pages);
    const p = await doc.getPage(page);
    const base = p.getViewport({ scale: 1 }); // 1 enhet = 1 punkt = 1/72 tum
    const k = MAX_PX / Math.max(base.width, base.height);
    const vp = p.getViewport({ scale: k });
    const c = document.createElement('canvas');
    c.width = Math.round(vp.width);
    c.height = Math.round(vp.height);
    const g = c.getContext('2d')!;
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, c.width, c.height);
    await p.render({ canvas: c, canvasContext: g, viewport: vp }).promise;
    return { src: c.toDataURL('image/jpeg', 0.85), pxW: c.width, pxH: c.height, paperW: (base.width * 25.4) / 72, page, pages };
  } finally {
    void task.destroy();
  }
}

/** "1:100", "1/50" eller bara "100" → 100 */
export function parseScale(s: string): number | null {
  const m = s.trim().replace(',', '.').match(/^(?:1\s*[:/]\s*)?(\d+(?:\.\d+)?)$/);
  const v = m ? parseFloat(m[1]) : NaN;
  return v >= 1 && v <= 100000 ? v : null;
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
