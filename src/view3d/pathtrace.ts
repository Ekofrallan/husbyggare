// Fotoläge med verkligt ljus (path tracing): ljusstrålar följs från kameran ut i scenen och studsar mot
// väggar, golv och mark tills de når himlen eller solen. Då blir rum ljusa av solljus genom fönstren, glas och
// blanka ytor speglar omgivningen och skuggor och hörn blir naturligt mjuka. Bilden blir skarpare ju fler
// varv som räknas. Använder three-gpu-pathtracer (MIT) som kräver WebGPU; biblioteket laddas först när en
// bild ska räknas fram.
import * as THREE from 'three';

export interface TraceJob {
  width: number;
  height: number;
  /** Antal varv per bildpunkt */
  samples: number;
  /** Himlens styrka (1 = som i himmelsbilden) */
  skyIntensity: number;
  /** Ljushet i den färdiga bilden */
  exposure: number;
  /** Hur mörkt det är ute (0 = dag, 1 = natt). På natten används en natthimmel och lamporna lyser. */
  night?: number;
  onProgress: (f: number) => void;
  cancelled: () => boolean;
}

/** Finns WebGPU i webbläsaren? */
export async function hasWebGPU(): Promise<boolean> {
  const gpu = (navigator as unknown as { gpu?: { requestAdapter: () => Promise<unknown> } }).gpu;
  if (!gpu) return false;
  try {
    return !!(await gpu.requestAdapter());
  } catch {
    return false;
  }
}

const frame = () => new Promise((r) => requestAnimationFrame(r));

/**
 * Himmelsbilden utan solen: solen finns redan som ett eget ljus (på rätt plats för vald tid), så den
 * ljusaste fläcken i bilden dämpas till samma nivå som de ljusaste molnen. Annars räknas solen två gånger.
 */
let nightTex: THREE.DataTexture | null = null;
/** Natthimmel (linjärt ljus): mörkblå uppe, ljusare vid horisonten, nästan svart mark */
function nightSky(): THREE.DataTexture {
  if (nightTex) return nightTex;
  const W = 128, H = 64;
  const data = new Float32Array(W * H * 4);
  const top = [0.004, 0.007, 0.018], hor = [0.016, 0.022, 0.04], ground = [0.002, 0.0025, 0.003];
  for (let y = 0; y < H; y++) {
    // Rad 0 = rakt ner (bildens v = 0 är nederkanten)
    const el = ((y + 0.5) / H - 0.5) * Math.PI;
    const c = el > 0 ? top.map((t, i) => hor[i] + (t - hor[i]) * Math.pow(Math.sin(el), 0.5)) : ground;
    for (let x = 0; x < W; x++) data.set([c[0], c[1], c[2], 1], (y * W + x) * 4);
  }
  nightTex = new THREE.DataTexture(data, W, H, THREE.RGBAFormat, THREE.FloatType);
  nightTex.mapping = THREE.EquirectangularReflectionMapping;
  nightTex.flipY = false;
  nightTex.magFilter = THREE.LinearFilter;
  nightTex.minFilter = THREE.LinearFilter;
  nightTex.needsUpdate = true;
  return nightTex;
}

const noSunCache = new WeakMap<THREE.Texture, THREE.DataTexture>();
export function skyWithoutSun(tex: THREE.DataTexture): THREE.DataTexture {
  const hit = noSunCache.get(tex);
  if (hit) return hit;
  const img = tex.image as { data: Uint16Array | Float32Array; width: number; height: number };
  const half = img.data instanceof Uint16Array;
  const n = img.width * img.height;
  const out = new Float32Array(n * 4);
  const lum = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < 4; k++) out[i * 4 + k] = half ? THREE.DataUtils.fromHalfFloat(img.data[i * 4 + k]) : img.data[i * 4 + k];
    lum[i] = out[i * 4] * 0.2126 + out[i * 4 + 1] * 0.7152 + out[i * 4 + 2] * 0.0722;
  }
  // Gränsen: lite över de ljusaste molnen (solskivan är bara en liten bråkdel av bilden)
  const sorted = lum.slice().sort();
  const cap = sorted[Math.floor(n * 0.999)] * 1.5;
  for (let i = 0; i < n; i++)
    if (lum[i] > cap) {
      const k = cap / lum[i];
      out[i * 4] *= k;
      out[i * 4 + 1] *= k;
      out[i * 4 + 2] *= k;
    }
  const t = new THREE.DataTexture(out, img.width, img.height, THREE.RGBAFormat, THREE.FloatType);
  t.mapping = THREE.EquirectangularReflectionMapping;
  t.colorSpace = tex.colorSpace;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  noSunCache.set(tex, t);
  return t;
}

