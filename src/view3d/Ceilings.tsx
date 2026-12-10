import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { buildRoofLayer } from '../construction/roofLayer';
import { ceilingPieces, ceilingZ, wallInfills, type WallInfill } from '../model/ceiling';
import { clipToConvex, polygonArea } from '../model/geometry';
import { floorElevations } from '../model/levels';
import { DEFAULT_MAT, getMaterial, type MaterialDef } from '../model/materials';
import { isBeamTruss, type RoofModel } from '../model/roof';
import { detectRooms, roomAt } from '../model/rooms';
import type { Floor, House, Point } from '../model/types';
import { MM } from './build';
import { threeMaterial } from './materials3d';

/** Vitt innertak – syns bara underifrån (uppifrån ser man rakt igenom det) */
const ceilingMat = new THREE.MeshStandardMaterial({ color: '#f6f5f1', roughness: 0.95, side: THREE.FrontSide });
const beamMats = new Map<string, THREE.MeshStandardMaterial>();
const beamMat = (c: string) => {
  let m = beamMats.get(c);
  if (!m) beamMats.set(c, (m = new THREE.MeshStandardMaterial({ color: c, roughness: 0.7 })));
  return m;
};
const boxGeo = new THREE.BoxGeometry(1, 1, 1);

/**
 * Innertaken under taket, väggar uppbyggda till innertaket (gavlar inifrån, innerväggar under snedtak)
 * och synliga nockbalkar/takbjälkar för tak med limträ- eller stålbalk.
 */
