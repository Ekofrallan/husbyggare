// Materialbibliotek: inbyggda material ritas fram i webbläsaren (inga bildfiler behövs),
// egna material kommer från bilder som användaren lägger till.
import type { CustomMaterial, House, MatCategory } from './types';

export interface MaterialDef {
  id: string;
  name: string;
  category: MatCategory;
  /** Ytan som en bild täcker, mm */
  tile: number;
  /** Medelfärg */
  color: string;
  builtin: boolean;
  /** Data-URL för egna material */
  url?: string;
  gen?: (ctx: CanvasRenderingContext2D, S: number, rnd: () => number) => void;
}

/**
 * Hur ytan fångar ljuset i 3D. Reliefen räknas fram ur bilden:
 * - fogar: mörka linjer (fogar, skarvar, spår) ligger lägre än plattorna/brädorna
 * - ojamn: hela ytan är ojämn (puts, betong, matta)
 * - slat: nästan slät (målad vägg, tapet)
 */
export interface Surface {
  kind: 'fogar' | 'ojamn' | 'slat';
  /** Hur kraftig reliefen är (0 = platt) */
  relief: number;
  /** Ytans grovhet: 0 = blank som glas, 1 = helt matt */
  rough: number;
  /** Grovheten i fogarna/de låga delarna */
  groove?: number;
  /** Metall (plåt) */
  metal?: number;
}

const SURF = (kind: Surface['kind'], relief: number, rough: number, groove?: number, metal?: number): Surface => ({ kind, relief, rough, groove, metal });

/** Ytan för varje inbyggt material */
const SURFACES: Record<string, Surface> = {
  'golv-ek': SURF('fogar', 2, 0.42, 0.75),
  'golv-ljus-ek': SURF('fogar', 2, 0.45, 0.75),
  'golv-valnot': SURF('fogar', 2, 0.4, 0.75),
  'golv-grabrun': SURF('fogar', 2, 0.5, 0.8),
  'golv-klinker-gra': SURF('fogar', 4, 0.55, 0.95),
  'golv-klinker-vit': SURF('fogar', 4, 0.3, 0.95),
  'golv-klinker-mork': SURF('fogar', 4, 0.45, 0.95),
  'golv-schack': SURF('slat', 0.1, 0.22),
  'golv-betong': SURF('ojamn', 1, 0.55),
  'golv-matta': SURF('ojamn', 3, 1),
  'vagg-betong': SURF('ojamn', 1.5, 0.8),
  'vagg-kakel-vit': SURF('fogar', 4, 0.12, 0.9),
  'vagg-kakel-metro': SURF('fogar', 4, 0.1, 0.9),
  'vagg-kakel-gron': SURF('fogar', 4, 0.12, 0.9),
  'vagg-tapet-rand': SURF('slat', 0.12, 0.85),
  'vagg-panel': SURF('fogar', 3, 0.6, 0.8),
  'fasad-tegel': SURF('fogar', 5, 0.9, 1),
  'fasad-tegel-gult': SURF('fogar', 5, 0.9, 1),
  'fasad-puts-vit': SURF('ojamn', 3, 0.95),
  'mark-gras': SURF('ojamn', 4, 0.95),
  'mark-grus': SURF('ojamn', 5, 0.95),
  'mark-asfalt': SURF('ojamn', 2, 0.9),
  'mark-rabatt': SURF('ojamn', 5, 1),
  'mark-plattor': SURF('fogar', 4, 0.85, 1),
  'fasad-puts-gra': SURF('ojamn', 3, 0.95),
  'tak-betong-svart': SURF('fogar', 5, 0.75, 0.9),
  'tak-tegel-rod': SURF('fogar', 5, 0.7, 0.9),
  'tak-plat-svart': SURF('fogar', 2.5, 0.4, 0.5, 0.35),
  'tak-plat-rod': SURF('fogar', 2.5, 0.4, 0.5, 0.35),
  'tak-papp': SURF('ojamn', 3, 0.95),
};

/** Ytan för ett material: egen tabellrad, annars efter kategori (målade väggar, fasadpanel, egna bilder) */
export function materialSurface(m: MaterialDef): Surface {
  const s = SURFACES[m.id];
  if (s) return s;
  if (!m.builtin) return m.category === 'vagg' ? SURF('ojamn', 1, 0.85) : SURF('ojamn', 1.5, m.category === 'golv' ? 0.6 : 0.85);
  if (m.id.startsWith('fasad-')) return SURF('fogar', 3, 0.8, 0.9);
  if (m.category === 'vagg') return SURF('slat', 0.12, 0.88);
  return SURF('ojamn', 1, 0.8);
}