/**
 * Gör i ordning scenen för fotoläget och räknar fram bilden. Himlen blir ljuskälla (utan solen, som är
 * ett eget ljus), himmelsljus och andra "fusk-ljus" släcks, och material som bara är till för den vanliga
 * 3D-bilden byts mot vanliga material. Allt återställs efteråt.
 */
export async function traceScene(scene: THREE.Scene, camera: THREE.PerspectiveCamera, job: TraceJob): Promise<string | null> {
  const bg = scene.background as THREE.DataTexture | null;
  const photoSky = !!bg && !!(bg as THREE.Texture).isTexture && bg.mapping === THREE.EquirectangularReflectionMapping;
  const night = job.night ?? 0;
  if (!photoSky && night < 0.5) throw new Error('himlen saknas');
  const restore: (() => void)[] = [];
  const env = scene.environment, envRot = scene.environmentRotation.clone(), envI = scene.environmentIntensity, bgI = scene.backgroundIntensity;
  const bgOld = scene.background, bgRot = scene.backgroundRotation.clone(), fog = scene.fog;
  restore.push(() => {
    scene.environment = env;
    scene.environmentRotation.copy(envRot);
    scene.environmentIntensity = envI;
    scene.background = bgOld;
    scene.backgroundRotation.copy(bgRot);
    scene.backgroundIntensity = bgI;
    scene.fog = fog;
  });
  if (photoSky) {
    scene.environment = skyWithoutSun(bg!);
    scene.environmentRotation.copy(scene.backgroundRotation);
    scene.environmentIntensity = job.skyIntensity;
    scene.backgroundIntensity = job.skyIntensity;
  } else {
    // Natt: mörkblå himmel som ljusnar mot horisonten; månen är det svaga riktade ljuset
    const sky = nightSky();
    scene.environment = sky;
    scene.background = sky;
    scene.environmentRotation.set(0, 0, 0);
    scene.backgroundRotation.set(0, 0, 0);
    scene.environmentIntensity = 1;
    scene.backgroundIntensity = 1;
    scene.fog = null;
  }
  scene.traverse((o) => {
    const l = o as THREE.Light;
    // Lampor (punktljus) lyser på natten; halvklotsljus och andra hjälpljus släcks
    if (l.isLight && !(l as THREE.DirectionalLight).isDirectionalLight && !(night > 0 && (l as THREE.PointLight).isPointLight) && o.visible) {
      o.visible = false;
      restore.push(() => (o.visible = true));
    }
    // Saker som bara behövs i den vanliga 3D-bilden (golvets spegelyta)
    if (o.userData.ptHide && o.visible) {
      o.visible = false;
      restore.push(() => (o.visible = true));
    }
    const pm = o.userData.ptMaterial as THREE.Material | undefined;
    const m = o as THREE.Mesh;
    if (pm && m.isMesh) {
      const old = m.material;
      m.material = pm;
      restore.push(() => (m.material = old));
    }
  });
  // Bilden i fotoformat: synfältet höjs om 3D-fönstret är bredare, så att samma saker kommer med
  const prevAspect = camera.aspect, prevFov = camera.fov;
  const aspect = job.width / job.height;
  if (prevAspect > aspect) camera.fov = (2 * Math.atan(Math.tan((prevFov * Math.PI) / 360) * (prevAspect / aspect)) * 180) / Math.PI;
  camera.aspect = aspect;
  camera.updateProjectionMatrix();
  restore.push(() => {
    camera.aspect = prevAspect;
    camera.fov = prevFov;
    camera.updateProjectionMatrix();
  });
  try {
    return await pathTrace(scene, camera, job);
  } finally {
    restore.reverse().forEach((f) => f());
  }
}

/**
 * Räknar fram bilden från kameran. Scenen används som den är; det som inte ska synas (hjälplinjer,
 * markeringar) ska vara dolt innan. Ger en jpeg som data-URL, eller null om den avbröts.
 */
