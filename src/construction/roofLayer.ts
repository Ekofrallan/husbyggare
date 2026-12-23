// Takstolar och tak för alla takformer och takstolstyper.
import { getMaterial } from '../model/materials';
import { pointInPolygon, polygonArea } from '../model/geometry';
import { buildingFootprint } from '../model/rooms';
import { sortedFloors } from '../model/levels';
import { inWingRect, isBeamTruss, junctionMode, polyArea3, roofModel, roofZAt, sadelProfile, TRUSS_TYPES, wingFrame, type P3, type Wing } from '../model/roof';
import type { House, Point } from '../model/types';
import { COLORS, r1, sv, sv2, type CPart, type LayerResult, type QtyLine } from './types';
import { wallInfills } from '../model/ceiling';
import { studDepth } from './framing';
import { planeOfPoly } from '../model/roofskew';
import { roofTrim } from '../model/rooftrim';
import { solarCount } from '../model/solar';
import { builtRoofWindows, tryRoofWindow, type RoofWin } from '../model/roofwindow';
import { planeZ } from '../model/ceiling';
import { ABOVE_ROOF, chimneys, FIRE_GAP } from '../model/chimney';

const inRect = (p: { x: number; y: number }, w: Wing, m = 1) => inWingRect(w, w.rect, p, -m);

/** Takets bärande delar uppför takfallet, som ett takfönster kan hamna på */
const RAFTER = /Överram|[Tt]akbjälke|Takbalk|[Ss]parre/;

/** Var takstolarna (eller takbjälkarna) ligger i sidled vid takfönstret, från dess mitt (mm) */
function rafterOffsets(parts: CPart[], w: RoofWin): number[] {
  const half = (w.rw.length / 2) * w.n.z;
  const out: number[] = [];
  for (const p of parts) {
    const sh = p.shape;
    if (sh.t !== 'beam' || !RAFTER.test(p.name)) continue;
    const s = (v: P3) => (v.x - w.rw.at.x) * w.a.x + (v.y - w.rw.at.y) * w.a.y;
    const t = (v: P3) => (v.x - w.rw.at.x) * w.u.x + (v.y - w.rw.at.y) * w.u.y;
    if (Math.abs(s(sh.a) - s(sh.b)) > 20 || Math.min(t(sh.a), t(sh.b)) > half || Math.max(t(sh.a), t(sh.b)) < -half) continue;
    if (Math.abs(sh.a.z + ((sh.b.z - sh.a.z) * -t(sh.a)) / (t(sh.b) - t(sh.a) || 1) - w.c.z) > 700) continue;
    const v = Math.round(s(sh.a));
    if (!out.some((x) => Math.abs(x - v) < 60)) out.push(v);
  }
  return out.sort((a, b) => a - b);
}

/**
 * Hur takfönstret ligger mot takstolarna: hur många som skärs av, och hur långt i sidled (mm) det måste
 * flyttas för att få plats mellan två (null = det får inte plats).
 */
