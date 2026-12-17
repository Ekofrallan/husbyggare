// Färdig 3D-modell (glTF) för en möbel: laddas när den behövs, vrids rätt, ställs på golvet med mitten i
// möbelns mittpunkt och skalas till möbelns bredd, djup och höjd i ritningen.
import { useGLTF } from '@react-three/drei';
import { Component, useEffect, useMemo, type ReactNode } from 'react';
import * as THREE from 'three';
import { modelUrl, type FurnModel } from '../model/furnmodels';
import type { Furniture } from '../model/types';
import { MM } from './build';

export function GltfFurniture({ f, m, selected }: { f: Furniture; m: FurnModel; selected: boolean }) {
  // Ingen Draco-komprimering i modellerna – inget behöver hämtas utifrån
  const { scene } = useGLTF(modelUrl(m), false);
  const fit = useMemo(() => {
    const obj = scene.clone(true);
    obj.rotation.y = ((m.yaw ?? 0) * Math.PI) / 180;
    const holder = new THREE.Group();
    holder.add(obj);
    holder.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(holder);
    const size = box.getSize(new THREE.Vector3());
    const c = box.getCenter(new THREE.Vector3());
    obj.position.set(-c.x, -box.min.y, -c.z);
    obj.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (mesh.isMesh) {
        mesh.castShadow = true;
        mesh.receiveShadow = true;
      }
    });
    return { holder, size };
  }, [scene, m]);
  const w = f.w * MM, h = f.h * MM, d = f.d * MM;
  const s = fit.size;
  const edges = useMemo(() => (selected ? new THREE.EdgesGeometry(new THREE.BoxGeometry(w, h, d)) : null), [selected, w, h, d]);
  useEffect(() => () => edges?.dispose(), [edges]);
  return (
    <>
      <primitive object={fit.holder} scale={[w / Math.max(s.x, 1e-6), h / Math.max(s.y, 1e-6), d / Math.max(s.z, 1e-6)]} />
      {edges && (
        <lineSegments geometry={edges} position={[0, h / 2, 0]}>
          <lineBasicMaterial color="#2f80ed" />
        </lineSegments>
      )}
    </>
  );
}

/** Visar den byggda möbeln om modellen inte går att ladda */
export class ModelBoundary extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(e: unknown) {
    console.warn('3D-modellen kunde inte laddas – visar den enkla möbeln', e);
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}