export async function pathTrace(scene: THREE.Scene, camera: THREE.Camera, job: TraceJob): Promise<string | null> {
  const [{ WebGPURenderer }, { WebGPUPathTracer, OIDNDenoiser }, { initUNetFromURL }] = await Promise.all([
    import('three/webgpu'),
    import('three-gpu-pathtracer/webgpu'),
    import('oidn-webgpu'),
  ]);
  const canvas = document.createElement('canvas');
  canvas.width = job.width;
  canvas.height = job.height;
  const renderer = new WebGPURenderer({ canvas, antialias: false });
  await renderer.init();
  renderer.setPixelRatio(1);
  renderer.setSize(job.width, job.height, false);
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = job.exposure;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  const pt = new WebGPUPathTracer(renderer);
  // Brusfilter (Open Image Denoise, Intel): tar bort kornen när bilden är färdigräknad. Använder också
  // ytornas färg och riktning, så att kanter och mönster blir kvar.
  const denoiser = new OIDNDenoiser({ initUNetFromURL, auxWeightsUrl: import.meta.env.BASE_URL + 'oidn/rt_hdr_alb_nrm_small.tza' });
  let denoiseFailed = false;
  denoiser.addEventListener('error', (e: { error?: unknown }) => {
    denoiseFailed = true;
    console.warn('Brusfiltret gick inte', e.error);
  });
  pt.setDenoiser(denoiser);
  try {
    pt.synchronizeRenderSize = false;
    pt.setSize(job.width, job.height);
    pt.renderScale = 1;
    pt.dynamicLowRes = false;
    pt.renderDelay = 0;
    pt.fadeDuration = 0;
    pt.minSamples = 1;
    pt.maxBounces = 6;
    let total = job.samples;
    pt.maxSamples = total;
    pt.filterGlossyFactor = 0.5;
    pt.multipleImportanceSampling = true;
    // Dämpar enstaka mycket ljusa prickar (ljus som letat sig in genom ett fönster och studsat)
    pt.clampIndirect = 4;

    // Exponering som i en kamera: ett rum inomhus är mycket mörkare än en solig trädgård, så bilden
    // ljusas upp tills mellantonerna hamnar rätt. Mäts på en liten kopia av bilden.
    const small = document.createElement('canvas');
    small.width = 96;
    small.height = Math.max(1, Math.round((96 * job.height) / job.width));
    const sctx = small.getContext('2d', { willReadFrequently: true })!;
    const lin = (v: number) => {
      const c = v / 255;
      return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
    };
    const measure = () => {
      pt.renderTo(null);
      sctx.drawImage(canvas, 0, 0, small.width, small.height);
      const d = sctx.getImageData(0, 0, small.width, small.height).data;
      let sum = 0, cnt = 0;
      for (let i = 0; i < d.length; i += 4) {
        const l = 0.2126 * lin(d[i]) + 0.7152 * lin(d[i + 1]) + 0.0722 * lin(d[i + 2]);
        sum += Math.log(Math.max(l, 0.001));
        cnt++;
      }
      return Math.exp(sum / cnt);
    };
    // Målet för medelljuset: en kvällsbild ska få vara mörkare än en dagsbild
    const target = 0.16 - 0.13 * Math.min(1, job.night ?? 0);
    const expose = () => {
      for (let k = 0; k < 4; k++) {
        const mid = measure();
        // Målet: medelljuset (geometriskt) ungefär som en solig utomhusbild
        const f = Math.min(12, Math.max(0.8, target / mid));
        if (Math.abs(f - 1) < 0.08) break;
        renderer.toneMappingExposure = Math.min(job.exposure * 80, Math.max(job.exposure * 0.8, renderer.toneMappingExposure * f));
      }
    };

    await pt.setScene(scene, camera);
    if (job.cancelled()) return null;
    let n = 0;
    let checked = false;
    for (;;) {
      if (job.cancelled()) return null;
      pt.renderSample();
      n++;
      if (n % 8 === 0) {
        const c = await pt.getSampleCountsAsync();
        // Efter några varv: är bilden mörk (inomhus) behövs fler varv för att kornen ska försvinna
        if (!checked && c.avg >= 12) {
          checked = true;
          expose();
          const boost = renderer.toneMappingExposure / job.exposure;
          if (boost > 2.5) {
            total = Math.round(job.samples * Math.min(2, 1 + boost / 20));
            pt.maxSamples = total;
          }
        }
        job.onProgress(Math.min(1, c.avg / total));
        if (c.avg >= total) break;
      } else await frame();
    }
    // Vänta på brusfiltret (det arbetar en bit i taget)
    const t0 = performance.now();
    while (!denoiser.complete && !denoiseFailed && performance.now() - t0 < 120000) {
      if (job.cancelled()) return null;
      pt.renderSample();
      await frame();
    }
    expose();
    console.info('Fotoläge: brusfilter', denoiser.complete ? 'klart' : 'gick inte', Math.round(performance.now() - t0), 'ms;', total, 'varv, exponering', renderer.toneMappingExposure.toFixed(2));
    // Bilden ritas en sista gång och läses ut innan webbläsaren hinner tömma duken
    pt.renderTo(null);
    const url = canvas.toDataURL('image/jpeg', 0.92);
    job.onProgress(1);
    return url;
  } finally {
    (denoiser as unknown as { dispose?: () => void }).dispose?.();
    pt.dispose?.();
    renderer.dispose();
  }
}
