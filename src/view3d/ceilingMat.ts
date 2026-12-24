// Vitt innertak. En yta som vetter nedåt får i 3D-bilden bara ljus från himmelsbildens undre halva och
// markens färg, alltså gräsgrönt och mörkt. Inne i ett hus kommer det ljuset i stället från golvet och
// väggarna. Därför behålls ljusets styrka men färgen byts mot varmvitt, och det görs lite starkare.
import * as THREE from 'three';

const BOUNCE = 2.6;

export function ceilingMaterial(side: THREE.Side) {
  const m = new THREE.MeshStandardMaterial({ color: '#f6f5f1', roughness: 0.95, side });
  m.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <lights_fragment_end>',
      `#if defined( RE_IndirectDiffuse )
        float bounce = dot( irradiance + iblIrradiance, vec3( 0.2126, 0.7152, 0.0722 ) );
        irradiance = bounce * ${BOUNCE.toFixed(2)} * vec3( 1.02, 1.0, 0.965 );
        iblIrradiance = vec3( 0.0 );
      #endif
      #include <lights_fragment_end>`,
    );
  };
  return m;
}