export const CATEGORY_LABEL: Record<MatCategory, string> = {
  golv: 'Golv',
  vagg: 'Väggar',
  fasad: 'Fasad',
  tak: 'Tak',
};

export const DEFAULT_MAT = {
  golv: null as string | null, // rumstypens färg
  vagg: 'vagg-vit',
  fasad: 'fasad-panel-vit',
  tak: 'tak-betong-svart',
};

/** Våtrum: utan egna val får de klinker på golvet och kakel på väggarna (i 3D) */
const WET_ROOMS = ['badrum', 'wc', 'tvatt'];
export const isWetRoom = (type?: string) => !!type && WET_ROOMS.includes(type);

/** Rummets material när man inte valt något eget: golv (null = rumstypens färg) och väggarnas insida */
export function roomDefaultMats(type?: string): { golv: string | null; vagg: string } {
  return isWetRoom(type) ? { golv: 'golv-klinker-vit', vagg: 'vagg-kakel-vit' } : { golv: DEFAULT_MAT.golv, vagg: DEFAULT_MAT.vagg };
}

// ---------- Rit-hjälpare ----------

function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const hash = (s: string) => [...s].reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) | 0, 7);

function shade(hex: string, amt: number) {
  const n = parseInt(hex.slice(1), 16);
  const f = (c: number) => Math.max(0, Math.min(255, Math.round(c + amt * 255)));
  const r = f((n >> 16) & 255);
  const g = f((n >> 8) & 255);
  const b = f(n & 255);
  return `rgb(${r},${g},${b})`;
}

/** Fin brus per pixel (sömlöst eftersom varje pixel är oberoende) */
function noise(ctx: CanvasRenderingContext2D, S: number, amount: number, rnd: () => number) {
  const img = ctx.getImageData(0, 0, S, S);
  for (let i = 0; i < img.data.length; i += 4) {
    const d = (rnd() - 0.5) * amount * 255;
    img.data[i] += d;
    img.data[i + 1] += d;
    img.data[i + 2] += d;
  }
  ctx.putImageData(img, 0, 0);
}

const solid = (color: string, n = 0.03) => (ctx: CanvasRenderingContext2D, S: number, rnd: () => number) => {
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, S, S);
  noise(ctx, S, n, rnd);
};

/** Trägolv/brädor: liggande rader med olika långa brädor */
const planks = (base: string, rows: number, vary = 0.08) => (ctx: CanvasRenderingContext2D, S: number, rnd: () => number) => {
  const rh = S / rows;
  for (let r = 0; r < rows; r++) {
    let x = -rnd() * S;
    while (x < S) {
      const len = S * (0.35 + rnd() * 0.5);
      const c = shade(base, (rnd() - 0.5) * vary * 2);
      for (const off of [0, S]) {
        ctx.fillStyle = c;
        ctx.fillRect(x + off - S, r * rh, len, rh);
        ctx.fillRect(x + off, r * rh, len, rh);
      }
      // ådring
      ctx.strokeStyle = shade(base, -0.07);
      ctx.globalAlpha = 0.35;
      for (let g = 0; g < 3; g++) {
        const y = r * rh + rh * (0.2 + rnd() * 0.6);
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.bezierCurveTo(x + len * 0.3, y + (rnd() - 0.5) * 4, x + len * 0.6, y + (rnd() - 0.5) * 4, x + len, y);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      // skarv
      ctx.fillStyle = shade(base, -0.25);
      ctx.fillRect(((x % S) + S) % S, r * rh, 1, rh);
      x += len;
    }
    ctx.fillStyle = shade(base, -0.22);
    ctx.fillRect(0, r * rh, S, 1);
  }
  noise(ctx, S, 0.04, rnd);
};

/** Kakel/klinker: n × n plattor med fog */
const tiles = (color: string, grout: string, n: number, fog = 2, vary = 0.03) => (ctx: CanvasRenderingContext2D, S: number, rnd: () => number) => {
  ctx.fillStyle = grout;
  ctx.fillRect(0, 0, S, S);
  const t = S / n;
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++) {
      ctx.fillStyle = shade(color, (rnd() - 0.5) * vary * 2);
      ctx.fillRect(i * t + fog / 2, j * t + fog / 2, t - fog, t - fog);
    }
  noise(ctx, S, 0.03, rnd);
};

