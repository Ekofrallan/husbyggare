import { Sky } from '@react-three/drei';
import { useThree } from '@react-three/fiber';
import { EffectComposer, N8AO, SMAA, ToneMapping } from '@react-three/postprocessing';
import { ToneMappingMode } from 'postprocessing';
import { useEffect } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

/**
 * Hur 3D-bilden ser ut: "snygg" (himmelsljus, mjuka skuggor i hörn och skrymslen, himmel, mjuka kanter)
 * eller "snabb" (enkelt ljus – för äldre datorer och telefoner).
 */
export type Quality = 'snygg' | 'snabb';

const KEY = 'husbyggare.gfx.v1';
export function loadQuality(): Quality {
  const v = localStorage.getItem(KEY);
  if (v === 'snygg' || v === 'snabb') return v;
  // Telefoner och surfplattor börjar med snabb bild
  return window.matchMedia?.('(pointer: coarse)').matches ? 'snabb' : 'snygg';
}
export const saveQuality = (q: Quality) => localStorage.setItem(KEY, q);

/** Solens riktning (samma som det riktade ljuset i scenen) */
export const SUN_DIR: [number, number, number] = [15, 25, 10];

export function Look({ quality, sun = SUN_DIR, sky = 1, night = 0 }: { quality: Quality; sun?: [number, number, number]; sky?: number; night?: number }) {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);

  // Himmelsljus: en mjuk, jämn omgivning som lyser upp från alla håll och ger reflexer i glas och golv.
  // Räknas fram i webbläsaren – inga bilder behöver hämtas.
  useEffect(() => {
    if (quality !== 'snygg') return;
    const pmrem = new THREE.PMREMGenerator(gl);
    const env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = env;
    return () => {
      scene.environment = null;
      env.dispose();
      pmrem.dispose();
    };
  }, [quality, gl, scene]);
  // Himmelsljusets styrka följer tiden på dygnet
  useEffect(() => {
    scene.environmentIntensity = 0.3 * sky;
  }, [scene, sky, quality]);

  if (quality !== 'snygg') return null;
  return (
    <>
      {night > 0.6 ? <color attach="background" args={['#0d1424']} /> : <Sky distance={4000} sunPosition={sun} turbidity={6} rayleigh={1.2} mieCoefficient={0.004} mieDirectionalG={0.8} />}
      <EffectComposer multisampling={0} enableNormalPass={false}>
        {/* Mjuka skuggor där saker möts: hörn, golvlister, under möbler */}
        <N8AO aoRadius={0.8} distanceFalloff={0.6} intensity={3} quality="medium" halfRes depthAwareUpsampling />
        <ToneMapping mode={ToneMappingMode.NEUTRAL} />
        {/* Mjuka kanter */}
        <SMAA />
      </EffectComposer>
    </>
  );
}
