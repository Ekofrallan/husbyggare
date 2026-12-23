// Rundturen som film: kameran går av sig själv genom rummen man valt. Den kan spelas upp direkt i 3D-vyn
// eller sparas som en videofil. Filen räknas fram bild för bild, så den blir jämn även på en långsam dator.
import { addAfterEffect, useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { writeMp4, type Mp4Frame } from '../io/mp4';
import type { House } from '../model/types';
import { MM } from './build';
import { videoType } from './SunFilm';
import { buildTour, FPS, tourRooms, type Tour, type TourFrame } from './tour';

export interface TourFormat {
  w: number;
  h: number;
  bitrate: number;
}

export interface TourRun {
  tour: Tour;
  names: boolean;
  /** Satt = filmen sparas i det här formatet, annars visas den bara */
  record: TourFormat | null;
  /** Kan inte räknas bild för bild: filmen spelas in medan den visas */
  live: boolean;
}

/** Rundturens läge just nu, delas mellan kameran, inspelningen och raden längst ner */
export const tourLive = { t: 0, playing: false };

function sample(f: TourFrame[], t: number): TourFrame {
  const x = Math.max(0, Math.min(f.length - 1, t * FPS));
  const i = Math.min(f.length - 2, Math.floor(x));
  const k = x - i;
  const a = f[i], b = f[i + 1];
  const m = (p: number, q: number) => p + (q - p) * k;
  // Vinkeln åt det kortaste hållet (runt huset kan den slå om ett helt varv)
  const dy = b.yaw - a.yaw - 2 * Math.PI * Math.round((b.yaw - a.yaw) / (2 * Math.PI));
  return { x: m(a.x, b.x), y: m(a.y, b.y), z: m(a.z, b.z), yaw: a.yaw + dy * k, pitch: m(a.pitch, b.pitch), fov: m(a.fov, b.fov), fade: m(a.fade, b.fade), label: a.label };
}

/** Kan webbläsaren göra en MP4 bild för bild? Kräver localhost eller https. */
export async function canEncode(f: TourFormat): Promise<boolean> {
  if (typeof VideoEncoder === 'undefined') return false;
  return VideoEncoder.isConfigSupported(config(f)).then((r) => !!r.supported, () => false);
}
const config = (f: TourFormat): VideoEncoderConfig => ({
  codec: 'avc1.640028',
  width: f.w,
  height: f.h,
  bitrate: f.bitrate,
  framerate: FPS,
  latencyMode: 'realtime',
  avc: { format: 'avc' },
});

const pause = () =>
  new Promise<void>((r) => {
    // Går även när fönstret ligger i bakgrunden (då stannar requestAnimationFrame)
    const c = new MessageChannel();
    c.port1.onmessage = () => (c.port1.close(), r());
    c.port2.postMessage(0);
  });
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Lägger rumsnamnet och toningen på bilden */
function paint(ctx: CanvasRenderingContext2D, src: HTMLCanvasElement, f: TourFrame, label: { text: string; a: number }) {
  const { width: w, height: h } = ctx.canvas;
  ctx.drawImage(src, 0, 0, w, h);
  if (label.a > 0.01) {
    const s = Math.min(w, h) / 20;
    ctx.globalAlpha = label.a;
    ctx.shadowColor = 'rgba(0,0,0,0.65)';
    ctx.shadowBlur = s / 3;
    ctx.fillStyle = '#fff';
    ctx.font = `600 ${s}px "Segoe UI", sans-serif`;
    ctx.fillText(label.text, s, h - s);
    ctx.shadowBlur = 0;
    ctx.globalAlpha = 1;
  }
  if (f.fade < 1) {
    ctx.fillStyle = `rgba(0,0,0,${1 - f.fade})`;
    ctx.fillRect(0, 0, w, h);
  }
}

/** Namnet tonas in och ut */
function labels(tour: Tour, on: boolean): (t: number) => { text: string; a: number } {
  const F = tour.frames;
  const n = Math.round(FPS * 0.4);
  const a = new Float32Array(F.length);
  for (let i = 0; i < F.length; i++) {
    if (!F[i].label) continue;
    let k = 0;
    while (k < n && F[i - k]?.label === F[i].label && F[i + k]?.label === F[i].label) k++;
    a[i] = k / n;
  }
  return (t) => {
    const i = Math.max(0, Math.min(F.length - 1, Math.round(t * FPS)));
    return { text: F[i].label, a: on ? a[i] : 0 };
  };
}

/** Ligger inne i 3D-vyn: flyttar kameran och sparar filmen */
export function TourCamera({ run, onEnd, onProgress, onFile }: { run: TourRun; onEnd: () => void; onProgress: (f: number, left: number) => void; onFile: (b: Blob | null, error?: string) => void }) {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera;
  const gl = useThree((s) => s.gl);
  const get = useThree((s) => s.get);
  const F = run.tour.frames;
  const cb = useRef({ onEnd, onProgress, onFile });
  cb.current = { onEnd, onProgress, onFile };

  useEffect(() => {
    const { fov, near } = camera;
    camera.near = 0.05;
    return () => {
      camera.fov = fov;
      camera.near = near;
      camera.updateProjectionMatrix();
    };
  }, [camera]);

  // Först av allt i varje bildruta, så att ljus och speglingar räknas från rätt plats
  useFrame((_, dt) => {
    if (tourLive.playing) {
      tourLive.t += Math.min(dt, 0.1);
      if (tourLive.t >= F.length / FPS) {
        tourLive.t = F.length / FPS;
        tourLive.playing = false;
        cb.current.onEnd();
      }
    }
    const f = sample(F, tourLive.t);
    camera.position.set(f.x * MM, f.z * MM, f.y * MM);
    const cp = Math.cos(f.pitch);
    camera.lookAt(camera.position.x + Math.cos(f.yaw) * cp, camera.position.y + Math.sin(f.pitch), camera.position.z + Math.sin(f.yaw) * cp);
    if (Math.abs(camera.fov - f.fov) > 1e-3) {
      camera.fov = f.fov;
      camera.updateProjectionMatrix();
    }
  }, -1);

  useEffect(() => {
    const fmt = run.record;
    if (!fmt) return;
    let stop = false;
    let cleanup = () => {};
    const name = labels(run.tour, run.names);
    const out = document.createElement('canvas');
    out.width = fmt.w;
    out.height = fmt.h;
    const ctx = out.getContext('2d', { alpha: false })!;
    const draw = () => paint(ctx, gl.domElement, sample(F, tourLive.t), name(tourLive.t));

    const go = async () => {
      // Vänta tills bilden har fått filmens storlek
      for (const end = performance.now() + 60_000; performance.now() < end && !stop && (gl.domElement.width !== fmt.w || gl.domElement.height !== fmt.h || (!run.live && get().frameloop !== 'never')); ) await wait(50);
      if (stop) return;
      if (gl.domElement.width !== fmt.w) throw new Error('datorn hann inte med. Prova Mellan i stället för Snygg, eller stäng andra tunga program');
      tourLive.t = 0;
      if (run.live) {
        // Reserv: spela in medan filmen visas
        const type = videoType();
        if (!type) throw new Error('webbläsaren kan inte spela in film');
        await wait(1500);
        if (stop) return;
        draw();
        const off = addAfterEffect(draw);
        const rec = new MediaRecorder(out.captureStream(FPS), { mimeType: type, videoBitsPerSecond: fmt.bitrate });
        const parts: Blob[] = [];
        rec.ondataavailable = (e) => e.data.size && parts.push(e.data);
        const timer = setInterval(() => cb.current.onProgress(tourLive.t / (F.length / FPS), F.length / FPS - tourLive.t), 500);
        cleanup = () => {
          off();
          clearInterval(timer);
          if (rec.state !== 'inactive') rec.stop();
          tourLive.playing = false;
        };
        const done = new Promise((r) => (rec.onstop = r));
        rec.start(1000);
        tourLive.playing = true;
        while (!stop && tourLive.t < F.length / FPS) await wait(100);
        cleanup();
        await done;
        if (!stop) cb.current.onFile(new Blob(parts, { type }));
        return;
      }

      const chunks: Mp4Frame[] = [];
      let avcC: Uint8Array | null = null;
      let failed: Error | null = null;
      const enc = new VideoEncoder({
        output: (c, meta) => {
          const d = meta?.decoderConfig?.description;
          if (d) avcC = ArrayBuffer.isView(d) ? new Uint8Array(d.buffer, d.byteOffset, d.byteLength).slice() : new Uint8Array(d as ArrayBuffer).slice();
          const data = new Uint8Array(c.byteLength);
          c.copyTo(data);
          chunks.push({ data, key: c.type === 'key', index: Math.round((c.timestamp * FPS) / 1e6) });
        },
        error: (e) => (failed = e),
      });
      cleanup = () => {
        gl.shadowMap.autoUpdate = true;
        if (enc.state !== 'closed') enc.close();
      };
      enc.configure(config(fmt));
      // Låt ljus, speglingar och bilder i materialen komma på plats innan filmen börjar
      let clock = 0;
      // Solen står still och inget rör sig utom kameran: skuggorna räknas bara om när ett ljus flyttas
      const shadow = gl.shadowMap;
      let lights: THREE.Light[] = [];
      let last = '';
      let n = 0;
      const step = () => {
        if (n++ % 15 === 0) {
          lights = [];
          get().scene.traverse((o) => (o as THREE.Light).isLight && o.castShadow && lights.push(o as THREE.Light));
        }
        const now = lights.map((l) => `${l.id}:${l.position.x.toFixed(2)},${l.position.y.toFixed(2)},${l.position.z.toFixed(2)},${l.visible && l.intensity > 0}`).join('|');
        shadow.autoUpdate = false;
        // De första sekunderna kan delar av huset fortfarande laddas
        if (now !== last || clock < 3) shadow.needsUpdate = true;
        last = now;
        get().advance((clock += 1 / FPS), true);
      };
      const until = performance.now() + 2500;
      while (!stop && performance.now() < until) {
        step();
        await wait(30);
      }
      const t0 = performance.now();
      let told = 0;
      for (let i = 0; i < F.length && !stop; i++) {
        if (failed) throw failed;
        tourLive.t = i / FPS;
        step();
        draw();
        const vf = new VideoFrame(out, { timestamp: Math.round((i * 1e6) / FPS), duration: Math.round(1e6 / FPS) });
        enc.encode(vf, { keyFrame: i % (FPS * 2) === 0 });
        vf.close();
        const now = performance.now();
        if (now - told > 400) {
          told = now;
          cb.current.onProgress(i / F.length, i > 20 ? ((now - t0) / i / 1000) * (F.length - i) : NaN);
        }
        await pause();
        while (enc.encodeQueueSize > 4 && !stop && !failed) await wait(4);
      }
      if (stop) return;
      await enc.flush();
      cleanup();
      if (failed) throw failed;
      if (!avcC) throw new Error('filmen saknar beskrivning');
      cb.current.onFile(writeMp4(chunks, avcC, fmt.w, fmt.h, FPS));
    };
    go().catch((e: Error) => {
      cleanup();
      if (!stop) cb.current.onFile(null, e.message);
    });
    return () => {
      stop = true;
      cleanup();
    };
  }, [run]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

const time = (s: number) => (s >= 60 ? `${Math.floor(s / 60)} min ${Math.round(s % 60)} s` : `${Math.max(0, Math.round(s))} s`);

/** Raden längst ner medan rundturen visas */
export function TourBar({ run, onStop }: { run: TourRun; onStop: () => void }) {
  const [, tick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => tick((n) => n + 1), 200);
    return () => clearInterval(id);
  }, []);
  const total = run.tour.frames.length / FPS;
  const name = run.names ? run.tour.frames[Math.min(run.tour.frames.length - 1, Math.floor(tourLive.t * FPS))].label : '';
  return (
    <div className="film-bar">
      <button
        onClick={() => {
          if (tourLive.t >= total) tourLive.t = 0;
          tourLive.playing = !tourLive.playing;
          tick((n) => n + 1);
        }}
        title={tourLive.playing ? 'Pausa' : 'Spela'}
      >
        {tourLive.playing ? '⏸' : '▶'}
      </button>
      <span className="tour-name">{name || 'Rundtur'}</span>
      <input
        type="range"
        aria-label="Plats i rundturen"
        min={0}
        max={total}
        step={0.1}
        value={tourLive.t}
        onChange={(e) => {
          tourLive.t = +e.target.value;
          tick((n) => n + 1);
        }}
      />
      <button onClick={onStop} title="Tillbaka till valen">✕</button>
    </div>
  );
}

const SIZES: { id: string; label: string; w: number; h: number; bitrate: number }[] = [
  { id: 'hd', label: 'Skarp (1080p)', w: 1920, h: 1080, bitrate: 8e6 },
  { id: 'liten', label: 'Mindre fil (720p)', w: 1280, h: 720, bitrate: 3.5e6 },
];
const SPEEDS = [
  { id: 700, label: 'Lugnt' },
  { id: 1000, label: 'Lagom' },
  { id: 1400, label: 'Raskt' },
];

export interface TourState {
  busy: { part: number; left: number } | null;
  file: { url: string; name: string; mb: number } | null;
  error: string | null;
}

/** Valen: vilka rum, tempo och format. Ligger kvar (dold) medan filmen visas så att valen inte försvinner. */
export function TourDialog({ house, hidden, state, onRun, onCancel, onClose }: { house: House; hidden: boolean; state: TourState; onRun: (r: TourRun) => void; onCancel: () => void; onClose: () => void }) {
  const rooms = useMemo(() => tourRooms(house), [house]);
  const [picked, setPicked] = useState<Set<string>>(() => new Set(rooms.filter((r) => r.pick).map((r) => r.id)));
  const [orbit, setOrbit] = useState(true);
  const [names, setNames] = useState(true);
  const [speed, setSpeed] = useState(1000);
  const [size, setSize] = useState('hd');
  const [upright, setUpright] = useState(false);
  const [tour, setTour] = useState<Tour | null>(null);
  const s = SIZES.find((x) => x.id === size)!;
  const fmt: TourFormat = upright ? { w: s.h, h: s.w, bitrate: s.bitrate } : { w: s.w, h: s.h, bitrate: s.bitrate };
  const [exact, setExact] = useState<boolean | null>(null);
  useEffect(() => {
    void canEncode(fmt).then(setExact);
  }, [fmt.w, fmt.h]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    setTour(null);
    const id = setTimeout(() => {
      const t = buildTour(house, { rooms: [...picked], orbit, speed });
      // På höjden syns mindre åt sidorna: vidare vinkel
      if (upright) for (const f of t.frames) f.fov = Math.min(88, f.fov * 1.25);
      setTour(t);
    }, 150);
    return () => clearTimeout(id);
  }, [house, picked, orbit, speed, upright]);

  const secs = tour ? tour.frames.length / FPS : 0;
  const ok = !!tour && tour.frames.length > FPS * 2;
  const floors = [...new Set(rooms.map((r) => r.floorId))];
  const flip = (id: string) => {
    const n = new Set(picked);
    if (!n.delete(id)) n.add(id);
    setPicked(n);
  };
  const { busy, file, error } = state;
  return (
    <div className={`modal-backdrop${busy ? ' tour-busy' : ''}`} hidden={hidden}>
      <div className="modal archive tour">
        <header>
          <h2>Rundtur som film</h2>
          <button onClick={busy ? onCancel : onClose}>{busy ? 'Avbryt' : 'Stäng'}</button>
        </header>
        {busy ? (
          <>
            <div className="photo-progress">
              <div style={{ width: `${busy.part * 100}%` }} />
              <span>
                {Math.round(busy.part * 100)} %{Number.isFinite(busy.left) ? ` · ungefär ${time(busy.left)} kvar` : ''}
              </span>
            </div>
            <p className="note">Filmen görs. Låt fönstret vara öppet tills den är klar.</p>
          </>
        ) : file ? (
          <>
            <video className="tour-video" src={file.url} controls autoPlay muted playsInline />
            <div className="photo-actions">
              <a className="button primary" href={file.url} download={file.name}>
                Spara filmen ({file.mb.toLocaleString('sv-SE', { maximumFractionDigits: 0 })} MB)
              </a>
              <button onClick={onCancel}>Gör en ny</button>
            </div>
          </>
        ) : (
          <>
            {error && <p className="warn">Det gick inte att göra filmen: {error}</p>}
            <p className="note">Kameran går genom huset och ser sig om i rummen du kryssar för. Ljuset och bildkvaliteten är de du har valt i 3D-vyn.</p>
            {floors.map((id) => (
              <fieldset key={id} className="tour-rooms">
                <legend>{rooms.find((r) => r.floorId === id)!.floorName}</legend>
                {rooms
                  .filter((r) => r.floorId === id)
                  .map((r) => (
                    <label key={r.id} className="check">
                      <input type="checkbox" checked={picked.has(r.id)} onChange={() => flip(r.id)} />
                      {r.name}
                    </label>
                  ))}
              </fieldset>
            ))}
            <label className="check">
              <input type="checkbox" checked={orbit} onChange={(e) => setOrbit(e.target.checked)} />
              Börja med ett varv runt huset
            </label>
            <label className="check">
              <input type="checkbox" checked={names} onChange={(e) => setNames(e.target.checked)} />
              Visa rummens namn i filmen
            </label>
            <div className="tour-choices">
              <div className="seg">
                {SPEEDS.map((x) => (
                  <button key={x.id} className={speed === x.id ? 'active' : ''} onClick={() => setSpeed(x.id)}>
                    {x.label}
                  </button>
                ))}
              </div>
              <div className="seg">
                <button className={upright ? '' : 'active'} onClick={() => setUpright(false)}>Liggande</button>
                <button className={upright ? 'active' : ''} onClick={() => setUpright(true)}>Stående</button>
              </div>
              <div className="seg">
                {SIZES.map((x) => (
                  <button key={x.id} className={size === x.id ? 'active' : ''} onClick={() => setSize(x.id)}>
                    {x.label}
                  </button>
                ))}
              </div>
            </div>
            <p className="note">
              {!tour ? 'Räknar fram vägen …' : ok ? `Filmen blir ${time(secs)} och högst ungefär ${Math.round((secs * s.bitrate) / 8e6)} MB.` : 'Kryssa för minst ett rum.'}
            </p>
            {!!tour?.missed.length && <p className="warn">Hittar ingen väg till: {tour.missed.join(', ')}. De kommer inte med.</p>}
            {exact === false && (
              <p className="note">
                Här spelas filmen in medan den visas, så den kan hacka om datorn är långsam. Den blir jämnare om du öppnar appen på adressen localhost på datorn där den
                körs.
              </p>
            )}
            <div className="photo-actions">
              <button className="primary" disabled={!ok || exact === null} onClick={() => onRun({ tour: tour!, names, record: fmt, live: !exact })}>
                ● Gör filmen
              </button>
              <button disabled={!ok} onClick={() => onRun({ tour: tour!, names, record: null, live: true })}>
                ▶ Titta först
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