/** Tunnelbanekakel / tegel: förskjutna rader */
const bricks = (color: string, mortar: string, rows: number, perRow: number, fog = 2, vary = 0.08) => (ctx: CanvasRenderingContext2D, S: number, rnd: () => number) => {
  ctx.fillStyle = mortar;
  ctx.fillRect(0, 0, S, S);
  const h = S / rows;
  const w = S / perRow;
  for (let r = 0; r < rows; r++) {
    const off = r % 2 ? w / 2 : 0;
    for (let i = -1; i <= perRow; i++) {
      ctx.fillStyle = shade(color, (rnd() - 0.5) * vary * 2);
      ctx.fillRect(i * w + off + fog / 2, r * h + fog / 2, w - fog, h - fog);
    }
  }
  noise(ctx, S, 0.05, rnd);
};

/** Stående eller liggande träpanel */
const panel = (color: string, boards: number, vertical: boolean) => (ctx: CanvasRenderingContext2D, S: number, rnd: () => number) => {
  const b = S / boards;
  for (let i = 0; i < boards; i++) {
    ctx.fillStyle = shade(color, (rnd() - 0.5) * 0.06);
    if (vertical) ctx.fillRect(i * b, 0, b, S);
    else ctx.fillRect(0, i * b, S, b);
    // skuggfog och ljuskant
    ctx.fillStyle = shade(color, -0.28);
    if (vertical) ctx.fillRect(i * b, 0, 2, S);
    else ctx.fillRect(0, i * b + b - 2, S, 2);
    ctx.fillStyle = shade(color, 0.08);
    if (vertical) ctx.fillRect(i * b + 2, 0, 1, S);
    else ctx.fillRect(0, i * b, S, 1);
  }
  noise(ctx, S, 0.04, rnd);
};

/** Takpannor: rader med rundade pannor och skugga i underkant */
const roofTiles = (color: string, rows: number, perRow: number) => (ctx: CanvasRenderingContext2D, S: number, rnd: () => number) => {
  ctx.fillStyle = shade(color, -0.15);
  ctx.fillRect(0, 0, S, S);
  const h = S / rows;
  const w = S / perRow;
  for (let r = 0; r < rows; r++) {
    for (let i = 0; i < perRow; i++) {
      const x = i * w;
      const y = r * h;
      const g = ctx.createLinearGradient(x, 0, x + w, 0);
      const c = shade(color, (rnd() - 0.5) * 0.06);
      g.addColorStop(0, shade(color, -0.12));
      g.addColorStop(0.45, c);
      g.addColorStop(1, shade(color, -0.18));
      ctx.fillStyle = g;
      ctx.fillRect(x, y, w, h - 3);
    }
    ctx.fillStyle = shade(color, -0.35);
    ctx.fillRect(0, r * h + h - 3, S, 3);
  }
  noise(ctx, S, 0.04, rnd);
};

/** Falsad plåt */
const seamMetal = (color: string, seams: number) => (ctx: CanvasRenderingContext2D, S: number, rnd: () => number) => {
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, S, S);
  const w = S / seams;
  for (let i = 0; i < seams; i++) {
    ctx.fillStyle = shade(color, 0.12);
    ctx.fillRect(i * w, 0, 2, S);
    ctx.fillStyle = shade(color, -0.2);
    ctx.fillRect(i * w + 2, 0, 2, S);
  }
  noise(ctx, S, 0.02, rnd);
};

const stripes = (a: string, b: string, n: number) => (ctx: CanvasRenderingContext2D, S: number, rnd: () => number) => {
  const w = S / n;
  for (let i = 0; i < n; i++) {
    ctx.fillStyle = i % 2 ? b : a;
    ctx.fillRect(i * w, 0, w, S);
  }
  noise(ctx, S, 0.02, rnd);
};

const checker = (a: string, b: string, n: number) => (ctx: CanvasRenderingContext2D, S: number, rnd: () => number) => {
  const t = S / n;
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++) {
      ctx.fillStyle = (i + j) % 2 ? b : a;
      ctx.fillRect(i * t, j * t, t, t);
    }
  ctx.strokeStyle = 'rgba(0,0,0,0.15)';
  for (let i = 0; i <= n; i++) {
    ctx.fillStyle = 'rgba(0,0,0,0.12)';
    ctx.fillRect(i * t - 1, 0, 2, S);
    ctx.fillRect(0, i * t - 1, S, 2);
  }
  noise(ctx, S, 0.03, rnd);
};

