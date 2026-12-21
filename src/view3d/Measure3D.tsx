// Måttband i 3D: klicka på två ställen på väggar, golv, möbler eller marken och se avståndet mellan dem.
// Måtten sparas inte – de finns kvar tills man rensar dem eller stänger av Mät.
import { Html, Line } from '@react-three/drei';
import { useThree } from '@react-three/fiber';
import { useEffect } from 'react';
import * as THREE from 'three';
import { measureLabel } from '../model/measure';

export type V3 = [number, number, number];
export interface Measure3 {
  a: V3;
  b?: V3;
}

const COLOR = '#d35400';

/** Är objektet och alla föräldrar synliga? */
function shown(o: THREE.Object3D | null): boolean {
  for (let x = o; x; x = x.parent) if (!x.visible || x.userData.noMeasure) return false;
  return true;
}

/** Lyssnar på klick i 3D-bilden när Mät är på och lägger punkter på det man klickar på */
export function Measure3D({ active, list, onPoint }: { active: boolean; list: Measure3[]; onPoint: (p: V3) => void }) {
  const { gl, camera, scene, invalidate } = useThree();

  useEffect(() => {
    if (!active) return;
    const el = gl.domElement;
    let down: { x: number; y: number } | null = null;
    const ray = new THREE.Raycaster();
    const onDown = (e: PointerEvent) => {
      if (e.button === 0) down = { x: e.clientX, y: e.clientY };
    };
    const onUp = (e: PointerEvent) => {
      if (!down || e.button !== 0) return;
      const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
      down = null;
      if (moved > 5) return; // kameran drogs
      const r = el.getBoundingClientRect();
      const ndc = new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      ray.setFromCamera(ndc, camera);
      const hit = ray.intersectObjects(scene.children, true).find((h) => {
        const o = h.object as THREE.Mesh;
        if (!(o as THREE.Mesh).isMesh || h.distance > 400 || !shown(o)) return false;
        const m = o.material as THREE.Material | THREE.Material[];
        const mm = Array.isArray(m) ? m[0] : m;
        return !mm || (mm.visible !== false && (!mm.transparent || mm.opacity > 0.05));
      });
      if (hit) onPoint([hit.point.x, hit.point.y, hit.point.z]);
    };
    // Klicket ska inte markera väggar och möbler medan man mäter
    const onClick = (e: MouseEvent) => e.stopImmediatePropagation();
    el.addEventListener('pointerdown', onDown, true);
    el.addEventListener('pointerup', onUp, true);
    el.addEventListener('click', onClick, true);
    return () => {
      el.removeEventListener('pointerdown', onDown, true);
      el.removeEventListener('pointerup', onUp, true);
      el.removeEventListener('click', onClick, true);
    };
  }, [active, gl, camera, scene, onPoint]);

  useEffect(() => invalidate(), [list, invalidate]);

  if (!active) return null;
  return (
    <group userData={{ noMeasure: true, ptHide: true }}>
      {list.map((m, i) => {
        const a = new THREE.Vector3(...m.a);
        const b = m.b ? new THREE.Vector3(...m.b) : null;
        const mid = b ? a.clone().add(b).multiplyScalar(0.5) : null;
        const L = b ? a.distanceTo(b) * 1000 : 0;
        const dy = b ? Math.abs(b.y - a.y) * 1000 : 0;
        const flat = b ? Math.hypot(b.x - a.x, b.z - a.z) * 1000 : 0;
        return (
          <group key={i}>
            {[a, b].filter((p): p is THREE.Vector3 => !!p).map((p, j) => (
              <mesh key={j} position={p} renderOrder={10}>
                <sphereGeometry args={[0.035, 12, 8]} />
                <meshBasicMaterial color={COLOR} depthTest={false} transparent />
              </mesh>
            ))}
            {b && <Line points={[a, b]} color={COLOR} lineWidth={2.5} depthTest={false} renderOrder={10} transparent />}
            {b && mid && (
              <Html position={mid} center zIndexRange={[20, 10]} style={{ pointerEvents: 'none', transform: 'translateY(-20px)' }}>
                <div className="measure3d-label">
                  {measureLabel(L)}
                  {dy > 20 && flat > 20 && (
                    <small>
                      {' '}
                      · höjd {measureLabel(dy)} · längs golvet {measureLabel(flat)}
                    </small>
                  )}
                </div>
              </Html>
            )}
          </group>
        );
      })}
    </group>
  );
}
