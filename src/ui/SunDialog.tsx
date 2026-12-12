// Sol och skugga: soltimmar för varje rum och för uteplatsen, och en karta över var på tomten solen når.
import { useEffect, useMemo, useState } from 'react';
import { furnDef } from '../model/furniture';
import { floorElevations } from '../model/levels';
import { compassName, northDeg, planBearing } from '../model/north';
import { groundFloorOf } from '../model/paving';
import { bestSpot, indoorPolys, mapRays, outdoorSun, roomSun, spotSun, sunMapGrid, sunMapRow, sunUp, type Span, type SunMap } from '../model/sun';
import type { Point } from '../model/types';
import { wallPolygons } from '../model/wallgeom';
import { useStore } from '../store';
import { clock, loadLight, MONTHS } from '../view3d/daylight';

const RAMP: [number, number, number][] = [[62, 76, 104], [120, 124, 134], [190, 168, 128], [240, 205, 110], [255, 240, 178]];
const color = (t: number) => {
  const x = Math.min(0.9999, Math.max(0, t)) * (RAMP.length - 1);
  const i = Math.floor(x);
  return RAMP[i].map((c, k) => Math.round(c + (RAMP[i + 1][k] - c) * (x - i)));
};
const css = (t: number) => `rgb(${color(t).join(',')})`;

const fmtH = (h: number) => (h < 0.25 ? 'ingen sol' : `${(Math.round(h * 2) / 2).toLocaleString('sv-SE')} h`);
const fmtSpans = (s: Span[]) => s.filter(([a, b]) => b - a > 0.2).map(([a, b]) => `${clock(a)}–${clock(b)}`).join(' och ');

/** Dagen som en remsa: ljusgrått när solen är uppe, gult när den når hit */
function DayBar({ spans, up, range }: { spans: Span[]; up: Span; range: Span }) {
  const x = (h: number) => `${((h - range[0]) / (range[1] - range[0])) * 100}%`;
  const w = ([a, b]: Span) => `${((b - a) / (range[1] - range[0])) * 100}%`;
  return (
    <div className="day-bar">
      <i className="up" style={{ left: x(up[0]), width: w(up) }} />
      {spans.map((s) => (
        <i key={s[0]} className="lit" style={{ left: x(s[0]), width: w(s) }} />
      ))}
    </div>
  );
}

function Row({ name, info, note, hours, spans, up, range }: { name: string; info?: string; note?: string; hours: number; spans: Span[]; up: Span; range: Span }) {
  return (
    <div className="sun-row">
      <div>
        <span>
          {name} {info && <small>{info}</small>}
        </span>
        <b>{note ?? fmtH(hours)}</b>
      </div>
      <DayBar spans={spans} up={up} range={range} />
      {hours >= 0.25 && <small>{fmtSpans(spans)}</small>}
    </div>
  );
}