// ---------- Mark (tomten i 3D) ----------

/** Ritar en form på alla fyra sidor om kanten, så att bilden går ihop när den upprepas */
function wrapDraw(S: number, x: number, y: number, r: number, draw: (x: number, y: number) => void) {
  for (const dx of [0, -S, S])
    for (const dy of [0, -S, S]) {
      const px = x + dx, py = y + dy;
      if (px + r < 0 || px - r > S || py + r < 0 || py - r > S) continue;
      draw(px, py);
    }
}

/** Gräsmatta: fläckar i olika grönt och korta strån */
const grass = (base: string) => (ctx: CanvasRenderingContext2D, S: number, rnd: () => number) => {
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, S, S);
  for (let i = 0; i < 60; i++) {
    const x = rnd() * S, y = rnd() * S, r = 10 + rnd() * 34;
    ctx.fillStyle = shade(base, (rnd() - 0.5) * 0.12);
    ctx.globalAlpha = 0.35;
    wrapDraw(S, x, y, r, (px, py) => {
      ctx.beginPath();
      ctx.ellipse(px, py, r, r * (0.6 + rnd() * 0.4), rnd() * 3, 0, Math.PI * 2);
      ctx.fill();
    });
  }
  ctx.globalAlpha = 0.7;
  ctx.lineWidth = 1;
  for (let i = 0; i < 2600; i++) {
    const x = rnd() * S, y = rnd() * S, l = 2 + rnd() * 4, a = -Math.PI / 2 + (rnd() - 0.5) * 1.2;
    ctx.strokeStyle = shade(base, (rnd() - 0.45) * 0.28);
    wrapDraw(S, x, y, l, (px, py) => {
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(px + Math.cos(a) * l, py + Math.sin(a) * l);
      ctx.stroke();
    });
  }
  ctx.globalAlpha = 1;
  noise(ctx, S, 0.05, rnd);
};

/** Grus/stenar: små runda stenar i olika ljusa toner */
const pebbles = (base: string, n: number, size: number) => (ctx: CanvasRenderingContext2D, S: number, rnd: () => number) => {
  ctx.fillStyle = shade(base, -0.12);
  ctx.fillRect(0, 0, S, S);
  for (let i = 0; i < n; i++) {
    const x = rnd() * S, y = rnd() * S, r = size * (0.5 + rnd());
    ctx.fillStyle = shade(base, (rnd() - 0.4) * 0.3);
    wrapDraw(S, x, y, r, (px, py) => {
      ctx.beginPath();
      ctx.ellipse(px, py, r, r * (0.6 + rnd() * 0.4), rnd() * 3, 0, Math.PI * 2);
      ctx.fill();
    });
  }
  noise(ctx, S, 0.06, rnd);
};


// ---------- Inbyggda material ----------

const B = (id: string, name: string, category: MatCategory, tile: number, color: string, gen: MaterialDef['gen']): MaterialDef => ({
  id,
  name,
  category,
  tile,
  color,
  builtin: true,
  gen,
});

