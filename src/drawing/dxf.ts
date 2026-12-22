// DXF-export (AutoCAD R12, ASCII) av planritningen i skala 1:1, enhet millimeter.
// Kan öppnas i de flesta CAD-program som arkitekter använder.
import { cross } from '../model/geometry';
import { openingList } from '../model/openinglist';
import { detectRooms } from '../model/rooms';
import type { House, Point } from '../model/types';
import { buildPlanDrawing } from './plan';
import { sortedFloors } from '../model/levels';
import type { Layer, Prim } from './primitives';

const LAYERS: Record<Layer, number> = {
  VAGG_YTTER: 7,
  VAGG_INNER: 8,
  OPPNING: 4,
  TEXT: 2,
  MATT: 1,
  FASAD: 7,
  TAK: 6,
  MARK: 3,
  MOBLER: 9,
};

/** Text-skala: texthöjder motsvarar utskrift i 1:100 */
const TEXT_SCALE = 100;

export function buildDxf(house: House, furniture = true, openings = false): string {
  const marks = openings ? openingList(house).marks : undefined;
  const out: string[] = [];
  const g = (code: number, value: string | number) => out.push(String(code), typeof value === 'number' ? fmt(value) : value);
  // DXF har y uppåt – vänd planens y. Varje våning läggs bredvid den förra.
  let offX = 0;
  const X = (p: Point) => p.x + offX;
  const Y = (p: Point) => -p.y;

  g(0, 'SECTION');
  g(2, 'HEADER');
  g(9, '$ACADVER');
  g(1, 'AC1009');
  g(9, '$DWGCODEPAGE');
  g(3, 'ANSI_1252');
  g(9, '$INSUNITS');
  g(70, 4);
  g(0, 'ENDSEC');

  g(0, 'SECTION');
  g(2, 'TABLES');
  g(0, 'TABLE');
  g(2, 'LAYER');
  g(70, Object.keys(LAYERS).length);
  for (const [name, color] of Object.entries(LAYERS)) {
    g(0, 'LAYER');
    g(2, name);
    g(70, 0);
    g(62, color);
    g(6, 'CONTINUOUS');
  }
  g(0, 'ENDTAB');
  g(0, 'ENDSEC');

  g(0, 'SECTION');
  g(2, 'ENTITIES');
  let cursor = 0;
  for (const floor of sortedFloors(house)) {
    if (!floor.walls.length) continue;
    const d = buildPlanDrawing(floor, detectRooms(floor), TEXT_SCALE, house, { furniture, marks });
    offX = cursor - d.bbox.minX;
    for (const p of d.prims) writePrim(p);
    writePrim({ t: 'text', p: { x: d.bbox.minX, y: d.bbox.minY - 600 }, text: floor.name.toUpperCase(), size: 5, layer: 'TEXT' });
    cursor += d.bbox.maxX - d.bbox.minX + 5000;
  }
  g(0, 'ENDSEC');
  g(0, 'EOF');
  return out.join('\r\n') + '\r\n';

  function writePrim(p: Prim) {
    switch (p.t) {
      case 'poly': {
        // Bara konturer – fyllningar och vita "luckor" är till för utskrift
        if (!p.stroke || p.cad === false) return;
        g(0, 'POLYLINE');
        g(8, p.layer);
        g(66, 1);
        g(70, p.closed ? 1 : 0);
        for (const q of p.pts) {
          g(0, 'VERTEX');
          g(8, p.layer);
          g(10, X(q));
          g(20, Y(q));
        }
        g(0, 'SEQEND');
        g(8, p.layer);
        return;
      }
      case 'line':
        g(0, 'LINE');
        g(8, p.layer);
        g(10, X(p.a));
        g(20, Y(p.a));
        g(11, X(p.b));
        g(21, Y(p.b));
        return;
      case 'arc': {
        const f = { x: p.from.x - p.c.x, y: -(p.from.y - p.c.y) };
        const t = { x: p.to.x - p.c.x, y: -(p.to.y - p.c.y) };
        const ccw = cross(f, t) > 0;
        const a0 = (Math.atan2(f.y, f.x) * 180) / Math.PI;
        const a1 = (Math.atan2(t.y, t.x) * 180) / Math.PI;
        g(0, 'ARC');
        g(8, p.layer);
        g(10, X(p.c));
        g(20, Y(p.c));
        g(40, p.r);
        g(50, ccw ? a0 : a1);
        g(51, ccw ? a1 : a0);
        return;
      }
      case 'text': {
        const h = p.size * TEXT_SCALE;
        const align = p.anchor === 'middle' ? 1 : p.anchor === 'end' ? 2 : 0;
        g(0, 'TEXT');
        g(8, p.layer);
        g(10, X(p.p));
        g(20, Y(p.p));
        g(40, h);
        g(1, p.text);
        if (p.rotate) g(50, -p.rotate);
        if (align) {
          g(72, align);
          g(11, X(p.p));
          g(21, Y(p.p));
        }
        return;
      }
    }
  }
}

const fmt = (v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(3));

export function downloadDxf(house: House, fileName: string, furniture = true, openings = false) {
  const text = buildDxf(house, furniture, openings);
  // R12 läser text som Windows-1252: å, ä, ö, ² m.fl. har samma kod som i Latin-1
  const bytes = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    bytes[i] = c === 0x2013 ? 0x96 : c < 256 ? c : 0x3f; // tankstreck → 1252, övrigt okänt → ?
  }
  const url = URL.createObjectURL(new Blob([bytes], { type: 'application/dxf' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `${fileName}.dxf`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
