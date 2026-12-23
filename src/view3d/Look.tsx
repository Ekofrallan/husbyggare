import { Sky } from '@react-three/drei';
import { useThree } from '@react-three/fiber';
import { EffectComposer, N8AO, SMAA, ToneMapping } from '@react-three/postprocessing';
import { ToneMappingMode } from 'postprocessing';
import { useEffect, useMemo, useState } from 'react';
import { loadSky, skyFile, type Weather } from './skies';
import * as THREE from 'three';
import { VIEWER } from '../viewer';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

/**
 * Hur 3D-bilden ser ut: "snygg" (himmelsljus, mjuka skuggor i hörn och skrymslen, himmel, mjuka kanter),
 * "mellan" (samma ljus och himmel men utan skuggorna i hörnen, mindre skuggbild och lägre skärpa)
 * eller "snabb" (enkelt ljus – för äldre datorer och telefoner).
 */
export type Quality = 'snygg' | 'mellan' | 'snabb';
export const QUALITY_ORDER: Quality[] = ['snygg', 'mellan', 'snabb'];

const KEY = VIEWER ? 'husbyggare.visa.gfx.v1' : 'husbyggare.gfx.v1';
export function loadQuality(): Quality {
  const v = localStorage.getItem(KEY);
  if (v === 'snygg' || v === 'mellan' || v === 'snabb') return v;
  // Telefoner och surfplattor börjar med snabb bild. Läslänkar börjar aldrig med snygg (hämtar ca 75 MB).
  return window.matchMedia?.('(pointer: coarse)').matches ? 'snabb' : VIEWER ? 'mellan' : 'snygg';
}
export const saveQuality = (q: Quality) => localStorage.setItem(KEY, q);

/** Solens riktning (samma som det riktade ljuset i scenen) */
export const SUN_DIR: [number, number, number] = [15, 25, 10];

/** Stjärnhimmel: prickar i olika ljusstyrka högt uppe, samma varje kväll */
export function Stars({ night }: { night: number }) {
  const geo = useMemo(() => {
    let s = 7;
    const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    const pos: number[] = [], col: number[] = [];
    for (let i = 0; i < 1400; i++) {
      const a = rnd() * 2 * Math.PI, y = 0.06 + 0.94 * rnd(), r = Math.sqrt(1 - y * y);
      pos.push(Math.cos(a) * r * 350, y * 350, Math.sin(a) * r * 350);
      const b = 0.25 + 0.75 * Math.pow(rnd(), 3), warm = rnd();
      col.push(b * (0.85 + 0.15 * warm), b * 0.93, b * (1 - 0.15 * warm));
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    return g;
  }, []);
  useEffect(() => () => geo.dispose(), [geo]);
  return (
    <points geometry={geo} raycast={() => null} userData={{ ute: true }}>
      <pointsMaterial size={2} sizeAttenuation={false} vertexColors transparent opacity={Math.min(1, (night - 0.6) * 2.5)} depthWrite={false} fog={false} />
    </points>
  );
}

export function Look({
  quality,
  sun = SUN_DIR,
  sky = 1,
  night = 0,
  elevation = 45,
  weather = 'sol',
}: {
  quality: Quality;
  sun?: [number, number, number];
  sky?: number;
  night?: number;
  elevation?: number;
  weather?: Weather;
}) {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const invalidate = useThree((s) => s.invalidate);
  // Fotograferad himmel i snygg bild (inte på natten – då syns stjärnorna)
  const photoSky = quality === 'snygg' && night <= 0.6;
  const file = photoSky ? skyFile(weather, elevation) : null;
  const [hdr, setHdr] = useState<{ file: string; env: THREE.Texture; bg: THREE.Texture; sunAngle: number } | null>(null);
  useEffect(() => {
    if (!file) return;
    let alive = true;
    let env: THREE.Texture | null = null;
    loadSky(file)
      .then((s) => {
        if (!alive) return;
        const pmrem = new THREE.PMREMGenerator(gl);
        env = pmrem.fromEquirectangular(s.tex).texture;
        pmrem.dispose();
        setHdr({ file, env, bg: s.tex, sunAngle: s.sunAngle });
      })
      .catch(() => alive && setHdr(null));
    return () => {
      alive = false;
      env?.dispose();
    };
  }, [file, gl]);
  const useHdr = !!(hdr && file && hdr.file === file);
  // Himlen vrids så att solen i bilden står åt samma håll som solen i scenen
  const rot = useHdr ? hdr!.sunAngle - Math.atan2(sun[2], sun[0]) : 0;
  useEffect(() => {
    if (!useHdr || !hdr) return;
    scene.background = hdr.bg;
    scene.backgroundRotation.set(0, rot, 0);
    scene.backgroundIntensity = 0.55 * sky;
    scene.environment = hdr.env;
    scene.environmentRotation.set(0, rot, 0);
    scene.environmentIntensity = (weather === 'mulet' ? 0.7 : 0.35) * sky;
    invalidate();
    return () => {
      scene.background = null;
      scene.environment = null;
      scene.backgroundRotation.set(0, 0, 0);
      scene.environmentRotation.set(0, 0, 0);
      scene.backgroundIntensity = 1;
      invalidate();
    };
  }, [useHdr, hdr, rot, sky, weather, scene, invalidate]);

  // Himmelsljus: en mjuk, jämn omgivning som lyser upp från alla håll och ger reflexer i glas och golv.
  // Räknas fram i webbläsaren – inga bilder behöver hämtas.
  useEffect(() => {
    if (quality === 'snabb' || useHdr) return;
    const pmrem = new THREE.PMREMGenerator(gl);
    const env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = env;
    invalidate();
    return () => {
      scene.environment = null;
      env.dispose();
      pmrem.dispose();
    };
  }, [quality, useHdr, gl, scene, invalidate]);
  // Himmelsljusets styrka följer tiden på dygnet
  useEffect(() => {
    if (useHdr) return;
    scene.environmentIntensity = 0.3 * sky;
    invalidate();
  }, [scene, sky, quality, useHdr, invalidate]);

  if (quality === 'snabb') return null;
  return (
    <>
      {night > 0.6 ? <color attach="background" args={['#0d1424']} /> : useHdr ? null : <Sky distance={4000} sunPosition={sun} turbidity={6} rayleigh={1.2} mieCoefficient={0.004} mieDirectionalG={0.8} />}
      {quality === 'snygg' ? (
        <EffectComposer multisampling={4} enableNormalPass={false}>
          {/* Mjuka skuggor där saker möts: hörn, golvlister, under möbler */}
          <N8AO aoRadius={0.8} distanceFalloff={0.6} intensity={3} quality="medium" halfRes depthAwareUpsampling />
          <ToneMapping mode={ToneMappingMode.NEUTRAL} />
          {/* Mjuka kanter */}
          <SMAA />
        </EffectComposer>
      ) : (
        <EffectComposer multisampling={4} enableNormalPass={false}>
          <ToneMapping mode={ToneMappingMode.NEUTRAL} />
          <SMAA />
        </EffectComposer>
      )}
    </>
  );
}