export const BUILTIN_MATERIALS: MaterialDef[] = [
  // Golv
  B('golv-ek', 'Ekparkett', 'golv', 1200, '#c9a06b', planks('#c9a06b', 8)),
  B('golv-ljus-ek', 'Ljus ek', 'golv', 1200, '#dcc29a', planks('#dcc29a', 8, 0.06)),
  B('golv-valnot', 'Valnöt', 'golv', 1200, '#7a5638', planks('#7a5638', 8)),
  B('golv-grabrun', 'Gråbetsad ek', 'golv', 1200, '#a59a8c', planks('#a59a8c', 6, 0.05)),
  B('golv-klinker-gra', 'Grå klinker 60×60', 'golv', 1200, '#8f8f8c', tiles('#8f8f8c', '#6e6e6a', 2, 3, 0.02)),
  B('golv-klinker-vit', 'Ljus klinker 30×30', 'golv', 1200, '#e4e1da', tiles('#e4e1da', '#bdb8ae', 4, 3)),
  B('golv-klinker-mork', 'Mörk klinker 30×60', 'golv', 1200, '#4b4a48', bricks('#4b4a48', '#333230', 4, 2, 3, 0.04)),
  B('golv-schack', 'Schackrutigt', 'golv', 1200, '#9a9a9a', checker('#f1efe9', '#2e2e2e', 4)),
  B('golv-betong', 'Slipad betong', 'golv', 2000, '#a9a6a0', solid('#a9a6a0', 0.09)),
  B('golv-matta', 'Heltäckningsmatta', 'golv', 1000, '#8d8478', solid('#8d8478', 0.14)),
  // Väggar inne
  B('vagg-vit', 'Vit', 'vagg', 1000, '#f7f5f1', solid('#f7f5f1', 0.015)),
  B('vagg-bruten-vit', 'Bruten vit', 'vagg', 1000, '#efe9dc', solid('#efe9dc', 0.015)),
  B('vagg-ljusgra', 'Ljusgrå', 'vagg', 1000, '#d9d8d4', solid('#d9d8d4', 0.015)),
  B('vagg-betong', 'Betong', 'vagg', 2000, '#b3b1ab', solid('#b3b1ab', 0.09)),
  B('vagg-salvia', 'Salviagrön', 'vagg', 1000, '#b8c4ad', solid('#b8c4ad', 0.015)),
  B('vagg-duvbla', 'Duvblå', 'vagg', 1000, '#a9b9c8', solid('#a9b9c8', 0.015)),
  B('vagg-terrakotta', 'Terrakotta', 'vagg', 1000, '#c78b6d', solid('#c78b6d', 0.015)),
  B('vagg-morkgron', 'Mörkgrön', 'vagg', 1000, '#3f5a4a', solid('#3f5a4a', 0.015)),
  B('vagg-kakel-vit', 'Vitt kakel 20×20', 'vagg', 1000, '#f2f2f0', tiles('#f2f2f0', '#cfcfcb', 5, 2, 0.01)),
  B('vagg-kakel-metro', 'Tunnelbanekakel', 'vagg', 600, '#f0f0ee', bricks('#f0f0ee', '#c8c8c4', 8, 4, 2, 0.02)),
  B('vagg-kakel-gron', 'Grönt kakel', 'vagg', 600, '#6f8f7d', bricks('#6f8f7d', '#d7d7d2', 8, 4, 2, 0.05)),
  B('vagg-tapet-rand', 'Randig tapet', 'vagg', 500, '#e7e0cf', stripes('#ece6d6', '#dcd2bb', 8)),
  B('vagg-panel', 'Vit pärlspont', 'vagg', 600, '#f4f2ec', panel('#f4f2ec', 6, true)),
  // Fasad
  B('fasad-panel-vit', 'Vit stående panel', 'fasad', 1200, '#efede7', panel('#efede7', 6, true)),
  B('fasad-panel-falu', 'Faluröd panel', 'fasad', 1200, '#8a2f25', panel('#8a2f25', 6, true)),
  B('fasad-panel-gul', 'Gul panel', 'fasad', 1200, '#e2c27a', panel('#e2c27a', 6, true)),
  B('fasad-panel-gra', 'Grå panel', 'fasad', 1200, '#8d9296', panel('#8d9296', 6, true)),
  B('fasad-panel-svart', 'Svart panel', 'fasad', 1200, '#2f3133', panel('#2f3133', 6, true)),
  B('fasad-liggande', 'Liggande panel, ljusgrå', 'fasad', 1200, '#c8c9c5', panel('#c8c9c5', 8, false)),
  B('fasad-tegel', 'Rött tegel', 'fasad', 1000, '#9c4a33', bricks('#9c4a33', '#cfc6b8', 12, 4, 3, 0.12)),
  B('fasad-tegel-gult', 'Gult tegel', 'fasad', 1000, '#d3b47a', bricks('#d3b47a', '#e7e0d0', 12, 4, 3, 0.1)),
  B('fasad-puts-vit', 'Vit puts', 'fasad', 2000, '#efece4', solid('#efece4', 0.07)),
  B('fasad-puts-gra', 'Grå puts', 'fasad', 2000, '#a9a8a3', solid('#a9a8a3', 0.08)),
  // Tak
  B('tak-betong-svart', 'Svarta betongpannor', 'tak', 1000, '#3a3c40', roofTiles('#3a3c40', 3, 3)),
  B('tak-tegel-rod', 'Röda tegelpannor', 'tak', 1000, '#9e4a32', roofTiles('#9e4a32', 3, 3)),
  B('tak-plat-svart', 'Svart falsad plåt', 'tak', 1200, '#2c2e31', seamMetal('#2c2e31', 2)),
  B('tak-plat-rod', 'Röd falsad plåt', 'tak', 1200, '#7d2a22', seamMetal('#7d2a22', 2)),
  B('tak-papp', 'Grå takpapp', 'tak', 1000, '#5c5e60', solid('#5c5e60', 0.12)),
];