export function rafterFit(house: House, w: RoofWin): { cut: number; shift: number | null; gap: number; known: boolean } {
  const bare: House = { ...house, floors: house.floors.map((f) => (f.roofWindows ? { ...f, roofWindows: undefined } : f)) };
  const at = rafterOffsets(buildRoofLayer(bare).parts, w);
  const need = w.rw.width / 2 + 23;
  const cut = at.filter((s) => Math.abs(s) < need).length;
  const spots: number[] = [];
  let gap = 0;
  for (let i = 0; i + 1 < at.length; i++) {
    const [l, r] = [at[i] + need, at[i + 1] - need];
    if (at[i + 1] - at[i] < 1500) gap = Math.max(gap, at[i + 1] - at[i] - 45);
    if (l > r) continue;
    spots.push(Math.round(Math.max(l, Math.min(r, 0))));
  }
  // Närmaste platsen som också går att bygga (inte över en vägg, inte utanför taket)
  const ok = (s: number) =>
    !tryRoofWindow(house, w.floor, { ...w.rw, at: { x: Math.round(w.rw.at.x + w.a.x * s), y: Math.round(w.rw.at.y + w.a.y * s) } }).problem;
  const shift = cut ? (spots.filter((s) => Math.abs(s) < 2500).sort((x, y) => Math.abs(x) - Math.abs(y)).find(ok) ?? null) : 0;
  // Valmens korta sparrar ritas inte ut, så där går det inte att säga var de hamnar
  const known = at.some((s) => s <= 0 && s > -1500) && at.some((s) => s >= 0 && s < 1500);
  return { cut, shift, gap, known };
}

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
  const beam = isBeamTruss(truss) && (s.type === 'sadel' || s.type === 'valm');
  const trussName =
    s.type === 'pulpet'
      ? 'Pulpettakstol'
      : s.type === 'platt'
        ? 'Takbalk (I-balk 400)'
        : beam
          ? 'Takbjälke (sparre) c/c 600 på nockbalk'
          : truss === 'sax'
            ? 'Saxtakstol'
            : truss === 'vind'
              ? 'Vindstakstol (inredningsbar vind)'
              : 'Fackverkstakstol';
  // Bärande nockbalkar och pelare (limträ eller stål)
  const ridgeBeams: { name: string; len: number }[] = [];
  let posts = 0;
  let midPosts = 0;
  let maxBeamSpan = 0;
  let maxRafter = 0;
  const add = (name: string, a: P3, b: P3, d: number, side: Point, color = COLORS.tra, across = 45) =>
    res.parts.push({ layer: 'tak', name, color, shape: { t: 'beam', a, b, across, thick: d, side: { x: side.x, y: side.y, z: 0 } } } as CPart);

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
  let slideRafters = 0;
  let skewCut = 0;
  const leanPitches = new Set<number>();
  const shifted: { d: number; steep: number }[] = [];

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

  const prints = roof.skew ? house.floors.flatMap((f) => buildingFootprint(f).outer) : [];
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
    // Nockens läge och lutning på var sida (flyttad nock på sadeltak, annars mitt i)
    const prof = s.type === 'sadel' ? sadelProfile(wing, H, s.pitch) : { d: 0, top: H + half * tan, tMinus: tan, tPlus: tan };
    const d = prof.d;
    const top = prof.top;
    const tanOf = (sg: number) => (sg < 0 ? prof.tMinus : prof.tPlus);
    const topAt = (ac: number) => (ac < d ? H + (ac + half) * prof.tMinus : H + (half - ac) * prof.tPlus);
    // Råspont och läkt ovanpå bjälkarna: takytan i modellen är pannornas plan, bjälkarna slutar så här långt under
    const ROOFING = 70;
    if (d) shifted.push({ d: Math.abs(d), steep: (Math.atan(Math.max(prof.tMinus, prof.tPlus)) * 180) / Math.PI });
    // ---------- Bärande nockbalk (limträ/stål) med takbjälkar ----------
    let rafterD = 220;
    let beamW = 0;
    // Släptak med takbjälkar: bjälken fortsätter i ett stycke ner över den lägre delen till dess yttervägg
    // (övervåningens kant kan vara ett räcke, som inte bär något)
    const slideOf = (sg: number) => (beam && s.type === 'sadel' && wing.slide ? wing.slide[sg < 0 ? 0 : 1] : 0);
    const rafterSpan = half + Math.abs(d) + Math.max(slideOf(-1), slideOf(1));
    if (beam) {
      const ridgeZ = top;
      const rlB = s.type === 'valm' ? Math.max(0, L / 2 - half) : L / 2;
      const len = 2 * rlB;
      const maxSpan = truss === 'stal' ? 10000 : 8000;
      const nSp = Math.max(1, Math.ceil(len / maxSpan));
      const span = len / nSp;
      maxBeamSpan = Math.max(maxBeamSpan, span);
      let h: number;
      let name: string;
      if (truss === 'stal') {
        const sizes = [160, 180, 200, 220, 240, 260, 280, 300, 320, 340, 360, 400];
        h = sizes.find((x) => x >= span / 25) ?? 400;
        beamW = Math.min(300, h);
        name = `Nockbalk stål HEB ${h}`;
      } else {
        h = Math.min(765, Math.max(315, Math.ceil(span / 17 / 45) * 45));
        beamW = h > 500 ? 165 : 115;
        name = `Nockbalk limträ GL30c ${beamW} × ${h}`;
      }
      rafterD = rafterSpan > 5000 ? 315 : rafterSpan > 4000 ? 245 : 220;
      maxRafter = Math.max(maxRafter, rafterSpan);
      // Balkens överkant: under taklagret, och så långt ner att hörnen inte sticker upp genom takfallen
      const bTop = ridgeZ - ROOFING - (beamW / 2) * Math.max(prof.tMinus, prof.tPlus);
      if (len > 50) {
        res.parts.push({
          layer: 'tak',
          name,
          color: truss === 'stal' ? COLORS.stal : COLORS.limtra,
          shape: { t: 'beam', a: P(-rlB, d, bTop - h / 2), b: P(rlB, d, bTop - h / 2), across: beamW, thick: h, side: { x: c.x, y: c.y, z: 0 } },
        } as CPart);
        ridgeBeams.push({ name, len });
        // Pelare: i gavlarna (inte där flygeln går in i en annan flygel) och mellan spannen
        const pz0 = wing.base;
        const pz1 = bTop - h;
        const pw = truss === 'stal' ? 120 : 140;
        const pillar = (al: number, nm: string) =>
          res.parts.push({
            layer: 'tak',
            name: nm,
            color: truss === 'stal' ? COLORS.stal : COLORS.limtra,
            shape: { t: 'beam', a: P(al, d, pz0), b: P(al, d, pz1), across: pw, thick: pw, side: { x: c.x, y: c.y, z: 0 } },
          } as CPart);
        for (const e of [0, 1] as const) {
          if (wing.cut[e]) continue;
          const al = (e === 0 ? -1 : 1) * (rlB - (s.type === 'sadel' ? 150 : 0));
          pillar(al, truss === 'stal' ? 'Pelare stål VKR 120 (i gavel)' : 'Pelare limträ 140 × 140 (i gavel)');
          posts++;
        }
        for (let k = 1; k < nSp; k++) {
          pillar(-rlB + k * span, truss === 'stal' ? 'Mittpelare stål VKR 120' : 'Mittpelare limträ 140 × 140');
          posts++;
          midPosts++;
        }
      }
    }
    // Takstolarnas läge längs flygeln (valmat tak: bara där nocken går)
    const rl = s.type === 'valm' ? Math.max(0, L / 2 - half) : L / 2 - 22.5;
    const cc = s.type === 'platt' || beam ? 600 : 1200;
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
      // Sned vägg: ingen takstol där hela spannet hamnar utanför huset
      if (roof.skew && !Array.from({ length: 21 }, (_, k) => P(t, -half + (k * W) / 20, 0)).some((p) => prints.some((x) => pointInPolygon(p, x)))) continue;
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
      if (beam) {
        // Takbjälkar från hammarbandet upp till nockbalken – på den sida där en flygel ansluter tar kortsparrarna över
        const ridgeZ = top;
        for (const sg of opening ? [-opening.side] : [-1, 1]) {
          const ts = tanOf(sg);
          // Bjälkänden kapas lodrätt innanför takkanten (lådan är vinkelrät mot bjälken, så överkanten sticker annars ut)
          const out = half + slideOf(sg) + o - (rafterD / 2) * (ts / Math.hypot(1, ts)) - 30;
          // Bjälkens överkant ligger i takets plan (under råsponten) – mittlinjen alltså en halv bjälkhöjd längre ner
          const drop = (rafterD / 2) * Math.hypot(1, ts) + ROOFING;
          const glulam = rafterD > 245;
          // Vid en takkupa har taket ett hål: bjälken börjar först där takytan finns (ovanför kupan, avväxlad)
          let from = out;
          const roofHere = (k: number) => {
            const p = P(t, sg * k, 0);
            const ze = H - (k - half) * ts;
            const z = roofZAt(roof, p, ze - 300);
            return z !== null && Math.abs(z - ze) < 150;
          };
          if (!roofHere(from - 60)) {
            from -= 60;
            while (from > d * sg + 300 && !roofHere(from)) from -= 100;
            from -= 100;
            if (from < d * sg + 300) continue;
          }
          add(
            glulam ? `Takbjälke limträ 66×${rafterD}` : `Takbjälke 45×${rafterD}`,
            P(t, sg * from, H - (from - half) * ts - drop),
            P(t, d + (sg * beamW) / 2, ridgeZ - (beamW / 2) * ts - drop),
            rafterD,
            a,
            COLORS.tra,
            glulam ? 66 : 45,
          );
        }
        if (opening) cut++;
        continue;
      }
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
      const ridge = P(t, d, top);
      add('Överram 45×170', P(t, -(half + o), H - o * prof.tMinus), ridge, 170, a);
      add('Överram 45×170', ridge, P(t, half + o, H - o * prof.tPlus), 170, a);
      {
        add('Underram 45×145', P(t, -half, H), P(t, half, H), 145, a);
        // Knutpunkter i tredjedelar av varje sida (med nocken mitt i blir det som en vanlig fackverkstakstol)
        const Lm = half + d;
        const Lp = half - d;
        const uL = -half + Lm / 3;
        const uR = half - Lp / 3;
        const p1 = P(t, -half + (2 * Lm) / 3, H);
        const p2 = P(t, half - (2 * Lp) / 3, H);
        add('Diagonal 45×95', P(t, uL, topAt(uL)), p1, 95, a);
        add('Diagonal 45×95', p1, ridge, 95, a);
        add('Diagonal 45×95', ridge, p2, 95, a);
        add('Diagonal 45×95', p2, P(t, uR, topAt(uR)), 95, a);
      }
    }
    // Släptak: sparrar från väggen ut över den lägre delen, i takstolarnas förlängning
    if (wing.slide && s.type === 'sadel' && !beam) {
      for (const [sg, sl] of [
        [-1, wing.slide[0]],
        [1, wing.slide[1]],
      ] as const) {
        if (sl <= 0) continue;
        const nS = Math.max(2, Math.ceil(L / 600) + 1);
        for (let k = 0; k < nS; k++) {
          const t = -L / 2 + 22.5 + (k * (L - 45)) / (nS - 1);
          add('Släpsparre 45×220', P(t, sg * half, H), P(t, sg * (half + sl + o), H - (sl + o) * tan), 220, a, COLORS.traMork);
          slideRafters++;
        }
      }
    }
    // Valmsparrar från takfotshörnen upp till nockens ändar
    if (s.type === 'valm') {
      const top = H + half * tan;
      for (const sa of [-1, 1])
        for (const sc of [-1, 1]) add('Valmsparre 45×220', P(sa * (L / 2 + o), sc * (half + o), H - o * tan), P(sa * rl, 0, top), 220, { x: c.x * sc, y: c.y * sc }, COLORS.traMork);
    }
    if (s.type === 'sadel' || s.type === 'valm') {
      add('Nock', P(-rl - (s.type === 'sadel' ? o : 0), d, top + 70), P(rl + (s.type === 'sadel' ? o : 0), d, top + 70), 45, c, COLORS.traMork);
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
        if (beam) {
          // Med nockbalk: dubbla takbjälkar på var sida om öppningen
          add('Dubbel takbjälke (avväxling) 90×245', fa.P(tEdge, op.side * (halfA + o), H - o * tan), fa.P(tEdge, 0, H + halfA * tan), 245, fa.a, COLORS.limtra);
        } else openTruss(fa.P, fa.a, tEdge, halfA, H, 0, 'Bärande takstol (dubbel)', COLORS.limtra);
        girders++;
      }
      // Nockbalk från flygeln in till huvudtakets takfall (finns redan när taket har bärande nockbalkar)
      if (!beam) add('Nockbalk limträ 90×315', fb.P(alW + dirIn * 600, 0, ridgeB - 160), fb.P(al(meet), 0, ridgeB - 160), 315, fb.c, COLORS.limtra);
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
      if (!beam) add('Nockbalk limträ 90×315 (huvudtak)', fa.P(t0, 0, ridgeA - 160), fa.P(t1, 0, ridgeA - 160), 315, fa.c, COLORS.limtra);
    }
  }

  // ---------- Takkupor: takstolarnas delar i kupans öppning tas bort ----------
  // (takbjälkar på nockbalk börjar redan ovanför kupan)
  const holes = beam ? [] : roof.dormers.flatMap((d) => (d.hole ? [d.hole] : []));
  if (holes.length) {
    const trimmed = new Set<string>();
    res.parts = res.parts.flatMap((part) => {
      const sh = part.shape;
      if (sh.t !== 'beam' || !/Överram|Ståndare|Diagonal|Knäväggsregel/.test(part.name)) return [part];
      const { a, b } = sh;
      const n = 80;
      const at = (i: number): P3 => ({ x: a.x + ((b.x - a.x) * i) / n, y: a.y + ((b.y - a.y) * i) / n, z: a.z + ((b.z - a.z) * i) / n });
      const free = (i: number) => !holes.some((h) => pointInPolygon(at(i), h));
      let best: [number, number] | null = null;
      for (let i = 0; i <= n; i++) {
        if (!free(i)) continue;
        const from = i;
        while (i < n && free(i + 1)) i++;
        if (!best || i - from > best[1] - best[0]) best = [from, i];
      }
      if (best && best[0] === 0 && best[1] === n) return [part];
      if (/Överram/.test(part.name)) trimmed.add(`${Math.round(a.x * sh.side.x + a.y * sh.side.y)}|${Math.round(a.x)}|${Math.round(a.y)}`);
      if (!best || best[1] - best[0] < 4) return [];
      return [{ ...part, shape: { ...sh, a: at(best[0]), b: at(best[1]) } }];
    });
    if (trimmed.size)
      res.notes.push({ level: 'info', text: `${trimmed.size} överramar kortas vid takkupor och bärs av en avväxling ovanför kupan med förstärkta takstolar på sidorna. Konstruktören dimensionerar den.` });
  }

  // ---------- Takfönster: det som går genom öppningen kapas och växlas av ----------
  const sky = builtRoofWindows(house);
  let trimmerLen = 0;
  let shaftArea = 0;
  let skyCut = 0;
  let skyUnknown = 0;
  for (const w of sky) {
    const at = rafterOffsets(res.parts, w);
    const need = w.rw.width / 2 + 23;
    const cutN = at.filter((x) => Math.abs(x) < need).length;
    skyCut += cutN;
    if (!cutN && !(at.some((x) => x <= 0 && x > -1500) && at.some((x) => x >= 0 && x < 1500))) skyUnknown++;
    // Öppningen lite bredare än fönstret (halva regelns bredd)
    const side = (p: P3 | Point) => (p.x - w.rw.at.x) * w.a.x + (p.y - w.rw.at.y) * w.a.y;
    const up = (p: P3 | Point) => (p.x - w.rw.at.x) * w.u.x + (p.y - w.rw.at.y) * w.u.y;
    const half = (w.rw.length / 2) * w.n.z;
    const inHole = (p: P3) => Math.abs(side(p)) < need && Math.abs(up(p)) < half + 20 && p.z < w.c.z + 1500 && p.z > (w.poly?.wing?.base ?? 0);
    res.parts = res.parts.flatMap((part) => {
      const sh = part.shape;
      if (sh.t !== 'beam' || /^(Pelare|Mittpelare|Nock)/.test(part.name)) return [part];
      const { a, b } = sh;
      const n = Math.max(20, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z) / 40));
      const p = (i: number): P3 => ({ x: a.x + ((b.x - a.x) * i) / n, y: a.y + ((b.y - a.y) * i) / n, z: a.z + ((b.z - a.z) * i) / n });
      const out: CPart[] = [];
      let from = -1;
      let hit = false;
      for (let i = 0; i <= n + 1; i++) {
        const free = i <= n && !inHole(p(i));
        if (i <= n && !free) hit = true;
        if (free && from < 0) from = i;
        if (!free && from >= 0) {
          if (i - 1 - from >= 3) out.push({ ...part, shape: { ...sh, a: p(from), b: p(i - 1) } });
          from = -1;
        }
      }
      return hit ? out : [part];
    });
    // Växlar tvärs över, mellan närmaste hela takstol på var sida
    const l = Math.max(-need - 600, ...at.filter((x) => x <= -need));
    const r = Math.min(need + 600, ...at.filter((x) => x >= need));
    for (const t of [-half - 45, half + 45]) {
      const q = (s: number): P3 => {
        const v = { x: w.rw.at.x + w.a.x * s + w.u.x * t, y: w.rw.at.y + w.a.y * s + w.u.y * t };
        return { ...v, z: planeZ(w.poly!, v)! - 110 };
      };
      add(cutN ? 'Avväxling 45×195 vid takfönster' : 'Kortling 45×195 vid takfönster', q(l), q(r), 195, w.u, COLORS.limtra);
      trimmerLen += (r - l) * (cutN ? 2 : 1);
    }
    shaftArea += (2 * (w.rw.width + w.rw.length) * w.shaft) / 1e6;
  }
  if (sky.length) {
    res.notes.push(
      skyCut
        ? {
            level: 'warn',
            text: `${sky.length} takfönster skär av ${skyCut} ${beam ? (skyCut === 1 ? 'takbjälke' : 'takbjälkar') : skyCut === 1 ? 'takstol' : 'takstolar'}. Där behövs en avväxling med förstärkta ${beam ? 'takbjälkar' : 'takstolar'} på sidorna som konstruktören ${beam ? '' : 'eller takstolsfabriken '}dimensionerar. Klicka på fönstret och välj "Placera mellan" för att slippa det, om det får plats.`,
          }
        : skyUnknown
          ? { level: 'info', text: `${skyUnknown} takfönster sitter på en del av taket där sparrarna inte ritas ut (t.ex. valmen). Konstruktören får visa om någon behöver växlas av.` }
          : { level: 'info', text: `${sky.length} takfönster ligger mellan ${beam ? 'takbjälkarna' : 'takstolarna'}, så inget bärande behöver kapas. Bara kortlingar över och under fönstret.` },
    );
    const flat = Math.min(...sky.map((w) => w.pitch));
    if (flat < 15) res.notes.push({ level: 'warn', text: `Takfönster på ${Math.round(flat)}° lutning: vanliga takfönster kräver ofta minst 15°. Välj en modell för låglutande eller platta tak, med uppbyggd sarg.` });
    res.notes.push({ level: 'info', text: 'Takfönster: tätningen mot underlagspappen och intäckningsplåten ska passa takmaterialet. Beställ dem tillsammans med fönstret.' });
  }

  const solar = solarCount(house);
  if (solar) res.notes.push({ level: 'info', text: `${solar} solpaneler väger ungefär 12–15 kg per m² med fästen. Säg till konstruktören och takstolstillverkaren, så att de räknar med vikten, snön och vinden. Takfästena ska passa takmaterialet.` });

  // ---------- Sneda väggar: delarna kapas där huset eller taket slutar ----------
  if (roof.skew) {
    const top = roof.polys.filter((p) => p.kind === 'roof').map((p) => ({ flat: p.pts.map((v) => ({ x: v.x, y: v.y })), z: planeOfPoly(p.pts) }));
    const cutAt = new Set<string>();
    const kept: CPart[] = [];
    for (const part of res.parts) {
      const sh = part.shape;
      if (sh.t !== 'beam') {
        kept.push(part);
        continue;
      }
      const { a, b } = sh;
      const outside = /Överram|Takbjälke|Takbalk|Nock$|sparr/i.test(part.name); // får sticka ut i takfoten
      const ok = (t: number) => {
        const p = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
        // Utanför huset bara i takfoten, inte utanför en sned gavel
        if (!prints.some((x) => pointInPolygon(p, x)) && (!outside || (part.name !== 'Nock' && roof.wings.some((w) => inRect(p, w, 160))))) return false;
        let z = -Infinity;
        for (const r of top) if (pointInPolygon(p, r.flat)) z = Math.max(z, r.z(p));
        return a.z + (b.z - a.z) * t <= z + 90;
      };
      const len = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
      const n = Math.max(4, Math.ceil(len / 40));
      // Längsta sammanhängande biten (ändarna provas en liten bit in)
      let best: [number, number] | null = null;
      let from = -1;
      for (let i = 0; i <= n + 1; i++) {
        const good = i <= n && ok(Math.min(0.999, Math.max(0.001, i / n)));
        if (good && from < 0) from = i;
        if (!good && from >= 0) {
          if (!best || i - 1 - from > best[1] - best[0]) best = [from, i - 1];
          from = -1;
        }
      }
      const post = /^(Pelare|Mittpelare)/.test(part.name);
      const main = /Överram|^Takbjälke|^Takbalk/.test(part.name);
      const keep = best ? ((best[1] - best[0]) / n) * len : 0;
      if (!best || keep < 150) {
        if (post) posts--;
        continue;
      }
      if (len - keep < 80) {
        kept.push(part);
        continue;
      }
      const at = (i: number): P3 => ({ x: a.x + ((b.x - a.x) * i) / n, y: a.y + ((b.y - a.y) * i) / n, z: a.z + ((b.z - a.z) * i) / n });
      const A1 = at(best[0]), B1 = at(best[1]);
      kept.push({ ...part, shape: { ...sh, a: A1, b: B1 } });
      if (main) cutAt.add(`${Math.round(a.x * sh.side.x + a.y * sh.side.y)}`);
      // Nockbalken slutar vid den sneda väggen: ny pelare där
      if (/^Nockbalk (stål|limträ GL)/.test(part.name)) {
        const rb = ridgeBeams.find((x) => x.name === part.name && Math.abs(x.len - len) < 5);
        if (rb) rb.len = keep;
        for (const [e, cutHere, dir] of [[A1, best[0] > 0, 1], [B1, best[1] < n, -1]] as const) {
          if (!cutHere) continue;
          const u = { x: (b.x - a.x) / len, y: (b.y - a.y) / len };
          const p = { x: e.x + u.x * 150 * dir, y: e.y + u.y * 150 * dir };
          const w = roof.wings.find((x) => inRect(p, x, -10));
          if (!w) continue;
          const pw = truss === 'stal' ? 120 : 140;
          const nm = truss === 'stal' ? 'Pelare stål VKR 120 (i gavel)' : 'Pelare limträ 140 × 140 (i gavel)';
          kept.push({ layer: 'tak', name: nm, color: part.color, shape: { t: 'beam', a: { ...p, z: w.base }, b: { ...p, z: e.z - sh.thick / 2 }, across: pw, thick: pw, side: sh.side } } as CPart);
          posts++;
        }
      }
    }
    res.parts = kept;
    skewCut = cutAt.size;
    gutter = roofTrim(house, roof).eaves.reduce((sum, e) => sum + Math.hypot(e.b.x - e.a.x, e.b.y - e.a.y), 0);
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

  if (beam) {
    q('Takstolar', `${trussName}, lutning ${s.pitch}°`, 'st', count * 2, 'Två per läge (en på var sida om nocken)');
    const byName = new Map<string, number>();
    for (const b of ridgeBeams) byName.set(b.name, (byName.get(b.name) ?? 0) + b.len);
    for (const [nm, len] of byName) q('Takstolar', nm, 'm', len / 1000, `Längsta fria spann ${sv2(maxBeamSpan / 1000)} m – dimensioneras av konstruktör`);
    if (posts) q('Takstolar', truss === 'stal' ? 'Pelare stål VKR 120 med fotplåt' : 'Pelare limträ 140 × 140', 'st', posts, midPosts ? `varav ${midPosts} inne i rummet` : 'I gavlarna');
    q('Takstolar', 'Sparrfästen (vinkelbeslag) mot nockbalk och hammarband', 'st', count * 4);
  } else
    q('Takstolar', `${trussName}${s.type !== 'platt' ? `, lutning ${s.pitch}°` : ''}`, 'st', count, `Spännvidd upp till ${sv2(maxSpan / 1000)} m – beställs från takstolsfabrik`);
  if (slideRafters) q('Takstolar', 'Släpsparrar 45 × 220 c/c 600 (takfallet förlängt över lägre del)', 'st', slideRafters, 'Vilar på hammarbandet och den lägre delens yttervägg');
  if (leanCount) q('Takstolar', `Pulpettakstolar för lägre del mot fasad, lutning ${[...leanPitches].join('/')}°`, 'st', leanCount, 'Högsidan fästs mot fasaden på våningen ovanför');
  if (cut && beam) q('Takstolar', 'Avkortade takbjälkar vid vinkeln (ena sidan)', 'st', cut, 'Ingår i antalet ovan');
  else if (cut) q('Takstolar', truss === 'sax' ? 'Klippta saxtakstolar vid vinkeln (följer ränndalen)' : 'Avkortade takstolar vid vinkeln (ena sidan)', 'st', cut, truss === 'sax' ? 'Specialtillverkas av takstolsfabriken' : 'Ingår i antalet ovan');
  if (girders) q('Takstolar', beam ? 'Dubbel takbjälke (avväxling) vid vinkeln' : 'Bärande takstol (dubbel) vid vinkeln', 'st', girders, beam ? 'Dimensioneras av konstruktör' : 'Bär avväxlingen – dimensioneras av tillverkaren');
  if (valleyRafters) q('Takstolar', 'Ränndalssparre limträ 90 × 270', 'st', valleyRafters, 'Dimensioneras av konstruktör');
  if (ceilingValleys) q('Takstolar', 'Ränndalsbalk i innertaket limträ 90 × 225', 'st', ceilingValleys, 'Där de lutande innertaken möts – dimensioneras av konstruktör');
  if (valleyRafters && truss !== 'sax' && !beam) q('Takstolar', 'Nockbalk limträ 90 × 315 (flygelns nock in i huvudtaket + huvudtakets nock i öppningen)', 'st', valleyRafters);
  if (jacks) q('Takstolar', 'Kortsparrar 45 × 195 vid vinkeln', 'st', jacks);
  if (laidOn) q('Takstolar', 'Pålagda takstolar (ränndalssats)', 'st', laidOn, 'Läggs ovanpå huvudtakets råspont');
  if (s.type === 'valm') q('Takstolar', 'Valmsparrar och kortsparrar (valmade ändar)', 'st', roof.wings.length * 4, 'Plus kortsparrar c/c 600 mot valmsparrarna');
  if (valleys) q('Takstolar', 'Kilrännor: ränndalsbräda + pålagda sparrar', 'st', valleys, 'Där takytor möts i en inåtgående vinkel');
  q('Takstolar', 'Vindavstyvning/stagning', 'm', roof.wings.reduce((sum, w) => sum + wingFrame(w).L, 0) / 1000 * 3);
  if (!beam) q('Takstolar', 'Takstolsbeslag mot hammarband', 'st', count * 2);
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
  q('Takstolar', 'Avväxling 45 × 195 vid takfönster', 'm', trimmerLen / 1000);
  q('Isolering', 'Ljusschakt vid takfönster: reglar, isolering, ångspärr och gips', 'm²', shaftArea);
  if (s.type === 'platt') {
    // isolering redan ovan
  } else if (truss === 'fackverk') {
    q('Isolering', 'Lösull 450 mm på vindsbjälklaget', 'm³', footprint * 0.45 * 1.1);
    q('Isolering', 'Ångspärr + glespanel + gips i tak', 'm²', footprint);
  } else {
    q('Isolering', `Mineralull 400 mm i ${truss === 'sax' || beam ? 'snedtak' : 'snedtak, knäväggar och hanbjälkslag'}`, 'm²', A * 0.9);
    q('Isolering', 'Ångspärr + glespanel + gips (lutande tak)', 'm²', A * 0.9);
  }
  q('Säkerhet', 'Takstege, glidskydd och nockräcke', 'st', s.type === 'platt' ? 0 : 1, 'Krav för sotning och underhåll');

  // ---------- Texter ----------
  const typeLabel = { sadel: 'Sadeltak', valm: 'Valmat tak', pulpet: 'Pulpettak', platt: 'Platt tak' }[s.type];
  res.summary = beam
    ? `${typeLabel} med nockbalk i ${truss === 'stal' ? 'stål' : 'limträ'}, ${count * 2} takbjälkar, ${sv(A)} m²${roof.wings.length > 1 ? `, ${roof.wings.length} flyglar` : ''}`
    : `${typeLabel}, ${count} ${s.type === 'platt' ? 'takbalkar' : 'takstolar'}, ${sv(A)} m²${roof.wings.length > 1 ? `, ${roof.wings.length} flyglar` : ''}`;
  res.steps =
    s.type === 'platt'
      ? [
          'Takbalkar (I-balkar) läggs c/c 600 på hammarbandet.',
          'Takskiva, ångspärr och isolering med fall mot takbrunnarna (minst 1:40).',
          'Tätskikt i två lager med noggranna uppvik vid takkanter och genomföringar.',
          'Takbrunnar, bräddavlopp och plåtarbeten vid takkanten.',
        ]
      : beam
        ? [
            `Pelarna i gavlarna${midPosts ? ' och mitt i rummet' : ''} reses och förankras i grunden/bjälklaget.`,
            `Nockbalken i ${truss === 'stal' ? 'stål' : 'limträ'} lyfts upp med kran och fästs på pelarna.`,
            'Takbjälkarna läggs c/c 600 från hammarbandet upp till nockbalken och fästs med beslag i båda ändar.',
            'Råspont och underlagspapp – nu är huset tätt uppifrån.',
            'Ströläkt och bärläkt, sedan takpannor eller plåt.',
            'Hängrännor, stuprör, vindskivor och plåtdetaljer.',
            'Inifrån: isolering mellan takbjälkarna med luftspalt, ångspärr, glespanel och panel eller gips upp till nocken.',
            truss === 'stal' ? 'Stålbalken brandskyddas (brandskyddsfärg eller inklädnad) och kan målas i valfri kulör.' : 'Limträbalken kan lämnas synlig – oljas eller laseras.',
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
  // Skorstenar genom taket
  const chs = chimneys(house);
  for (const c of chs) {
    for (const w of c.warnings) res.notes.push({ level: 'warn', text: w });
    for (const t of c.info) res.notes.push({ level: 'info', text: t });
  }
  if (chs.length) {
    res.notes.push({
      level: 'info',
      text: `Skorstenen går ut genom taket. Takstolarna placeras så att den hamnar mellan två (annars växlas en takstol – fråga takstolstillverkaren), med minst ${FIRE_GAP / 10} cm luft till trä. Appen sätter mynningen ${ABOVE_ROOF / 1000} m över taket där skorstenen går ut – en förenklad regel. Nära nocken, vid höga träd eller grannhus kan den behöva vara högre: kontrollera med skorstensfejaren.`,
    });
    res.notes.push({
      level: 'warn',
      text: 'Eldstad och skorsten kräver anmälan till kommunen (byggnadsnämnden) innan de installeras, och skorstensfejaren ska besikta dem innan första eldningen. På taket krävs taksäkerhet för sotaren: takstege, glidskydd och plattform vid skorstenen.',
    });
    res.notes.push({
      level: 'info',
      text: 'I ett tätt hus med FTX eller frånluft behöver eldstaden egen tilluft – välj en kamin med direkt uteluftsanslutning, så drar den inte rök in i rummet.',
    });
  }
  res.notes.push({ level: 'info', text: TRUSS_TYPES.find((t) => t.id === truss)?.hint ?? '' });
  res.notes.push({
    level: 'info',
    text: beam
      ? 'Nockbalk, pelare och takbjälkar dimensioneras av konstruktör för husets snözon och vindlast – måtten här är en första uppskattning.'
      : 'Takstolarna dimensioneras av tillverkaren för husets snözon och vindlast – ange orten vid beställning.',
  });
  if (beam && maxRafter > 7000)
    res.notes.push({ level: 'warn', text: `Takbjälkarna spänner ${sv2(maxRafter / 1000)} m från nocken ner till den lägre delens yttervägg – det är för långt för en bjälke. Det behövs en mellanbalk (åsbalk) med pelare under takfallet, eller fackverk. Låt konstruktör välja.` });
  else if (beam && maxRafter > 5000)
    res.notes.push({ level: 'warn', text: `Takbjälkarna spänner ${sv2(maxRafter / 1000)} m från vägg till nock – det kräver limträbjälkar (ca 66 × 315) eller en mellanbalk (åsbalk) på vardera sidan. Låt konstruktör välja.` });
  if (truss === 'fackverk' && s.type !== 'platt') res.notes.push({ level: 'info', text: 'Vinden ska ventileras (luftspalt vid takfoten och nock/gavelventiler) för att undvika fukt och mögel.' });
  if (truss !== 'fackverk' && s.type !== 'platt') res.notes.push({ level: 'info', text: 'Vid lutande innertak behövs en luftspalt mellan isolering och råspont (t.ex. 45 mm) för att ventilera bort fukt.' });
  if (junctions.length && (s.type === 'sadel' || s.type === 'valm')) {
    if (!openJunction)
      res.notes.push({ level: 'info', text: `Vid vinkeln går huvudtakets takstolar igenom. Flygelns tak fortsätter in med pålagda takstolar (ränndalssats) som läggs ovanpå huvudtaket – enkelt och billigt${truss === 'fackverk' ? ', men vindarna hänger inte ihop' : '. Det lutande innertaket i flygeln slutar mot en vägg där flyglarna möts'}. Vill du ha öppet mellan flyglarna: välj "Öppen vinkel" under Tak.` });
    else if (truss === 'sax')
      res.notes.push({ level: 'info', text: 'Vid vinkeln klipps saxtakstolarna längs ränndalarna, så att flygelns höga lutande innertak fortsätter in och möter huvudtakets innertak i en vinkel. Klippta takstolar vilar på ränndalssparrar och ränndalsbalkar i limträ, och bärande dubbla takstolar står på var sida om öppningen. Takstolsfabriken tillverkar de klippta takstolarna och konstruktören dimensionerar limträet.' });
    else if (beam)
      res.notes.push({ level: 'info', text: 'Vid vinkeln går flygelns nockbalk in till huvudtaket. Huvudtakets takbjälkar kapas där flygeln ansluter och bärs av dubbla takbjälkar på var sida om öppningen och ränndalssparrar i limträ; kortsparrar går från ränndalen upp till nockbalkarna. Det öppna taket fortsätter in i flygeln. Konstruktören dimensionerar avväxlingen och var nockbalkarna möts.' });
    else
      res.notes.push({ level: 'info', text: 'Vid vinkeln avväxlas takstolarna så att vinden i flyglarna hänger ihop: bärande dubbla takstolar på var sida om öppningen, avkortade takstolar mellan dem, och ränndalssparrar och nockbalkar i limträ. Kortsparrarna går från ränndalen upp till nocken – i flygeln mot flygelns nockbalk, i huvudtaket mot huvudtakets nockbalk. Konstruktören dimensionerar avväxlingen.' });
  }
  if (leanCount)
    res.notes.push({ level: 'info', text: `Delar med en våning som ligger mot en vägg på våningen ovanför får pulpettak som lutar bort från fasaden (${[...leanPitches].join('/')}°). Högsidan hålls under fönstren ovanför och ansluts mot fasaden med en anslutningsplåt – vattnet rinner bort från huset.` });
  if (leanCount && !metal && !papp && Math.min(...leanPitches) < 14)
    res.notes.push({ level: 'warn', text: `Pulpettaket över den lägre delen blir bara ${Math.min(...leanPitches)}° för att hålla sig under fönstren ovanför. Takpannor kräver oftast minst 14–22° – välj plåt eller papp där, eller gör den delen grundare.` });
  const ext = roof.wings.flatMap((w) => (w.extended ?? []).map((e) => ({ w, e })));
  if (ext.length) {
    const hgt = Math.max(...ext.map((x) => x.w.eave - x.w.base));
    res.notes.push({
      level: 'info',
      text: `Taket fortsätter ut över den lägre delen som ett långt obrutet tak. Ytterväggarna där byggs upp till takfoten (ca ${sv2(hgt / 1000)} m över golvet på den våningen) – det kräver högre reglar eller ett mellanbjälklag (reglarna finns med under "Väggar upp till taket"). Öppna sidor (carport) kläs med panel ovanför bärlinan.`,
    });
  }
  if (beam) {
    res.notes.push({
      level: 'info',
      text: 'Med en bärande nockbalk bär balken takets ena halva och väggarna den andra – därför behövs inga dragband eller hanbjälkar och taket blir helt öppet upp till nocken. Pelarna i gavlarna (och ev. mitt i rummet) för ner lasten till grunden, som ska förstärkas under dem.',
    });
    if (midPosts)
      res.notes.push({ level: 'warn', text: `Nockbalken spänner längre än ca ${truss === 'stal' ? 10 : 8} m och behöver ${midPosts} mittpelare inne i rummet. Vill du slippa pelare: välj stålbalk, gör en bärande innervägg under nocken eller låt konstruktör dimensionera en kraftigare balk.` });
  }
  if (truss === 'vind') {
    if (s.pitch < 38) res.notes.push({ level: 'warn', text: `Med ${s.pitch}° lutning blir vinden låg. Inredningsbar vind brukar kräva minst 38–45°.` });
    res.notes.push({ level: 'info', text: `Golvyta på vinden där takhöjden är minst 1,9 m: ca ${sv(usableAttic / 1e6)} m².` });
  }
  if (s.type === 'platt') res.notes.push({ level: 'warn', text: 'Platta tak är känsliga för läckage – tätskikt, fall och takbrunnar måste utföras noggrant och kontrolleras regelbundet.' });
  if (s.type === 'pulpet' && s.pitch < 6) res.notes.push({ level: 'warn', text: 'Takpannor kräver normalt minst ca 14–22° lutning. Vid låg lutning: välj plåt eller papp.' });
  if (!metal && !papp && s.pitch < 14 && s.type !== 'platt') res.notes.push({ level: 'warn', text: `Takpannor på ${s.pitch}° är för flackt – de flesta pannor kräver minst 14–22°. Välj plåt eller papp, eller öka lutningen.` });
  if (maxSpan > 12000 && s.type !== 'platt' && !beam) res.notes.push({ level: 'warn', text: `Spännvidden ${sv2(maxSpan / 1000)} m är stor – kontrollera med takstolstillverkaren eller planera en bärande innervägg.` });
  if (roof.skew)
    res.notes.push({ level: 'warn', text: `Huset har sneda ytterväggar. Taket skärs av längs dem och väggarna byggs upp till taket. ${skewCut ? `${skewCut} takstolar eller bjälkar blir kortare än de andra och måste specialtillverkas. ` : ''}Låt takstolsfabriken eller en konstruktör rita den delen.` });
  if (shifted.length) {
    const steep = Math.round(Math.max(...shifted.map((x) => x.steep)));
    res.notes.push({
      level: steep > 50 ? 'warn' : 'info',
      text: `Osymmetriskt sadeltak: nocken är flyttad ${sv2(Math.max(...shifted.map((x) => x.d)) / 1000)} m från mitten. Den längre sidan har ${s.pitch}° lutning, den kortare blir brantare (${steep}°) och nocken högre. Takstolarna blir osymmetriska och beställs efter ritning från takstolsfabriken.${steep > 50 ? ' Över ca 50° blir det svårt att lägga och gå på taket – fundera på att flytta nocken mindre.' : ''}`,
    });
  }
  if (fp.holes.length) res.notes.push({ level: 'info', text: 'Innergården får inget tak. Tänk på avvattningen mot gården – den behöver egna stuprör och dagvattenbrunn.' });
  wallsToCeiling(house, roof, res, q, add);
  return res;
}

/**
 * Väggar som byggs upp ovanför sin överkant till innertaket: gavelspetsar inifrån och innerväggar
 * under snedtak (öppet till nock, saxtakstol) samt väggar under ett förlängt tak.
 * Reglar c/c 600 från väggens överkant upp till en sned syll under innertaket.
 */
function wallsToCeiling(
  house: House,
  roof: NonNullable<ReturnType<typeof roofModel>>,
  res: LayerResult,
  q: (group: string, item: string, unit: QtyLine['unit'], qty: number, note?: string) => void,
  add: (name: string, a: P3, b: P3, d: number, side: Point, color?: string) => void,
) {
  const infills = wallInfills(house, roof);
  if (!infills.length) return;
  const tally = new Map<string, { n: number; len: number }>();
  const count = (name: string, len: number) => {
    const t = tally.get(name) ?? { n: 0, len: 0 };
    t.n++;
    t.len += len;
    tally.set(name, t);
  };
  for (const x of infills) {
    const d = studDepth(x.wall);
    const outer = !!x.inward;
    const studName = outer ? `Gavelregel 45×${d}` : `Regel 45×${d} (innervägg upp till innertaket)`;
    const plateName = `Sned syll 45×${d}`;
    const L = x.profile.at(-1)!.s;
    const zAt = (s: number) => {
      const i = Math.min(x.profile.length - 2, Math.max(0, x.profile.findIndex((p) => p.s >= s) - 1));
      const a = x.profile[i];
      const b = x.profile[i + 1];
      return a.z + ((b.z - a.z) * (s - a.s)) / Math.max(1, b.s - a.s);
    };
    const at = (s: number, z: number): P3 => ({ x: x.a.x + x.dir.x * s, y: x.a.y + x.dir.y * s, z });
    // Reglar c/c 600 (överkanten 40 mm under profilen, som ligger strax ovanför innertaket)
    const n = Math.max(2, Math.ceil(L / 600) + 1);
    for (let k = 0; k < n; k++) {
      const s = Math.min(L - 22.5, Math.max(22.5, (k * L) / (n - 1)));
      const top = zAt(s) - 40 - 45;
      if (top - x.bottom < 150) continue;
      add(studName, at(s, x.bottom), at(s, top), d, x.dir, COLORS.tra);
      count(studName, top - x.bottom);
    }
    // Sned syll längs överkanten – en bit per lutning
    const pts = x.profile.filter((p, i, arr) => {
      if (i === 0 || i === arr.length - 1) return true;
      const s1 = (p.z - arr[i - 1].z) / Math.max(1, p.s - arr[i - 1].s);
      const s2 = (arr[i + 1].z - p.z) / Math.max(1, arr[i + 1].s - p.s);
      return Math.abs(s1 - s2) > 1e-3;
    });
    for (let i = 0; i + 1 < pts.length; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      if (a.z - x.bottom < 150 && b.z - x.bottom < 150) continue;
      add(plateName, at(a.s, Math.max(x.bottom, a.z - 62.5)), at(b.s, Math.max(x.bottom, b.z - 62.5)), d, x.dir, COLORS.tra);
      count(plateName, Math.hypot(b.s - a.s, b.z - a.z));
    }
  }
  for (const [name, t] of tally)
    if (name.startsWith('Sned')) q('Väggar upp till taket', name, 'm', t.len / 1000);
    else q('Väggar upp till taket', name, 'st', t.n, `totalt ${sv(t.len / 1000)} m`);
  res.notes.push({
    level: 'info',
    text: 'Gavlar och innerväggar byggs upp till innertaket (snedtak eller förlängt tak): reglar c/c 600 från väggens överkant till en sned syll under innertaket. Höga gavelväggar kan behöva stagas mot vindlast – låt konstruktör kontrollera.',
  });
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
