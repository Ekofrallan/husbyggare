// Fotorealistisk bild: samma scen och kamera som 3D-vyn, men bilden räknas fram många gånger och slås ihop.
// Varje varv flyttas solen en aning inom solskivan (mjuka skuggkanter) och ett extra "himmelsljus" med skuggor
// lyser från en ny punkt på himlen. Medelvärdet av alla varv ger mjukt ljus från hela himlen: mörkare i hörn,
// under takfoten och mellan buskar – nästan som i en riktig ljusberäkning. Kameran skakas en bråkdels pixel
// varje varv, så kanterna blir helt mjuka. Allt räknas i webbläsaren.
import { useThree } from '@react-three/fiber';
import { useEffect, useRef, useState } from 'react';
import { useStore } from '../store';
import * as THREE from 'three';
import { hasWebGPU, traceScene, type TraceJob } from './pathtrace';

export interface PhotoJob {
  /** Antal varv (fler = mjukare, tar längre tid) */
  samples: number;
  /** Bildens bredd i pixlar (höjden följer 3D-vyns proportioner) */
  width: number;
  onProgress: (f: number) => void;
  cancelled: () => boolean;
}

/** Fylls i av <PhotoRenderer> inne i 3D-vyn; anropas från knappen */
export const photoApi: {
  run?: (job: PhotoJob) => Promise<string | null>;
  /** Verkligt ljus (path tracing) */
  trace?: (job: Omit<TraceJob, 'skyIntensity' | 'exposure'>) => Promise<string | null>;
  /** Finns en fotograferad himmel just nu (behövs för verkligt ljus) */
  hasSky?: () => boolean;
} = {};

const QUAD_VS = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';

/** Löpande medelvärde: ny bild blandas in med vikten a = 1/(n+1) */
const BLEND_FS = 'uniform sampler2D t; uniform float a; varying vec2 vUv; void main(){ gl_FragColor = vec4(texture2D(t, vUv).rgb, a); }';

/** Linjärt ljus → färdig bild: exponering, Khronos neutrala tonkurva och sRGB */
const FINAL_FS = `
uniform sampler2D t; uniform float exposure; varying vec2 vUv;
vec3 neutral(vec3 c){
  const float startC = 0.8 - 0.04; const float desat = 0.15;
  float x = min(c.r, min(c.g, c.b)); float off = x < 0.08 ? x - 6.25 * x * x : 0.04; c -= off;
  float peak = max(c.r, max(c.g, c.b)); if (peak < startC) return c;
  float d = 1. - startC; float np = 1. - d * d / (peak + d - startC); c *= np / peak;
  float g = 1. - 1. / (desat * (peak - np) + 1.); return mix(c, vec3(np), g);
}
vec3 srgb(vec3 c){ return mix(c * 12.92, 1.055 * pow(c, vec3(1.0/2.4)) - 0.055, step(0.0031308, c)); }
void main(){ vec3 c = texture2D(t, vUv).rgb * exposure; gl_FragColor = vec4(srgb(clamp(neutral(c), 0.0, 1.0)), 1.0); }`;

/** Halton-följd: jämnt utspridda "slumptal" så att bilden blir slät med färre varv */
function halton(i: number, b: number) {
  let f = 1;
  let r = 0;
  while (i > 0) {
    f /= b;
    r += f * (i % b);
    i = Math.floor(i / b);
  }
  return r;
}

