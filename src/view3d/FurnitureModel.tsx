// Färdig 3D-modell (glTF) för en möbel: laddas när den behövs, vrids rätt, ställs på golvet med mitten i
// möbelns mittpunkt och skalas till möbelns bredd, djup och höjd i ritningen.
import { useGLTF } from '@react-three/drei';
import { Component, useEffect, useMemo, type ReactNode } from 'react';
import * as THREE from 'three';
import { modelUrl, type FurnModel } from '../model/furnmodels';
import type { Furniture } from '../model/types';
import { MM } from './build';

const GLASS = new THREE.MeshStandardMaterial({ color: '#ffffff', transparent: true, opacity: 0.08, roughness: 0.05, metalness: 0, depthWrite: false });

export function GltfFurniture({ f, m, selected }: { f: Furniture; m: FurnModel; selected: boolean }) {
  // Ingen Draco-komprimering i modellerna – inget behöver hämtas utifrån
  const { scene } = useGLTF(modelUrl(m), false);
  const fit = useMemo(() => {
    const obj = scene.clone(true);
    // Bara vissa delar (en fil kan innehålla flera varianter bredvid varandra)
    if (m.nodes) for (const c of [...obj.children]) if (!m.nodes.includes(c.name)) obj.remove(c);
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
        // Glas framför tavlor: i filen ett metalliskt material som blir svart här – gör det nästan osynligt
        const mat = mesh.material as THREE.MeshStandardMaterial;
        if (mat && /_glass$/.test(mat.name)) {
          mesh.material = GLASS;
          mesh.castShadow = false;
        }
      }
    });
    return { holder, size };
  }, [scene, m]);
  const w = f.w * MM, h = f.h * MM, d = f.d * MM;
  const s = fit.size;
  // Växt utan kruka i filen: en kruka byggs här och växten står i den
  const pot = m.pot ? { h: h * m.pot.share, r: Math.min(w, d) * 0.3 } : null;
  const plantH = pot ? h - pot.h * 0.8 : h;
  const edges = useMemo(() => (selected ? new THREE.EdgesGeometry(new THREE.BoxGeometry(w, h, d)) : null), [selected, w, h, d]);
  useEffect(() => () => edges?.dispose(), [edges]);
  return (
    <>
      <primitive object={fit.holder} position={[0, pot ? pot.h * 0.8 : 0, 0]} scale={[w / Math.max(s.x, 1e-6), plantH / Math.max(s.y, 1e-6), d / Math.max(s.z, 1e-6)]} />
      {pot && m.pot && (
        <mesh position={[0, pot.h / 2, 0]} castShadow receiveShadow>
          <cylinderGeometry args={[pot.r, pot.r * 0.78, pot.h, 28]} />
          <meshStandardMaterial color={m.pot.color} roughness={0.55} />
        </mesh>
      )}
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
