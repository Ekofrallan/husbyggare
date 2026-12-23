// Skriver en MP4-fil (H.264, bara bild) av färdigkodade bildrutor från webbläsarens VideoEncoder.
// Filens delar ("boxar") beskrivs i ISO/IEC 14496-12 och 14496-15.

export interface Mp4Frame {
  data: Uint8Array;
  key: boolean;
  /** Bildrutans plats i filmen (0, 1, 2 …) */
  index: number;
}

const enc = (s: string) => [...s].map((c) => c.charCodeAt(0));
const u16 = (v: number) => [(v >> 8) & 255, v & 255];
const u32 = (v: number) => [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255];
const box = (type: string, ...parts: number[][]): number[] => {
  const n = parts.reduce((s, p) => s + p.length, 8);
  const out = [...u32(n), ...enc(type)];
  for (const p of parts) for (const b of p) out.push(b);
  return out;
};
const full = (type: string, version: number, flags: number, ...parts: number[][]) => box(type, [version, ...u32(flags).slice(1)], ...parts);
const MATRIX = [0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000].flatMap(u32);

/** @param avcC  Kodarens beskrivning (decoderConfig.description) */
export function writeMp4(frames: Mp4Frame[], avcC: Uint8Array, width: number, height: number, fps: number): Blob {
  const SCALE = 90000;
  const D = Math.round(SCALE / fps);
  const n = frames.length;
  const ftyp = box('ftyp', enc('isom'), u32(0x200), enc('isom'), enc('iso2'), enc('avc1'), enc('mp41'));
  const dataLen = frames.reduce((s, f) => s + f.data.length, 0);
  if (dataLen > 4e9) throw new Error('Filmen blev för stor');

  const avc1 = box(
    'avc1',
    [0, 0, 0, 0, 0, 0, ...u16(1)],
    new Array(16).fill(0),
    u16(width),
    u16(height),
    u32(0x480000),
    u32(0x480000),
    u32(0),
    u16(1),
    new Array(32).fill(0),
    u16(24),
    [0xff, 0xff],
    box('avcC', [...avcC]),
    // Färgerna: BT.709, som HD-film brukar ha
    box('colr', enc('nclx'), u16(1), u16(1), u16(1), [0]),
  );
  const moov = (offset: number) => {
    // Visas bilderna i en annan ordning än de är kodade behövs en förskjutning per bild
    const shift = frames.map((f, i) => (f.index - i) * D);
    const stbl = box(
      'stbl',
      full('stsd', 0, 0, u32(1), avc1),
      full('stts', 0, 0, u32(1), u32(n), u32(D)),
      ...(shift.some((s) => s) ? [full('ctts', 1, 0, u32(n), shift.flatMap((s) => [...u32(1), ...u32(s)]))] : []),
      full('stss', 0, 0, u32(frames.filter((f) => f.key).length), frames.flatMap((f, i) => (f.key ? u32(i + 1) : []))),
      full('stsc', 0, 0, u32(1), u32(1), u32(n), u32(1)),
      full('stsz', 0, 0, u32(0), u32(n), frames.flatMap((f) => u32(f.data.length))),
      full('stco', 0, 0, u32(1), u32(offset)),
    );
    const mdia = box(
      'mdia',
      full('mdhd', 0, 0, u32(0), u32(0), u32(SCALE), u32(n * D), u16(0x55c4), u16(0)),
      full('hdlr', 0, 0, u32(0), enc('vide'), new Array(12).fill(0), enc('Film'), [0]),
      box('minf', full('vmhd', 0, 1, new Array(8).fill(0)), box('dinf', full('dref', 0, 0, u32(1), full('url ', 0, 1))), stbl),
    );
    return box(
      'moov',
      full('mvhd', 0, 0, u32(0), u32(0), u32(SCALE), u32(n * D), u32(0x10000), u16(0x100), new Array(10).fill(0), MATRIX, new Array(24).fill(0), u32(2)),
      box('trak', full('tkhd', 0, 3, u32(0), u32(0), u32(1), u32(0), u32(n * D), new Array(8).fill(0), u16(0), u16(0), u16(0), u16(0), MATRIX, u32(width * 65536), u32(height * 65536)), mdia),
    );
  };
  // Innehållsförteckningen först, så att filmen kan börja spelas innan hela filen är hämtad
  const head = moov(0).length;
  const start = ftyp.length + head + 8;
  return new Blob([new Uint8Array(ftyp), new Uint8Array(moov(start)), new Uint8Array([...u32(dataLen + 8), ...enc('mdat')]), ...frames.map((f) => f.data as BlobPart)], { type: 'video/mp4' });
}
