// Solfilmen: klockan går från soluppgång till solnedgång på ungefär 20 sekunder, så att man ser hur
// skuggorna flyttar sig. Den kan också sparas som en videofil med klockan inskriven i bilden.
import { addAfterEffect, useThree } from '@react-three/fiber';
import { useCallback, useEffect, useRef, useState } from 'react';
import { sunUp } from '../model/sun';
import { clock, MONTHS } from './daylight';

/** Filmen börjar och slutar när solen står så här högt (grader) – lägre ner är det skymning */
const LOW = 1.5;

export interface SunFilm {
  /** Klockslaget som visas, null = filmen är inte igång */
  hour: number | null;
  range: [number, number];
  playing: boolean;
  /** Filmen spelas in till en fil */
  recording: boolean;
  start: () => void;
  stop: () => void;
  toggle: () => void;
  seek: (h: number) => void;
  record: () => void;
}

export function useSunFilm(month: number): SunFilm {
  const range = sunUp(month, LOW);
  const [from, to] = range;
  const [hour, setHour] = useState<number | null>(null);
  const [playing, setPlaying] = useState(false);
  const [recording, setRecording] = useState(false);
  const at = useRef(0);

  useEffect(() => {
    if (!playing) return;
    const speed = (to - from) / Math.max(10, (to - from) * 1.2); // timmar per sekund
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      // Om datorn hackar till hoppar klockan inte fram
      at.current = Math.min(to, at.current + speed * Math.min(0.1, (now - last) / 1000));
      last = now;
      setHour(at.current);
      if (at.current >= to) {
        setPlaying(false);
        setRecording(false);
      } else raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, from, to]);

  const begin = useCallback(() => {
    at.current = from;
    setHour(from);
    setPlaying(true);
  }, [from]);
  return {
    hour,
    range,
    playing,
    recording,
    start: begin,
    stop: () => {
      setPlaying(false);
      setRecording(false);
      setHour(null);
    },
    toggle: () => (playing ? setPlaying(false) : at.current >= to - 0.01 ? begin() : setPlaying(true)),
    seek: (h) => {
      at.current = h;
      setHour(h);
    },
    record: () => {
      begin();
      setRecording(true);
    },
  };
}

const TYPES = ['video/mp4;codecs=avc1.640033', 'video/mp4;codecs=avc1.42E01F', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm'];
export const videoType = () => (typeof MediaRecorder === 'undefined' || !HTMLCanvasElement.prototype.captureStream ? undefined : TYPES.find((t) => MediaRecorder.isTypeSupported(t)));

/** Spelar in 3D-bilden medan filmen går. Ligger inne i 3D-vyn för att kunna läsa varje färdig bild. */
export function FilmRecorder({ film, title }: { film: SunFilm; title: string }) {
  const gl = useThree((s) => s.gl);
  const hour = useRef(0);
  hour.current = film.hour ?? hour.current;
  const name = useRef(title);
  name.current = title;
  const done = useRef(false);
  // Bara en film som gått hela vägen sparas
  done.current = film.hour !== null && film.hour >= film.range[1];
  useEffect(() => {
    if (!film.recording) return;
    const type = videoType();
    if (!type) return;
    const src = gl.domElement;
    const k = Math.min(1, 1920 / Math.max(src.width, src.height));
    const out = document.createElement('canvas');
    // Jämna mått krävs av videoformatet
    out.width = Math.floor((src.width * k) / 2) * 2;
    out.height = Math.floor((src.height * k) / 2) * 2;
    const ctx = out.getContext('2d')!;
    const draw = () => {
      const { width: w, height: h } = out;
      ctx.drawImage(src, 0, 0, w, h);
      const f = Math.max(18, Math.min(w, h) / 14);
      ctx.shadowColor = 'rgba(0,0,0,0.6)';
      ctx.shadowBlur = f / 4;
      ctx.fillStyle = '#fff';
      ctx.font = `600 ${f}px "Segoe UI", sans-serif`;
      ctx.fillText(clock(hour.current), f * 0.7, h - f * 1.3);
      ctx.font = `${f * 0.45}px "Segoe UI", sans-serif`;
      ctx.fillText(name.current, f * 0.7, h - f * 0.6);
      ctx.shadowBlur = 0;
    };
    draw();
    const off = addAfterEffect(draw);
    const rec = new MediaRecorder(out.captureStream(30), { mimeType: type, videoBitsPerSecond: 12_000_000 });
    const parts: Blob[] = [];
    rec.ondataavailable = (e) => e.data.size && parts.push(e.data);
    rec.onstop = () => {
      if (!done.current) return;
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob(parts, { type }));
      a.download = `${name.current.replace(/[\\/:*?"<>|]/g, '').replace(' · ', ' – sol i ')}.${type.startsWith('video/mp4') ? 'mp4' : 'webm'}`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
    };
    rec.start(1000);
    return () => {
      off();
      rec.stop();
      rec.stream.getTracks().forEach((t) => t.stop());
    };
  }, [film.recording, gl]);
  return null;
}

/** Raden längst ner medan filmen visas: klocka, paus och reglage */
export function FilmBar({ film, month }: { film: SunFilm; month: number }) {
  const h = film.hour ?? 0;
  return (
    <div className="film-bar">
      <button onClick={film.toggle} disabled={film.recording} title={film.playing ? 'Pausa' : 'Spela'}>
        {film.playing ? '⏸' : '▶'}
      </button>
      <b>{clock(Math.floor(h * 12) / 12)}</b>
      <span className="muted">{MONTHS[month - 1]}</span>
      <input type="range" aria-label="Klockslag i solfilmen" min={film.range[0]} max={film.range[1]} step={0.05} value={h} disabled={film.recording} onChange={(e) => film.seek(+e.target.value)} />
      {videoType() && (
        <button onClick={film.record} disabled={film.recording} title="Spelar upp dagen från början och sparar den som en videofil">
          {film.recording ? '● Spelar in …' : 'Spara film'}
        </button>
      )}
      <button onClick={film.stop} title="Avsluta filmen">✕</button>
    </div>
  );
}
