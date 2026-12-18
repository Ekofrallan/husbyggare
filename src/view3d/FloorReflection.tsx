// Speglingar i golvet (läget Snygg): i rummet man står i läggs en tunn spegelyta strax ovanför golvet.
// Den visar en suddig spegelbild av rummet – fönster, möbler och lampor – och läggs ovanpå golvet som
// en svag spegelbild som blandas in i golvet, starkast när man tittar snett längs golvet (som på ett riktigt blankt golv).
// Hur blankt golvet är beror på materialet: klinker och slipad betong mest, parkett lite, matta inte alls.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import { floorElevations } from '../model/levels';
import { roomDefaultMats } from '../model/materials';
import { detectRooms, roomAt, type Room } from '../model/rooms';
import type { House } from '../model/types';
import { MM } from './build';
import { floorAtHeight } from './Walk';

/** Glans och suddighet per golvmaterial (styrka 0 = ingen spegling) */
function gloss(id: string): { strength: number; blur: number } {
  if (id.includes('matta')) return { strength: 0, blur: 0 };
  if (id.includes('klinker') || id.includes('schack')) return { strength: 0.5, blur: 1.0 };
  if (id.includes('betong') || id.includes('sten') || id.includes('marmor')) return { strength: 0.4, blur: 1.8 };
  // Trägolv och allt annat: svagt och suddigt
  return { strength: 0.3, blur: 2.4 };
}

const shader = {
  name: 'FloorGlossShader',
  uniforms: {
    color: { value: null },
    tDiffuse: { value: null },
    textureMatrix: { value: null },
    strength: { value: 0.2 },
    blur: { value: 2 },
  },
  vertexShader: /* glsl */ `
    uniform mat4 textureMatrix;
    varying vec4 vUv;
    varying vec3 vWorld;
    #include <common>
    #include <logdepthbuf_pars_vertex>
    void main() {
      vUv = textureMatrix * vec4(position, 1.0);
      vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      #include <logdepthbuf_vertex>
    }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float strength;
    uniform float blur;
    varying vec4 vUv;
    varying vec3 vWorld;
    #include <logdepthbuf_pars_fragment>
    void main() {
      #include <logdepthbuf_fragment>
      vec3 base = texture2DProj(tDiffuse, vUv, blur).rgb;
      // Starkare spegling när man tittar snett längs golvet (Fresnel)
      vec3 v = normalize(cameraPosition - vWorld);
      float f = pow(1.0 - clamp(v.y, 0.0, 1.0), 3.0);
      // Blandas in i golvet: mer spegelbild och mindre golv ju snettare man tittar
      gl_FragColor = vec4(base, strength * (0.4 + 0.6 * f));
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
};

export function FloorReflection({ house }: { house: House }) {
  const [room, setRoom] = useState<{ r: Room; y: number } | null>(null);
  const last = useRef('');
  const rooms = useMemo(() => new Map(house.floors.map((f) => [f.id, detectRooms(f)])), [house]);
  const elev = useMemo(() => floorElevations(house), [house]);

  // Vilket rum står kameran i? (räknas bara om när kameran flyttat sig en bit)
  useFrame(({ camera }) => {
    const p = camera.position;
    const key = `${Math.round(p.x * 4)},${Math.round(p.y * 4)},${Math.round(p.z * 4)}`;
    if (key === last.current) return;
    last.current = key;
    const zMm = p.y / MM;
    const fl = floorAtHeight(house, zMm - 1200);
    const fe = elev.get(fl.id) ?? 0;
    const r = zMm > fe && zMm < fe + 3400 ? roomAt(rooms.get(fl.id) ?? [], { x: p.x / MM, y: p.z / MM }) : undefined;
    const next = r && r.type !== 'ute' && r.type !== 'luftrum' ? { r, y: fe } : null;
    setRoom((old) => (old?.r.key === next?.r.key && old?.y === next?.y && old?.r.inner === next?.r.inner ? old : next));
  });

  const obj = useMemo(() => {
    if (!room) return null;
    const g = gloss(room.r.tag?.floorMat ?? roomDefaultMats(room.r.type).golv ?? "");
    if (g.strength <= 0) return null;
    // Rummets golvyta i meter, i planet x/−y så att den efter vridningen ligger rätt i x/z
    const shape = new THREE.Shape(room.r.inner.map((q) => new THREE.Vector2(q.x * MM, -q.y * MM)));
    const geo = new THREE.ShapeGeometry(shape);
    const bb = new THREE.Box2().setFromPoints(room.r.inner.map((q) => new THREE.Vector2(q.x, q.y)));
    const size = bb.getSize(new THREE.Vector2());
    const aspect = Math.max(0.25, Math.min(4, size.x / Math.max(1, size.y)));
    const ref = new Reflector(geo, {
      textureWidth: Math.round(aspect >= 1 ? 512 : 512 * aspect),
      textureHeight: Math.round(aspect >= 1 ? 512 / aspect : 512),
      clipBias: 0.003,
      multisample: 0,
      shader,
    });
    const rt = ref.getRenderTarget();
    rt.texture.generateMipmaps = true;
    rt.texture.minFilter = THREE.LinearMipmapLinearFilter;
    const m = ref.material as THREE.ShaderMaterial;
    m.uniforms.strength.value = g.strength;
    m.uniforms.blur.value = g.blur;
    m.transparent = true;
    m.blending = THREE.NormalBlending;
    m.depthWrite = false;
    ref.rotation.x = -Math.PI / 2;
    // Strax över golvets ytskikt (golvet ligger några millimeter över våningens nivå)
    ref.position.y = (room.y + 12) * MM;
    ref.renderOrder = 2;
    // Fotoläget räknar fram speglingarna själv
    ref.userData.ptHide = true;
    return ref;
  }, [room]);
  useEffect(
    () => () => {
      if (!obj) return;
      obj.geometry.dispose();
      obj.dispose();
    },
    [obj],
  );
  return obj ? <primitive object={obj} /> : null;
}
