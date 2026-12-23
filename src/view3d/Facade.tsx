// Fasadens detaljer i 3D: fönsterbleck, foder runt fönster och dörrar (ute på träfasader, inne alltid),
// fönsterbänkar, dörrhandtag, sockel, knutbrädor i hörnen och en lampa vid entrédörren.
// Allt räknas fram ur väggarna och öppningarna och slås ihop till en geometri per material.
import { useEffect, useMemo } from 'react';
import { useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { pointInPolygon, projectOnSegment } from '../model/geometry';
import { floorAbove, floorToFloor } from '../model/levels';
import { wallDir, wallLength } from '../model/ops';
import { buildingFootprint, type Room } from '../model/rooms';
import { withStairOpenings } from '../model/stairpass';
import { isWindowPass } from '../model/tallwindow';
import type { Floor, House, Point, Wall } from '../model/types';
import { isShaped } from '../model/windowstyle';
import { outwardNormal } from '../model/wallgeom';
import { wallHalves } from '../model/wallshift';
import { frameDepth, MM, openingInset } from './build';

type Mat = 'trim' | 'bleck' | 'sockel' | 'metal' | 'lampa' | 'ljus';

const MATS: Record<Mat, THREE.MeshStandardMaterial> = {
  trim: new THREE.MeshStandardMaterial({ color: '#f3f2ee', roughness: 0.7 }),
  bleck: new THREE.MeshStandardMaterial({ color: '#dcdcd9', roughness: 0.45, metalness: 0.3 }),
  sockel: new THREE.MeshStandardMaterial({ color: '#8e8f8b', roughness: 0.95 }),
  metal: new THREE.MeshStandardMaterial({ color: '#3b3d40', roughness: 0.4, metalness: 0.6 }),
  lampa: new THREE.MeshStandardMaterial({ color: '#2d2f31', roughness: 0.5, metalness: 0.4 }),
  ljus: new THREE.MeshStandardMaterial({ color: '#fff6dc', emissive: '#ffe9b0', emissiveIntensity: 0.6, roughness: 0.3 }),
};

/** Träfasad (panel) – då får fönster och hörn foder och knutbrädor. Tegel och puts får det inte. */
export function woodFacade(house: House) {
  const id = house.facadeMat ?? 'fasad-panel-vit';
  return !/tegel|puts|betong|sten/.test(id);
}

const unit = new THREE.BoxGeometry(1, 1, 1);

interface Part {
  mat: Mat;
  m: THREE.Matrix4;
}

/**
 * Låda i väggens system: s längs väggen (från a), z höjd över golvet, n ut från väggens mittlinje åt
 * sidan `out` (enhetsvektor i planet). Alla mått i mm.
 */
function wallPart(w: Wall, out: Point, s0: number, s1: number, z0: number, z1: number, n0: number, n1: number, mat: Mat): Part | null {
  if (s1 - s0 < 1 || z1 - z0 < 1 || Math.abs(n1 - n0) < 1) return null;
  const u = wallDir(w);
  const sm = (s0 + s1) / 2, nm = (n0 + n1) / 2;
  const cx = w.a.x + u.x * sm + out.x * nm;
  const cy = w.a.y + u.y * sm + out.y * nm;
  // Högerhänt system: annars vänds lådan ut och in och man ser dess baksida, som flimrar mot väggen
  const flip = u.x * out.y - u.y * out.x > 0 ? 1 : -1;
  const X = new THREE.Vector3(u.x * flip, 0, u.y * flip);
  const Y = new THREE.Vector3(0, 1, 0);
  const Z = new THREE.Vector3(out.x, 0, out.y);
  const m = new THREE.Matrix4()
    .makeBasis(X, Y, Z)
    .scale(new THREE.Vector3((s1 - s0) * MM, (z1 - z0) * MM, Math.abs(n1 - n0) * MM))
    .setPosition(cx * MM, ((z0 + z1) / 2) * MM, cy * MM);
  return { mat, m };
}

export interface FacadeShow {
  outer: boolean;
  inner: boolean;
  openings: boolean;
}

/** Högsta höjd (mm från golvet) för väggen vid s – där den slutar under taket. null = ingen gräns. */
export type WallClip = ((w: Wall, s: number) => number | null) | null;

export function facadeParts(house: House, floor: Floor, rooms: Room[], lowest: boolean, show: FacadeShow, cut?: number, clip: WallClip = null, open?: Set<string>): Part[] {
  const parts: (Part | null)[] = [];
  const wood = woodFacade(house);
  const fl = withStairOpenings(house, floor);
  const outs = new Map<string, Point | null>();
  const outOf = (w: Wall) => {
    if (!outs.has(w.id)) outs.set(w.id, w.kind === 'yttervagg' || w.kind === 'kallvagg' ? outwardNormal(w, rooms) : null);
    return outs.get(w.id)!;
  };
  const top = (z: number) => Math.min(z, cut ?? Infinity);
  // Taket: delen får inte gå högre än väggen där den sitter
  const roofCap = (w: Wall, s0: number, s1: number) => {
    if (!clip) return Infinity;
    let m = Infinity;
    for (const s of [s0, (s0 + s1) / 2, s1]) {
      const z = clip(w, s);
      if (z !== null) m = Math.min(m, z);
    }
    return m;
  };
  const P = (w: Wall, out: Point, s0: number, s1: number, z0: number, z1: number, n0: number, n1: number, mat: Mat) => {
    const cap = Math.min(cut ?? Infinity, roofCap(w, s0, s1));
    parts.push(z0 < cap ? wallPart(w, out, s0, s1, z0, Math.min(z1, cap), n0, n1, mat) : null);
  };

  // ---------- Fönster och dörrar ----------
  const lamps: { wall: string; s: number }[] = [];
  if (show.openings)
    for (const o of fl.openings) {
      if (isWindowPass(o) || o.id.startsWith('trappgenomgang:') || o.kind === 'oppning' || isShaped(o)) continue;
      const w = fl.walls.find((x) => x.id === o.wallId);
      if (!w || w.kind === 'racke' || w.kind === 'oppen') continue;
      const o0 = o.offset - o.width / 2, o1 = o.offset + o.width / 2;
      const halves = wallHalves(floor, w);
      const zt = Math.min(o.sill + o.height, w.height);
      const continues = o.sill + o.height > w.height + 1;
      const outN = outOf(w);
      const ln = { x: -wallDir(w).y, y: wallDir(w).x };
      // Sidor: [riktning ut från mittlinjen, är det fasaden?]
      const sides: [Point, boolean][] = outN
        ? [
            [outN, true],
            [{ x: -outN.x, y: -outN.y }, false],
          ]
        : [
            [ln, false],
            [{ x: -ln.x, y: -ln.y }, false],
          ];
      const win = o.kind === 'fonster';
      const zb = win ? o.sill : 0;
      // Väggytans avstånd från mittlinjen åt sidan n (innerväggar kan vara förskjutna)
      const faceOf = (n: Point) => (n.x * ln.x + n.y * ln.y > 0 ? halves.left : halves.right);
      const h = w.thickness / 2;
      // Fönstret sitter långt ut i väggen: karmens kanter räknat från mittlinjen
      const inset = outN ? openingInset(w, o) : 0;
      const fd = frameDepth(w, o) / 2;
      for (const [n, facade] of sides) {
        if (facade ? !show.outer : !show.inner) continue;
        const h = faceOf(n);
        if (facade) {
          if (win && !continues) {
            // Fönsterbleck: från karmen ut över fasaden
            P(w, n, o0 - 30, o1 + 30, o.sill - 14, o.sill + 2, inset + fd - 5, h + 45, 'bleck');
          }
          if (wood) {
            const F = 95, T = 22;
            P(w, n, o0 - F, o0, zb, continues ? zt : zt + F, h, h + T, 'trim');
            P(w, n, o1, o1 + F, zb, continues ? zt : zt + F, h, h + T, 'trim');
            if (!continues) P(w, n, o0 - F, o1 + F, zt, zt + F, h, h + T + 6, 'trim');
          }
        } else {
          // Insidan: foder runt öppningen och fönsterbänk under fönster
          const F = 56, T = 12;
          if (win && o.sill >= 300 && !continues) {
            P(w, n, o0 - 40, o1 + 40, o.sill - 22, o.sill + 2, fd - inset - 5, h + 30, 'trim');
          }
          if (inset) {
            // Nischen på insidan kläs med vita smygbrädor
            const n0 = fd - inset - 5, S = 8;
            P(w, n, o0, o0 + S, zb, zt, n0, h + 2, 'trim');
            P(w, n, o1 - S, o1, zb, zt, n0, h + 2, 'trim');
            if (!continues) P(w, n, o0, o1, zt - S, zt, n0, h + 2, 'trim');
            if (win && o.sill < 300 && o.sill > 5 && !continues) P(w, n, o0, o1, o.sill, o.sill + S, n0, h + 2, 'trim');
          }
          if (o.kind === 'garageport') continue;
          P(w, n, o0 - F, o0, win ? o.sill : 0, continues ? zt : zt + F, h, h + T, 'trim');
          P(w, n, o1, o1 + F, win ? o.sill : 0, continues ? zt : zt + F, h, h + T, 'trim');
          if (!continues) P(w, n, o0 - F, o1 + F, zt, zt + F, h, h + T, 'trim');
        }
      }
      // Dörrhandtag på båda sidor, på låssidan
      if (o.kind === 'dorr') {
        const mid = (o0 + o1) / 2;
        // Pardörr: ett handtag på varje blad, intill mitten, som pekar utåt mot gångjärnen
        const handles: [number, number][] =
          o.leaves === 2 ? [[mid - 70, -1], [mid + 70, 1]] : [[o.hingeAtStart ? o1 - 90 : o0 + 90, o.hingeAtStart ? -1 : 1]];
        for (const [n, facade] of sides) {
          if (facade ? !show.outer : !show.inner) continue;
          const k = facade ? inset : -inset;
          for (const [latch, dir] of handles) {
            const first = parts.length;
            P(w, n, latch - 25, latch + 25, 1000, 1070, k + 20, k + 32, 'metal');
            P(w, n, Math.min(latch, latch + dir * 130), Math.max(latch, latch + dir * 130), 1020, 1045, k + 50, k + 70, 'metal');
            P(w, n, latch - 10, latch + 10, 1022, 1043, k + 32, k + 60, 'metal');
            if (open?.has(o.id)) {
              // Handtaget följer med det öppna bladet runt gångjärnet
              const u = wallDir(w);
              const hs = o.leaves === 2 ? (latch < mid ? o0 + 10 : o1 - 10) : o.hingeAtStart ? o0 + 10 : o1 - 10;
              const away = latch > hs ? 1 : -1;
              const io = outN ? { x: outN.x * inset, y: outN.y * inset } : { x: 0, y: 0 };
              const hx = (w.a.x + u.x * hs + io.x) * MM, hz = (w.a.y + u.y * hs + io.y) * MM;
              const a0 = Math.atan2(u.y * away, u.x * away), a1 = Math.atan2(ln.y * o.swing, ln.x * o.swing);
              const turn = new THREE.Matrix4().makeTranslation(hx, 0, hz).multiply(new THREE.Matrix4().makeRotationY(a0 - a1)).multiply(new THREE.Matrix4().makeTranslation(-hx, 0, -hz));
              for (const q of parts.slice(first)) q?.m.premultiply(turn);
            }
          }
        }
        // Lampa vid entrén: utanför ytterdörrar på nedersta våningen, på låssidan
        if (outN && lowest && show.outer) {
          const L = wallLength(w);
          // Fri plats: inte över en öppning, inte nära väggens ände och inte bredvid en annan lampa
          const free = (s: number) =>
            s > 150 && s < L - 150 &&
            !fl.openings.some((x) => x.wallId === w.id && Math.abs(x.offset - s) < x.width / 2 + 95 + 80) &&
            !lamps.some((l) => l.wall === w.id && Math.abs(l.s - s) < 1200);
          // Börja på låssidan och gå utåt (förbi t.ex. sidoljus) tills det finns plats, annars andra sidan
          const side = o.hingeAtStart ? 1 : -1;
          let s: number | null = null;
          for (let d = 0; d <= 1500 && s === null; d += 100)
            for (const k of [side, -side]) {
              const c = o.offset + k * (o.width / 2 + 95 + 220 + d);
              if (s === null && free(c)) s = c;
            }
          if (s !== null) {
            lamps.push({ wall: w.id, s });
            const zl = Math.min(zt + 150, 2300);
            P(w, outN, s - 60, s + 60, zl - 120, zl + 120, h + (wood ? 22 : 0), h + (wood ? 22 : 0) + 30, 'lampa');
            P(w, outN, s - 50, s + 50, zl - 100, zl + 80, h + (wood ? 22 : 0) + 30, h + (wood ? 22 : 0) + 120, 'ljus');
            P(w, outN, s - 65, s + 65, zl + 80, zl + 105, h + (wood ? 22 : 0) + 30, h + (wood ? 22 : 0) + 130, 'lampa');
          }
        }
      }
    }

  if (!show.outer) return parts.filter((p): p is Part => !!p);

  // ---------- Sockel och knutbrädor ----------
  const footprint = buildingFootprint(floor).outer;
  const inside = (p: Point) => footprint.some((poly) => pointInPolygon(p, poly));
  const outerWalls = floor.walls.filter((w) => (w.kind === 'yttervagg' || w.kind === 'kallvagg') && wallLength(w) > 50);
  const above = floorAbove(house, floor);
  const upper = above ? buildingFootprint(above).outer : [];
  const near = (p: Point, q: Point) => Math.hypot(p.x - q.x, p.y - q.y) < 5;
  for (const w of outerWalls) {
    const n = outOf(w);
    if (!n) continue;
    const L = wallLength(w);
    const u = wallDir(w);
    const h = w.thickness / 2;
    // Vad som händer i varje ände: rakt fortsättning (0), utåtgående hörn (1) eller inåtgående hörn (-1)
    const endKind = (atB: boolean): 0 | 1 | -1 => {
      const N = atB ? w.b : w.a;
      const other = outerWalls.find((x) => x !== w && (near(x.a, N) || near(x.b, N)));
      if (other) {
        const v = wallDir(other);
        if (Math.abs(u.x * v.y - u.y * v.x) < 0.02) return 0;
      }
      const e = atB ? 1 : -1;
      const q = { x: N.x + n.x * (h + 60) + u.x * e * (h + 60), y: N.y + n.y * (h + 60) + u.y * e * (h + 60) };
      return inside(q) ? -1 : 1;
    };
    const ka = endKind(false), kb = endKind(true);
    if (lowest) {
      // Sockel: grå kant längst ner på fasaden, med glapp vid dörrar och portar
      const S = 25;
      const ext = (k: 0 | 1 | -1) => (k === 1 ? h + S : k === -1 ? -h + S : 0);
      let s0 = -ext(ka);
      const gaps = fl.openings
        .filter((o) => o.wallId === w.id && o.sill < 50 && o.kind !== 'fonster')
        .map((o) => [o.offset - o.width / 2, o.offset + o.width / 2] as const)
        .sort((a, b) => a[0] - b[0]);
      for (const [g0, g1] of gaps) {
        parts.push(wallPart(w, n, s0, g0, -30, top(300), h - 5, h + S, 'sockel'));
        s0 = g1;
      }
      parts.push(wallPart(w, n, s0, L + ext(kb), -30, top(300), h - 5, h + S, 'sockel'));
    }
    if (wood) {
      // Knutbrädor i utåtgående hörn: från sockeln upp till väggens överkant (förbi bjälklaget om det finns en våning ovanför)
      const z0 = lowest ? 300 : 0;
      // Bara där våningen ovanför faktiskt står – annars sticker brädan upp genom den lägre delens tak
      const topAt = (N: Point) =>
        upper.some((poly) => pointInPolygon(N, poly) || poly.some((q, i) => projectOnSegment(N, q, poly[(i + 1) % poly.length]).dist < 250)) ? floorToFloor(floor) : w.height - 45;
      const B = 120, T = 22;
      if (kb === 1) P(w, n, L + h + T - B, L + h + T, z0, topAt(w.b), h, h + T, 'trim');
      if (ka === 1) P(w, n, -h, -h + B - T, z0, topAt(w.a), h, h + T, 'trim');
    }
  }
  return parts.filter((p): p is Part => !!p);
}

export function FacadeDetails(props: { house: House; floor: Floor; rooms: Room[]; lowest: boolean; show: FacadeShow; cut?: number; clip?: WallClip; night?: number; open?: Set<string> }) {
  const { house, floor, rooms, lowest, show, cut, clip = null, night = 0, open } = props;
  const geos = useMemo(() => {
    const parts = facadeParts(house, floor, rooms, lowest, show, cut, clip, open);
    // Lampornas glas: där sitter ljuset på kvällen
    const lamps = parts.filter((p) => p.mat === 'ljus').map((p) => new THREE.Vector3().setFromMatrixPosition(p.m));
    const by = new Map<Mat, THREE.BufferGeometry[]>();
    for (const p of parts) {
      const g = unit.clone().applyMatrix4(p.m);
      if (!by.has(p.mat)) by.set(p.mat, []);
      by.get(p.mat)!.push(g);
    }
    const out: { mat: Mat; geo: THREE.BufferGeometry }[] = [];
    for (const [mat, list] of by) {
      const geo = mergeGeometries(list, false);
      list.forEach((g) => g.dispose());
      if (geo) out.push({ mat, geo });
    }
    return { out, lamps };
  }, [house, floor, rooms, lowest, show.outer, show.inner, show.openings, cut, clip, open]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => geos.out.forEach((g) => g.geo.dispose()), [geos]);
  const invalidate = useThree((s) => s.invalidate);
  useEffect(() => {
    MATS.ljus.emissiveIntensity = 0.6 + 3 * night;
    invalidate();
  }, [night, invalidate]);
  return (
    <>
      {geos.out.map((g) => (
        <mesh key={g.mat} geometry={g.geo} material={MATS[g.mat]} castShadow={g.mat !== 'ljus'} receiveShadow />
      ))}
      {night > 0 &&
        geos.lamps.map((p, i) => <pointLight key={i} position={[p.x, p.y - 0.05, p.z]} color="#ffd9a0" intensity={4 * night} distance={6} decay={2} />)}
    </>
  );
}
