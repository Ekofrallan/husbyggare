// Fönsterglasets spegling: en bild runt om av trädgården, marken och himlen, tagen från husets mitt
// med själva huset dolt. Tas om en liten stund efter att något ändrats.
import { useThree } from '@react-three/fiber';
import { useEffect } from 'react';
import * as THREE from 'three';

/** Mer spegling när man ser glaset från sidan (som riktigt glas), annars ser man igenom det */
export function reflective(m: THREE.MeshStandardMaterial) {
  m.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace(
      '#include <opaque_fragment>',
      `float glansVinkel = 1.0 - abs(dot(normalize(normal), normalize(vViewPosition)));
      diffuseColor.a = mix(diffuseColor.a, 0.85, glansVinkel * glansVinkel);
      #include <opaque_fragment>`,
    );
  };
  return m;
}

export function GlassEnv({ material, center, sky, deps }: { material: THREE.MeshStandardMaterial; center: [number, number]; sky: number; deps: unknown[] }) {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const invalidate = useThree((s) => s.invalidate);
  useEffect(() => {
    let env: THREE.WebGLRenderTarget | null = null;
    const base = { metalness: material.metalness, color: material.color.clone() };
    const shoot = () => {
      const hidden: THREE.Object3D[] = [];
      const walk = (o: THREE.Object3D) => {
        if (!o.visible || o.userData.ute) return;
        const m = o as THREE.Mesh;
        // Himlen är den enda ytan utanför "ute" som ska synas
        if ((m.isMesh || (o as THREE.Points).isPoints) && !(m.material as THREE.ShaderMaterial)?.uniforms?.sunPosition) {
          hidden.push(o);
          return;
        }
        o.children.forEach(walk);
      };
      walk(scene);
      hidden.forEach((o) => (o.visible = false));
      const rt = new THREE.WebGLCubeRenderTarget(512, { type: THREE.HalfFloatType });
      const cam = new THREE.CubeCamera(0.5, 450, rt);
      cam.position.set(center[0], 2.2, center[1]);
      const pmrem = new THREE.PMREMGenerator(gl);
      try {
        cam.update(gl, scene);
        const next = pmrem.fromCubemap(rt.texture);
        material.envMap = next.texture;
        material.envMapIntensity = 0.5 + 0.5 * sky;
        // Med omgivningen att spegla kan glaset vara klarare och blankare
        material.metalness = 0.5;
        material.color.set('#cfe0ea');
        material.needsUpdate = true;
        env?.dispose();
        env = next;
      } finally {
        hidden.forEach((o) => (o.visible = true));
        rt.dispose();
        pmrem.dispose();
      }
      invalidate();
    };
    // En gång till när texturerna har hunnit laddas
    const t1 = setTimeout(shoot, 700);
    const t2 = setTimeout(shoot, 4000);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
      material.envMap = null;
      material.metalness = base.metalness;
      material.color.copy(base.color);
      material.needsUpdate = true;
      env?.dispose();
    };
  }, [gl, scene, invalidate, material, center[0], center[1], sky, ...deps]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}