export function PhotoRenderer({
  sun,
  hemi,
  center,
  size,
  night = 0,
}: {
  sun: React.RefObject<THREE.DirectionalLight | null>;
  hemi: React.RefObject<THREE.HemisphereLight | null>;
  center: [number, number];
  size: number;
  night?: number;
}) {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);
  const get = useThree((s) => s.get);

  useEffect(() => {
    photoApi.run = async (job) => {
      const sunL = sun.current;
      const hemiL = hemi.current;
      const cam = camera as THREE.PerspectiveCamera;
      if (!sunL || !hemiL || !cam.isPerspectiveCamera) return null;
      const state = get();
      const prevLoop = state.frameloop;
      state.setFrameloop('never');

      // Bilden blir i fotoformat 3:2; synfältet höjs om 3D-fönstret är bredare så att samma saker kommer med
      const prevAspect = cam.aspect;
      const prevFov = cam.fov;
      const ASPECT = 1.5;
      if (prevAspect > ASPECT) cam.fov = (2 * Math.atan(Math.tan((prevFov * Math.PI) / 360) * (prevAspect / ASPECT)) * 180) / Math.PI;
      cam.aspect = ASPECT;
      cam.updateProjectionMatrix();
      const W = Math.round(job.width);
      const H = Math.round(W / ASPECT);
      const rtS = new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, samples: 4 });
      const rtA = new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, depthBuffer: false });
      const rtO = new THREE.WebGLRenderTarget(W, H, { depthBuffer: false });
      const quadScene = new THREE.Scene();
      const ortho = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
      const blend = new THREE.ShaderMaterial({
        uniforms: { t: { value: rtS.texture }, a: { value: 1 } },
        vertexShader: QUAD_VS,
        fragmentShader: BLEND_FS,
        transparent: true,
        depthTest: false,
        depthWrite: false,
      });
      const final = new THREE.ShaderMaterial({
        uniforms: { t: { value: rtA.texture }, exposure: { value: 1.05 } },
        vertexShader: QUAD_VS,
        fragmentShader: FINAL_FS,
        depthTest: false,
        depthWrite: false,
      });
      const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), blend);
      quadScene.add(quad);

      // Himmelsljuset: ett riktat ljus med skuggor som byter plats på himlen varje varv
      const sky = new THREE.DirectionalLight('#d9e6ff', 1.25);
      sky.castShadow = true;
      sky.shadow.mapSize.set(2048, 2048);
      const S = size * 1.4;
      Object.assign(sky.shadow.camera, { left: -S, right: S, top: S, bottom: -S, near: 1, far: 300 });
      sky.shadow.bias = -0.0005;
      sky.shadow.normalBias = 0.03;
      const target = new THREE.Object3D();
      target.position.set(center[0], 0, center[1]);
      sky.target = target;
      scene.add(sky, target);

      // Spara och ändra ljuset under tiden
      const saved = {
        sunPos: sunL.position.clone(),
        sunI: sunL.intensity,
        sunC: sunL.color.clone(),
        hemiI: hemiL.intensity,
        env: scene.environmentIntensity,
        autoClear: gl.autoClear,
      };
      const base = saved.sunPos.clone().sub(sunL.target.position);
      const dist = base.length();
      const dir0 = base.clone().normalize();
      // Två vinkelräta riktningar runt solens riktning (för att flytta den inom solskivan)
      const u = new THREE.Vector3(0, 1, 0).cross(dir0).normalize();
      const v = dir0.clone().cross(u).normalize();
      // Skalat efter vald tid på dygnet (vyns vanliga ljus är 2 för solen och 0,3 för himlen mitt på dagen)
      const dayK = Math.min(1, saved.env / 0.3);
      sunL.intensity = 2.3 * Math.min(1.2, saved.sunI / 2);
      sunL.color.lerp(new THREE.Color('#fff3e2'), 0.5);
      hemiL.intensity = 0.12 * dayK;
      scene.environmentIntensity = 0.12 * dayK;
      sky.intensity = 1.25 * dayK;

      let ok = true;
      try {
        for (let i = 0; i < job.samples; i++) {
          if (job.cancelled()) {
            ok = false;
            break;
          }
          // Solen: punkt inom en skiva på ca 1,5°
          const r = Math.sqrt(halton(i + 1, 5)) * 0.026;
          const a = 2 * Math.PI * halton(i + 1, 7);
          const d = dir0.clone().addScaledVector(u, Math.cos(a) * r).addScaledVector(v, Math.sin(a) * r).normalize();
          sunL.position.copy(sunL.target.position).addScaledVector(d, dist);
          sunL.target.updateMatrixWorld();
          // Himlen: cosinusviktad punkt på halvklotet (mer ljus uppifrån än från horisonten)
          const h1 = halton(i + 1, 2);
          const h2 = halton(i + 1, 3);
          const rr = Math.sqrt(h1);
          const sd = new THREE.Vector3(rr * Math.cos(2 * Math.PI * h2), Math.sqrt(Math.max(0, 1 - h1)), rr * Math.sin(2 * Math.PI * h2));
          sky.position.set(center[0] + sd.x * 80, sd.y * 80, center[1] + sd.z * 80);
          target.updateMatrixWorld();
          // Kameran: skakas en bråkdels pixel (mjuka kanter)
          cam.setViewOffset(W, H, halton(i + 1, 11) - 0.5, halton(i + 1, 13) - 0.5, W, H);

          gl.autoClear = true;
          gl.setRenderTarget(rtS);
          gl.render(scene, cam);
          blend.uniforms.a.value = 1 / (i + 1);
          quad.material = blend;
          gl.autoClear = false;
          gl.setRenderTarget(rtA);
          gl.render(quadScene, ortho);

          if (i % 3 === 2) {
            job.onProgress((i + 1) / job.samples);
            await new Promise((res) => requestAnimationFrame(res));
          }
        }
        if (!ok) return null;
        quad.material = final;
        gl.autoClear = true;
        gl.setRenderTarget(rtO);
        gl.render(quadScene, ortho);
        const px = new Uint8Array(W * H * 4);
        gl.readRenderTargetPixels(rtO, 0, 0, W, H, px);
        const cv = document.createElement('canvas');
        cv.width = W;
        cv.height = H;
        const ctx = cv.getContext('2d')!;
        const img = ctx.createImageData(W, H);
        // Bildminnet börjar nerifrån – vänd raderna
        for (let y = 0; y < H; y++) img.data.set(px.subarray((H - 1 - y) * W * 4, (H - y) * W * 4), y * W * 4);
        ctx.putImageData(img, 0, 0);
        job.onProgress(1);
        return cv.toDataURL('image/jpeg', 0.92);
      } finally {
        cam.clearViewOffset();
        cam.aspect = prevAspect;
        cam.fov = prevFov;
        cam.updateProjectionMatrix();
        sunL.position.copy(saved.sunPos);
        sunL.intensity = saved.sunI;
        sunL.color.copy(saved.sunC);
        hemiL.intensity = saved.hemiI;
        scene.environmentIntensity = saved.env;
        gl.autoClear = saved.autoClear;
        gl.setRenderTarget(null);
        scene.remove(sky, target);
        sky.dispose();
        sky.shadow.map?.dispose();
        [rtS, rtA, rtO].forEach((t) => t.dispose());
        blend.dispose();
        final.dispose();
        quad.geometry.dispose();
        state.setFrameloop(prevLoop);
        state.invalidate();
      }
    };
    photoApi.hasSky = () => {
      const bg = scene.background as THREE.Texture | null;
      // På natten används en egen natthimmel
      return night >= 0.5 || (!!bg && !!bg.isTexture && bg.mapping === THREE.EquirectangularReflectionMapping);
    };
    photoApi.trace = async (job) => {
      const cam = camera as THREE.PerspectiveCamera;
      if (!cam.isPerspectiveCamera) return null;
      const state = get();
      const prevLoop = state.frameloop;
      state.setFrameloop('never');
      try {
        // Himlen lika ljus som i 3D-vyn; mulet väder har ingen sol och behöver mer himmel
        const sunL = sun.current;
        const overcast = !!sunL && sunL.intensity < 0.6 && scene.environmentIntensity > 0.4;
        return await traceScene(scene, cam, { ...job, skyIntensity: overcast ? 1.1 : 0.55, exposure: 1.35, night });
      } finally {
        state.setFrameloop(prevLoop);
        state.invalidate();
      }
    };
    return () => {
      photoApi.run = undefined;
      photoApi.trace = undefined;
      photoApi.hasSky = undefined;
    };
  }, [gl, scene, camera, get, sun, hemi, center, size, night]);
  return null;
}