export function SunDialog({ month: month0, onMonth, onPlay, onClose }: { month?: number; onMonth?: (m: number) => void; onPlay?: () => void; onClose: () => void }) {
  const house = useStore((s) => s.house);
  const { applyHouse } = useStore.getState();
  const [month, setMonthState] = useState(month0 ?? loadLight().month);
  const setMonth = (m: number) => {
    setMonthState(m);
    onMonth?.(m);
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const up = useMemo(() => sunUp(month), [month]);
  const range: Span = [Math.min(8, Math.floor(up[0])), Math.max(17, Math.ceil(up[1]))];
  const rooms = useMemo(() => roomSun(house, month), [house, month]);
  const places = useMemo(() => outdoorSun(house, month), [house, month]);
  const spot = useMemo(() => (house.sunSpot ? spotSun(house, month, house.sunSpot) : null), [house, month]);

  // Kartan räknas en bit i taget så att sidan inte fryser
  const [map, setMap] = useState<SunMap | null>(null);
  const [part, setPart] = useState(0);
  useEffect(() => {
    const m = sunMapGrid(house);
    if (!m) return;
    const rays = mapRays(house, month);
    const indoor = indoorPolys(house);
    let row = 0;
    let timer = 0;
    const work = () => {
      const t = performance.now();
      while (row < m.ny && performance.now() - t < 25) sunMapRow(house, m, rays, row++, indoor);
      setPart(row / m.ny);
      if (row < m.ny) timer = window.setTimeout(work);
      else setMap(m);
    };
    timer = window.setTimeout(work);
    return () => clearTimeout(timer);
  }, [house, month]);

  const max = Math.max(1, up[1] - up[0]);
  const img = useMemo(() => {
    if (!map) return null;
    const c = document.createElement('canvas');
    c.width = map.nx;
    c.height = map.ny;
    const ctx = c.getContext('2d')!;
    const d = ctx.createImageData(map.nx, map.ny);
    for (let i = 0; i < map.v.length; i++) {
      let v = map.v[i];
      // Rutor under huset får grannens färg, så att kanten mot väggen blir ren
      if (Number.isNaN(v)) {
        const near = [i - 1, i + 1, i - map.nx, i + map.nx].map((k) => map.v[k]).filter((x) => x >= 0);
        v = near.length ? near.reduce((a, b) => a + b, 0) / near.length : 0;
      }
      d.data.set([...color(v / max), 255], i * 4);
    }
    ctx.putImageData(d, 0, 0);
    return c.toDataURL();
  }, [map, max]);
  const best = useMemo(() => (map ? bestSpot(house, map) : null), [house, map]);

  const ground = groundFloorOf(house);
  const walls = useMemo(() => (ground ? [...wallPolygons(ground).values()] : []), [ground]);
  const inside = useMemo(() => indoorPolys(house), [house]);
  const trees = ground?.furniture?.filter((f) => furnDef(f.type)?.plant && furnDef(f.type)?.outdoor && f.h >= 1000) ?? [];
  const setSpot = (p: Point | undefined) => applyHouse((h) => ({ ...h, sunSpot: p }));
  const side = (p: Point) => {
    const all = inside.flat();
    const xs = all.map((q) => q.x), ys = all.map((q) => q.y);
    // Den sida av huset som platsen ligger utanför
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    const v = { x: p.x < x0 ? p.x - x0 : p.x > x1 ? p.x - x1 : 0, y: p.y < y0 ? p.y - y0 : p.y > y1 ? p.y - y1 : 0 };
    return v.x || v.y ? `${compassName(planBearing(house, v))} om huset` : 'i en vinkel av huset';
  };
  const elev = floorElevations(house);
  const N = northDeg(house);

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal sun">
        <header>
          <h2>Sol och skugga – {house.name}</h2>
          <div className="result-actions">
            {onPlay && (
              <button className="primary" onClick={onPlay}>
                ▶ Spela upp dagen i 3D
              </button>
            )}
            <button onClick={onClose}>Stäng</button>
          </div>
        </header>
        <div className="sun-month">
          <label>
            <b>{MONTHS[month - 1]}</b>
            <input type="range" min={1} max={12} step={1} value={month} aria-label="Månad" onChange={(e) => setMonth(+e.target.value)} />
          </label>
          <span className="muted">
            Solen går upp {clock(up[0])} och ner {clock(up[1])}.
          </span>
        </div>
        {house.north === undefined && <p className="note warn">Var norr är har inte valts, så uppåt i ritningen antas vara norr. Ställ in det under fliken Hus – annars stämmer inte siffrorna.</p>}

        {!map ? (
          <p className="note">{ground?.walls.length ? `Räknar ut skuggorna … ${Math.round(part * 100)} %` : 'Rita ett hus först.'}</p>
        ) : (
          <div className="sun-body">
            <div className="sun-map">
              <svg
                viewBox={`${map.x0} ${map.y0} ${map.nx * map.step} ${map.ny * map.step}`}
                onClick={(e) => {
                  const svg = e.currentTarget;
                  const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.getScreenCTM()!.inverse());
                  setSpot({ x: Math.round(p.x), y: Math.round(p.y) });
                }}
              >
                {img && <image href={img} x={map.x0} y={map.y0} width={map.nx * map.step} height={map.ny * map.step} preserveAspectRatio="none" />}
                {inside.map((p, i) => (
                  <polygon key={i} points={p.map((q) => `${q.x},${q.y}`).join(' ')} fill="#fffdf8" />
                ))}
                {walls.map((p, i) => (
                  <polygon key={i} points={p.map((q) => `${q.x},${q.y}`).join(' ')} fill="#3a3f47" />
                ))}
                {trees.map((t) => (
                  <ellipse key={t.id} className="tree" transform={`translate(${t.center.x} ${t.center.y}) rotate(${t.rotation})`} rx={t.w / 2} ry={t.d / 2} />
                ))}
                {best && !house.sunSpot && (
                  <g className="spot best" transform={`translate(${best.p.x} ${best.p.y})`}>
                    <circle r={900} />
                  </g>
                )}
                {house.sunSpot && (
                  <g className="spot" transform={`translate(${house.sunSpot.x} ${house.sunSpot.y})`}>
                    <circle r={700} />
                    <circle r={150} className="dot" />
                  </g>
                )}
                <g transform={`translate(${map.x0 + 1900} ${map.y0 + 1900}) rotate(${N})`}>
                  <circle r={1300} fill="#fffdf8" stroke="#3a3f47" strokeWidth={60} />
                  <path d="M0,-1000 L350,400 L0,150 L-350,400 Z" fill="#3a3f47" />
                </g>
                <text x={map.x0 + 1900} y={map.y0 + 4100} textAnchor="middle" fontSize={800} fill="#fff" stroke="#3a3f47" strokeWidth={120} paintOrder="stroke">
                  Norr
                </text>
              </svg>
              <div className="sun-legend">
                <span>0 h</span>
                <i style={{ background: `linear-gradient(90deg, ${[0, 0.25, 0.5, 0.75, 1].map(css).join(', ')})` }} />
                <span>{Math.round(max)} h sol</span>
              </div>
              <p className="note">Klicka på kartan för att välja uteplats. Huset visas i markplan.</p>
            </div>

            <div className="sun-list">
              <h3>Ute</h3>
              {spot && (
                <>
                  <Row name="Uteplatsen" hours={spot.hours} spans={spot.spans} up={up} range={range} />
                  <button className="link" onClick={() => setSpot(undefined)}>
                    Ta bort markeringen
                  </button>
                </>
              )}
              {places.map((p) => (
                <Row key={p.key} name={p.name} hours={p.hours} spans={p.spans} up={up} range={range} />
              ))}
              {best && (
                <p className="note">
                  Soligaste platsen nära huset i {MONTHS[month - 1]}: {side(best.p)}, {fmtH(best.hours)}.{' '}
                  <button className="link" onClick={() => setSpot({ x: Math.round(best.p.x), y: Math.round(best.p.y) })}>
                    Välj den
                  </button>
                </p>
              )}
              {house.floors
                .slice()
                .sort((a, b) => b.level - a.level)
                .map((f) => {
                  const list = rooms.filter((r) => r.floor.id === f.id);
                  return list.length ? (
                    <div key={f.id}>
                      <h3>
                        {f.name}
                        {(elev.get(f.id) ?? 0) < 0 ? ' (källare)' : ''}
                      </h3>
                      {list.map((r) => (
                        <Row key={r.room.key} name={r.room.name} info={r.faces.length ? `mot ${r.faces.join(', ')}` : undefined} note={r.windows ? undefined : 'inget eget fönster'} hours={r.hours} spans={r.spans} up={up} range={range} />
                      ))}
                    </div>
                  ) : null;
                })}
              <div className="day-scale">
                <span>{clock(range[0])}</span>
                <span>{clock((range[0] + range[1]) / 2)}</span>
                <span>{clock(range[1])}</span>
              </div>
            </div>
          </div>
        )}
        <p className="note">
          Gäller en klar dag i mitten av månaden i Mellansverige. Husets tak och väggar, träd, häckar och markens lutning skymmer. Grannhus och skog utanför tomten finns inte med. Ett rum har sol när den når in genom minst en tredjedel av något fönster.
        </p>
      </div>
    </div>
  );
}