const custom = (c: CustomMaterial): MaterialDef => ({ ...c, builtin: false, url: c.dataUrl });

export function allMaterials(house: House): MaterialDef[] {
  return [...BUILTIN_MATERIALS, ...(house.materials ?? []).map(custom)];
}

export function getMaterial(house: House, id: string | undefined | null): MaterialDef | null {
  if (!id) return null;
  const b = BUILTIN_MATERIALS.find((m) => m.id === id);
  if (b) return b;
  const c = house.materials?.find((m) => m.id === id);
  return c ? custom(c) : null;
}

const urlCache = new Map<string, string>();

/** Bild för materialet (data-URL). Inbyggda material ritas fram första gången de behövs. */
export function materialUrl(m: MaterialDef): string {
  if (m.url) return m.url;
  const hit = urlCache.get(m.id);
  if (hit) return hit;
  const S = 256;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  m.gen?.(ctx, S, mulberry32(hash(m.id)));
  const url = c.toDataURL('image/png');
  urlCache.set(m.id, url);
  return url;
}

// ---------- Egna material från bild ----------

export interface ImportOptions {
  seamless: boolean;
  size?: number;
}

/**
 * Läser in en bild, beskär till kvadrat, skalar ner och kan göra den sömlös
 * (kanterna tonas över i en förskjuten kopia så att mönstret går ihop när det upprepas).
 */
export async function imageToMaterial(file: File, opt: ImportOptions): Promise<{ dataUrl: string; color: string }> {
  const bmp = await createImageBitmap(file);
  const S = opt.size ?? 512;
  const side = Math.min(bmp.width, bmp.height);
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(bmp, (bmp.width - side) / 2, (bmp.height - side) / 2, side, side, 0, 0, S, S);
  if (opt.seamless) makeSeamless(ctx, S);
  // Medelfärg
  const one = document.createElement('canvas');
  one.width = one.height = 1;
  const octx = one.getContext('2d', { willReadFrequently: true })!;
  octx.drawImage(c, 0, 0, 1, 1);
  const [r, g, b] = octx.getImageData(0, 0, 1, 1).data;
  const color = `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
  return { dataUrl: c.toDataURL('image/jpeg', 0.86), color };
}

/**
 * Två pass: först sömlös i sidled, sedan i höjdled. I varje pass tonas kanterna över i en kopia
 * förskjuten en halv bild – kopians kanter hänger ihop med varandra, och dess egen skarv hamnar
 * mitt i bilden där originalet används fullt ut.
 */
function makeSeamless(ctx: CanvasRenderingContext2D, S: number) {
  const band = S * 0.22;
  const h = S / 2;
  for (const axis of ['x', 'y'] as const) {
    const src = ctx.getImageData(0, 0, S, S);
    const out = ctx.createImageData(S, S);
    for (let y = 0; y < S; y++)
      for (let x = 0; x < S; x++) {
        const e = axis === 'x' ? Math.min(x, S - 1 - x) : Math.min(y, S - 1 - y);
        const w = Math.min(1, e / band);
        const sx = axis === 'x' ? (x + h) % S : x;
        const sy = axis === 'y' ? (y + h) % S : y;
        const i = (y * S + x) * 4;
        const j = (sy * S + sx) * 4;
        for (let k = 0; k < 3; k++) out.data[i + k] = src.data[i + k] * w + src.data[j + k] * (1 - w);
        out.data[i + 3] = 255;
      }
    ctx.putImageData(out, 0, 0);
  }
}

/** Markytor på tomten i 3D (visas inte i materialväljaren) */
export const GROUND_MATERIALS = {
  gras: B('mark-gras', 'Gräs', 'golv', 2500, '#869f68', grass('#869f68')),
  grus: B('mark-grus', 'Grus', 'golv', 800, '#d4c9b2', pebbles('#d4c9b2', 1400, 3)),
  asfalt: B('mark-asfalt', 'Asfalt', 'golv', 1000, '#5f6164', pebbles('#606265', 2500, 1.4)),
  rabatt: B('mark-rabatt', 'Täckbark', 'golv', 1000, '#6b4e37', pebbles('#6b4e37', 700, 5)),
  plattor: B('mark-plattor', 'Betongplattor', 'golv', 1400, '#a8a59d', tiles('#a8a59d', '#7d7a73', 4, 2, 0.05)),
};