/** Fönstret som visar hur långt beräkningen kommit och sedan den färdiga bilden */
export function PhotoDialog({ onClose, prepare }: { onClose: () => void; prepare: () => Promise<void> }) {
  const [quality, setQuality] = useState<'bra' | 'basta'>('bra');
  // Verkligt ljus kräver WebGPU i webbläsaren
  const [gpu, setGpu] = useState<boolean | null>(null);
  const [mode, setMode] = useState<'verkligt' | 'snabbt'>('verkligt');
  const [info, setInfo] = useState<string | null>(null);
  useEffect(() => {
    hasWebGPU().then(setGpu);
  }, []);
  const real = mode === 'verkligt' && gpu === true;
  const [progress, setProgress] = useState<number | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const cancel = useRef(false);
  const houseName = useStore((s) => s.house.name);

  const start = async () => {
    setErr(null);
    setInfo(null);
    setUrl(null);
    cancel.current = false;
    setProgress(0);
    await prepare();
    const t0 = performance.now();
    if (real && photoApi.trace && photoApi.hasSky?.()) {
      try {
        const res = await photoApi.trace({
          samples: quality === 'basta' ? 320 : 128,
          width: quality === 'basta' ? 2400 : 1500,
          height: quality === 'basta' ? 1600 : 1000,
          onProgress: setProgress,
          cancelled: () => cancel.current,
        });
        if (res) setUrl(res);
        console.info('Fotobild (verkligt ljus) klar på', Math.round((performance.now() - t0) / 100) / 10, 's');
        setProgress(null);
        return;
      } catch (e) {
        console.warn('Verkligt ljus gick inte', e);
        setInfo('Verkligt ljus gick inte att räkna fram här, så bilden räknades fram på det snabba sättet i stället.');
      }
    } else if (real) setInfo('Himlen var inte laddad än, så bilden räknades fram på det snabba sättet.');
    const run = photoApi.run;
    if (!run) {
      setErr('3D-vyn är inte redo – försök igen.');
      setProgress(null);
      return;
    }
    try {
      const res = await run({
        samples: quality === 'basta' ? 400 : 160,
        width: quality === 'basta' ? 2560 : 1600,
        onProgress: setProgress,
        cancelled: () => cancel.current,
      });
      if (res) setUrl(res);
      console.info('Fotobild klar på', Math.round((performance.now() - t0) / 100) / 10, 's');
    } catch (e) {
      setErr('Bilden gick inte att räkna fram: ' + (e instanceof Error ? e.message : String(e)));
    }
    setProgress(null);
  };

  const close = () => {
    cancel.current = true;
    onClose();
  };
  const busy = progress !== null;
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && !busy && close()}>
      <div className="modal photo">
        <header>
          <h2>Fotorealistisk bild</h2>
          <button onClick={close}>{busy ? 'Avbryt' : 'Stäng'}</button>
        </header>
        {url ? (
          <img className="photo-result" src={url} alt="Fotorealistisk bild av huset" />
        ) : (
          <p className="note">
            Bilden tas från kameran precis som 3D-vyn står nu – vrid och zooma först, och välj gärna <b>Hela väggar</b> och
            översta våningen.{' '}
            {real
              ? 'Med verkligt ljus följs ljusstrålarna som i verkligheten: ljuset studsar mot väggar och mark, solljus genom fönstren lyser upp rummen och glas och blanka ytor speglar omgivningen.'
              : 'Ljuset räknas fram från solen och hela himlen, så skuggorna blir mjuka och hörnen naturligt mörkare.'}
          </p>
        )}
        {busy && (
          <div className="photo-progress">
            <div style={{ width: `${Math.round(progress * 100)}%` }} />
            <span>
              Räknar fram bilden … {Math.round(progress * 100)} %{real && progress < 0.02 ? ' (förbereder scenen)' : ''}
            </span>
          </div>
        )}
        {err && <p className="note warn">{err}</p>}
        {info && <p className="note">{info}</p>}
        <div className="photo-actions">
          {!busy && (
            <>
              <label className="field">
                <span>Ljus</span>
                <select value={real ? 'verkligt' : 'snabbt'} disabled={gpu !== true} onChange={(e) => setMode(e.target.value as 'verkligt' | 'snabbt')}>
                  <option value="verkligt">Verkligt ljus (ljuset studsar)</option>
                  <option value="snabbt">Snabbt (mjuka skuggor)</option>
                </select>
                {gpu === false && <small>Verkligt ljus kräver WebGPU, som den här webbläsaren saknar.</small>}
              </label>
              <label className="field">
                <span>Kvalitet</span>
                <select value={quality} onChange={(e) => setQuality(e.target.value as 'bra' | 'basta')}>
                  {real ? (
                    <>
                      <option value="bra">Bra (1500 px, ungefär en halv minut)</option>
                      <option value="basta">Bästa (2400 px, några minuter)</option>
                    </>
                  ) : (
                    <>
                      <option value="bra">Bra (1600 px, några sekunder)</option>
                      <option value="basta">Bästa (2560 px, tar längre tid)</option>
                    </>
                  )}
                </select>
              </label>
              <button className="primary" onClick={start}>
                {url ? 'Räkna om' : '📷 Räkna fram bilden'}
              </button>
              {url && (
                <a className="button" href={url} download={`${houseName || 'hus'}.jpg`}>
                  Spara bilden
                </a>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