export function Ceilings({ house, model, floors }: { house: House; model: RoofModel; floors: Floor[] }) {
  const elev = useMemo(() => floorElevations(house), [house]);
  const ids = floors.map((f) => f.id).join(',');

  // Innertaket: varje rum delas i trianglar som klipps mot takytorna; höjden räknas ut i varje hörn
  const ceilingGeo = useMemo(() => {
    const pos: number[] = [];
    for (const f of floors) {
      const e = elev.get(f.id) ?? 0;
      for (const r of detectRooms(f)) {
        if (r.type === 'ute') continue;
        // Väggarnas mittlinje (inte insidan), så att innertaken möts även över räcken och tunna väggar
        const ccw = polygonArea(r.outline) > 0 ? r.outline : r.outline.slice().reverse();
        const tris = THREE.ShapeUtils.triangulateShape(
          ccw.map((p) => new THREE.Vector2(p.x, p.y)),
          [],
        ).map((t) => t.map((i) => ccw[i]));
        for (const poly of model.polys) {
          const w = poly.wing;
          if (poly.kind !== 'roof' || !w) continue;
          const p2 = poly.pts.map((q) => ({ x: q.x, y: q.y }));
          // Takytan gäller våningen den sitter på, och de lägre delar den förlängts ut över (bara inom dem)
          const regions: Point[][] = [];
          if (Math.abs(w.base - e) < 1) regions.push(p2);
          for (const ex of w.extended ?? []) {
            if (ex.floorId !== f.id) continue;
            // Lite större än delen, så att det inte blir någon springa mot taket ovanför
            const r = { minX: ex.rect.minX - 150, maxX: ex.rect.maxX + 150, minY: ex.rect.minY - 150, maxY: ex.rect.maxY + 150 };
            const part = clipToConvex(p2, [{ x: r.minX, y: r.minY }, { x: r.maxX, y: r.minY }, { x: r.maxX, y: r.maxY }, { x: r.minX, y: r.maxY }]);
            if (part.length >= 3) regions.push(part);
          }
          for (const region0 of regions)
          for (const region of ceilingPieces(model, poly, region0))
          for (const t of tris) {
            const piece = clipToConvex(t, region);
            if (piece.length < 3) continue;
            const z = (p: Point) => ceilingZ(model, poly, p) ?? 0;
            for (let i = 1; i + 1 < piece.length; i++) {
              let [A, B, C] = [piece[0], piece[i], piece[i + 1]];
              // Vänd så att ytan pekar nedåt (planens y går nedåt, three:s z = planens y)
              if ((B.x - A.x) * (C.y - A.y) - (B.y - A.y) * (C.x - A.x) < 0) [B, C] = [C, B];
              for (const q of [A, B, C]) pos.push(q.x * MM, z(q) * MM, q.y * MM);
            }
          }
        }
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.computeVertexNormals();
    return g;
  }, [house, model, ids]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => ceilingGeo.dispose(), [ceilingGeo]);

  const infills = useMemo(() => wallInfills(house, model).filter((x) => floors.some((f) => f.id === x.floorId)), [house, model, ids]); // eslint-disable-line react-hooks/exhaustive-deps

  // Synliga balkar: nockbalk och pelare alltid, takbjälkarna om man valt synliga
  const beams = useMemo(() => {
    const s = model.settings;
    if (!isBeamTruss(s.truss) || (s.type !== 'sadel' && s.type !== 'valm')) return [];
    const exposed = s.exposed ?? true;
    return buildRoofLayer(house).parts.filter(
      (p) => p.shape.t === 'beam' && (/^(Nockbalk|Pelare|Mittpelare)/.test(p.name) || (exposed && /^Takbjälke/.test(p.name))),
    );
  }, [house, model]);

  return (
    <group>
      <mesh geometry={ceilingGeo} material={ceilingMat} receiveShadow />
      {infills.map((x) => (
        <Infill key={x.floorId + x.wall.id} x={x} house={house} floor={floors.find((f) => f.id === x.floorId)!} />
      ))}
      {beams.map((p, i) => (
        <BeamMesh key={i} part={p} />
      ))}
    </group>
  );
}

/** Väggens yta ovanför överkanten, upp till innertaket – på båda sidor (ytterväggar bara insidan) */
function Infill({ x, house, floor }: { x: WallInfill; house: House; floor: Floor }) {
  const rooms = useMemo(() => detectRooms(floor), [floor]);
  const sides = useMemo(() => {
    const n = { x: -x.dir.y, y: x.dir.x };
    const mid = { x: x.a.x + x.dir.x * (x.profile.at(-1)!.s / 2), y: x.a.y + x.dir.y * (x.profile.at(-1)!.s / 2) };
    const half = x.wall.thickness / 2 + 2;
    const out: { off: number; mat: MaterialDef }[] = [];
    for (const sg of [1, -1]) {
      if (x.inward && (x.inward.x * n.x + x.inward.y * n.y) * sg < 0) continue; // utsidan av en yttervägg
      const r = roomAt(rooms, { x: mid.x + n.x * sg * (half + 60), y: mid.y + n.y * sg * (half + 60) });
      const mat = getMaterial(house, r?.tag?.wallMat) ?? getMaterial(house, DEFAULT_MAT.vagg)!;
      out.push({ off: sg * half, mat });
    }
    return out.map((o) => ({ ...o, n }));
  }, [x, rooms, house]);
  const geos = useMemo(
    () =>
      sides.map(({ off, n }) => {
        const pos: number[] = [];
        const uv: number[] = [];
        const P = (s: number, z: number) => [(x.a.x + x.dir.x * s + n.x * off) * MM, z * MM, (x.a.y + x.dir.y * s + n.y * off) * MM];
        for (let i = 0; i + 1 < x.profile.length; i++) {
          const a = x.profile[i];
          const b = x.profile[i + 1];
          // Börjar 20 mm ner på väggen så att ingen ljus skarv syns mot väggens överkant
          const z0 = x.bottom - 20;
          const quad = [
            [a.s, z0],
            [b.s, z0],
            [b.s, b.z],
            [a.s, z0],
            [b.s, b.z],
            [a.s, a.z],
          ];
          for (const [s, z] of quad) {
            pos.push(...P(s, z));
            uv.push(s * MM, z * MM);
          }
        }
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
        g.computeVertexNormals();
        return g;
      }),
    [sides, x],
  );
  useEffect(() => () => geos.forEach((g) => g.dispose()), [geos]);
  return (
    <>
      {geos.map((g, i) => (
        <mesh key={i} geometry={g} material={threeMaterial(sides[i].mat, { double: true })} receiveShadow castShadow />
      ))}
    </>
  );
}

const toThree = (p: { x: number; y: number; z: number }) => new THREE.Vector3(p.x * MM, p.z * MM, p.y * MM);

function BeamMesh({ part }: { part: ReturnType<typeof buildRoofLayer>['parts'][number] }) {
  const m = useMemo(() => {
    const s = part.shape;
    if (s.t !== 'beam') return null;
    const A = toThree(s.a);
    const B = toThree(s.b);
    const X = B.clone().sub(A);
    const len = X.length();
    if (len < 1e-4) return null;
    X.normalize();
    const Z = new THREE.Vector3(s.side.x, s.side.z, s.side.y).sub(X.clone().multiplyScalar(new THREE.Vector3(s.side.x, s.side.z, s.side.y).dot(X)));
    if (Z.lengthSq() < 1e-8) Z.set(1, 0, 0);
    Z.normalize();
    const Y = new THREE.Vector3().crossVectors(Z, X);
    const mat = new THREE.Matrix4().makeBasis(X, Y, Z);
    mat.scale(new THREE.Vector3(len, s.thick * MM, s.across * MM));
    mat.setPosition(A.add(B).multiplyScalar(0.5));
    return mat;
  }, [part]);
  if (!m) return null;
  return <mesh geometry={boxGeo} material={beamMat(part.color)} matrix={m} matrixAutoUpdate={false} castShadow receiveShadow />;
}
