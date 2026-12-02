// Takstolar och tak för alla takformer och takstolstyper.
import { getMaterial } from '../model/materials';
import { polygonArea } from '../model/geometry';
import { buildingFootprint } from '../model/rooms';
import { sortedFloors } from '../model/levels';
import { junctionMode, polyArea3, roofModel, TRUSS_TYPES, wingFrame, type P3, type Wing } from '../model/roof';
import type { House, Point } from '../model/types';
import { COLORS, r1, sv, sv2, type CPart, type LayerResult, type QtyLine } from './types';

const inRect = (p: { x: number; y: number }, w: Wing, m = 1) =>
  p.x > w.rect.minX + m && p.x < w.rect.maxX - m && p.y > w.rect.minY + m && p.y < w.rect.maxY - m;

export function buildRoofLayer(house: House): LayerResult {
  const res: LayerResult = { id: 'tak', title: 'Takstolar och tak', summary: 'Rita ytterväggar för att få ett tak', parts: [], qty: [], notes: [], steps: [] };
  const roof = roofModel(house);
  if (!roof) return res;
  const s = roof.settings;
  const tan = Math.tan((s.pitch * Math.PI) / 180);
  const H = roof.eave;
  const o = s.overhang;
  const truss = s.type === 'sadel' || s.type === 'valm' ? s.truss : 'fackverk';
  // Öppen vinkel (avväxling) bara om man valt det – annars går huvudtakets takstolar igenom
  const openJunction = truss !== 'fackverk' && junctionMode(s) === 'oppen';
  const trussName =
    s.type === 'pulpet' ? 'Pulpettakstol' : s.type === 'platt' ? 'Takbalk (I-balk 400)' : truss === 'sax' ? 'Saxtakstol' : truss === 'vind' ? 'Vindstakstol (inredningsbar vind)' : 'Fackverkstakstol';
  const add = (name: string, a: P3, b: P3, d: number, side: Point, color = COLORS.tra) =>
    res.parts.push({ layer: 'tak', name, color, shape: { t: 'beam', a, b, across: 45, thick: d, side: { x: side.x, y: side.y, z: 0 } } } as CPart);

  let count = 0;
  let gutter = 0;
  const spans: number[] = [];
  let usableAttic = 0;
  let cut = 0;
  let girders = 0;
  let jacks = 0;
  let valleyRafters = 0;
  let laidOn = 0;
  let ceilingValleys = 0;
  let leanCount = 0;
  const leanPitches = new Set<number>();

  /**
   * Takstol för öppen vind (vind) eller saxtakstol. only = 0 → hela takstolen,
   * only = ±1 → bara den sidan (avkortad takstol vid en vinkel).
   */
  const openTruss = (P: ReturnType<typeof wingFrame>['P'], a: Point, t: number, half: number, H: number, only: number, label: string, color: string) => {
    const nm = (n: string) => (label ? `${label}: ${n}` : n);
    const ridgeZ = H + half * tan;
    const sides = only === 0 ? [-1, 1] : [only];
    for (const sg of sides) add(nm('Överram 45×170'), P(t, sg * (half + o), H - o * tan), P(t, 0, ridgeZ), 170, a, color);
    if (truss === 'sax') {
      const apex = P(t, 0, H + (half * tan) / 2);
      for (const sg of sides) {
        add(nm('Underram (lutande) 45×170'), P(t, sg * half, H), apex, 170, a, color);
        add(nm('Ståndare 45×95'), P(t, (sg * half) / 2, H + (half * tan) / 4), P(t, (sg * half) / 2, ridgeZ - (half / 2) * tan), 95, a, color);
      }
      add(nm('Ståndare 45×95'), apex, P(t, 0, ridgeZ), 95, a, color);
    } else {
      add(nm('Bjälklagsbalk 45×220'), P(t, -half, H), P(t, half, H), 220, a, color);
      const knee = 1000;
      const k = half - knee / tan;
      if (k > 300) for (const sg of sides) add(nm('Knäväggsregel 45×120'), P(t, sg * k, H), P(t, sg * k, H + knee), 120, a, color);
      const cx = half - 2400 / tan;
      if (cx > 300) add(nm('Hanbjälke 45×170'), P(t, only === 0 ? -cx : 0, H + 2400), P(t, only === 0 ? cx : only * cx, H + 2400), 170, a, color);
    }
  };

  /**
   * Saxtakstol som klipps längs ränndalen vid en vinkel. cuts[sg] = hur långt ut från mitten takstolen går
   * på sidan sg (saknas = hela vägen ut). Överram och lutande underram slutar där ränndalen och
   * innertakets vinkel går, med en ändståndare mellan dem.
   */
  const clippedSax = (P: ReturnType<typeof wingFrame>['P'], a: Point, t: number, half: number, H: number, cuts: Record<number, number>, label: string, color: string) => {
    const nm = (n: string) => (label ? `${label}: ${n}` : n);
    const ridgeZ = H + half * tan;
    const apex = P(t, 0, H + (half * tan) / 2);
    for (const sg of [-1, 1]) {
      const cv = cuts[sg];
      if (cv === undefined || cv >= half) {
        add(nm('Överram 45×170'), P(t, sg * (half + o), H - o * tan), P(t, 0, ridgeZ), 170, a, color);
        add(nm('Underram (lutande) 45×170'), P(t, sg * half, H), apex, 170, a, color);
        add(nm('Ståndare 45×95'), P(t, (sg * half) / 2, H + (half * tan) / 4), P(t, (sg * half) / 2, ridgeZ - (half / 2) * tan), 95, a, color);
        continue;
      }
      const c = Math.max(60, cv);
      const zTop = H + (half - c) * tan;
      const zLow = H + ((half - c) * tan) / 2;
      add(nm('Överram 45×170'), P(t, sg * c, zTop), P(t, 0, ridgeZ), 170, a, color);
      add(nm('Underram (lutande) 45×170'), P(t, sg * c, zLow), apex, 170, a, color);
      add(nm('Ändståndare 45×95'), P(t, sg * c, zLow), P(t, sg * c, zTop), 95, a, color);
      if (half / 2 < c - 100) add(nm('Ståndare 45×95'), P(t, (sg * half) / 2, H + (half * tan) / 4), P(t, (sg * half) / 2, ridgeZ - (half / 2) * tan), 95, a, color);
    }
    add(nm('Ståndare 45×95'), apex, P(t, 0, ridgeZ), 95, a, color);
  };

  // Vinklar: var en flygel (B) går in i en annan (A). Öppningen räknas i A:s lokala system.
  const junctions = roof.wings.flatMap((B) => B.joinedTo.map((A, end) => (A ? { A, B, end } : null)).filter((j): j is { A: Wing; B: Wing; end: number } => !!j));
  const openings = new Map<Wing, { tc: number; halfB: number; side: number }[]>();
  for (const j of junctions) {
    const fa = wingFrame(j.A);
    const fb = wingFrame(j.B);
    const ca = fa.P(0, 0, 0);
    const cb = fb.P(0, 0, 0);
    const d = { x: cb.x - ca.x, y: cb.y - ca.y };
    const list = openings.get(j.A) ?? [];
    list.push({ tc: d.x * fa.a.x + d.y * fa.a.y, halfB: fb.W / 2, side: Math.sign(d.x * fa.c.x + d.y * fa.c.y) || 1 });
    openings.set(j.A, list);
  }

  roof.wings.forEach((wing, wi) => {
    const H = wing.eave; // varje flygel har sin egen takfotshöjd
    const { a, c, L, W, P } = wingFrame(wing);
    const half = W / 2;
    if (wing.lean) {
      // Lägre del mot fasaden: pulpettakstolar som lutar bort från huset, högsidan mot fasaden
      const sg = wing.lean;
      const wt = Math.tan(((wing.pitch ?? s.pitch) * Math.PI) / 180);
      leanPitches.add(wing.pitch ?? s.pitch);
      const hi = (ac: number) => H + (ac * sg + half) * wt;
      const rl = L / 2 - 22.5;
      const n = Math.max(2, Math.ceil((2 * rl) / 1200) + 1);
      for (let i = 0; i < n; i++) {
        const t = -rl + (i * 2 * rl) / (n - 1);
        leanCount++;
        add('Pulpettakstol: Överram 45×170', P(t, -sg * (half + o), H - o * wt), P(t, sg * half, hi(sg * half)), 170, a);
        add('Pulpettakstol: Underram 45×145', P(t, -sg * half, H), P(t, sg * half, H), 145, a);
        add('Pulpettakstol: Ståndare', P(t, sg * half, H), P(t, sg * half, hi(sg * half)), 95, a);
        add('Pulpettakstol: Diagonal 45×95', P(t, (-sg * half) / 3, H), P(t, (sg * half) / 3, hi((sg * half) / 3)), 95, a);
        add('Pulpettakstol: Ståndare', P(t, (-sg * half) / 3, H), P(t, (-sg * half) / 3, hi((-sg * half) / 3)), 95, a);
      }
      // Regel på fasaden där takets högsida fäster
      add('Anslutningsregel mot fasad 45×145', P(-L / 2, sg * half, hi(sg * half) - 80), P(L / 2, sg * half, hi(sg * half) - 80), 145, c, COLORS.traMork);
      gutter += (L + 2 * o) * 0.6;
      return;
    }
    spans.push(W);
    const topAt = (ac: number) => H + half * tan - Math.abs(ac) * tan;
    // Takstolarnas läge längs flygeln (valmat tak: bara där nocken går)
    const rl = s.type === 'valm' ? Math.max(0, L / 2 - half) : L / 2 - 22.5;
    const cc = s.type === 'platt' ? 600 : 1200;
    const n = Math.max(s.type === 'valm' && rl === 0 ? 1 : 2, Math.ceil((2 * rl) / cc) + 1);
    for (let i = 0; i < n; i++) {
      const t = n === 1 ? 0 : -rl + (i * 2 * rl) / (n - 1);
      const mid = P(t, 0, 0);
      // Där flyglar överlappar ritas takstolarna bara en gång
      // Där flyglar överlappar ritas takstolarna bara en gång: en flygel som går in i en annan
      // har inga egna takstolar där, annars får den tidigare flygeln företräde
      if (
        roof.wings.some(
          (w2, j) => j !== wi && inRect(mid, w2, 50) && (wing.joinedTo.includes(w2) || (j < wi && !w2.joinedTo.includes(wing))),
        )
      )
        continue;
      count++;
      if (s.type === 'platt') {
        add('Takbalk I-balk 400', P(t, -half, H + 200), P(t, half, H + 200), 400, a, COLORS.limtra);
        continue;
      }
      if (s.type === 'pulpet') {
        const sg = s.flip ? -1 : 1;
        const hi = (ac: number) => H + (ac * sg + half) * tan;
        add('Överram 45×170', P(t, -sg * (half + o), H - o * tan), P(t, sg * (half + o), hi(sg * (half + o))), 170, a);
        add('Underram 45×145', P(t, -sg * half, H), P(t, sg * half, H), 145, a);
        add('Ståndare', P(t, sg * half, H), P(t, sg * half, hi(sg * half)), 95, a);
        add('Diagonal 45×95', P(t, -sg * half / 3, H), P(t, sg * half / 3, hi(sg * half / 3)), 95, a);
        add('Ståndare', P(t, -sg * half / 3, H), P(t, -sg * half / 3, hi(-sg * half / 3)), 95, a);
        continue;
      }
      // Öppen vind/saxtakstol vid en vinkel: takstolen kortas av på den sida där flygeln ansluter
      const opening = openJunction ? (openings.get(wing) ?? []).find((op) => Math.abs(t - op.tc) < op.halfB) : undefined;
      if (opening && truss === 'sax') {
        // Saxtakstol: klipps längs ränndalen så att flygelns höga innertak fortsätter in
        cut++;
        const u = Math.abs(t - opening.tc);
        clippedSax(P, a, t, half, H, { [opening.side]: half - (opening.halfB - u) }, 'Klippt takstol', COLORS.tra);
        continue;
      }
      if (opening) {
        cut++;
        openTruss(P, a, t, half, H, -opening.side, 'Avkortad takstol', COLORS.tra);
        continue;
      }
      if (truss !== 'fackverk') {
        openTruss(P, a, t, half, H, 0, '', COLORS.tra);
        continue;
      }
      const ridge = P(t, 0, H + half * tan);
      add('Överram 45×170', P(t, -(half + o), H - o * tan), ridge, 170, a);
      add('Överram 45×170', ridge, P(t, half + o, H - o * tan), 170, a);
      {
        add('Underram 45×145', P(t, -half, H), P(t, half, H), 145, a);
        const p1 = P(t, -W / 6, H);
        const p2 = P(t, W / 6, H);
        add('Diagonal 45×95', P(t, -W / 3, topAt(W / 3)), p1, 95, a);
        add('Diagonal 45×95', p1, ridge, 95, a);
        add('Diagonal 45×95', ridge, p2, 95, a);
        add('Diagonal 45×95', p2, P(t, W / 3, topAt(W / 3)), 95, a);
      }
    }
    // Valmsparrar från takfotshörnen upp till nockens ändar
    if (s.type === 'valm') {
      const top = H + half * tan;
      for (const sa of [-1, 1])
        for (const sc of [-1, 1]) add('Valmsparre 45×220', P(sa * (L / 2 + o), sc * (half + o), H - o * tan), P(sa * rl, 0, top), 220, { x: c.x * sc, y: c.y * sc }, COLORS.traMork);
    }
    if (s.type === 'sadel' || s.type === 'valm') {
      add('Nock', P(-rl - (s.type === 'sadel' ? o : 0), 0, H + half * tan + 70), P(rl + (s.type === 'sadel' ? o : 0), 0, H + half * tan + 70), 45, c, COLORS.traMork);
    }
    // Hängrännor (ungefärligt – överlappande flyglar räknas bara en gång)
    const share = wi === 0 ? 1 : 0.6;
    if (s.type === 'sadel') gutter += 2 * (L + 2 * o) * share;
    else if (s.type === 'valm') gutter += 2 * (L + W + 4 * o) * share;
    else if (s.type === 'pulpet') gutter += (L + 2 * o) * share;
    if (truss === 'vind' && (s.type === 'sadel' || s.type === 'valm')) usableAttic += Math.max(0, 2 * (half - 1900 / tan)) * L;
  });

  // ---------- Vinklar mellan flyglar ----------
  if (s.type === 'sadel' || s.type === 'valm') {
    for (const { A, B, end } of junctions) {
      const fa = wingFrame(A);
      const fb = wingFrame(B);
      const H = A.eave;
      const halfA = fa.W / 2;
      const halfB = fb.W / 2;
      const ridgeB = H + halfB * tan;
      const ca = fa.P(0, 0, 0);
      const cb = fb.P(0, 0, 0);
      const dv = { x: cb.x - ca.x, y: cb.y - ca.y };
      const op = { tc: dv.x * fa.a.x + dv.y * fa.a.y, halfB, side: Math.sign(dv.x * fa.c.x + dv.y * fa.c.y) || 1 };
      // B:s änden ligger vid A:s nock; A:s vägglinje ligger halfA in i B
      const endAl = end === 0 ? -fb.L / 2 : fb.L / 2;
      const dirIn = end === 0 ? 1 : -1;
      const alW = endAl + dirIn * halfA;
      const al = (sIn: number) => alW - dirIn * sIn; // sIn = avstånd in i A från vägglinjen
      const meet = Math.min(halfB, halfA); // där B:s nock möter A:s takfall

      if (!openJunction) {
        // Genomgående takstolar: pålagda takstolar (ränndalssats) ovanpå huvudtaket
        for (let sIn = 300; sIn < meet - 150; sIn += 600) {
          const z = H + sIn * tan + 60;
          const hw = halfB - sIn;
          const l = fb.P(al(sIn), -hw, z);
          const r = fb.P(al(sIn), hw, z);
          const top = fb.P(al(sIn), 0, ridgeB);
          add('Pålagd takstol (ränndalssats)', l, r, 95, fb.a, COLORS.traMork);
          add('Pålagd takstol (ränndalssats)', l, top, 120, fb.a, COLORS.traMork);
          add('Pålagd takstol (ränndalssats)', top, r, 120, fb.a, COLORS.traMork);
          laidOn++;
        }
        continue;
      }

      if (truss === 'sax') {
        // Öppen vinkel med saxtakstolar: båda flyglarnas takstolar klipps längs ränndalen.
        // Bärande takstolar på var sida om öppningen (om den inte når gaveln)
        for (const sg of [-1, 1]) {
          const tEdge = op.tc + sg * (op.halfB + 45);
          if (Math.abs(tEdge) > fa.L / 2 - 200) continue;
          clippedSax(fa.P, fa.a, tEdge, halfA, H, {}, 'Bärande takstol (dubbel)', COLORS.limtra);
          girders++;
        }
        // Flygelns takstolar fortsätter in under huvudtaket, allt kortare mot ränndalarna
        for (let sIn = 600; sIn < meet - 100; sIn += 600) {
          const cw = halfB - sIn;
          clippedSax(fb.P, fb.a, al(sIn), halfB, H, { [-1]: cw, [1]: cw }, 'Klippt takstol (flygel)', COLORS.tra);
          cut++;
        }
        // Ränndalssparrar i takfallet och ränndalsbalkar där de två lutande innertaken möts
        for (const sg of [-1, 1]) {
          const inward = { x: fb.a.x * dirIn, y: fb.a.y * dirIn };
          add('Ränndalssparre limträ 90×270', fb.P(alW, sg * halfB, H), fb.P(al(meet), 0, H + meet * tan), 270, inward, COLORS.limtra);
          add('Ränndalsbalk innertak limträ 90×225', fb.P(alW, sg * halfB, H), fb.P(al(meet), 0, H + (meet * tan) / 2), 225, inward, COLORS.limtra);
          valleyRafters++;
          ceilingValleys++;
        }
        continue;
      }

      // Öppen vind: avväxling
      for (const sg of [-1, 1]) {
        const tEdge = op.tc + sg * (op.halfB + 45);
        // Där öppningen går ända ut till gaveln bär gavelväggen – ingen extra takstol behövs
        if (Math.abs(tEdge) > fa.L / 2 - 200) continue;
        openTruss(fa.P, fa.a, tEdge, halfA, H, 0, 'Bärande takstol (dubbel)', COLORS.limtra);
        girders++;
      }
      // Nockbalk från flygeln in till huvudtakets takfall
      add('Nockbalk limträ 90×315', fb.P(alW + dirIn * 600, 0, ridgeB - 160), fb.P(al(meet), 0, ridgeB - 160), 315, fb.c, COLORS.limtra);
      // Ränndalssparrar från de inre hörnen upp till nocken
      for (const sg of [-1, 1]) {
        add('Ränndalssparre limträ 90×270', fb.P(alW, sg * halfB, H), fb.P(al(meet), 0, ridgeB), 270, { x: fb.a.x * dirIn, y: fb.a.y * dirIn }, COLORS.limtra);
        valleyRafters++;
      }
      // Kortsparrar: i flygeln från ränndalen upp till nockbalken …
      for (let sIn = 300; sIn < meet; sIn += 600)
        for (const sg of [-1, 1]) {
          add('Kortsparre 45×195', fb.P(al(sIn), sg * (halfB - sIn), H + sIn * tan), fb.P(al(sIn), 0, ridgeB), 195, fb.a);
          jacks++;
        }
      // … och i huvudtaket från ränndalen upp till nocken (ovanför ränndalen är det huvudtakets takfall)
      const ridgeA = H + halfA * tan;
      for (let e = 0; e < halfB; e += 600)
        for (const sg of e === 0 ? [0] : [-1, 1]) {
          const t = op.tc + sg * e;
          if (Math.abs(t) > fa.L / 2 - 50) continue; // utanför huvudflygeln (gavelsidan)
          const sIn = Math.min(halfB - e, halfA);
          add('Kortsparre 45×195', fa.P(t, op.side * (halfA - sIn), H + sIn * tan), fa.P(t, 0, ridgeA), 195, fa.a);
          jacks++;
        }
      // Nockbalk längs huvudtakets nock i öppningen – bär kortsparrarna och de avkortade takstolarnas toppar
      const t0 = Math.max(op.tc - op.halfB - 45, -fa.L / 2);
      const t1 = Math.min(op.tc + op.halfB + 45, fa.L / 2);
      add('Nockbalk limträ 90×315 (huvudtak)', fa.P(t0, 0, ridgeA - 160), fa.P(t1, 0, ridgeA - 160), 315, fa.c, COLORS.limtra);
    }
  }

  // ---------- Mängder ----------
  const A = roof.polys.filter((p) => p.kind === 'roof').reduce((sum, p) => sum + polyArea3(p.pts), 0) / 1e6;
  const top = sortedFloors(house).at(-1)!;
  const fp = buildingFootprint(top);
  const footprint = (fp.outer.reduce((sum, p) => sum + polygonArea(p), 0) - fp.holes.reduce((sum, p) => sum + Math.abs(polygonArea(p)), 0)) / 1e6;
  const valleys = countValleys(fp.outer, fp.holes);
  const q = (group: string, item: string, unit: QtyLine['unit'], qty: number, note?: string) => res.qty.push({ layer: 'tak', group, item, unit, qty: r1(qty), note });
  const mat = getMaterial(house, house.roofMat ?? 'tak-betong-svart');
  const metal = !!mat?.id.includes('plat');
  const papp = !!mat?.id.includes('papp') || s.type === 'platt';
  const maxSpan = Math.max(...spans);

  q('Takstolar', `${trussName}${s.type !== 'platt' ? `, lutning ${s.pitch}°` : ''}`, 'st', count, `Spännvidd upp till ${sv2(maxSpan / 1000)} m – beställs från takstolsfabrik`);
  if (leanCount) q('Takstolar', `Pulpettakstolar för lägre del mot fasad, lutning ${[...leanPitches].join('/')}°`, 'st', leanCount, 'Högsidan fästs mot fasaden på våningen ovanför');
  if (cut) q('Takstolar', truss === 'sax' ? 'Klippta saxtakstolar vid vinkeln (följer ränndalen)' : 'Avkortade takstolar vid vinkeln (ena sidan)', 'st', cut, truss === 'sax' ? 'Specialtillverkas av takstolsfabriken' : 'Ingår i antalet ovan');
  if (girders) q('Takstolar', 'Bärande takstol (dubbel) vid vinkeln', 'st', girders, 'Bär avväxlingen – dimensioneras av tillverkaren');
  if (valleyRafters) q('Takstolar', 'Ränndalssparre limträ 90 × 270', 'st', valleyRafters, 'Dimensioneras av konstruktör');
  if (ceilingValleys) q('Takstolar', 'Ränndalsbalk i innertaket limträ 90 × 225', 'st', ceilingValleys, 'Där de lutande innertaken möts – dimensioneras av konstruktör');
  if (valleyRafters && truss !== 'sax') q('Takstolar', 'Nockbalk limträ 90 × 315 (flygelns nock in i huvudtaket + huvudtakets nock i öppningen)', 'st', valleyRafters);
  if (jacks) q('Takstolar', 'Kortsparrar 45 × 195 vid vinkeln', 'st', jacks);
  if (laidOn) q('Takstolar', 'Pålagda takstolar (ränndalssats)', 'st', laidOn, 'Läggs ovanpå huvudtakets råspont');
  if (s.type === 'valm') q('Takstolar', 'Valmsparrar och kortsparrar (valmade ändar)', 'st', roof.wings.length * 4, 'Plus kortsparrar c/c 600 mot valmsparrarna');
  if (valleys) q('Takstolar', 'Kilrännor: ränndalsbräda + pålagda sparrar', 'st', valleys, 'Där takytor möts i en inåtgående vinkel');
  q('Takstolar', 'Vindavstyvning/stagning', 'm', roof.wings.reduce((sum, w) => sum + wingFrame(w).L, 0) / 1000 * 3);
  q('Takstolar', 'Takstolsbeslag mot hammarband', 'st', count * 2);
  q('Yttertak', s.type === 'platt' ? 'Takskiva/plywood 22 mm' : 'Råspont 22 mm (eller plywood)', 'm²', A * 1.05);
  if (s.type === 'platt') {
    q('Yttertak', 'Isolering ovanpå (varmtak), cellplast/stenull 300 mm med fall', 'm²', A);
    q('Yttertak', 'Tätskikt: tvålagers takpapp eller takduk', 'm²', A * 1.15);
    q('Takavvattning', 'Takbrunnar med utkastare/invändiga rör', 'st', Math.max(2, Math.ceil(A / 60)));
  } else {
    q('Yttertak', 'Underlagspapp/underlagsduk', 'm²', A * 1.15);
    if (!papp) {
      q('Yttertak', 'Ströläkt 25 × 50 (luftning)', 'm', (A / 1.2) * 1.1);
      q('Yttertak', metal ? 'Bärläkt 25 × 50 c/c 300' : 'Bärläkt 25 × 38 c/c ca 350', 'm', (A / (metal ? 0.3 : 0.35)) * 1.1);
    }
    if (metal) q('Yttertak', `${mat?.name ?? 'Plåt'}`, 'm²', A * 1.08);
    else if (papp) q('Yttertak', 'Ytpapp (2-lagers)', 'm²', A * 1.15);
    else {
      q('Yttertak', `${mat?.name ?? 'Takpannor'} (ca 10 st/m²)`, 'st', A * 10 * 1.05);
      if (s.type !== 'pulpet') q('Yttertak', 'Nock- och valmpannor', 'st', roof.wings.reduce((sum, w) => sum + wingFrame(w).L, 0) / 400 * (s.type === 'valm' ? 1.8 : 1));
    }
    if (valleys) q('Yttertak', 'Ränndalsplåt för kilrännor', 'm', valleys * 4);
    q('Takavvattning', 'Hängränna', 'm', gutter / 1000);
    q('Takavvattning', 'Stuprör', 'm', Math.max(2, Math.round(gutter / 8000)) * (H / 1000));
    q('Takavvattning', 'Rännkrokar', 'st', Math.ceil(gutter / 600));
    if (s.type !== 'valm') q('Takfot och gavlar', 'Vindskivor', 'm', roof.wings.length * 2 * (maxSpan / 2 + o) / Math.cos(Math.atan(tan)) / 1000 * (s.type === 'pulpet' ? 1 : 2));
  }
  if (s.type === 'platt') {
    // isolering redan ovan
  } else if (truss === 'fackverk') {
    q('Isolering', 'Lösull 450 mm på vindsbjälklaget', 'm³', footprint * 0.45 * 1.1);
    q('Isolering', 'Ångspärr + glespanel + gips i tak', 'm²', footprint);
  } else {
    q('Isolering', `Mineralull 400 mm i ${truss === 'sax' ? 'snedtak' : 'snedtak, knäväggar och hanbjälkslag'}`, 'm²', A * 0.9);
    q('Isolering', 'Ångspärr + glespanel + gips (lutande tak)', 'm²', A * 0.9);
  }
  q('Säkerhet', 'Takstege, glidskydd och nockräcke', 'st', s.type === 'platt' ? 0 : 1, 'Krav för sotning och underhåll');

  // ---------- Texter ----------
  const typeLabel = { sadel: 'Sadeltak', valm: 'Valmat tak', pulpet: 'Pulpettak', platt: 'Platt tak' }[s.type];
  res.summary = `${typeLabel}, ${count} ${s.type === 'platt' ? 'takbalkar' : 'takstolar'}, ${sv(A)} m²${roof.wings.length > 1 ? `, ${roof.wings.length} flyglar` : ''}`;
  res.steps =
    s.type === 'platt'
      ? [
          'Takbalkar (I-balkar) läggs c/c 600 på hammarbandet.',
          'Takskiva, ångspärr och isolering med fall mot takbrunnarna (minst 1:40).',
          'Tätskikt i två lager med noggranna uppvik vid takkanter och genomföringar.',
          'Takbrunnar, bräddavlopp och plåtarbeten vid takkanten.',
        ]
      : [
          'Takstolarna levereras färdiga och lyfts upp på hammarbandet – en flygel i taget.',
          s.type === 'valm' ? 'Valmsparrar och kortsparrar byggs vid de valmade ändarna.' : 'Takstolarna placeras c/c 1200 och förankras med beslag; vindavstyvning direkt.',
          valleys ? 'Där flyglarna möts byggs kilrännor med ränndalsbräda och pålagda sparrar.' : 'Gavelspetsar kläs med panel.',
          'Råspont och underlagspapp – nu är huset tätt uppifrån.',
          'Ströläkt och bärläkt, sedan takpannor eller plåt.',
          'Hängrännor, stuprör, vindskivor och plåtdetaljer.',
          'Takstege, glidskydd och snörasskydd enligt krav.',
          truss === 'fackverk' ? 'Inifrån: ångspärr, glespanel och gips i taket, lösull blåses in på vinden.' : 'Inifrån: isolering mellan takstolarna, ångspärr, glespanel och gips följer takets lutning.',
        ];
  res.notes.push({ level: 'info', text: TRUSS_TYPES.find((t) => t.id === truss)?.hint ?? '' });
  res.notes.push({ level: 'info', text: 'Takstolarna dimensioneras av tillverkaren för husets snözon och vindlast – ange orten vid beställning.' });
  if (truss === 'fackverk' && s.type !== 'platt') res.notes.push({ level: 'info', text: 'Vinden ska ventileras (luftspalt vid takfoten och nock/gavelventiler) för att undvika fukt och mögel.' });
  if (truss !== 'fackverk' && s.type !== 'platt') res.notes.push({ level: 'info', text: 'Vid lutande innertak behövs en luftspalt mellan isolering och råspont (t.ex. 45 mm) för att ventilera bort fukt.' });
  if (junctions.length && (s.type === 'sadel' || s.type === 'valm')) {
    if (!openJunction)
      res.notes.push({ level: 'info', text: `Vid vinkeln går huvudtakets takstolar igenom. Flygelns tak fortsätter in med pålagda takstolar (ränndalssats) som läggs ovanpå huvudtaket – enkelt och billigt${truss === 'fackverk' ? ', men vindarna hänger inte ihop' : '. Det lutande innertaket i flygeln slutar mot en vägg där flyglarna möts'}. Vill du ha öppet mellan flyglarna: välj "Öppen vinkel" under Tak.` });
    else if (truss === 'sax')
      res.notes.push({ level: 'info', text: 'Vid vinkeln klipps saxtakstolarna längs ränndalarna, så att flygelns höga lutande innertak fortsätter in och möter huvudtakets innertak i en vinkel. Klippta takstolar vilar på ränndalssparrar och ränndalsbalkar i limträ, och bärande dubbla takstolar står på var sida om öppningen. Takstolsfabriken tillverkar de klippta takstolarna och konstruktören dimensionerar limträet.' });
    else
      res.notes.push({ level: 'info', text: 'Vid vinkeln avväxlas takstolarna så att vinden i flyglarna hänger ihop: bärande dubbla takstolar på var sida om öppningen, avkortade takstolar mellan dem, och ränndalssparrar och nockbalkar i limträ. Kortsparrarna går från ränndalen upp till nocken – i flygeln mot flygelns nockbalk, i huvudtaket mot huvudtakets nockbalk. Konstruktören dimensionerar avväxlingen.' });
  }
  if (leanCount)
    res.notes.push({ level: 'info', text: `Delar med en våning som ligger mot en vägg på våningen ovanför får pulpettak som lutar bort från fasaden (${[...leanPitches].join('/')}°). Högsidan hålls under fönstren ovanför och ansluts mot fasaden med en anslutningsplåt – vattnet rinner bort från huset.` });
  if (leanCount && !metal && !papp && Math.min(...leanPitches) < 14)
    res.notes.push({ level: 'warn', text: `Pulpettaket över den lägre delen blir bara ${Math.min(...leanPitches)}° för att hålla sig under fönstren ovanför. Takpannor kräver oftast minst 14–22° – välj plåt eller papp där, eller gör den delen grundare.` });
  if (truss === 'vind') {
    if (s.pitch < 38) res.notes.push({ level: 'warn', text: `Med ${s.pitch}° lutning blir vinden låg. Inredningsbar vind brukar kräva minst 38–45°.` });
    res.notes.push({ level: 'info', text: `Golvyta på vinden där takhöjden är minst 1,9 m: ca ${sv(usableAttic / 1e6)} m².` });
  }
  if (s.type === 'platt') res.notes.push({ level: 'warn', text: 'Platta tak är känsliga för läckage – tätskikt, fall och takbrunnar måste utföras noggrant och kontrolleras regelbundet.' });
  if (s.type === 'pulpet' && s.pitch < 6) res.notes.push({ level: 'warn', text: 'Takpannor kräver normalt minst ca 14–22° lutning. Vid låg lutning: välj plåt eller papp.' });
  if (!metal && !papp && s.pitch < 14 && s.type !== 'platt') res.notes.push({ level: 'warn', text: `Takpannor på ${s.pitch}° är för flackt – de flesta pannor kräver minst 14–22°. Välj plåt eller papp, eller öka lutningen.` });
  if (maxSpan > 12000 && s.type !== 'platt') res.notes.push({ level: 'warn', text: `Spännvidden ${sv2(maxSpan / 1000)} m är stor – kontrollera med takstolstillverkaren eller planera en bärande innervägg.` });
  if (roof.simplified) res.notes.push({ level: 'warn', text: 'Huset har sneda ytterväggar – taket är förenklat till en rektangel runt huset.' });
  if (fp.holes.length) res.notes.push({ level: 'info', text: 'Innergården får inget tak. Tänk på avvattningen mot gården – den behöver egna stuprör och dagvattenbrunn.' });
  return res;
}

/** Inåtgående hörn i husets kontur = kilrännor i taket */
function countValleys(outer: Point[][], holes: Point[][]) {
  let n = 0;
  for (const poly of outer)
    poly.forEach((p, i) => {
      const a = poly[(i - 1 + poly.length) % poly.length];
      const b = poly[(i + 1) % poly.length];
      const cr = (p.x - a.x) * (b.y - p.y) - (p.y - a.y) * (b.x - p.x);
      if (cr < -1) n++;
    });
  for (const h of holes) n += h.length;
  return n;
}
