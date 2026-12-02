// Byggdelar i 3D: grund, reglar, bjälkar, takstolar …
import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import type { CPart, LayerId, LayerResult, V3 } from '../construction/types';
import { MM } from './build';

const boxGeo = new THREE.BoxGeometry(1, 1, 1);
const matCache = new Map<string, THREE.MeshStandardMaterial>();
function material(color: string, opacity = 1) {
  const key = `${color}|${opacity}`;
  let m = matCache.get(key);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color, roughness: 0.8, transparent: opacity < 1, opacity });
    matCache.set(key, m);
  }
  return m;
}

const toThree = (p: V3) => new THREE.Vector3(p.x * MM, p.z * MM, p.y * MM);

function beamMatrix(a: V3, b: V3, across: number, thick: number, side: V3): THREE.Matrix4 | null {
  const A = toThree(a);
  const B = toThree(b);
  const X = B.clone().sub(A);
  const len = X.length();
  if (len < 1e-4) return null;
  X.normalize();
  const S = new THREE.Vector3(side.x, side.z, side.y);
  const Z = S.sub(X.clone().multiplyScalar(S.dot(X)));
  if (Z.lengthSq() < 1e-8) {
    // sidvektorn parallell med balken – välj valfri vinkelrät
    Z.set(0, 1, 0).sub(X.clone().multiplyScalar(X.y));
    if (Z.lengthSq() < 1e-8) Z.set(1, 0, 0);
  }
  Z.normalize();
  const Y = new THREE.Vector3().crossVectors(Z, X);
  const m = new THREE.Matrix4().makeBasis(X, Y, Z);
  m.scale(new THREE.Vector3(len, thick * MM, across * MM));
  m.setPosition(A.add(B).multiplyScalar(0.5));
  return m;
}

function Beam({ part }: { part: CPart }) {
  const s = part.shape;
  const m = useMemo(() => (s.t === 'beam' ? beamMatrix(s.a, s.b, s.across, s.thick, s.side) : null), [s]);
  if (!m) return null;
  return <mesh geometry={boxGeo} material={material(part.color, part.opacity)} matrix={m} matrixAutoUpdate={false} castShadow receiveShadow />;
}

const cylGeo = new THREE.CylinderGeometry(0.5, 0.5, 1, 14);

/** Rör: cylinder från a till b */
function Pipe({ part }: { part: CPart }) {
  const s = part.shape;
  const m = useMemo(() => {
    if (s.t !== 'pipe') return null;
    const A = toThree(s.a);
    const B = toThree(s.b);
    const len = A.distanceTo(B);
    if (len < 1e-4) return null;
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), B.clone().sub(A).normalize());
    return new THREE.Matrix4().compose(A.add(B).multiplyScalar(0.5), q, new THREE.Vector3(s.d * MM, len, s.d * MM));
  }, [s]);
  if (!m) return null;
  return <mesh geometry={cylGeo} material={material(part.color, part.opacity)} matrix={m} matrixAutoUpdate={false} castShadow />;
}

function Prism({ part }: { part: CPart }) {
  const s = part.shape;
  const geo = useMemo(() => {
    if (s.t !== 'prism') return null;
    const shape = new THREE.Shape(s.pts.map((p) => new THREE.Vector2(p.x * MM, -p.y * MM)));
    for (const h of s.holes ?? []) shape.holes.push(new THREE.Path(h.map((p) => new THREE.Vector2(p.x * MM, -p.y * MM))));
    return new THREE.ExtrudeGeometry(shape, { depth: (s.z1 - s.z0) * MM, bevelEnabled: false });
  }, [s]);
  useEffect(() => () => geo?.dispose(), [geo]);
  if (!geo || s.t !== 'prism') return null;
  return (
    <mesh geometry={geo} material={material(part.color, part.opacity)} rotation={[-Math.PI / 2, 0, 0]} position={[0, s.z0 * MM, 0]} castShadow receiveShadow />
  );
}

export function ConstructionView({
  layers,
  enabled,
  maxZ,
  showRoof,
  activeFloorId,
}: {
  layers: Record<LayerId, LayerResult>;
  enabled: Record<LayerId, boolean>;
  /** Visa bara delar som börjar under denna höjd (mm) – våningar ovanför den aktiva döljs */
  maxZ: number;
  showRoof: boolean;
  /** Delar som bara ska synas på sin egen våning (t.ex. golvvärmeslingor) */
  activeFloorId?: string;
}) {
  const parts = useMemo(() => {
    const out: CPart[] = [];
    for (const id of Object.keys(layers) as LayerId[]) {
      if (!enabled[id]) continue;
      if (id === 'tak' && !showRoof) continue;
      for (const p of layers[id].parts) {
        if (p.activeOnly && p.floorId !== activeFloorId) continue;
        const z = p.shape.t === 'prism' ? p.shape.z0 : Math.min(p.shape.a.z, p.shape.b.z);
        if (id === 'tak' || z < maxZ) out.push(p);
      }
    }
    return out;
  }, [layers, enabled, maxZ, showRoof, activeFloorId]);
  return (
    <group>
      {parts.map((p, i) => (p.shape.t === 'beam' ? <Beam key={i} part={p} /> : p.shape.t === 'pipe' ? <Pipe key={i} part={p} /> : <Prism key={i} part={p} />))}
    </group>
  );
}
