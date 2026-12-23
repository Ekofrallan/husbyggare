// Balkongernas byggdelar och material: golv, reglar, bärning, räcke och plintar.
import { BALC, builtBalconies, railOf, supportOf } from '../model/balcony';
import { add, dist, mul } from '../model/geometry';
import type { House, Point } from '../model/types';
import { COLORS, r1, v3, type LayerResult, type QtyLine } from './types';

export function addBalconyParts(house: House, grund: LayerResult, bjalklag: LayerResult) {
  const list = builtBalconies(house);
  if (!list.length) return;
  const G = 'Balkong';
  const sum = { deck: 0, joist: 0, ledger: 0, beam: 0, post: 0, plint: 0, spj: 0, glas: 0, flash: 0, through: 0 };
  for (const x of list) {
    const { width: W, depth: D } = x.b;
    const at = (s: number, d: number) => add(add(x.c, mul(x.u, s)), mul(x.out, d));
    const zm = (x.under + x.z - BALC.board) / 2;
    const beam = (a: Point, b: Point, z: number, across: number, thick: number, name: string, color: string) =>
      bjalklag.parts.push({ layer: 'bjalklag', name, color, floorId: x.floor.id, shape: { t: 'beam', a: v3(a, z), b: v3(b, z), across, thick, side: { x: 0, y: 0, z: 1 } } });
    const own = supportOf(x.b) === 'utkragad';
    const n = Math.max(1, Math.ceil(W / 600));
    // En utkragad regel fortsätter in i huset, dubbelt så långt som den sticker ut
    const inside = own ? 2 * D : 0;
    for (let i = 0; i <= n; i++) {
      const s = -W / 2 + 23 + ((W - 46) * i) / n;
      beam(at(s, -inside), at(s, D - 45), zm, BALC.joist, 45, own ? 'Utkragad golvregel 45 × 195' : 'Golvregel balkong 45 × 195', COLORS.tra);
    }
    beam(at(-W / 2, D - 23), at(W / 2, D - 23), zm, BALC.joist, 45, 'Kantregel balkong 45 × 195', COLORS.traMork);
    sum.deck += x.area;
    sum.joist += ((n + 1) * (D + inside) + W) / 1000;
    sum.flash += W / 1000;
    if (own) sum.through += n + 1;
    else {
      sum.ledger += W / 1000;
      if (x.posts.length) {
        const d = D - 100 - BALC.post / 2;
        beam(at(-W / 2, d), at(W / 2, d), x.under - BALC.beam / 2, BALC.beam, 90, 'Bärbalk balkong 90 × 225 limträ', COLORS.limtra);
        sum.beam += W / 1000;
      }
      for (const { p, z0 } of x.posts) {
        const top = x.under - BALC.beam;
        bjalklag.parts.push({ layer: 'bjalklag', name: 'Balkongstolpe 115 × 115', color: COLORS.limtra, floorId: x.floor.id, shape: { t: 'beam', a: v3(p, z0), b: v3(p, top), across: BALC.post, thick: BALC.post, side: { x: x.u.x, y: x.u.y, z: 0 } } });
        sum.post += (top - z0) / 1000;
        sum.plint++;
        const r = 150;
        grund.parts.push({ layer: 'grund', name: 'Betongplint Ø300', color: COLORS.betong, shape: { t: 'prism', pts: [{ x: p.x - r, y: p.y - r }, { x: p.x + r, y: p.y - r }, { x: p.x + r, y: p.y + r }, { x: p.x - r, y: p.y + r }], z0: z0 - 1100, z1: z0 } });
      }
    }
    sum[railOf(x.b) === 'glas' ? 'glas' : 'spj'] += x.rails.reduce((s, r) => s + dist(r.a, r.b), 0) / 1000;
  }
  const q = (res: LayerResult, item: string, unit: QtyLine['unit'], qty: number, note?: string) => {
    if (qty > 0) res.qty.push({ layer: res.id, group: G, item, unit, qty: r1(qty), note });
  };
  q(bjalklag, 'Balkong: golvbrädor (trall 28 × 120)', 'm²', sum.deck * 1.08, '8 % spill');
  q(bjalklag, 'Balkong: golvregel 45 × 195, tryckimpregnerad', 'm', sum.joist, 'Var 60:e cm');
  q(bjalklag, 'Balkong: bärlina på väggen med infästning', 'm', sum.ledger, 'Bultas i bjälklagets kant');
  q(bjalklag, 'Balkong: bärbalk 90 × 225 limträ', 'm', sum.beam);
  q(bjalklag, 'Balkong: stolpe 115 × 115 limträ', 'm', sum.post, 'Med stolpsko');
  q(bjalklag, 'Balkong: genomföring i ytterväggen, tätad och isolerad', 'st', sum.through, 'En per utkragad regel');
  q(bjalklag, 'Balkong: räcke 1,1 m med spjälor', 'm', sum.spj);
  q(bjalklag, 'Balkong: räcke 1,1 m med glas', 'm', sum.glas, 'Härdat laminerat glas');
  q(bjalklag, 'Balkong: plåtbeslag och tätning mot fasaden', 'm', sum.flash);
  q(grund, 'Betongplint Ø300 (frostfritt djup)', 'st', sum.plint, 'Under balkongens stolpar');
  bjalklag.notes.push({
    level: 'info',
    text: 'Balkong: reglar, stolpar och infästning dimensioneras av konstruktör. Räcket ska vara minst 1,1 m högt, utan öppningar större än 10 cm och utan något att klättra på. Golvet ska luta svagt ut från huset.',
  });
  for (const x of list) for (const w of x.warnings) bjalklag.notes.push({ level: 'warn', text: `Balkong på ${x.floor.name}: ${w}` });
}
